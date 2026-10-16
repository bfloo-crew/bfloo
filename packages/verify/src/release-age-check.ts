// Refuses a pull request whose bun.lock adds a package version younger than bunfig.toml's
// minimumReleaseAge, looking each one up on the npm registry. CI runs it as
// `bun packages/verify/src/release-age-check.ts <base> <head>`; it judges the lockfile at the
// point the branch left <base> against the one at <head>. Exit code: 0 when every added version
// is old enough, 1 when one isn't, couldn't be looked up, or the lockfile can't be read, 2 for a
// wrong call

// Packages
import { join } from 'node:path';

// Project
import { lockedPackages } from './lockfile.ts';
import { addedPackages, splitId, tooNew } from './release-age.ts';

const ROOT = join(import.meta.dirname, '..', '..', '..');

// Six lookups at a time: quick for a handful of packages, polite for a first lockfile of a hundred
const WORKERS = 6;
// A lookup that times out or that the registry answers with a 5xx or a 429 is tried once more
const ATTEMPTS = 2;
const LOOKUP_TIMEOUT_MS = 30_000;
// The whole check gives up before the CI job's own 10-minute limit, naming what it didn't reach
const DEADLINE_MS = 6 * 60_000;

const [base, head] = process.argv.slice(2);
if (!base || !head || process.argv.length !== 4) {
  console.log('x Usage: bun packages/verify/src/release-age-check.ts <base> <head>');
  process.exit(2);
}

const git = (...args: string[]) => Bun.spawnSync(['git', ...args], { cwd: ROOT });

const fail = (message: string): never => {
  console.log(`x ${message}`);
  process.exit(1);
};

// From where the branch left the base, so commits the base gained since don't count as added
const forkedRun = git('merge-base', base, head);
if (!forkedRun.success) {
  fail(`git could not find where ${head} left ${base}: ${forkedRun.stderr.toString().trim()}`);
}
const forked = forkedRun.stdout.toString().trim();

// The base's lockfile may be missing (a first lockfile counts as all added); the head's may not
const baseShow = git('show', `${forked}:bun.lock`);
const baseLock: unknown = baseShow.success ? Bun.JSONC.parse(baseShow.stdout.toString()) : null;
const headShow = git('show', `${head}:bun.lock`);
if (!headShow.success) {
  fail(`${head} has no bun.lock to check`);
}
const headLock: unknown = Bun.JSONC.parse(headShow.stdout.toString());
if (lockedPackages(headLock).length === 0) {
  fail(`${head}'s bun.lock lists no package this check can read`);
}

// The rule as the base has it, so a pull request can't loosen the check it is judged by. A base
// without a bunfig.toml (the repository's first) leaves the head's
const bunfigShow = git('show', `${forked}:bunfig.toml`);
const bunfigText = bunfigShow.success
  ? bunfigShow.stdout.toString()
  : await Bun.file(join(ROOT, 'bunfig.toml')).text();
const bunfig: unknown = Bun.TOML.parse(bunfigText);
const install =
  typeof bunfig === 'object' && bunfig !== null && 'install' in bunfig ? bunfig.install : undefined;
const minimum =
  typeof install === 'object' && install !== null && 'minimumReleaseAge' in install
    ? install.minimumReleaseAge
    : undefined;
if (typeof minimum !== 'number' || !Number.isFinite(minimum) || minimum <= 0) {
  fail('bunfig.toml has no [install] minimumReleaseAge of a positive number of seconds');
}
// Named again once narrowed: the narrowing doesn't reach into the functions below, declared before
// it in the eyes of TypeScript
const minimumSeconds = typeof minimum === 'number' ? minimum : 0;

const added = addedPackages(baseLock, headLock);
const now = Date.now();
const deadline = now + DEADLINE_MS;
const refused: string[] = [];
const unreached: string[] = [];

// The registry's full document is the one that carries each version's publish time
async function publishTime(name: string, version: string): Promise<string | undefined> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2f')}`, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS)
      });
      if (!response.ok) {
        const retryable = response.status >= 500 || response.status === 429;
        if (retryable && attempt < ATTEMPTS) {
          continue;
        }
        throw new Error(`the registry answered ${response.status}`);
      }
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
      if (
        attempt >= ATTEMPTS ||
        (error instanceof Error && error.message.startsWith('the registry'))
      ) {
        throw error;
      }
    }
  }
}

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

// A small pool: each worker takes the next package as soon as it is done with one
const queue = [...added];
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

const days = minimumSeconds / 86_400;
const versions = (n: number) => `${n} package ${n === 1 ? 'version' : 'versions'}`;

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
