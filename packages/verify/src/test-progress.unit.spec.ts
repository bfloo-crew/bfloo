// Reading a run of the tests: the live line from the progress file and the failures seen, and what
// the run came to from the packages' summaries, on lines as `bun run --workspaces` writes them

import { describe, expect, test } from 'bun:test';

import {
  announcedFiles,
  createTestProgress,
  type TestProgress,
  testsDetail,
  thousands
} from './test-progress.ts';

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

// The progress file after some tests of a package, a line each, the package's name and `test` as
// the harness's setup writes them
const ticks = (name: string, tests: number) => `@bfloo/${name}\ttest\n`.repeat(tests);

// The line the test script writes as a run starts that will run some of a package's files
const announced = (name: string, files: number) => `@bfloo/${name}\tfiles\t${files}\n`;

// The lines the setup writes as some of a package's spec files end
const filesEnded = (name: string, files: number) => `@bfloo/${name}\tfile\n`.repeat(files);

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

describe('announcedFiles', () => {
  test('adds up what each package announced', () => {
    expect(announcedFiles(`${announced('terminal', 14)}${announced('cli', 127)}`)).toBe(141);
  });

  test('counts only whole lines of announcements, never a test or a file ending', () => {
    const text = `${announced('cli', 3)}${ticks('cli', 5)}${filesEnded('cli', 2)}`;

    expect(announcedFiles(`${text}@bfloo/x\tfiles\t9`)).toBe(3);
  });

  test('says none for an empty file', () => {
    expect(announcedFiles('')).toBe(0);
  });
});

