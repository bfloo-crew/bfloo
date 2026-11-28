// How a tool's output reaches a check's outcome: made safe before it is kept, and, for the Tests
// check, the count and the notes put on its line

import { describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempFolder } from '@bfloo/test-harness';

import { finishTests, runTool, type TestFailureSources } from './checklist.ts';

describe('runTool', () => {
  test('keeps what the tool printed with its control codes removed', async () => {
    const script = String.raw`console.log('\x1b[31mred\x1b[0m \x1b]0;title\x07done')`;

    const outcome = await runTool([process.execPath, '-e', script], process.cwd(), false);

    expect(outcome).toEqual({ passed: true, output: 'red done', streamed: false, exitCode: 0 });
  });

  test('keeps the last version of a line the tool rewrote', async () => {
    const script = String.raw`console.log('10%\r50%\r100%')`;

    const outcome = await runTool([process.execPath, '-e', script], process.cwd(), false);

    expect(outcome.output).toBe('100%');
  });

  test('keeps the lines of both streams in the order they came, not stdout then stderr', async () => {
    // Each write a moment after the one before, so the order they reach verify is the one written
    const script = String.raw`
      process.stdout.write('1 out\n'); Bun.sleepSync(150);
      process.stderr.write('2 err\n'); Bun.sleepSync(150);
      process.stdout.write('3 out\n'); Bun.sleepSync(150);
      process.stderr.write('4 err\n');`;

    const outcome = await runTool([process.execPath, '-e', script], process.cwd(), false);

    expect(outcome.output).toBe('1 out\n2 err\n3 out\n4 err');
  });

  test('joins a line cut across two pieces, and puts it where it was finished', async () => {
    const script = String.raw`
      process.stdout.write('3 o'); Bun.sleepSync(150);
      process.stderr.write('2 err\n'); Bun.sleepSync(150);
      process.stdout.write('ut\n'); Bun.sleepSync(150);
      process.stderr.write('4 err');`;

    const outcome = await runTool([process.execPath, '-e', script], process.cwd(), false);

    // The stderr line that had no newline at the end is still there, after the others
    expect(outcome.output).toBe('2 err\n3 out\n4 err');
  });

  test('fails when the tool exits with anything but 0', async () => {
    const outcome = await runTool(
      [process.execPath, '-e', 'process.exit(3)'],
      process.cwd(),
      false
    );

    expect(outcome.passed).toBe(false);
    expect(outcome.exitCode).toBe(3);
  });
});

