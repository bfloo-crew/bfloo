// The words verify prints: a check's line, the live text of a check, the verdict in both its forms,
// and what `--quiet` prints for a failure

import { describe, expect, test } from 'bun:test';

import {
  checkLine,
  checkText,
  commandFence,
  exitCode,
  failureHeading,
  failureLogGroups,
  failureLogLine,
  failureLogReport,
  fenced,
  indentedLines,
  notRunReason,
  quietFailure,
  quietVerdict,
  type RunEnd,
  verboseVerdict,
  verdict,
  withFailureLogs
} from './report.ts';
import { capLines } from './trim.ts';

describe('checkLine', () => {
  test('lays out the mark, the label padded, the detail padded and the time', () => {
    expect(checkLine('✓', 'Lockfile', 11, '159 packages, all from npm', '0.3s')).toBe(
      '  ✓ Lockfile     159 packages, all from npm   0.3s'
    );
  });

  test('leaves the detail column empty for a check with none', () => {
    expect(checkLine('✗', 'Types', 5, undefined, '1m 03s')).toBe(
      `  ✗ Types  ${' '.repeat(28)} 1m 03s`
    );
  });
});

describe('failureHeading', () => {
  test('puts the label on a rule, the whole heading as wide as the rule', () => {
    const heading = failureHeading('Tests');

    expect(heading.startsWith('── Tests ─')).toBe(true);
    expect(heading.length).toBe('── '.length + 'Tests '.length + 60 - 'Tests'.length);
  });

  test('leaves no rule after a label as long as the rule or longer', () => {
    expect(failureHeading('x'.repeat(70))).toBe(`── ${'x'.repeat(70)} `);
  });
});

describe('checkText', () => {
  test('puts the label padded to the longest before the detail', () => {
    expect(checkText('Lint', 11, '3 problems')).toBe('Lint         3 problems');
  });

  test('has no trailing spaces when there is no detail yet', () => {
    expect(checkText('Lint', 11, undefined)).toBe('Lint');
  });
});

// A run's end with every check run and passed, in 2m 37s
const end: RunEnd = { all: 6, ran: 6, failed: [], took: '2m 37s' };

describe('verdict', () => {
  test('says all the checks passed when every one ran', () => {
    expect(verdict(end)).toBe('All 6 checks passed in 2m 37s');
  });

  test('says how many of all passed when only some were asked for', () => {
    expect(verdict({ ...end, ran: 3, took: '2.1s' })).toBe('3 of 6 checks passed in 2.1s');
  });

  test('says how many failed, and which', () => {
    expect(verdict({ ...end, failed: ['Tests'] })).toBe('1 of 6 checks failed in 2m 37s: Tests');
  });

  test('names each failed check, of those that ran', () => {
    expect(verdict({ ...end, ran: 3, failed: ['Types', 'Lint'] })).toBe(
      '2 of 3 checks failed in 2m 37s: Types, Lint'
    );
  });
});

describe('quietVerdict', () => {
  test('says verify passed with the count of checks', () => {
    expect(quietVerdict(end)).toBe('verify passed: 6 checks in 2m 37s');
  });

  test('counts the checks that ran out of all when only some were asked for', () => {
    expect(quietVerdict({ ...end, ran: 3 })).toBe('verify passed: 3 of 6 checks in 2m 37s');
  });

  test('says how many failed of those that ran', () => {
    expect(quietVerdict({ ...end, failed: ['Tests'] })).toBe(
      'verify failed: 1 of 6 checks in 2m 37s'
    );
  });
});

describe('quietVerdict, when only some checks were asked for and one failed', () => {
  test('counts the failures of those that ran, not of all', () => {
    expect(quietVerdict({ ...end, ran: 3, failed: ['Types'] })).toBe(
      'verify failed: 1 of 3 checks in 2m 37s'
    );
  });
});

describe('verboseVerdict', () => {
  test('keeps the words a bare run always had when every check passed', () => {
    expect(verboseVerdict({ ...end, took: '3.1s' })).toBe('All checks passed in 3.1s');
  });

  test('says how many of all the checks it was when only some passed', () => {
    expect(verboseVerdict({ ...end, ran: 3, took: '3.1s' })).toBe(
      'All 3 of 6 checks passed in 3.1s'
    );
  });

  test('keeps the words a bare run always had when checks failed', () => {
    expect(verboseVerdict({ ...end, failed: ['Types', 'Lint'], took: '3.1s' })).toBe(
      '2 checks failed in 3.1s'
    );
  });

  test('says how many of those that ran failed when only some were asked for', () => {
    expect(verboseVerdict({ ...end, ran: 3, failed: ['Types', 'Lint'], took: '3.1s' })).toBe(
      '2 of 3 checks failed in 3.1s'
    );
  });
});

