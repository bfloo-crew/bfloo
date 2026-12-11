// Reading a run of the tests: the live line of the run's percent, files and tests passed, from the
// progress file and the failures seen, and what the run came to from the packages' summaries, on
// lines as `bun run --workspaces` writes them

import { describe, expect, test } from 'bun:test';

import {
  announcedByPackage,
  createTestProgress,
  type TestProgress,
  testsDetail,
  thousands
} from './test-progress.ts';

// The names the manifests give the packages the specs here read the lines of
const PACKAGES = ['@bfloo/terminal', '@bfloo/cli', '@bfloo/words'];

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

// The line the harness writes after a lane's `bun test` ended, with the files the lane was given
const laneEnded = (name: string, files: number) => `@bfloo/${name}\tlane\t${files}\n`;

// What a count only run announced, as the map verify makes of it, by the packages' short names
const counted = (files: Record<string, number>) =>
  new Map(Object.entries(files).map(([name, number]) => [`@bfloo/${name}`, number]));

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

describe('announcedByPackage', () => {
  test('tells what each package announced', () => {
    expect(announcedByPackage(`${announced('terminal', 14)}${announced('cli', 127)}`)).toEqual(
      counted({ terminal: 14, cli: 127 })
    );
  });

  test('adds up the announcements of one package', () => {
    expect(announcedByPackage(`${announced('cli', 100)}${announced('cli', 27)}`)).toEqual(
      counted({ cli: 127 })
    );
  });

  test('counts only whole lines of announcements, never a test, a file or a lane ending', () => {
    const text = `${announced('cli', 3)}${ticks('cli', 5)}${filesEnded('cli', 2)}${laneEnded('cli', 3)}`;

    expect(announcedByPackage(`${text}@bfloo/x\tfiles\t9`)).toEqual(counted({ cli: 3 }));
  });

  test('keeps a package that announced 0 files, a part with nothing to run, apart from one that announced nothing', () => {
    expect(announcedByPackage(`${announced('words', 0)}${announced('cli', 3)}`)).toEqual(
      counted({ words: 0, cli: 3 })
    );
  });

  test('says none for an empty file', () => {
    expect(announcedByPackage('')).toEqual(new Map());
  });
});

