// Reading a run of the tests: the live line from the progress file and the failures seen, and what
// the run came to from the packages' summaries, on lines as `bun run --workspaces` writes them

import { describe, expect, test } from 'bun:test';

import { createTestProgress, type TestProgress, testsDetail, thousands } from './test-progress.ts';

// What `bun run --workspaces` printed for two packages that ended, as it printed it
const SUMMARIES = [
  '@bfloo/terminal test: ',
  '@bfloo/terminal test:  369 pass',
  '@bfloo/terminal test:  0 fail',
  '@bfloo/terminal test:  409 expect() calls',
  '@bfloo/terminal test: Ran 369 tests across 14 files. [85.00ms]',
  '@bfloo/terminal test: Exited with code 0',
  '@bfloo/cli test: ',
  '@bfloo/cli test:  3194 pass',
  '@bfloo/cli test:  2 fail',
  '@bfloo/cli test: Ran 3196 tests across 127 files. [177.32s]',
  ''
].join('\n');

// The progress file after some tests of a package, a line each, the package's name as the
// harness's setup writes it
const ticks = (name: string, tests: number) => `@bfloo/${name}\n`.repeat(tests);

// Gives a reader some output cut into pieces of a few characters, as a pipe may hand it over
function feedInPieces(progress: TestProgress, text: string, size: number): void {
  for (let start = 0; start < text.length; start += size) {
    progress.output('stdout', text.slice(start, start + size));
  }
}

describe('thousands', () => {
  test('separates thousands with commas', () => {
    expect([thousands(7), thousands(1367), thousands(1234567)]).toEqual([
      '7',
      '1,367',
      '1,234,567'
    ]);
  });
});

describe('createTestProgress, live', () => {
  test('says nothing before a test has ended', () => {
    expect(createTestProgress().live()).toBeUndefined();
  });

  test('shows the package and the tests passed, a count of this run alone', () => {
    const progress = createTestProgress();

    progress.ticks(ticks('cli', 1367));

    expect(progress.live()).toBe('@bfloo/cli · 1,367 passed');
  });

  test('shows the package of the last test that ended', () => {
    const progress = createTestProgress();

    progress.ticks(`${ticks('terminal', 3)}${ticks('words', 2)}`);

    expect(progress.live()).toBe('@bfloo/words · 5 passed');
  });

  test('leaves a last line that has not ended out of the count', () => {
    const progress = createTestProgress();

    progress.ticks(`${ticks('cli', 4)}@bfloo/cl`);

    expect(progress.live()).toBe('@bfloo/cli · 4 passed');
  });

  test('takes the progress file as it stands, so a later reading replaces an earlier', () => {
    const progress = createTestProgress();
    progress.ticks(ticks('cli', 4));

    progress.ticks(ticks('cli', 9));

    expect(progress.live()).toBe('@bfloo/cli · 9 passed');
  });

  test('takes a test that failed off the count, as its end was noted all the same', () => {
    const progress = createTestProgress();
    progress.ticks(ticks('cli', 10));

    progress.output('stdout', '@bfloo/cli test: (fail) thing > fails here [0.12ms]\n');

    expect(progress.live()).toBe('@bfloo/cli · 9 passed');
  });

  test('counts a failure whose line came in two pieces once', () => {
    const progress = createTestProgress();
    progress.ticks(ticks('cli', 10));

    progress.output('stderr', '@bfloo/cli test: (fail) thing > fa');
    progress.output('stderr', 'ils here [0.12ms]\n');

    expect(progress.live()).toBe('@bfloo/cli · 9 passed');
  });

  test('does not take a line that only mentions a failure for one', () => {
    const progress = createTestProgress();
    progress.ticks(ticks('cli', 10));

    progress.output('stdout', '@bfloo/cli test: expected (fail) in the output\n');
    progress.output('stdout', '(fail) with no package\n');

    expect(progress.live()).toBe('@bfloo/cli · 10 passed');
  });
});

describe('createTestProgress, with colour', () => {
  test('counts a failure whose line Bun coloured', () => {
    const progress = createTestProgress();
    progress.ticks(ticks('cli', 10));

    progress.output('stdout', '@bfloo/cli test: \x1b[31m(fail)\x1b[0m thing > fails [0.12ms]\n');

    expect(progress.live()).toBe('@bfloo/cli · 9 passed');
  });

  test('reads a summary Bun coloured', () => {
    const progress = createTestProgress();

    progress.output('stdout', '@bfloo/cli test: \x1b[32m 5 pass\x1b[0m\n');
    progress.output('stdout', '@bfloo/cli test: \x1b[31m 1 fail\x1b[0m\n');

    expect(progress.result()).toEqual({ passed: 5, failed: 1, packages: 1 });
  });
});

describe('testsDetail', () => {
  test('counts what passed, and what failed when something did', () => {
    expect([
      testsDetail(true, { passed: 1367, failed: 0, packages: 3 }),
      testsDetail(false, { passed: 1366, failed: 1, packages: 3 })
    ]).toEqual(['1,367 passed', '1,366 passed, 1 failed']);
  });

  test('says the run failed when it did with no failed test counted, so a count never reads as a pass', () => {
    expect(testsDetail(false, { passed: 200, failed: 0, packages: 2 })).toBe(
      '200 passed, run failed'
    );
  });

  test('says only that the run failed when no package ended', () => {
    expect(testsDetail(false, { passed: 0, failed: 0, packages: 0 })).toBe('run failed');
  });

  test('says nothing when no package ended in a run that passed', () => {
    expect(testsDetail(true, { passed: 0, failed: 0, packages: 0 })).toBeUndefined();
  });
});

describe('createTestProgress, result', () => {
  test('sums what each package passed and failed, and counts the packages that ended', () => {
    const progress = createTestProgress();

    progress.output('stdout', SUMMARIES);

    expect(progress.result()).toEqual({ passed: 3563, failed: 2, packages: 2 });
  });

  test('reads summaries that came in pieces, cut anywhere', () => {
    const progress = createTestProgress();

    feedInPieces(progress, SUMMARIES, 7);

    expect(progress.result()).toEqual({ passed: 3563, failed: 2, packages: 2 });
  });

  test('counts a last line that ended with no newline', () => {
    const progress = createTestProgress();

    progress.output('stdout', '@bfloo/words test:  22 pass');

    expect(progress.result()).toEqual({ passed: 22, failed: 0, packages: 1 });
  });

  test('finds no package in a run that crashed before any summary', () => {
    const progress = createTestProgress();

    progress.output('stdout', '@bfloo/cli test: $ bun scripts/build.ts\n');
    progress.output('stderr', 'error: script "test" exited with code 1\n');

    expect(progress.result()).toEqual({ passed: 0, failed: 0, packages: 0 });
  });
});