describe('createTestProgress, milestone', () => {
  // The progress file of a run of one package that announced `total` files, `done` of them ended
  const after = (done: number, total = 100) =>
    `${announced('cli', total)}${filesEnded('cli', done)}`;

  // What a reader made with a total of `total` tells after each reading of the file, as the files
  // done grow through `dones`: the percents told, none as an empty list
  function toldAsFilesEnd(dones: number[], total: number): number[][] {
    const progress = createTestProgress(total);
    return dones.map((done) => {
      progress.ticks(after(done, total));
      return progress.milestone();
    });
  }

  // The percents told as packages run one after another, each announcing its files only as it
  // starts, the file read after each of their files ends; `packages` are the name and the files of
  // each, in order, and `total` the run's fixed total
  function toldAcrossPackages(packages: [string, number][], total: number): number[] {
    const progress = createTestProgress(total);
    const told: number[] = [];
    let before = '';
    for (const [name, files] of packages) {
      for (let done = 1; done <= files; done += 1) {
        progress.ticks(`${before}${announced(name, files)}${filesEnded(name, done)}`);
        told.push(...progress.milestone());
      }
      before += `${announced(name, files)}${filesEnded(name, files)}`;
    }
    return told;
  }

  test('says nothing without a total', () => {
    const progress = createTestProgress();

    progress.ticks(after(50));

    expect(progress.milestone()).toEqual([]);
  });

  test('says nothing for a total of none', () => {
    const progress = createTestProgress(0);

    progress.ticks(filesEnded('cli', 5));

    expect(progress.milestone()).toEqual([]);
  });

  test('says nothing before any file has ended', () => {
    const progress = createTestProgress(100);

    progress.ticks(announced('cli', 100));

    expect(progress.milestone()).toEqual([]);
  });

  test('says nothing before the first tenth is done', () => {
    const progress = createTestProgress(100);

    progress.ticks(after(9));

    expect(progress.milestone()).toEqual([]);
  });

  test('says each tenth once, in order, as the files end', () => {
    const told = toldAsFilesEnd([9, 10, 15, 20, 20, 39, 40, 90], 100);

    expect(told).toEqual([[], [10], [], [20], [], [30], [40], [50, 60, 70, 80, 90]]);
  });

  test('says each tenth, in order, when several were crossed between two readings', () => {
    const progress = createTestProgress(100);

    progress.ticks(after(55));

    expect(progress.milestone()).toEqual([10, 20, 30, 40, 50]);
    expect(progress.milestone()).toEqual([]);
  });

  test('counts the files of every package against one total, the tenths never restarting', () => {
    // The second package announces its 60 files only as it starts: its files go on from where
    // the first's 40 ended
    const told = toldAcrossPackages(
      [
        ['terminal', 40],
        ['cli', 60]
      ],
      100
    );

    expect(told).toEqual([10, 20, 30, 40, 50, 60, 70, 80, 90]);
  });

  test('does not move its total as a package announces its files', () => {
    const progress = createTestProgress(100);

    // 10 files ended, though the packages announced 20 so far: the tenth of 100, not the half of 20
    progress.ticks(`${announced('terminal', 20)}${filesEnded('terminal', 10)}`);

    expect(progress.milestone()).toEqual([10]);
  });

  test('never says 100%: the end of the check does', () => {
    const progress = createTestProgress(100);
    progress.ticks(after(95));
    progress.milestone();

    progress.ticks(after(100));

    expect(progress.milestone()).toEqual([]);
  });

  test('says every tenth each file crosses when there are fewer than ten', () => {
    const told = toldAsFilesEnd([0, 1, 2, 3, 4], 4);

    expect(told).toEqual([[], [10, 20], [30, 40, 50], [60, 70], [80, 90]]);
  });

  test('counts files, never tests', () => {
    const progress = createTestProgress(10);

    progress.ticks(`${announced('cli', 10)}${ticks('cli', 500)}`);

    expect(progress.milestone()).toEqual([]);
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

    progress.ticks(`${ticks('cli', 4)}@bfloo/cli\tte`);

    expect(progress.live()).toBe('@bfloo/cli · 4 passed');
  });

  test('shows the files done out of the files the lane announced', () => {
    const progress = createTestProgress();

    progress.ticks(`${announced('cli', 127)}${ticks('cli', 1367)}${filesEnded('cli', 42)}`);

    expect(progress.live()).toBe('@bfloo/cli · 1,367 passed · 42 of 127 files');
  });

  test('shows no files before the first has ended, as 0 of the total', () => {
    const progress = createTestProgress();

    progress.ticks(announced('cli', 127));

    expect(progress.live()).toBe('@bfloo/cli · 0 passed · 0 of 127 files');
  });

  test('adds up the files of the two lanes of a package', () => {
    const progress = createTestProgress();

    progress.ticks(
      `${announced('cli', 121)}${filesEnded('cli', 121)}${announced('cli', 6)}${filesEnded('cli', 2)}`
    );

    expect(progress.live()).toBe('@bfloo/cli · 0 passed · 123 of 127 files');
  });

  test("counts the files of the package shown, not those of an earlier package's", () => {
    const progress = createTestProgress();

    progress.ticks(
      `${announced('terminal', 14)}${filesEnded('terminal', 14)}${announced('words', 1)}${filesEnded('words', 1)}`
    );

    expect(progress.live()).toBe('@bfloo/words · 0 passed · 1 of 1 file');
  });

  test('shows no files part for a package that announced no lane', () => {
    const progress = createTestProgress();

    progress.ticks(`${announced('cli', 127)}${ticks('words', 2)}${filesEnded('words', 1)}`);

    expect(progress.live()).toBe('@bfloo/words · 2 passed');
  });

  test('passes over a line it does not know, and an announcement with no number', () => {
    const progress = createTestProgress();

    progress.ticks(`@bfloo/cli\tsomething\n@bfloo/cli\tfiles\tmany\n\n${ticks('cli', 1)}`);

    expect(progress.live()).toBe('@bfloo/cli · 1 passed');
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

describe('createTestProgress, failureLogs', () => {
  test('lists the log of each failed run, in the order the file names them', () => {
    const progress = createTestProgress();

    progress.ticks(
      `${ticks('cli', 2)}@bfloo/cli\tfailure-log\t/repo/.test-failures/a.log\n` +
        '@bfloo/words\tfailure-log\t/repo/.test-failures/b.log\n'
    );

    expect(progress.failureLogs()).toEqual([
      '/repo/.test-failures/a.log',
      '/repo/.test-failures/b.log'
    ]);
  });

  test('lists none when no run failed, or when a log line has no path', () => {
    const progress = createTestProgress();

    progress.ticks(`${ticks('cli', 2)}@bfloo/cli\tfailure-log\t\n@bfloo/cli\tfailure-log\n`);

    expect(progress.failureLogs()).toEqual([]);
  });

  test('takes the progress file as it stands, so a later reading replaces an earlier', () => {
    const progress = createTestProgress();
    progress.ticks('@bfloo/cli\tfailure-log\t/a.log\n');

    progress.ticks('@bfloo/cli\ttest\n');

    expect(progress.failureLogs()).toEqual([]);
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

  test('adds up the summaries of the two lanes of a package, counting the package once', () => {
    const progress = createTestProgress();

    progress.output(
      'stdout',
      [
        '@bfloo/cli test:  3100 pass',
        '@bfloo/cli test:  1 fail',
        '@bfloo/cli test: Ran 3101 tests across 121 files. [60.00s]',
        '@bfloo/cli test:  94 pass',
        '@bfloo/cli test:  0 fail',
        '@bfloo/cli test: Ran 94 tests across 6 files. [70.00s]',
        ''
      ].join('\n')
    );

    expect(progress.result()).toEqual({ passed: 3194, failed: 1, packages: 1 });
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
