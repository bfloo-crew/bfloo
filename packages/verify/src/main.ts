// `bun run verify`: the checks of the code and the lockfile, one at a time, as a checklist. A
// passing check is one line; a failing one adds its output at the end. `-v` (`--verbose`) streams
// each tool's own output instead, and CI is always verbose. Exit code: 0 when every check passed,
// 1 when one failed, 130 when stopped with Ctrl+C, 143 when stopped with SIGTERM. The pre-push
// hook runs it before each push, and CI on a pull request, with the checks that need the registry
// or the pull request's commits

// Packages
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';

// Project
import { lockedPackages, lockfileProblems, readManifests, strayLockfiles } from './lockfile.ts';
import { withNotes, withTestNotes } from './test-notes.ts';

const ROOT = join(import.meta.dirname, '..', '..', '..');

type Outcome = {
  passed: boolean;
  // A few words for the checklist line
  detail?: string;
  // What failed, shown under the checklist
  output?: string;
  // Whether the output already went to the terminal as the tool wrote it
  streamed?: boolean;
};

type Check = { label: string; run: (verbose: boolean) => Promise<Outcome> };

const ci = !['', '0', 'false', undefined].includes(process.env.CI);
const verbose = ci || process.argv.includes('-v') || process.argv.includes('--verbose');

// Colour only on a terminal that wants it, so a log file or the CI summary stays plain
const coloured = process.stdout.isTTY === true && !process.env.NO_COLOR;
const paint = (code: string, text: string) => (coloured ? `\x1b[${code}m${text}\x1b[0m` : text);

const seconds = (ms: number) => (ms < 100 ? '<0.1s' : `${(ms / 1000).toFixed(1)}s`);

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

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

let running: ReturnType<typeof Bun.spawn> | undefined;

// Runs a root package.json script, so verify runs exactly what `bun run <script>` does, with
// `env` added to verify's own environment
async function script(
  name: string,
  beVerbose: boolean,
  env: Record<string, string> = {}
): Promise<Outcome> {
  const child = Bun.spawn([process.execPath, 'run', name], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdin: 'ignore',
    stdout: beVerbose ? 'inherit' : 'pipe',
    stderr: beVerbose ? 'inherit' : 'pipe'
  });
  running = child;

  // Both pipes are read as the tool writes: one left unread fills up and stalls the tool
  const [stdout, stderr] = await Promise.all(
    [child.stdout, child.stderr].map((stream) =>
      stream instanceof ReadableStream ? new Response(stream).text() : Promise.resolve('')
    )
  );
  const code = await child.exited;
  running = undefined;

  return { passed: code === 0, output: sanitize(`${stdout}\n${stderr}`), streamed: beVerbose };
}

async function bunVersion(): Promise<Outcome> {
  const manifest: unknown = await Bun.file(join(ROOT, 'package.json')).json();
  const field =
    typeof manifest === 'object' && manifest !== null && 'packageManager' in manifest
      ? manifest.packageManager
      : undefined;
  // The version alone: Corepack's form adds `+sha512.<hash>` after it
  const pinned = typeof field === 'string' ? /^bun@([^+]+)/.exec(field)?.[1] : undefined;

  if (pinned === undefined) {
    return { passed: false, output: 'package.json names no `"packageManager": "bun@<version>"`.' };
  }
  if (Bun.version !== pinned) {
    return {
      passed: false,
      detail: `${Bun.version}, not ${pinned}`,
      output: `This is Bun ${Bun.version}, and package.json pins ${pinned}: CI builds with exactly that.\nInstall it (CONTRIBUTING.md, What you need) and run verify again.`
    };
  }
  return { passed: true, detail: pinned };
}

async function lockfile(): Promise<Outcome> {
  // The repository's files, committed or not, but never what .gitignore leaves out: a lockfile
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
  const files = listed.stdout.toString().split('\0').filter(Boolean);
  const problems = strayLockfiles(files).map(
    (path) => `${path}: another package manager's lockfile`
  );

  const lock: unknown = Bun.JSONC.parse(await Bun.file(join(ROOT, 'bun.lock')).text());
  problems.push(...lockfileProblems(lock, await readManifests(ROOT)));

  return problems.length === 0
    ? { passed: true, detail: `${lockedPackages(lock).length} packages, all from npm` }
    : { passed: false, detail: count(problems.length, 'problem'), output: problems.join('\n') };
}