describe('notRunReason', () => {
  test('stops every check after a failed Bun version', () => {
    expect(notRunReason(1, 'Bun version')).toBe('not run: the wrong Bun');
  });

  test('runs a check after any other failure', () => {
    expect(notRunReason(2, 'Lockfile')).toBeUndefined();
  });

  test('runs the first check, and every one when nothing failed', () => {
    expect(notRunReason(0, 'Bun version')).toBeUndefined();
    expect(notRunReason(3, undefined)).toBeUndefined();
  });
});

describe('exitCode', () => {
  test.each([
    { stopped: undefined, passed: true, code: 0 },
    { stopped: undefined, passed: false, code: 1 },
    { stopped: 'SIGINT', passed: true, code: 130 },
    { stopped: 'SIGTERM', passed: false, code: 143 }
  ] as const)('is $code for stopped: $stopped, passed: $passed', (row) => {
    expect(exitCode(row.stopped, row.passed)).toBe(row.code);
  });
});

describe('indentedLines', () => {
  test('indents a line of text by two spaces', () => {
    expect(indentedLines('a\n  b')).toBe('  a\n    b');
  });

  test('leaves an empty line empty', () => {
    expect(indentedLines('a\n\nb\n')).toBe('  a\n\n  b\n');
  });
});

describe('quietFailure', () => {
  test('puts the label and detail on a line, the output indented under it', () => {
    expect(quietFailure('✗', 'Types', '2 problems', 'a.ts: bad\nb.ts: worse')).toBe(
      '✗ Types: 2 problems\n  a.ts: bad\n  b.ts: worse'
    );
  });

  test('says failed for a check with no detail', () => {
    expect(quietFailure('✗', 'Lint', undefined, 'x')).toBe('✗ Lint: failed\n  x');
  });

  test('has no output lines for a check with no output', () => {
    expect(quietFailure('✗', 'Lint', 'failed', '')).toBe('✗ Lint: failed');
  });
});

describe('failureLogLine', () => {
  test("says where the failed tests' full output is", () => {
    expect(failureLogLine('/repo/.test-failures/a.log')).toBe(
      "Failed tests' full output: /repo/.test-failures/a.log"
    );
  });

  test('shows a control character of the path as a space, so that none starts a command', () => {
    expect(failureLogLine('/a.log\r::error::x')).toBe(
      "Failed tests' full output: /a.log ::error::x"
    );
  });
});

describe('withFailureLogs', () => {
  test('puts a line for each log under the output, after a blank line', () => {
    expect(withFailureLogs('(fail) a test', ['/a.log', '/b.log'])).toBe(
      "(fail) a test\n\nFailed tests' full output: /a.log\nFailed tests' full output: /b.log"
    );
  });

  test('is the line alone when the output is empty', () => {
    expect(withFailureLogs('', ['/a.log'])).toBe("Failed tests' full output: /a.log");
  });

  test('leaves the output as it is when there is no log', () => {
    expect(withFailureLogs('(fail) a test', [])).toBe('(fail) a test');
  });

  // The line is the last of a report that was cut: the cut never reaches it
  test('keeps the line when the output was capped', () => {
    const capped = capLines('x\n'.repeat(400).trimEnd(), 'bun run verify tests -v');

    const lines = withFailureLogs(capped, ['/a.log']).split('\n');

    expect(lines.at(-1)).toBe("Failed tests' full output: /a.log");
  });
});

