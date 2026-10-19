// The checks `bun run verify` runs, in order, and how each one runs: a root package.json script, or
// a check of verify's own. The run itself, the checklist it prints and its exit code are main.ts's

import { join } from 'node:path';

import { lockedPackages, lockfileProblems, readManifests, strayLockfiles } from './lockfile.ts';
import { withNotes, withTestNotes } from './test-notes.ts';

// The repository's root, where every script runs and the files checked sit
const ROOT = join(import.meta.dirname, '..', '..', '..');

/** What one check ended with. */
export interface Outcome {
  /** Whether it passed. */
  passed: boolean;
  /** A few words for the checklist line, such as `145 packages, all from npm`. */
  detail?: string;
  /** What failed, shown under the checklist. */
  output?: string;
  /** Whether the output already went to the terminal as the tool wrote it. */
  streamed?: boolean;
}

/** One check: its label on the checklist, and how it runs. */
export interface Check {
  /** The label, such as `Lockfile`. */
  label: string;
  /**
   * Runs the check.
   *
   * @param verbose - Whether a tool's own output streams to the terminal as it runs.
   * @returns What it ended with.
   */
  run: (verbose: boolean) => Promise<Outcome>;
}

/**
 * Says how many of something there are, the noun in the plural unless there is one:
 * `1 file`, `3 problems`.
 *
 * @param n - How many.
 * @param noun - The noun, in the singular.
 * @returns The count and the noun.
 */
export const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

