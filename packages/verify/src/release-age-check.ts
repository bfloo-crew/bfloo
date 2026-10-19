// Refuses a pull request whose bun.lock adds a package version younger than bunfig.toml's
// minimumReleaseAge, looking each one up on the npm registry. CI runs it as
// `bun packages/verify/src/release-age-check.ts <base> <head>`; it judges the lockfile at the
// point the branch left <base> against the one at <head>. Exit code: 0 when every added version
// is old enough, 1 when one isn't, couldn't be looked up, or the lockfile can't be read, 2 for a
// wrong call

import { join } from 'node:path';

import { lockedPackages } from './lockfile.ts';
import { addedPackages, splitId, tooNew } from './release-age.ts';

// The repository's root, where git runs and bunfig.toml sits
const ROOT = join(import.meta.dirname, '..', '..', '..');

// Six lookups at a time: quick for a handful of packages, polite for a first lockfile of a hundred
const WORKERS = 6;

// A lookup that times out or that the registry answers with a 5xx or a 429 is tried once more
const ATTEMPTS = 2;

// How long one lookup may take, in milliseconds
const LOOKUP_TIMEOUT_MS = 30_000;

// The whole check gives up before the CI job's own 10-minute limit, naming what it didn't reach
const DEADLINE_MS = 6 * 60_000;

// The two commits to compare, as the call gives them
const [base, head] = process.argv.slice(2);

// 1. A call with exactly the two commits
if (!base || !head || process.argv.length !== 4) {
  console.log('x Usage: bun packages/verify/src/release-age-check.ts <base> <head>');
  process.exit(2);
}

// git, run in the repository
const git = (...args: string[]) => Bun.spawnSync(['git', ...args], { cwd: ROOT });

// Says why the check can't be done, and ends it with exit code 1
const fail = (message: string): never => {
  console.log(`x ${message}`);
  process.exit(1);
};

// 2. From where the branch left the base, so commits the base gained since don't count as added
const forkedRun = git('merge-base', base, head);
if (!forkedRun.success) {
  fail(`git could not find where ${head} left ${base}: ${forkedRun.stderr.toString().trim()}`);
}

// The commit where the branch left the base
const forked = forkedRun.stdout.toString().trim();

// 3. Both lockfiles. The base's may be missing (a first lockfile counts as all added); the head's
// may not. The base's, as git shows it
const baseShow = git('show', `${forked}:bun.lock`);

// The base's lockfile, parsed; `null` when it had none
const baseLock: unknown = baseShow.success ? Bun.JSONC.parse(baseShow.stdout.toString()) : null;

// The head's, as git shows it, which must be there
const headShow = git('show', `${head}:bun.lock`);
if (!headShow.success) {
  fail(`${head} has no bun.lock to check`);
}

// The head's lockfile, parsed, which must list packages
const headLock: unknown = Bun.JSONC.parse(headShow.stdout.toString());
if (lockedPackages(headLock).length === 0) {
  fail(`${head}'s bun.lock lists no package this check can read`);
}

// 4. The rule as the base has it, so a pull request can't loosen the check it is judged by. The
// base's bunfig.toml, as git shows it
const bunfigShow = git('show', `${forked}:bunfig.toml`);

// Its text; a base without a bunfig.toml (the repository's first) leaves the head's
const bunfigText = bunfigShow.success
  ? bunfigShow.stdout.toString()
  : await Bun.file(join(ROOT, 'bunfig.toml')).text();

// bunfig.toml, parsed
const bunfig: unknown = Bun.TOML.parse(bunfigText);

// Its `[install]` table, when it has one
const install =
  typeof bunfig === 'object' && bunfig !== null && 'install' in bunfig ? bunfig.install : undefined;

// The minimum age it sets, in seconds, which must be a positive number
const minimum =
  typeof install === 'object' && install !== null && 'minimumReleaseAge' in install
    ? install.minimumReleaseAge
    : undefined;
if (typeof minimum !== 'number' || !Number.isFinite(minimum) || minimum <= 0) {
  fail('bunfig.toml has no [install] minimumReleaseAge of a positive number of seconds');
}

// The minimum age, named again once narrowed: the narrowing doesn't reach into the functions
// below, declared before it in the eyes of TypeScript
const minimumSeconds = typeof minimum === 'number' ? minimum : 0;

// The versions the head adds
const added = addedPackages(baseLock, headLock);

// The moment every version is judged at
const now = Date.now();

// When the lookups give up
const deadline = now + DEADLINE_MS;

// The versions refused, each with why
const refused: string[] = [];

// The versions not looked up before the deadline
const unreached: string[] = [];

// When the registry says a version was published. Its full document is the one that carries each
// version's publish time
async function publishTime(name: string, version: string): Promise<string | undefined> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      // 1. The package's document, within the time a lookup may take
      const response = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2f')}`, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS)
      });

      // 2. A refusal tried once more when the registry is busy or failing, given up on otherwise
      if (!response.ok) {
        const retryable = response.status >= 500 || response.status === 429;
        if (retryable && attempt < ATTEMPTS) {
          continue;
        }
        throw new Error(`the registry answered ${response.status}`);
      }

      // 3. The version's time, from the document's `time`, when it has one
      const document: unknown = await response.json();
      const times =
        typeof document === 'object' && document !== null && 'time' in document
          ? document.time
          : undefined;
      const published =
        typeof times === 'object' && times !== null
          ? Object.entries(times).find(([key]) => key === version)?.[1]
          : undefined;
      return typeof published === 'string' ? published : undefined;
    } catch (error) {
      // 4. A timeout or a dropped connection tried once more; the registry's answer is final
      if (
        attempt >= ATTEMPTS ||
        (error instanceof Error && error.message.startsWith('the registry'))
      ) {
        throw error;
      }
    }
  }
}

// One added version, refused when it is too young, its age is unknown, or the lookup failed
async function judge(id: string) {
  const { name, version } = splitId(id);
  try {
    const published = await publishTime(name, version);
    if (tooNew(published, now, minimumSeconds)) {
      refused.push(`${id}: published ${published ?? 'at no known time'}`);
    }
  } catch (error) {
    refused.push(
      `${id}: the lookup failed (${error instanceof Error ? error.message : String(error)})`
    );
  }
}

// The versions still to look up, which the workers take from in turn
const queue = [...added];

// 5. A small pool: each worker takes the next package as soon as it is done with one, and past the
// deadline hands every one left back as unreached
await Promise.all(
  Array.from({ length: WORKERS }, async () => {
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
      if (Date.now() > deadline) {
        unreached.push(id, ...queue.splice(0));
        return;
      }
      await judge(id);
    }
  })
);

// The minimum age in days, for the report
const days = minimumSeconds / 86_400;

// How many versions, in words
const versions = (n: number) => `${n} package ${n === 1 ? 'version' : 'versions'}`;

// 6. The report: what was refused and what wasn't reached, with what to do, and exit code 1; or
// that every added version is old enough
if (refused.length > 0 || unreached.length > 0) {
  if (refused.length > 0) {
    console.log(`x Younger than ${days} days, or of unknown age:`);
    console.log(refused.sort().join('\n').replace(/^/gm, '  '));
  }
  if (unreached.length > 0) {
    console.log(`x Not looked up before the deadline (the registry is slow):`);
    console.log(unreached.sort().join('\n').replace(/^/gm, '  '));
  }
  console.log('');
  console.log('  Wait until they are old enough and re-run this check, or pin older versions.');
  process.exitCode = 1;
} else {
  console.log(`✓ ${versions(added.length)} added to bun.lock, all at least ${days} days old`);
}