describe('finishTests', () => {
  // A run of the test script that ended without failing
  const passedRun = { passed: true, output: '' };

  // A run that failed, as one does when a file did not load
  const failedRun = { passed: false, output: '' };

  test('puts the count on the line of a run that passed', () => {
    const outcome = finishTests(passedRun, { passed: 12, failed: 0, packages: 2 }, [], false);

    expect(outcome.detail).toBe('12 passed');
  });

  test('says a run that failed with no failed test failed, beside its count', () => {
    const outcome = finishTests(failedRun, { passed: 12, failed: 0, packages: 2 }, [], false);

    expect(outcome.detail).toBe('12 passed, run failed');
  });

  test('puts the notes after the count', () => {
    const outcome = finishTests(
      passedRun,
      { passed: 12, failed: 0, packages: 2 },
      ['1 skipped'],
      false
    );

    expect(outcome.detail).toBe('12 passed; 1 skipped');
  });

  test('puts only the notes on the line of a verbose run, which has no count', () => {
    const outcome = finishTests(
      passedRun,
      { passed: 12, failed: 0, packages: 2 },
      ['1 skipped'],
      true
    );

    expect(outcome.detail).toBe('1 skipped');
  });

  test('carries the logs of a failed run, verbose or not', () => {
    const summary = { passed: 12, failed: 1, packages: 1 };

    const quiet = finishTests(failedRun, summary, [], false, ['/repo/.test-failures/a.log']);
    const verbose = finishTests(failedRun, summary, [], true, ['/repo/.test-failures/a.log']);

    expect([quiet.failureLogs, verbose.failureLogs]).toEqual([
      ['/repo/.test-failures/a.log'],
      ['/repo/.test-failures/a.log']
    ]);
  });

  test('carries no log for a run that passed, or one that wrote none', () => {
    const summary = { passed: 12, failed: 0, packages: 1 };

    const passed = finishTests(passedRun, summary, [], false, ['/repo/.test-failures/a.log']);
    const none = finishTests(failedRun, summary, [], false);

    expect([passed.failureLogs, none.failureLogs]).toEqual([undefined, undefined]);
  });

  describe('with a count that is wrong', () => {
    // The two problems a count can have, as `countProblem` words them
    const differs = {
      words: 'count differs',
      report: 'THE REPORT\n  @bfloo/cli   1 counted, 2 run',
      addendum: 'THE ADDENDUM'
    } as const;
    const summary = { passed: 12, failed: 0, packages: 1 };

    test('fails a run that passed, its count and the words on the line, the report its output', () => {
      const outcome = finishTests(passedRun, summary, [], false, [], differs);

      expect(outcome).toEqual({
        passed: false,
        detail: '12 passed, count differs',
        output: 'THE REPORT\n  @bfloo/cli   1 counted, 2 run',
        shaped: true,
        streamed: false
      });
    });

    test('puts the words before the notes', () => {
      const outcome = finishTests(passedRun, summary, ['1 skipped'], false, [], differs);

      expect(outcome.detail).toBe('12 passed, count differs; 1 skipped');
    });

    test('fails a verbose run that passed, with the report shown, not streamed', () => {
      const outcome = finishTests(
        { passed: true, output: '', streamed: true },
        summary,
        [],
        true,
        [],
        differs
      );

      expect(outcome).toMatchObject({
        passed: false,
        detail: 'count differs',
        shaped: true,
        streamed: false
      });
    });

    test('keeps the detail and failure of a run that failed, the addendum under them', () => {
      const outcome = finishTests(
        { passed: false, output: 'THE TESTS FAILED' },
        { passed: 11, failed: 1, packages: 1 },
        [],
        false,
        [],
        differs
      );

      expect(outcome).toEqual({
        passed: false,
        detail: '11 passed, 1 failed',
        output: 'THE TESTS FAILED',
        after: 'THE ADDENDUM'
      });
    });

    test('changes nothing in an outcome with no problem', () => {
      const outcome = finishTests(passedRun, summary, [], false, [], undefined);

      expect(outcome).toEqual({ passed: true, output: '', detail: '12 passed' });
    });
  });

  describe('with the failures the harness wrote', () => {
    // What the test script printed of a failed run of `@bfloo/words`
    const console = '@bfloo/words test: (fail) a > b\n@bfloo/words test: Exited with code 1';
    const summary = { passed: 3, failed: 1, packages: 1 };

    // The results of that package, written to a file the progress file would name; none when asked
    function sourcesWith(json: object | undefined, colours: 0 | 16 = 0): TestFailureSources {
      const path = join(tempFolder(), 'failures.json');
      if (json !== undefined) {
        writeFileSync(path, JSON.stringify(json));
      }
      return {
        packages: ['@bfloo/words'],
        files: [{ package: '@bfloo/words', path }],
        logged: ['@bfloo/words'],
        root: tempFolder(),
        colours
      };
    }

    // The JSON of one failed test of `@bfloo/words`
    const results = {
      version: 1,
      package: { name: '@bfloo/words', folder: 'packages/words' },
      steps: [],
      lanes: [
        {
          name: 'Quick lane',
          line: 'Quick lane: 1 spec file, 4 workers',
          exitCode: 1,
          failed: [
            {
              file: 'src/a.unit.spec.ts',
              line: 3,
              describes: ['a'],
              name: 'b',
              type: 'Error',
              message: 'boom',
              text: 'Error: boom',
              place: null
            }
          ],
          loadFailures: [],
          unhandled: [],
          noTests: [],
          reportProblem: null,
          sentence: null,
          console: null,
          notes: []
        }
      ]
    };

    test('replaces the output of a failed run by its failures, shaped, whole and cut', () => {
      const outcome = finishTests(
        { passed: false, output: console, streamed: false },
        summary,
        [],
        false,
        [],
        undefined,
        sourcesWith(results)
      );

      expect(outcome.shaped).toBe(true);
      expect(outcome.output).toBe(
        '@bfloo/words\nQuick lane: 1 spec file, 4 workers\n\n✗ a > b\n  src/a.unit.spec.ts:3\n\n  Error: boom'
      );
      expect(outcome.cut).toBe(outcome.output);
      expect(outcome.detail).toBe('3 passed, 1 failed');
    });

    test('says why a package has none to show, with its console, when its JSON is refused', () => {
      const outcome = finishTests(
        { passed: false, output: console, streamed: false },
        summary,
        [],
        false,
        [],
        undefined,
        sourcesWith({ version: 2 })
      );

      expect(outcome.shaped).toBe(true);
      expect(outcome.output).toContain('✗ No results to show: its results file ');
      expect(outcome.output).toContain('only version 1 can be read');
      expect(outcome.output).toContain('(fail) a > b');
      expect(outcome.output).not.toContain('Exited with code');
    });

    test('says so when the file named was never written', () => {
      const outcome = finishTests(
        { passed: false, output: console, streamed: false },
        summary,
        [],
        false,
        [],
        undefined,
        sourcesWith(undefined)
      );

      expect(outcome.output).toContain('✗ No results to show: its results file ');
      expect(outcome.output).toContain('could not be read');
    });

    test('keeps the output of a failed run that streamed, and of one that passed', () => {
      const streamed = finishTests(
        { passed: false, output: console, streamed: true },
        summary,
        [],
        true,
        [],
        undefined,
        sourcesWith(results)
      );
      const passed = finishTests(
        { passed: true, output: '' },
        summary,
        [],
        false,
        [],
        undefined,
        sourcesWith(results)
      );

      expect(streamed.output).toBe(console);
      expect(streamed.shaped).toBeUndefined();
      expect(passed.output).toBe('');
      expect(passed.shaped).toBeUndefined();
    });

    test('keeps the output as it is when there is no result and nothing was printed', () => {
      const outcome = finishTests(
        { passed: false, output: '', streamed: false },
        summary,
        [],
        false,
        [],
        undefined,
        { packages: ['@bfloo/words'], files: [], logged: [], root: tempFolder(), colours: 0 }
      );

      expect(outcome.output).toBe('');
      expect(outcome.shaped).toBeUndefined();
    });

    test('paints the report in the colours given', () => {
      const outcome = finishTests(
        { passed: false, output: console, streamed: false },
        summary,
        [],
        false,
        [],
        undefined,
        sourcesWith(results, 16)
      );

      expect(outcome.output).toContain('\x1b[1m@bfloo/words\x1b[22m');
    });
  });
});
