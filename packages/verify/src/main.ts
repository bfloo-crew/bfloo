// `bun run verify`: the checks of the code and the lockfile, one at a time, as a checklist. On a
// terminal each check shows a spinner and its time ticking while it runs, and the Tests line the
// run's percent, its spec files done and the tests passed; where nothing can move (a pipe, a dumb
// terminal) it is one line per check as it ends. A failing check's output follows the verdict,
// trimmed to at most 150 lines; a failed Tests check shows each failed test from the harness's
// results (`failure-report.ts`), cut between failures, never inside one, the failures left out
// named one line each. Check names choose what runs (`bun run verify types lint`; the Bun version
// always first), `-q` (`--quiet`) prints only the verdict and a failure's report, for an agent,
// `-v` (`--verbose`) streams each tool's own output instead, and `-h` shows the usage. CI (the
// `CI` variable set) is quiet the way a pipe is, and `-v` still streams there: one line per check
// as it ends, and, while the Tests check runs, a line each time the run has done another tenth of
// its spec files (`40% of spec files`, as the checklist's own lines, at most nine, 100% left to the
// check's own line), against a total the test script counts first, in a run of its own on every
// run, which is then held to what each package announces as its real run starts (a count that
// could not be made, or that the run disagrees with, fails the Tests check); a failure is
// not cut to 150 lines, every failing test is shown whole; in every form a failure shows the lane
// it ran in (the step summary is cut, as the page has a size limit). Exit code: 0 when every check
// passed, 1 when one failed, 2 for a wrong call, 130 when stopped with Ctrl+C, 143 when stopped
// with SIGTERM. The pre-push hook runs it bare, before a push that sends code (not one of tags
// alone whose commits main holds, nor one of commits this very command passed:
// .husky/checks/push-skips-verify.sh), and CI on a pull request, in jobs at the same time: one runs
// its checks but the tests, with the checks that need the registry or the pull request's commits,
// and each part of the tests runs its Tests check (.github/workflows/ci.yml). A whole pass records
// its tree for that hook (`verified-trees.ts`, and why: CONTRIBUTING.md, "What the git hooks do"); a failure to write it
// is one dim line and changes neither the verdict nor the exit code. The checks themselves are
// `CHECKS`; what it says is `report.ts`, how it is asked is `options.ts`, and what a failure shows
// is `trim.ts` and `failure-report.ts`. A failed Tests check is followed by the log
// the test script wrote of the run, which holds everything trimmed away: in CI, after the failures
// and before `Everything:` (after the summary of a verbose run), the log's content in a collapsed
// group, fenced so nothing in it is a command to GitHub; in every other form, and for a log that
// cannot be read, a line with its path (`Failed tests' full output: <path>`), `-q` too. In CI,
// every text verify did not write itself is fenced the same way (`commandFence`): each failure's
// report, `-q` too, and with `-v` each check's streamed output, the fence's lines printed before
// the check starts and after it ends

import { randomBytes } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';

import {
  coloursOf,
  durationText,
  type Look,
  MARKS,
  paint,
  progressOn,
  wantsMotion
} from '@bfloo/terminal';

import { CHECKS, type Outcome, ROOT, stopRunning } from './checklist.ts';
import { type Call, parseCall, usage } from './options.ts';
import {
  checkLine,
  checkText,
  commandFence,
  exitCode,
  failureHeading,
  failureLogReport,
  fenced,
  indentedLines,
  notRunReason,
  quietFailure,
  quietVerdict,
  verboseVerdict,
  verdict,
  withFailureLogs
} from './report.ts';
import { capLines, trimFailure } from './trim.ts';
import { cleanTree, recordPass } from './verified-trees.ts';