// Prettier names each file it would change on a `[warn] <file>` line, and a file it can't read on
// an `[error] <file>: …` line, which `bun run format` can't fix either
async function formatting(beVerbose: boolean): Promise<Outcome> {
  const outcome = await script('format:check', beVerbose);
  if (outcome.passed || beVerbose) {
    return outcome;
  }
  const lines = (outcome.output ?? '').split('\n');
  const files = lines
    .filter((line) => line.startsWith('[warn] ') && !line.includes('Code style issues'))
    .map((line) => line.slice('[warn] '.length));
  const errors = lines.filter((line) => line.startsWith('[error] '));
  if (files.length === 0) {
    return outcome;
  }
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

const CHECKS: Check[] = [
  { label: 'Bun version', run: bunVersion },
  { label: 'Lockfile', run: lockfile },
  { label: 'Formatting', run: formatting },
  { label: 'Types', run: (beVerbose) => script('check', beVerbose) },
  { label: 'Lint', run: (beVerbose) => script('lint', beVerbose) },
  { label: 'Tests', run: tests }
];

// Set by Ctrl+C or SIGTERM: verify stops once the running tool has stopped
let stopped: 'SIGINT' | 'SIGTERM' | undefined;

// The running tool is sent the signal too, so it stops even when the signal reached verify alone.
// On a terminal, Ctrl+C reaches the tool from the terminal as well; the tools here stop on the
// first. A second Ctrl+C stops verify at once, for a tool that doesn't
process.on('SIGINT', () => {
  if (stopped) {
    process.exit(130);
  }
  stopped = 'SIGINT';
  running?.kill('SIGINT');
});
process.on('SIGTERM', () => {
  stopped = 'SIGTERM';
  running?.kill('SIGTERM');
});

const started = performance.now();
const lines: string[] = [];
const failures: { label: string; output: string }[] = [];
const width = Math.max(...CHECKS.map((check) => check.label.length));

// The checklist line, printed at once unless verbose output is still streaming
function record(line: string) {
  lines.push(line);
  if (!verbose) {
    console.log(line);
  }
}

for (const [index, check] of CHECKS.entries()) {
  // A different Bun can fail every other check for reasons that aren't theirs
  if (index > 0 && failures[0]?.label === 'Bun version') {
    record(`  ${paint('33', '-')} ${check.label.padEnd(width)}  not run: the wrong Bun`);
    continue;
  }

  const checkStarted = performance.now();
  // A check that throws (a bun.lock with merge-conflict markers, a package.json gone) fails with
  // what it threw, and the rest still run
  const outcome = await check.run(verbose).catch((error: unknown): Outcome => ({
    passed: false,
    detail: 'could not run',
    output: String(error)
  }));
  if (stopped) {
    break;
  }
  const time = seconds(performance.now() - checkStarted);
  const mark = outcome.passed ? paint('32', '✓') : paint('31', '✗');
  record(`  ${mark} ${check.label.padEnd(width)}  ${(outcome.detail ?? '').padEnd(28)} ${time}`);

  if (!outcome.passed) {
    const output = outcome.streamed
      ? '(its output is in the log, above the checklist)'
      : (outcome.output ?? '');
    failures.push({ label: check.label, output });
    // Verbose output streamed already, but a check of verify's own prints nothing as it runs
    if (verbose && !outcome.streamed) {
      console.log(`✗ ${check.label}:\n${(outcome.output ?? '').replace(/^/gm, '  ')}`);
    }
  }
}

const total = seconds(performance.now() - started);

// Verbose runs printed each tool's output as it came, so the checklist comes at the end
if (verbose) {
  console.log(`\n${lines.join('\n')}`);
} else {
  for (const { label, output } of failures) {
    console.log(`\n  ${paint('1', `── ${label} ${'─'.repeat(Math.max(0, 60 - label.length))}`)}`);
    console.log(output.replace(/^/gm, '  '));
  }
}

const verdict = stopped
  ? `Stopped after ${total}`
  : failures.length === 0
    ? `All checks passed in ${total}`
    : `${count(failures.length, 'check')} failed in ${total}`;
console.log(`\n  ${verdict}`);
if (failures.length > 0 && !verbose && !stopped) {
  console.log('  Everything: bun run verify -v');
}

// In GitHub Actions, the checklist and why each check failed also go on the run's summary page; a
// tool's own output stays in the log, where it streamed
const summaryFile = process.env.GITHUB_STEP_SUMMARY;
if (summaryFile) {
  // eslint-disable-next-line no-control-regex -- colour codes start with the ESC control character
  const plain = (text: string) => text.replace(/\x1b\[[0-9;]*m/g, '');
  const report = failures.map(({ label, output }) => `── ${label}\n${plain(output)}`).join('\n\n');
  appendFileSync(
    summaryFile,
    `\`\`\`\n${plain(lines.join('\n'))}\n\n  ${verdict}\n${report ? `\n${report}\n` : ''}\`\`\`\n`
  );
}

// process.exitCode, not process.exit: on a pipe, exiting at once can cut off queued output
process.exitCode =
  stopped === 'SIGINT' ? 130 : stopped === 'SIGTERM' ? 143 : failures.length > 0 ? 1 : 0;
