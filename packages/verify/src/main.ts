// `bun run verify`: the checks of the code and the lockfile, one at a time, as a checklist. A
// passing check is one line; a failing one adds its output at the end. `-v` (`--verbose`) streams
// each tool's own output instead, and CI is always verbose. Exit code: 0 when every check passed,
// 1 when one failed, 130 when stopped with Ctrl+C, 143 when stopped with SIGTERM. The pre-push
// hook runs it before each push, and CI on a pull request, with the checks that need the registry
// or the pull request's commits. The checks themselves are `CHECKS`

import { appendFileSync } from 'node:fs';

import { wantsColour } from '@bfloo/terminal';

import { CHECKS, count, type Outcome, stopRunning } from './checklist.ts';

// Whether this runs in CI, where `CI` is set to anything but nothing, `0` or `false`
const ci = !['', '0', 'false', undefined].includes(process.env.CI);

// Whether each tool's own output streams as it runs: always in CI, where the log is all there is
const verbose = ci || process.argv.includes('-v') || process.argv.includes('--verbose');

// Colour only on a terminal that wants it, so a log file or the CI summary stays plain
const coloured = wantsColour({ isTTY: process.stdout.isTTY === true, env: process.env });

// Text in an ANSI colour or weight, by its code, when the terminal is in colour
const paint = (code: string, text: string) => (coloured ? `\x1b[${code}m${text}\x1b[0m` : text);

// A duration as the checklist shows it: tenths of a second, and anything under one as `<0.1s`
const seconds = (ms: number) => (ms < 100 ? '<0.1s' : `${(ms / 1000).toFixed(1)}s`);

// Set by Ctrl+C or SIGTERM: verify stops once the running tool has stopped
let stopped: 'SIGINT' | 'SIGTERM' | undefined;

// 1. The signals. The running tool is sent the signal too, so it stops even when the signal reached
// verify alone. On a terminal, Ctrl+C reaches the tool from the terminal as well; the tools here
// stop on the first. A second Ctrl+C stops verify at once, for a tool that doesn't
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

// When the run started, for its total time
const started = performance.now();

// The checklist's lines, kept for the end of a verbose run and for GitHub's summary
const lines: string[] = [];

// Each failed check's label and what it printed, for the report under the checklist
const failures: { label: string; output: string }[] = [];

// The longest label, which every label is padded to so the details start in line
const width = Math.max(...CHECKS.map((check) => check.label.length));

// The checklist line, printed at once unless verbose output is still streaming
function record(line: string) {
  lines.push(line);
  if (!verbose) {
    console.log(line);
  }
}

// 2. Each check in turn, a line for each
for (const [index, check] of CHECKS.entries()) {
  // A different Bun can fail every other check for reasons that aren't theirs
  if (index > 0 && failures[0]?.label === 'Bun version') {
    record(`  ${paint('33', '-')} ${check.label.padEnd(width)}  not run: the wrong Bun`);
    continue;
  }

  // The check, timed. One that throws (a bun.lock with merge-conflict markers, a package.json gone)
  // fails with what it threw, and the rest still run; a signal stops the run once it has stopped
  const checkStarted = performance.now();
  const outcome = await check.run(verbose).catch((error: unknown): Outcome => ({
    passed: false,
    detail: 'could not run',
    output: String(error)
  }));
  if (stopped) {
    break;
  }

  // Its line: passed or failed, its detail, and how long it took
  const time = seconds(performance.now() - checkStarted);
  const mark = outcome.passed ? paint('32', '✓') : paint('31', '✗');
  record(`  ${mark} ${check.label.padEnd(width)}  ${(outcome.detail ?? '').padEnd(28)} ${time}`);

  // A failure kept for the report, its output pointed at when it streamed already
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

// How long the whole run took
const total = seconds(performance.now() - started);

// 3. The report. Verbose runs printed each tool's output as it came, so the checklist comes at
// the end; otherwise each failure's output follows the checklist, under its label
if (verbose) {
  console.log(`\n${lines.join('\n')}`);
} else {
  for (const { label, output } of failures) {
    console.log(`\n  ${paint('1', `── ${label} ${'─'.repeat(Math.max(0, 60 - label.length))}`)}`);
    console.log(output.replace(/^/gm, '  '));
  }
}

// The run's last line: stopped, all passed, or how many failed
const verdict = stopped
  ? `Stopped after ${total}`
  : failures.length === 0
    ? `All checks passed in ${total}`
    : `${count(failures.length, 'check')} failed in ${total}`;

// 4. The verdict, and where to see everything after a failure
console.log(`\n  ${verdict}`);
if (failures.length > 0 && !verbose && !stopped) {
  console.log('  Everything: bun run verify -v');
}

// The file GitHub Actions shows on the run's summary page, when there is one
const summaryFile = process.env.GITHUB_STEP_SUMMARY;

// 5. In GitHub Actions, the checklist and why each check failed also go on the run's summary page,
// without colour; a tool's own output stays in the log, where it streamed
if (summaryFile) {
  // eslint-disable-next-line no-control-regex -- colour codes start with the ESC control character
  const plain = (text: string) => text.replace(/\x1b\[[0-9;]*m/g, '');
  const report = failures.map(({ label, output }) => `── ${label}\n${plain(output)}`).join('\n\n');
  appendFileSync(
    summaryFile,
    `\`\`\`\n${plain(lines.join('\n'))}\n\n  ${verdict}\n${report ? `\n${report}\n` : ''}\`\`\`\n`
  );
}

// 6. The exit code, set as process.exitCode, not by process.exit: on a pipe, exiting at once can
// cut off queued output
process.exitCode =
  stopped === 'SIGINT' ? 130 : stopped === 'SIGTERM' ? 143 : failures.length > 0 ? 1 : 0;