describe('failureLogGroups', () => {
  test('makes a collapsed group of each log that could be read, its content fenced', () => {
    const groups = failureLogGroups(['/a.log', '/b.log'], (path) => `text of ${path}\n`, 'T0K3N');

    expect(groups).toEqual([
      "::group::Failed tests' full output: /a.log\n::stop-commands::T0K3N\ntext of /a.log\n::T0K3N::\n::endgroup::",
      "::group::Failed tests' full output: /b.log\n::stop-commands::T0K3N\ntext of /b.log\n::T0K3N::\n::endgroup::"
    ]);
  });

  test('leaves out a log that could not be read', () => {
    const readable = new Map([['/b.log', 'kept']]);

    const groups = failureLogGroups(['/a.log', '/b.log'], (path) => readable.get(path), 'T0K3N');

    expect(groups).toEqual([
      "::group::Failed tests' full output: /b.log\n::stop-commands::T0K3N\nkept\n::T0K3N::\n::endgroup::"
    ]);
  });

  test('keeps a log that says ::endgroup:: or ::error inside its fence', () => {
    const log = 'a\n::endgroup::\n::error file=x.ts::boom\nz';

    const [group = ''] = failureLogGroups(['/a.log'], () => log, 'T0K3N');

    // The only line GitHub reads as a command between the fence's two is the one that ends it
    const lines = group.split('\n');
    const inside = lines.slice(
      lines.indexOf('::stop-commands::T0K3N') + 1,
      lines.indexOf('::T0K3N::')
    );

    expect(inside).toEqual(log.split('\n'));
    expect(lines.at(-1)).toBe('::endgroup::');
  });

  test('fences a log that holds the token with another token', () => {
    const [group = ''] = failureLogGroups(['/a.log'], () => 'x ::T0K3N:: y', 'T0K3N');

    expect(group).toMatch(
      /^::group::.*\n::stop-commands::[0-9a-f]{32}\nx ::T0K3N:: y\n::[0-9a-f]{32}::\n::endgroup::$/
    );
  });
});

describe('commandFence', () => {
  test('opens with stop-commands and closes with the token alone, both on the token given', () => {
    expect(commandFence('some text', 'T0K3N')).toEqual({
      open: '::stop-commands::T0K3N',
      close: '::T0K3N::'
    });
  });

  test('gives a text that holds the first token another, and each fence a different one', () => {
    const text = 'a line\n::T0K3N::\n::error::x';

    const { open, close } = commandFence(text, 'T0K3N');
    const token = open.replace('::stop-commands::', '');

    expect(token).not.toBe('T0K3N');
    expect(token).toMatch(/^[0-9a-f]{32}$/);
    expect(text).not.toContain(token);
    expect(close).toBe(`::${token}::`);
    expect(commandFence('').open).not.toBe(commandFence('').open);
  });
});

describe('fenced', () => {
  test('puts the text between the fence’s two lines, whole', () => {
    expect(fenced('  ::error::x\nb', 'T0K3N')).toBe(
      '::stop-commands::T0K3N\n  ::error::x\nb\n::T0K3N::'
    );
  });

  test('leaves an empty text as it is', () => {
    expect(fenced('')).toBe('');
  });
});

describe('quietFailure, with a fence', () => {
  test('fences the indented output, not the head', () => {
    const text = quietFailure('✗', 'Tests', 'failed', 'a\nb', (output) => `<${output}>`);

    expect(text).toBe('✗ Tests: failed\n<  a\n  b>');
  });
});

describe('failureLogReport', () => {
  // Reads every log as the same text
  const read = () => 'text';

  // A call in the form given, with the token the run made
  const call = (ci: boolean, quiet: boolean) => ({ ci, quiet, token: 'T0K3N' });

  test('has the path line in the output of every call that makes no group, also when quiet', () => {
    const outputs = [
      failureLogReport('x', ['/a.log'], call(true, true), read).output,
      failureLogReport('x', ['/a.log'], call(false, false), read).output,
      failureLogReport('x', ['/a.log'], call(false, true), read).output
    ];

    expect(outputs).toEqual(Array(3).fill("x\n\nFailed tests' full output: /a.log"));
  });

  test('has the groups only in CI and when not quiet', () => {
    const groupCounts = [
      call(true, false),
      call(true, true),
      call(false, false),
      call(false, true)
    ].map((each) => failureLogReport('x', ['/a.log'], each, read).groups.length);

    expect(groupCounts).toEqual([1, 0, 0, 0]);
  });

  test('gives a log that got a group no path line, and one that could not be read its line', () => {
    const readable = new Map([['/a.log', 'text']]);

    const report = failureLogReport('x', ['/a.log', '/b.log'], call(true, false), (path) =>
      readable.get(path)
    );

    expect(report.output).toBe("x\n\nFailed tests' full output: /b.log");
    expect(report.groups).toHaveLength(1);
  });

  test('is the report as it came when every log got a group', () => {
    expect(failureLogReport('x', ['/a.log'], call(true, false), read).output).toBe('x');
  });
});
