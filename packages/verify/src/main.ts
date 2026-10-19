// `bun run verify`: the checks of the code and the lockfile, one at a time, as a checklist. A
// passing check is one line; a failing one adds its output at the end. `-v` (`--verbose`) streams
// each tool's own output instead, and CI is always verbose. Exit code: 0 when every check passed,
// 1 when one failed, 130 when stopped with Ctrl+C, 143 when stopped with SIGTERM. The pre-push
// hook runs it before each push, and CI on a pull request, with the checks that need the registry
// or the pull request's commits

import { appendFileSync } from 'node:fs';

import { CHECKS, count, type Outcome, stopRunning } from './checklist.ts';

const ci = !['', '0', 'false', undefined].includes(process.env.CI);
const verbose = ci || process.argv.includes('-v') || process.argv.includes('--verbose');

// Colour only on a terminal that wants it, so a log file or the CI summary stays plain
const coloured = process.stdout.isTTY === true && !process.env.NO_COLOR;
const paint = (code: string, text: string) => (coloured ? `\x1b[${code}m${text}\x1b[0m` : text);

const seconds = (ms: number) => (ms < 100 ? '<0.1s' : `${(ms / 1000).toFixed(1)}s`);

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
  stopRunning('SIGINT');
});
process.on('SIGTERM', () => {
  stopped = 'SIGTERM';
  stopRunning('SIGTERM');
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