// Text without its colour codes, as the summary page shows it
// eslint-disable-next-line no-control-regex -- colour codes start with the ESC control character
const plain = (text: string) => text.replace(/\x1b\[[0-9;]*m/g, '');

// Whether this runs in CI, where `CI` is set to anything but nothing, `0` or `false`
const ci = !['', '0', 'false', undefined].includes(process.env.CI);

// The word tried first to fence each text, made for this run alone so that nothing written before
// it can hold it (a text that does is fenced with another, see `commandFence`)
const token = randomBytes(16).toString('hex');

// A text verify did not write itself (a tool's output, a test's message), made safe to print: in
// CI, between the lines of a fence of `commandFence`, so the runner reads no line of it as a
// command, with the run's `token` unless the text holds it; elsewhere, as it is
const fence = (text: string) => (ci ? fenced(text, token) : text);

// What the stream everything is written to can show: colour, and whether a spinner can move on it
const facts = { isTTY: process.stdout.isTTY === true, env: process.env };

// How many colours it shows, none for a pipe or a file
const colours = coloursOf(facts);

// Text in a look, in the stream's colours; none where it shows none
const looked = (text: string, look: Look) => paint(text, look, colours);

// A mark in its own colour, such as the `✓` that ends a check that passed
const marked = (key: keyof typeof MARKS) => looked(MARKS[key].mark, MARKS[key].colour);

// A duration as verbose runs show it, as they always have: tenths of a second, and anything under
// one as `<0.1s`
const seconds = (ms: number) => (ms < 100 ? '<0.1s' : `${(ms / 1000).toFixed(1)}s`);

// Reads a failed run's log, or says nothing when it can't be read: the log is a help, and a missing
// one never changes how the run ended
function readLog(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
}

// Runs the checks a call asks for, and says how it ended
async function run(call: Call): Promise<number> {
  // 1. Which checks run, the Bun version always among them and first: it guards the others
  const verbose = call.verbose && !call.quiet;
  // In CI the log can't redraw a line, so a long check says how far it has come in new lines
  const sharing = ci && !verbose && !call.quiet;
  const selected = CHECKS.filter(
    (check) => check.name === 'bun' || call.names.length === 0 || call.names.includes(check.name)
  );
  const pointer = ['bun run verify', ...call.names, '-v'].join(' ');

  // 2. Where each check shows: a spinner on a terminal that can move, a line when it ends
  // elsewhere, nothing before the verdict for `--quiet`, and each tool's own output for `-v`
  const progress =
    !verbose && !call.quiet && wantsMotion(facts)
      ? progressOn(process.stdout, process.env, { transient: true, checklist: true })
      : undefined;

  // 3. The signals. The running tool is sent the signal too, so it stops even when the signal
  // reached verify alone. On a terminal, Ctrl+C reaches the tool from the terminal as well; the
  // tools here stop on the first. A second Ctrl+C stops verify at once, for a tool that doesn't,
  // the cursor given back first
  let stopped: 'SIGINT' | 'SIGTERM' | undefined;
  // The line that closes the fence a verbose check streams in, while there is one, so that a
  // verify stopped at once leaves no fence open
  let closing: string | undefined;
  process.on('SIGINT', () => {
    if (stopped) {
      progress?.stop();
      if (closing !== undefined) console.log(`\n${closing}`);
      process.exit(130);
    }
    stopped = 'SIGINT';
    stopRunning('SIGINT');
  });
  process.on('SIGTERM', () => {
    stopped = 'SIGTERM';
    stopRunning('SIGTERM');
  });

  // 4. What the run keeps: when it started, the checklist's lines for the end of a verbose run and
  // for GitHub's summary, each failed check's report, the failed runs' logs as the groups to print
  // after the failures, and the width every label is padded to
  const started = performance.now();
  const lines: string[] = [];
  const logGroups: string[] = [];
  const failures: {
    label: string;
    detail: string | undefined;
    output: string;
    summary: string;
  }[] = [];
  const width = Math.max(...selected.map((check) => check.label.length));
  // The working tree as the run starts, which a pass is recorded against (`recordPass`)
  const before = cleanTree(ROOT);

  // 5. A checklist line, printed at once unless verbose output is still streaming, or it is
  // `--quiet`, or the spinner shows it
  const record = (line: string) => {
    lines.push(line);
    if (!verbose && !call.quiet && progress === undefined) {
      console.log(line);
    }
  };

  // 6. The run starts with a blank line, where there is a checklist to set apart
  if (!verbose && !call.quiet) {
    console.log();
  }

  // 7. Each check in turn
  let completed = false;
  try {
    for (const [index, check] of selected.entries()) {
      // 7a. A different Bun can fail every other check for reasons that aren't theirs
      const why = notRunReason(index, failures[0]?.label);
      if (why !== undefined) {
        progress?.task('', '  ').skip(checkText(check.label, width, why));
        record(`  ${marked('skip')} ${check.label.padEnd(width)}  ${why}`);
        continue;
      }

      // 7b. The check, timed, on a line of its own while it runs. One that throws (a bun.lock with
      // merge-conflict markers, a package.json gone) fails with what it threw, and the rest still
      // run; a signal stops the run once it has stopped
      const checkStarted = performance.now();
      const task = progress?.task(checkText(check.label, width, undefined), '  ');
      // In CI, a verbose check's tools write straight to the job's log, text verify did not
      // write: it streams between the lines of a fence, the first printed before the check starts
      // and the last after it ends, however it ends, on a line of its own, as a tool's last line
      // may end with no newline. Its token is a fresh random word, as the output is not there to
      // be read yet
      const streaming = verbose && ci ? commandFence('') : undefined;
      if (streaming) console.log(streaming.open);
      closing = streaming?.close;
      const outcome = await check
        .run(
          verbose,
          // Told how far the check has come only where a line shows it: no task, no polling
          task === undefined
            ? undefined
            : (detail) => task.update(checkText(check.label, width, detail)),
          // In CI, a line each time the run has done another tenth of its spec files, in the
          // checklist's own look, its time the check's own so far
          sharing
            ? (percent) =>
                console.log(
                  checkLine(
                    marked('skip'),
                    check.label,
                    width,
                    `${percent}% of spec files`,
                    durationText(performance.now() - checkStarted)
                  )
                )
            : undefined
        )
        .catch((error: unknown): Outcome => ({
          passed: false,
          detail: 'could not run',
          output: String(error)
        }))
        .finally(() => {
          if (streaming) console.log(`\n${streaming.close}`);
          closing = undefined;
        });
      if (stopped) {
        break;
      }

      // 7c. Its line: passed or failed, its detail, and how long it took
      const text = checkText(check.label, width, outcome.detail);
      if (outcome.passed) {
        task?.succeed(text);
      } else {
        task?.fail(text);
      }
      const mark = marked(outcome.passed ? 'succeed' : 'fail');
      const ms = performance.now() - checkStarted;
      record(
        checkLine(
          mark,
          check.label,
          width,
          outcome.detail,
          verbose ? seconds(ms) : durationText(ms)
        )
      );

      // 7d. A failure kept for the report, its output pointed at when it streamed already, and
      // otherwise trimmed to what failed
      if (!outcome.passed) {
        const whole = outcome.streamed
          ? '(its output is in the log, above the checklist)'
          : outcome.shaped
            ? (outcome.output ?? '')
            : trimFailure(outcome.output ?? '', pointer, ci);
        // A report of failures that is cut between them (the tests') is what a screen and the
        // summary page show; in CI, where the job's log is all that is kept, the whole of it
        const shown = ci ? whole : (outcome.cut ?? whole);
        // What verify itself adds under a tool's failure (the count of spec files that failed
        // too), whole and after the trimming, so it is never cut away
        const added = (text: string) =>
          outcome.after === undefined ? text : `${text}\n\n${outcome.after}`;
        // The logs of the failed tests: a line naming each, last, which the trimming never cuts, and
        // in CI, where the job's log is all that is kept, the content of those that can be read in
        // collapsed groups, unless `--quiet`, which the report prints after every failure
        const { output, groups } = failureLogReport(
          added(shown),
          outcome.failureLogs ?? [],
          { ci, quiet: call.quiet, token },
          readLog
        );
        logGroups.push(...groups);
        // The same for GitHub's summary page, the failure's own text cut to 150 lines before what
        // verify adds and the lines naming the logs, so those are always there
        const page =
          outcome.cut === undefined ? capLines(plain(whole), pointer) : plain(outcome.cut);
        const summary = plain(withFailureLogs(added(page), outcome.failureLogs ?? []));
        failures.push({ label: check.label, detail: outcome.detail, output, summary });
        // Verbose output streamed already, but a check of verify's own prints nothing as it runs,
        // and what verify adds under a streamed failure is not in the log above
        if (verbose && (!outcome.streamed || outcome.after !== undefined)) {
          const text = outcome.streamed ? (outcome.after ?? '') : added(outcome.output ?? '');
          console.log(`✗ ${check.label}:\n${fence(indentedLines(text))}`);
        }
      }
    }
    completed = true;
  } finally {
    // 8. A run that was stopped, or ended in an error, leaves the spinner's lines as they are, the
    // check still running marked stopped, and gives the cursor back
    if (stopped || !completed) {
      progress?.stop();
    }
  }

  // 9. A run that ended on its own: the last snake's pass finished, the cursor given back
  await progress?.finish();

  // 10. The verdict's words: stopped, or how the run ended
  const took = durationText(performance.now() - started);
  const end = {
    all: CHECKS.length,
    ran: selected.length,
    failed: failures.map(({ label }) => label),
    took
  };
  const passed = failures.length === 0;
  const sentence = stopped
    ? `Stopped after ${took}`
    : call.quiet
      ? quietVerdict(end)
      : verdict(end);
  const verdictLine = stopped
    ? sentence
    : `${marked(passed ? 'succeed' : 'fail')} ${looked(sentence, passed ? 'green' : 'red')}`;

  // 11. The report. `--quiet`: each failed check, a blank line between two, then the verdict.
  // Verbose runs printed each tool's output as it came, so the checklist comes at the end, with the
  // verdict as it always was. Otherwise the checklist is above, and the verdict comes before each
  // failure's output. The logs' groups, where there are any, come after the failures (after the
  // summary of a verbose run) and before the line that says where everything is
  let summary = sentence;
  if (call.quiet) {
    const reports = failures
      .map(({ label, detail, output }) =>
        quietFailure(marked('fail'), label, detail, output, fence)
      )
      .join('\n\n');
    console.log(reports === '' ? verdictLine : `${reports}\n${verdictLine}`);
  } else if (verbose) {
    const total = seconds(performance.now() - started);
    summary = stopped ? `Stopped after ${total}` : verboseVerdict({ ...end, took: total });
    console.log(`\n${lines.join('\n')}`);
    console.log(`\n  ${summary}`);
    for (const group of logGroups) {
      console.log(`\n${group}\n`);
    }
    if (!passed && !stopped) {
      console.log('  Everything: bun run verify -v');
    }
  } else {
    console.log(`\n${verdictLine}`);
    for (const { label, output } of failures) {
      const rule = looked(failureHeading(label), 'bold');
      console.log(`\n  ${rule}`);
      console.log(fence(indentedLines(output)));
    }
    for (const group of logGroups) {
      console.log(`\n${group}`);
    }
    if (!passed && !stopped) {
      console.log(`\nEverything: ${pointer}`);
    }
  }

  // 12. In GitHub Actions, the checklist and why each check failed also go on the run's summary
  // page, without colour; a tool's own output stays in the log, where it streamed. Each failure's
  // own text is cut to 150 lines (step 7d), as the page has a size limit (about 1 MiB) and only
  // the log is whole; the lines naming the logs follow it
  const summaryFile = process.env.GITHUB_STEP_SUMMARY;
  if (summaryFile) {
    const report = failures.map(({ label, summary }) => `── ${label}\n${summary}`).join('\n\n');
    // The page's code block is fenced with more backticks than any line inside it holds in a row,
    // so a test's message holding a fence of its own can't close the block early
    const body = `${plain(lines.join('\n'))}\n\n  ${summary}\n${report ? `\n${report}\n` : ''}`;
    const longest = Math.max(0, ...(body.match(/`+/g) ?? []).map((ticks) => ticks.length));
    const ticks = '`'.repeat(Math.max(3, longest + 1));
    appendFileSync(summaryFile, `${ticks}\n${body}${ticks}\n`);
  }

  // 13. A whole pass of a clean tree is recorded for the pre-push hook, after the report so that
  // nothing it says comes between the verdict and what follows it; a failure to record is one dim
  // line, and the verdict stands
  const recorded = recordPass(ROOT, { passed: passed && !stopped, names: call.names, ci, before });
  if ('problem' in recorded) {
    console.log(
      looked(`– The commit's tree was not recorded as verified: ${recorded.problem}`, 'dim')
    );
  }

  // 14. The exit code
  return exitCode(stopped, passed);
}

// The call: a wrong one says what is wrong, above the usage, on standard error, with exit code 2;
// `--help` prints the usage; anything else runs. The exit code is set as process.exitCode, not by
// process.exit: on a pipe, exiting at once can cut off queued output
const call = parseCall(process.argv.slice(2));
if ('problem' in call) {
  console.error(`${call.problem}\n\n${usage()}`);
  process.exitCode = 2;
} else if (call.kind === 'help') {
  console.log(usage());
} else {
  process.exitCode = await run(call);
}