// What a tool printed, kept to its final state: a progress line rewritten with `\r` keeps its last
// version, and cursor moves are dropped, so the failure report reads like a plain log. Windows
// line endings go first, or their `\r` would empty every line
const sanitize = (text: string) =>
  text
    .replace(/\r\n/g, '\n')
    // eslint-disable-next-line no-control-regex -- terminal escape codes start with the ESC control character
    .replace(/\x1b\[\?25[hl]|\x1b\[\d*[ABCDEFGJK]/g, '')
    .split('\n')
    .map((line) => line.split('\r').at(-1) ?? '')
    .join('\n')
    .trim();

// The tool running now, if any, for a signal to reach (`stopRunning`)
let running: ReturnType<typeof Bun.spawn> | undefined;

/**
 * Sends a signal to the tool a check is running, if one is, so it stops even when the signal
 * reached verify alone.
 *
 * @param signal - The signal verify was sent.
 */
export function stopRunning(signal: 'SIGINT' | 'SIGTERM'): void {
  running?.kill(signal);
}

// Runs a root package.json script, so verify runs exactly what `bun run <script>` does, with
// `env` added to verify's own environment
async function script(
  name: string,
  beVerbose: boolean,
  env: Record<string, string> = {}
): Promise<Outcome> {
  // 1. The script, by the Bun running verify, its output streamed when verbose and kept otherwise;
  // kept as the running tool for a signal to reach
  const child = Bun.spawn([process.execPath, 'run', name], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdin: 'ignore',
    stdout: beVerbose ? 'inherit' : 'pipe',
    stderr: beVerbose ? 'inherit' : 'pipe'
  });
  running = child;

  // 2. Both pipes are read as the tool writes: one left unread fills up and stalls the tool
  const [stdout, stderr] = await Promise.all(
    [child.stdout, child.stderr].map((stream) =>
      stream instanceof ReadableStream ? new Response(stream).text() : Promise.resolve('')
    )
  );
  const code = await child.exited;
  running = undefined;

  // 3. Passed when it exited 0, with what it printed cleaned up for the report
  return { passed: code === 0, output: sanitize(`${stdout}\n${stderr}`), streamed: beVerbose };
}

// The Bun running verify against the version package.json pins
async function bunVersion(): Promise<Outcome> {
  // 1. The version package.json pins, alone: Corepack's form adds `+sha512.<hash>` after it
  const manifest: unknown = await Bun.file(join(ROOT, 'package.json')).json();
  const field =
    typeof manifest === 'object' && manifest !== null && 'packageManager' in manifest
      ? manifest.packageManager
      : undefined;
  const pinned = typeof field === 'string' ? /^bun@([^+]+)/.exec(field)?.[1] : undefined;

  // 2. None pinned is a failure of its own
  if (pinned === undefined) {
    return { passed: false, output: 'package.json names no `"packageManager": "bun@<version>"`.' };
  }

  // 3. Another Bun fails, saying which and where to get the right one
  if (Bun.version !== pinned) {
    return {
      passed: false,
      detail: `${Bun.version}, not ${pinned}`,
      output: `This is Bun ${Bun.version}, and package.json pins ${pinned}: CI builds with exactly that.\nInstall it (CONTRIBUTING.md, What you need) and run verify again.`
    };
  }
  return { passed: true, detail: pinned };
}

// bun.lock against every package.json, and no other package manager's lockfile anywhere
async function lockfile(): Promise<Outcome> {
  // 1. The repository's files, committed or not, but never what .gitignore leaves out: a lockfile
  // counts before its first commit, and one in node_modules never does
  const command = ['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'];
  const listed = Bun.spawnSync(command, { cwd: ROOT });
  if (!listed.success) {
    return {
      passed: false,
      detail: 'git failed',
      output: `git ls-files failed, so stray lockfiles can't be looked for: ${listed.stderr.toString().trim()}`
    };
  }

  // 2. Another package manager's lockfile, anywhere
  const files = listed.stdout.toString().split('\0').filter(Boolean);
  const problems = strayLockfiles(files).map(
    (path) => `${path}: another package manager's lockfile`
  );

  // 3. bun.lock against the registry rule and every package.json
  const lock: unknown = Bun.JSONC.parse(await Bun.file(join(ROOT, 'bun.lock')).text());
  problems.push(...lockfileProblems(lock, await readManifests(ROOT)));

  // 4. Passed with the count of packages, or failed with each problem
  return problems.length === 0
    ? { passed: true, detail: `${lockedPackages(lock).length} packages, all from npm` }
    : { passed: false, detail: count(problems.length, 'problem'), output: problems.join('\n') };
}

// Prettier names each file it would change on a `[warn] <file>` line, and a file it can't read on
// an `[error] <file>: …` line, which `bun run format` can't fix either
async function formatting(beVerbose: boolean): Promise<Outcome> {
  // 1. Prettier's check; passed, or streamed already, it stands as it is
  const outcome = await script('format:check', beVerbose);
  if (outcome.passed || beVerbose) {
    return outcome;
  }

  // 2. The files it would change and those it can't read, from its lines; with no file named, its
  // own output stands
  const lines = (outcome.output ?? '').split('\n');
  const files = lines
    .filter((line) => line.startsWith('[warn] ') && !line.includes('Code style issues'))
    .map((line) => line.slice('[warn] '.length));
  const errors = lines.filter((line) => line.startsWith('[error] '));
  if (files.length === 0) {
    return outcome;
  }

  // 3. The files, the errors, and the command that fixes them
  return {
    passed: false,
    detail: count(files.length, 'file'),
    output: [files.join('\n'), errors.join('\n'), 'Fix with: bun run format']
      .filter(Boolean)
      .join('\n\n')
  };
}

// What the test script noted about the run, such as the PostgreSQL suites it skipped without
// Docker, goes on the Tests line, passed or not: a skip must not pass unseen
async function tests(beVerbose: boolean): Promise<Outcome> {
  const { result, notes } = await withTestNotes((env) => script('test', beVerbose, env));
  return withNotes(result, notes);
}

/** The checks, in the order they run and are listed. */
export const CHECKS: Check[] = [
  { label: 'Bun version', run: bunVersion },
  { label: 'Lockfile', run: lockfile },
  { label: 'Formatting', run: formatting },
  { label: 'Types', run: (beVerbose) => script('check', beVerbose) },
  { label: 'Lint', run: (beVerbose) => script('lint', beVerbose) },
  { label: 'Tests', run: tests }
];