describe('createTestProgress, milestone', () => {
  // The progress file of a run of one package that announced `total` files, `done` of them ended
  const after = (done: number, total = 100) =>
    `${announced('cli', total)}${filesEnded('cli', done)}`;

  // What a reader made with a count of `total` files for the cli tells after each reading of the
  // file, as the files done grow through `dones`: the percents told, none as an empty list
  function toldAsFilesEnd(dones: number[], total: number): number[][] {
    const progress = createTestProgress(counted({ cli: total }), PACKAGES);
    return dones.map((done) => {
      progress.ticks(after(done, total));
      return progress.milestone();
    });
  }

  // The percents told as packages run one after another, each announcing its files only as it
  // starts, the file read after each of their files ends; `packages` are the name and the files of
  // each, in order, counted as they ran
  function toldAcrossPackages(packages: [string, number][]): number[] {
    const progress = createTestProgress(counted(Object.fromEntries(packages)), PACKAGES);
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

  // The percents told as the lines of the progress file come one after another, the file read
  // after each, whichever packages' they are
  function toldAsLinesCome(files: ReadonlyMap<string, number>, lines: string[]): number[] {
    const progress = createTestProgress(files, PACKAGES);
    const told: number[] = [];
    let text = '';
    for (const line of lines) {
      text += line;
      progress.ticks(text);
      told.push(...progress.milestone());
    }
    return told;
  }

  test('says nothing without a count', () => {
    const progress = createTestProgress(undefined, PACKAGES);

    progress.ticks(after(50));

    expect(progress.milestone()).toEqual([]);
  });

  test('says nothing for a count of no files', () => {
    const progress = createTestProgress(counted({ cli: 0 }), PACKAGES);

    progress.ticks(filesEnded('cli', 5));

    expect(progress.milestone()).toEqual([]);
  });

  test('says nothing before any file has ended', () => {
    const progress = createTestProgress(counted({ cli: 100 }), PACKAGES);

    progress.ticks(announced('cli', 100));

    expect(progress.milestone()).toEqual([]);
  });

  test('says nothing before the first tenth is done', () => {
    const progress = createTestProgress(counted({ cli: 100 }), PACKAGES);

    progress.ticks(after(9));

    expect(progress.milestone()).toEqual([]);
  });

  test('says each tenth once, in order, as the files end', () => {
    const told = toldAsFilesEnd([9, 10, 15, 20, 20, 39, 40, 90], 100);

    expect(told).toEqual([[], [10], [], [20], [], [30], [40], [50, 60, 70, 80, 90]]);
  });

  test('says each tenth, in order, when several were crossed between two readings', () => {
    const progress = createTestProgress(counted({ cli: 100 }), PACKAGES);

    progress.ticks(after(55));

    expect(progress.milestone()).toEqual([10, 20, 30, 40, 50]);
    expect(progress.milestone()).toEqual([]);
  });

  test('counts the files of every package against one total, the tenths never restarting', () => {
    // The second package announces its 60 files only as it starts: its files go on from where
    // the first's 40 ended
    const told = toldAcrossPackages([
      ['terminal', 40],
      ['cli', 60]
    ]);

    expect(told).toEqual([10, 20, 30, 40, 50, 60, 70, 80, 90]);
  });

  test('counts a package against its count until it announces its real run', () => {
    const progress = createTestProgress(counted({ terminal: 20, cli: 80 }), PACKAGES);

    // 10 files ended in the terminal package, which announced its 20: the tenth of 100, not the
    // half of 20, as the cli's 80 are in the total from its count
    progress.ticks(`${announced('terminal', 20)}${filesEnded('terminal', 10)}`);

    expect(progress.milestone()).toEqual([10]);
  });

  test('never says 100%: the end of the check does', () => {
    const progress = createTestProgress(counted({ cli: 100 }), PACKAGES);
    progress.ticks(after(95));
    progress.milestone();

    progress.ticks(after(100));

    expect(progress.milestone()).toEqual([]);
  });

  test('tells a tenth once however many times the file is read', () => {
    const progress = createTestProgress(counted({ cli: 100 }), PACKAGES);

    progress.ticks(after(30));
    const first = progress.milestone();
    progress.ticks(after(30));
    progress.ticks(after(31));

    expect([first, progress.milestone()]).toEqual([[10, 20, 30], []]);
  });

  test('waits for the share to pass the next tenth when a package announces more than counted', () => {
    // 30 of 100 done, 30% told; the cli then announces 200 files, not the 100 counted: 30 of 200
    // is 15%, so nothing is told until the share passes 40%
    const progress = createTestProgress(counted({ cli: 100 }), PACKAGES);
    progress.ticks(after(30, 100));
    const told = progress.milestone();
    progress.ticks(after(30, 200));
    const grown = progress.milestone();
    progress.ticks(after(60, 200));
    const between = progress.milestone();
    progress.ticks(after(80, 200));

    expect([told, grown, between, progress.milestone()]).toEqual([[10, 20, 30], [], [], [40]]);
  });

  test('tells each tenth it crosses when a package announces fewer than counted', () => {
    // 30 files done of 100 counted, 10% told; the cli announces 40 files: 30 of 40 is 75%, so the
    // tenths from 20 to 70 are told together, in order
    const progress = createTestProgress(counted({ cli: 100 }), PACKAGES);
    progress.ticks(after(10, 100));
    const first = progress.milestone();
    progress.ticks(after(30, 40));

    expect([first, progress.milestone()]).toEqual([[10], [20, 30, 40, 50, 60, 70]]);
  });

  test('never goes back when the total grows, then tells on once the share has passed', () => {
    const progress = createTestProgress(counted({ terminal: 10, cli: 10 }), PACKAGES);
    progress.ticks(`${announced('terminal', 10)}${filesEnded('terminal', 10)}`);
    const first = progress.milestone();

    // The cli announces 90, not 10: the total is 100 and 10 are done, 10%, below what was told
    progress.ticks(
      `${announced('terminal', 10)}${filesEnded('terminal', 10)}${announced('cli', 90)}`
    );
    const grown = progress.milestone();
    progress.ticks(
      `${announced('terminal', 10)}${filesEnded('terminal', 10)}${announced('cli', 90)}${filesEnded('cli', 50)}`
    );

    expect([first, grown, progress.milestone()]).toEqual([[10, 20, 30, 40, 50], [], [60]]);
  });

  test('counts the files of a lane that ended, whether each noted its end or not', () => {
    // A lane of 10 files in which two died before they noted their end: its lane line says all 10
    const progress = createTestProgress(counted({ cli: 20 }), PACKAGES);
    progress.ticks(`${announced('cli', 20)}${filesEnded('cli', 8)}${laneEnded('cli', 10)}`);

    expect(progress.milestone()).toEqual([10, 20, 30, 40, 50]);
  });

  test('never counts more files than a package announced', () => {
    // More file lines than the 10 announced: 10 of 10 done, still no 100%
    const progress = createTestProgress(counted({ cli: 10 }), PACKAGES);
    progress.ticks(`${announced('cli', 10)}${filesEnded('cli', 14)}`);

    expect(progress.milestone()).toEqual([10, 20, 30, 40, 50, 60, 70, 80, 90]);
  });

  test('counts the packages’ files as their lines interleave, one rising share', () => {
    // Three packages run at the same time: each one's own lines are in order, theirs mixed
    const told = toldAsLinesCome(counted({ terminal: 10, cli: 10, words: 10 }), [
      announced('terminal', 10),
      announced('cli', 10),
      filesEnded('terminal', 4),
      announced('words', 10),
      filesEnded('cli', 4),
      filesEnded('words', 4),
      filesEnded('terminal', 6),
      laneEnded('terminal', 10),
      filesEnded('cli', 6),
      laneEnded('cli', 10),
      filesEnded('words', 5),
      laneEnded('words', 9)
    ]);

    // The tenths come in order and none repeats; the 29 of 30 files done are 96%, so 90 is last
    expect(told).toEqual([10, 20, 30, 40, 50, 60, 70, 80, 90]);
  });

  test('says every tenth each file crosses when there are fewer than ten', () => {
    const told = toldAsFilesEnd([0, 1, 2, 3, 4], 4);

    expect(told).toEqual([[], [10, 20], [30, 40, 50], [60, 70], [80, 90]]);
  });

  test('counts files, never tests', () => {
    const progress = createTestProgress(counted({ cli: 10 }), PACKAGES);

    progress.ticks(`${announced('cli', 10)}${ticks('cli', 500)}`);

    expect(progress.milestone()).toEqual([]);
  });

  test('leaves a package that was not counted out of the share', () => {
    const progress = createTestProgress(counted({ cli: 10 }), PACKAGES);

    progress.ticks(`${announced('cli', 10)}${announced('words', 10)}${filesEnded('words', 10)}`);

    expect(progress.milestone()).toEqual([]);
  });
});

describe('createTestProgress, the files done', () => {
  test('adds the files of the lanes that ended to those that ended since', () => {
    const progress = createTestProgress(counted({ cli: 127 }), PACKAGES);

    progress.ticks(
      `${announced('cli', 127)}${filesEnded('cli', 121)}${laneEnded('cli', 121)}${filesEnded('cli', 2)}${ticks('cli', 1)}`
    );

    expect(progress.live()).toBe('96% · 123 of 127 files · 1 passed');
  });

  test('counts a file that died before its end was noted when its lane ends', () => {
    // Three files, one of which died with no `file` line: the lane's line makes it three
    const progress = createTestProgress(counted({ cli: 3 }), PACKAGES);

    progress.ticks(`${announced('cli', 3)}${filesEnded('cli', 2)}${ticks('cli', 1)}`);
    const before = progress.live();
    progress.ticks(`${announced('cli', 3)}${filesEnded('cli', 2)}${laneEnded('cli', 3)}`);

    expect([before, progress.live()]).toEqual([
      '66% · 2 of 3 files · 1 passed',
      '99% · 3 of 3 files · 0 passed'
    ]);
  });

  test('never shows more files done than the package announced', () => {
    const progress = createTestProgress(counted({ cli: 5 }), PACKAGES);

    progress.ticks(`${announced('cli', 5)}${filesEnded('cli', 7)}`);

    expect(progress.live()).toBe('99% · 5 of 5 files · 0 passed');
  });

  test('keeps each package’s files apart as their lines interleave', () => {
    const progress = createTestProgress(counted({ cli: 10, words: 4 }), PACKAGES);

    progress.ticks(
      `${announced('cli', 10)}${announced('words', 4)}${filesEnded('cli', 3)}${filesEnded('words', 4)}${laneEnded('words', 4)}${filesEnded('cli', 2)}`
    );

    expect(progress.live()).toBe('64% · 9 of 14 files · 0 passed');
  });

  test('ignores a lane line with no number', () => {
    const progress = createTestProgress(counted({ cli: 4 }), PACKAGES);

    progress.ticks(
      `@bfloo/cli\tlane\n@bfloo/cli\tlane\tmany\n${announced('cli', 4)}${filesEnded('cli', 1)}`
    );

    expect(progress.live()).toBe('25% · 1 of 4 files · 0 passed');
  });
});

describe('createTestProgress, announcements', () => {
  test('tells the files each package announced, the ones that announced none left out', () => {
    const progress = createTestProgress(undefined, PACKAGES);

    progress.ticks(`${announced('cli', 127)}${announced('words', 3)}${ticks('terminal', 2)}`);

    expect(progress.announcements()).toEqual(counted({ cli: 127, words: 3 }));
  });

  test('takes the progress file as it stands, so a later reading replaces an earlier', () => {
    const progress = createTestProgress(undefined, PACKAGES);
    progress.ticks(announced('cli', 127));

    progress.ticks(ticks('cli', 1));

    expect(progress.announcements()).toEqual(new Map());
  });
});

describe('createTestProgress, live', () => {
  test('says nothing before a test has ended', () => {
    expect(createTestProgress(undefined, PACKAGES).live()).toBeUndefined();
  });

  test('shows the tests passed alone with no count, a count of this run alone', () => {
    const progress = createTestProgress(undefined, PACKAGES);

    progress.ticks(ticks('cli', 1367));

    expect(progress.live()).toBe('1,367 passed');
  });

  test('shows the tests passed alone with no count, whatever the packages announce', () => {
    const progress = createTestProgress(undefined, PACKAGES);

    progress.ticks(`${announced('cli', 127)}${ticks('cli', 9)}${filesEnded('cli', 42)}`);

    expect(progress.live()).toBe('9 passed');
  });

  test('names no package: the tests of every package are added up', () => {
    const progress = createTestProgress(undefined, PACKAGES);

    progress.ticks(`${ticks('terminal', 3)}${ticks('words', 2)}`);

    expect(progress.live()).toBe('5 passed');
  });

  test('leaves a last line that has not ended out of the count', () => {
    const progress = createTestProgress(undefined, PACKAGES);

    progress.ticks(`${ticks('cli', 4)}@bfloo/cli\tte`);

    expect(progress.live()).toBe('4 passed');
  });

  test('shows the percent, the files done out of the run’s total and the tests passed', () => {
    const progress = createTestProgress(counted({ cli: 127 }), PACKAGES);

    progress.ticks(`${announced('cli', 127)}${ticks('cli', 1367)}${filesEnded('cli', 42)}`);

    expect(progress.live()).toBe('33% · 42 of 127 files · 1,367 passed');
  });

  test('shows the files done and the total with thousands separated', () => {
    const progress = createTestProgress(counted({ cli: 1500, words: 1000 }), PACKAGES);

    progress.ticks(`${filesEnded('cli', 1400)}${ticks('words', 1)}`);

    expect(progress.live()).toBe('56% · 1,400 of 2,500 files · 1 passed');
  });

  test('shows 0% before the first file has ended, as 0 of the total', () => {
    const progress = createTestProgress(counted({ cli: 127 }), PACKAGES);

    progress.ticks(announced('cli', 127));

    expect(progress.live()).toBe('0% · 0 of 127 files · 0 passed');
  });

  test('says file for a run of one', () => {
    const progress = createTestProgress(counted({ words: 1 }), PACKAGES);

    progress.ticks(ticks('words', 1));

    expect(progress.live()).toBe('0% · 0 of 1 file · 1 passed');
  });

  test('adds up the files of the two lanes of a package', () => {
    const progress = createTestProgress(counted({ cli: 127 }), PACKAGES);

    progress.ticks(
      `${announced('cli', 121)}${filesEnded('cli', 121)}${announced('cli', 6)}${filesEnded('cli', 2)}`
    );

    expect(progress.live()).toBe('96% · 123 of 127 files · 0 passed');
  });

  test('tells the run, not a package, as the packages’ lines interleave: one rising line', () => {
    const progress = createTestProgress(counted({ terminal: 10, cli: 30, words: 10 }), PACKAGES);
    const lines: (string | undefined)[] = [];

    // Each reading is the file as it stands, the last package of its last line changing
    let file = `${announced('cli', 30)}${filesEnded('cli', 5)}`;
    progress.ticks(file);
    lines.push(progress.live());
    file += `${announced('terminal', 10)}${filesEnded('terminal', 4)}`;
    progress.ticks(file);
    lines.push(progress.live());
    file += `${filesEnded('cli', 5)}${ticks('words', 2)}`;
    progress.ticks(file);
    lines.push(progress.live());
    file += `${filesEnded('terminal', 6)}${laneEnded('terminal', 10)}`;
    progress.ticks(file);
    lines.push(progress.live());

    expect(lines).toEqual([
      '10% · 5 of 50 files · 0 passed',
      '18% · 9 of 50 files · 0 passed',
      '28% · 14 of 50 files · 2 passed',
      '40% · 20 of 50 files · 2 passed'
    ]);
  });

  test('never takes the percent back when a package announces more files than were counted', () => {
    const progress = createTestProgress(counted({ cli: 10 }), PACKAGES);
    progress.ticks(filesEnded('cli', 5));
    const before = progress.live();

    progress.ticks(`${announced('cli', 20)}${filesEnded('cli', 5)}`);

    expect([before, progress.live()]).toEqual([
      '50% · 5 of 10 files · 0 passed',
      '50% · 5 of 20 files · 0 passed'
    ]);
  });

  test('rises again once the files done pass the held percent', () => {
    const progress = createTestProgress(counted({ cli: 10 }), PACKAGES);
    progress.ticks(filesEnded('cli', 5));
    progress.live();
    progress.ticks(`${announced('cli', 20)}${filesEnded('cli', 5)}`);
    progress.live();

    progress.ticks(`${announced('cli', 20)}${filesEnded('cli', 15)}`);

    expect(progress.live()).toBe('75% · 15 of 20 files · 0 passed');
  });

  test('shows 99% at 999 of 1,000 files', () => {
    const progress = createTestProgress(counted({ cli: 1000 }), PACKAGES);

    progress.ticks(`${announced('cli', 1000)}${filesEnded('cli', 999)}`);

    expect(progress.live()).toBe('99% · 999 of 1,000 files · 0 passed');
  });

  test('never shows 100% when the files done equal the total', () => {
    const progress = createTestProgress(counted({ cli: 4 }), PACKAGES);

    progress.ticks(`${announced('cli', 4)}${filesEnded('cli', 4)}${laneEnded('cli', 4)}`);

    expect(progress.live()).toBe('99% · 4 of 4 files · 0 passed');
  });

  test('moves the percent when a crashed file is counted at the end of its lane', () => {
    // Four files, two of which died with no `file` line: only the lane's line counts them
    const progress = createTestProgress(counted({ cli: 4 }), PACKAGES);
    progress.ticks(`${announced('cli', 4)}${filesEnded('cli', 2)}`);
    const before = progress.live();

    progress.ticks(`${announced('cli', 4)}${filesEnded('cli', 2)}${laneEnded('cli', 3)}`);

    expect([before, progress.live()]).toEqual([
      '50% · 2 of 4 files · 0 passed',
      '75% · 3 of 4 files · 0 passed'
    ]);
  });

  test('tells the count made before for a package that has announced nothing yet', () => {
    const progress = createTestProgress(counted({ cli: 127, words: 3 }), PACKAGES);

    progress.ticks(`${announced('cli', 127)}${ticks('words', 2)}${filesEnded('words', 1)}`);

    expect(progress.live()).toBe('0% · 1 of 130 files · 2 passed');
  });

  test('says nothing before a line, even with a count', () => {
    expect(createTestProgress(counted({ cli: 127 }), PACKAGES).live()).toBeUndefined();
  });

  test('passes over a line it does not know, and an announcement with no number', () => {
    const progress = createTestProgress(undefined, PACKAGES);

    progress.ticks(`@bfloo/cli\tsomething\n@bfloo/cli\tfiles\tmany\n\n${ticks('cli', 1)}`);

    expect(progress.live()).toBe('1 passed');
  });

  test('takes the progress file as it stands, so a later reading replaces an earlier', () => {
    const progress = createTestProgress(undefined, PACKAGES);
    progress.ticks(ticks('cli', 4));

    progress.ticks(ticks('cli', 9));

    expect(progress.live()).toBe('9 passed');
  });

  test('takes a test that failed off the count, as its end was noted all the same', () => {
    const progress = createTestProgress(undefined, PACKAGES);
    progress.ticks(ticks('cli', 10));

    progress.output('stdout', '@bfloo/cli test: (fail) thing > fails here [0.12ms]\n');

    expect(progress.live()).toBe('9 passed');
  });

  test('counts a failure whose line came in two pieces once', () => {
    const progress = createTestProgress(undefined, PACKAGES);
    progress.ticks(ticks('cli', 10));

    progress.output('stderr', '@bfloo/cli test: (fail) thing > fa');
    progress.output('stderr', 'ils here [0.12ms]\n');

    expect(progress.live()).toBe('9 passed');
  });

  test('does not take a line that only mentions a failure for one', () => {
    const progress = createTestProgress(undefined, PACKAGES);
    progress.ticks(ticks('cli', 10));

    progress.output('stdout', '@bfloo/cli test: expected (fail) in the output\n');
    progress.output('stdout', '(fail) with no package\n');

    expect(progress.live()).toBe('10 passed');
  });
});

describe('createTestProgress, failureLogs', () => {
  test('lists the log of each failed run, in the order the file names them', () => {
    const progress = createTestProgress(undefined, PACKAGES);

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
    const progress = createTestProgress(undefined, PACKAGES);

    progress.ticks(`${ticks('cli', 2)}@bfloo/cli\tfailure-log\t\n@bfloo/cli\tfailure-log\n`);

    expect(progress.failureLogs()).toEqual([]);
  });

  test('takes the progress file as it stands, so a later reading replaces an earlier', () => {
    const progress = createTestProgress(undefined, PACKAGES);
    progress.ticks('@bfloo/cli\tfailure-log\t/a.log\n');

    progress.ticks('@bfloo/cli\ttest\n');

    expect(progress.failureLogs()).toEqual([]);
  });
});

describe('createTestProgress, failureFiles and loggedPackages', () => {
  test('lists the JSON of each failed run with its package, in the order the file names them', () => {
    const progress = createTestProgress(undefined, PACKAGES);

    progress.ticks(
      `${ticks('cli', 2)}@bfloo/cli\tfailure-log\t/r/a.log\n@bfloo/cli\tfailures\t/r/a.json\n` +
        '@bfloo/words\tfailures\t/r/b.json\n'
    );

    expect(progress.failureFiles()).toEqual([
      { package: '@bfloo/cli', path: '/r/a.json' },
      { package: '@bfloo/words', path: '/r/b.json' }
    ]);
    expect(progress.failureLogs()).toEqual(['/r/a.log']);
  });

  test('lists the packages that wrote a log, each once, whether or not they wrote a JSON', () => {
    const progress = createTestProgress(undefined, PACKAGES);

    progress.ticks(
      '@bfloo/cli\tfailure-log\t/r/a.log\n@bfloo/words\tfailure-log\t/r/b.log\n' +
        '@bfloo/cli\tfailure-log\t/r/c.log\n@bfloo/words\tfailures\t/r/b.json\n'
    );

    expect(progress.loggedPackages()).toEqual(['@bfloo/cli', '@bfloo/words']);
  });

  test('lists none when no run failed, or when a line has no path', () => {
    const progress = createTestProgress(undefined, PACKAGES);

    progress.ticks(`${ticks('cli', 2)}@bfloo/cli\tfailures\t\n@bfloo/cli\tfailures\n`);

    expect([progress.failureFiles(), progress.loggedPackages()]).toEqual([[], []]);
  });

  test('takes the progress file as it stands, so a later reading replaces an earlier', () => {
    const progress = createTestProgress(undefined, PACKAGES);
    progress.ticks('@bfloo/cli\tfailure-log\t/a.log\n@bfloo/cli\tfailures\t/a.json\n');

    progress.ticks('@bfloo/cli\ttest\n');

    expect([progress.failureFiles(), progress.loggedPackages()]).toEqual([[], []]);
  });

  test('gives a list the caller may change without changing the reader’s', () => {
    const progress = createTestProgress(undefined, PACKAGES);
    progress.ticks('@bfloo/cli\tfailures\t/a.json\n');

    progress.failureFiles().push({ package: 'x', path: 'y' });
    progress.failureFiles().map((file) => Object.assign(file, { path: 'changed' }));

    expect(progress.failureFiles()).toEqual([{ package: '@bfloo/cli', path: '/a.json' }]);
  });

  test('does not take a failures line for a test, a file or a lane', () => {
    const progress = createTestProgress(undefined, PACKAGES);

    progress.ticks('@bfloo/cli\tfailures\t/a.json\n');

    expect(progress.live()).toBe('0 passed');
  });
});

describe('createTestProgress, with colour', () => {
  test('counts a failure whose line Bun coloured', () => {
    const progress = createTestProgress(undefined, PACKAGES);
    progress.ticks(ticks('cli', 10));

    progress.output('stdout', '@bfloo/cli test: \x1b[31m(fail)\x1b[0m thing > fails [0.12ms]\n');

    expect(progress.live()).toBe('9 passed');
  });

  test('reads a summary Bun coloured', () => {
    const progress = createTestProgress(undefined, PACKAGES);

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
    const progress = createTestProgress(undefined, PACKAGES);

    progress.output('stdout', SUMMARIES);

    expect(progress.result()).toEqual({ passed: 3563, failed: 2, packages: 2 });
  });

  test('adds up the summaries of the two lanes of a package, counting the package once', () => {
    const progress = createTestProgress(undefined, PACKAGES);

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
    const progress = createTestProgress(undefined, PACKAGES);

    feedInPieces(progress, SUMMARIES, 7);

    expect(progress.result()).toEqual({ passed: 3563, failed: 2, packages: 2 });
  });

  test('counts a last line that ended with no newline', () => {
    const progress = createTestProgress(undefined, PACKAGES);

    progress.output('stdout', '@bfloo/words test:  22 pass');

    expect(progress.result()).toEqual({ passed: 22, failed: 0, packages: 1 });
  });

  test('finds no package in a run that crashed before any summary', () => {
    const progress = createTestProgress(undefined, PACKAGES);

    progress.output('stdout', '@bfloo/cli test: $ bun scripts/build.ts\n');
    progress.output('stderr', 'error: script "test" exited with code 1\n');

    expect(progress.result()).toEqual({ passed: 0, failed: 0, packages: 0 });
  });
});

describe('createTestProgress, the names of the packages', () => {
  test('reads the lines of a package whatever its name looks like, scoped or not', () => {
    const progress = createTestProgress(undefined, ['billing', 'tools/x']);

    progress.output(
      'stdout',
      'billing test:  4 pass\ntools/x test:  3 pass\ntools/x test:  1 fail\n'
    );

    expect(progress.result()).toEqual({ passed: 7, failed: 1, packages: 2 });
  });

  test('ignores the lines of a package the manifests did not name', () => {
    const progress = createTestProgress(undefined, ['@bfloo/cli']);

    progress.output('stdout', '@bfloo/other test:  9 pass\n@bfloo/cli test:  2 pass\n');

    expect(progress.result()).toEqual({ passed: 2, failed: 0, packages: 1 });
  });

  test('gives a line to the longer name when one name begins another', () => {
    const progress = createTestProgress(undefined, ['@bfloo/cli', '@bfloo/cli test: odd']);

    progress.output('stdout', '@bfloo/cli test: odd test:  5 pass\n@bfloo/cli test:  1 pass\n');

    expect(progress.result()).toEqual({ passed: 6, failed: 0, packages: 2 });
  });
});
