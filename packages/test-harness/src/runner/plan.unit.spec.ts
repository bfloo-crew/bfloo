// What the test script decides from facts: its `bun test` commands, the lanes the spec files run
// in, the path filters and flags a person passes, the number of workers, where the binary is and
// whether the planned files need it, whether it runs in CI, a run's name, the leftovers to sweep,
// and the skip report

import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';

import {
  binaryPath,
  holdsBinarySpec,
  inCi,
  laneFlagProblem,
  lanesOf,
  leftovers,
  optInReport,
  parallelProblem,
  picksTestsByName,
  reporterProblem,
  runName,
  selectFiles,
  skipReport,
  splitArguments,
  testCommand,
  workerCount
} from './plan.ts';

// The harness package's folder, found from here, as the plan finds it from its own
const HARNESS = join(import.meta.dirname, '..', '..');

// The spec files of a package, in its order, for the lanes and the filters
const FILES = [
  'src/config/read.unit.spec.ts',
  'src/config/read.integration.spec.ts',
  'src/lib/docker.docker.spec.ts',
  'src/pipeline/throwaway.docker.spec.ts',
  'src/main.binary.spec.ts'
];

// Where a lane's report is written, as a lane's command is given it
const REPORT = '/tmp/bfloo-test-reports-x/1-quick-lane.xml';

describe('testCommand', () => {
  test('runs bun test isolated, limited to 20 s a test, without .env, with the harness, and a report', () => {
    expect(
      testCommand('/bin/bun', ['src/a.unit.spec.ts'], ['--test-name-pattern', 'x'], REPORT)
    ).toEqual([
      '/bin/bun',
      'test',
      `--config=${HARNESS}/bunfig.toml`,
      '--isolate',
      '--timeout=20000',
      '--no-env-file',
      '--pass-with-no-tests',
      '--preload',
      `${HARNESS}/src/setup.ts`,
      '--reporter=junit',
      `--reporter-outfile=${REPORT}`,
      '--test-name-pattern',
      'x',
      './src/a.unit.spec.ts'
    ]);
  });

  test('runs the files together in workers when given a number of them', () => {
    expect(
      testCommand('/bin/bun', ['src/a.unit.spec.ts', 'src/b.unit.spec.ts'], [], REPORT, 4)
    ).toEqual([
      '/bin/bun',
      'test',
      `--config=${HARNESS}/bunfig.toml`,
      '--isolate',
      '--parallel=4',
      '--timeout=20000',
      '--no-env-file',
      '--preload',
      `${HARNESS}/src/setup.ts`,
      '--reporter=junit',
      `--reporter-outfile=${REPORT}`,
      './src/a.unit.spec.ts',
      './src/b.unit.spec.ts'
    ]);
  });

  test.each([
    { flags: ['-t', 'x'] },
    { flags: ['--test-name-pattern', 'x'] },
    { flags: ['--test-name-pattern=x'] }
  ])('passes --pass-with-no-tests for the flags $flags, which pick tests by name', ({ flags }) => {
    const command = testCommand('/bin/bun', ['src/a.unit.spec.ts'], flags, REPORT, 2);

    expect(command).toContain('--pass-with-no-tests');
    expect(testCommand('/bin/bun', ['src/a.unit.spec.ts'], flags, REPORT)).toContain(
      '--pass-with-no-tests'
    );
  });

  test('leaves --pass-with-no-tests out when no flag picks tests by name', () => {
    expect(testCommand('/bin/bun', ['src/a.unit.spec.ts'], ['--bail'], REPORT)).not.toContain(
      '--pass-with-no-tests'
    );
  });
});

describe('reporterProblem', () => {
  test.each([
    { flags: ['--reporter=dots'], flag: '--reporter' },
    { flags: ['--bail', '--reporter', 'junit'], flag: '--reporter' },
    { flags: ['--reporter-outfile=x.xml'], flag: '--reporter-outfile' },
    { flags: ['--reporter-outfile', 'x.xml'], flag: '--reporter-outfile' },
    { flags: ['--reporter-junit-suites=flat'], flag: '--reporter-junit-suites' }
  ])('refuses the flags $flags, naming $flag', ({ flags, flag }) => {
    expect(reporterProblem(flags)).toBe(
      `${flag} is set by the harness: it asks Bun for a JUnit report of each lane, to tell which tests failed.`
    );
  });

  test.each([
    { flags: [] },
    { flags: ['--bail', '--timeout=5'] },
    { flags: ['--reporters=x'] },
    { flags: ['--coverage-reporter', 'lcov'] },
    { flags: ['--dots'] }
  ])('leaves the flags $flags alone', ({ flags }) => {
    expect(reporterProblem(flags)).toBeUndefined();
  });
});

describe('laneFlagProblem', () => {
  test.each([{ flags: ['--files-from', 'list.txt'] }, { flags: ['--files-from=list.txt'] }])(
    'refuses the flags $flags, whose files would run in both lanes',
    ({ flags }) => {
      expect(laneFlagProblem(flags)).toBe(
        '--files-from would add its files to both lanes: give the files as paths instead.'
      );
    }
  );

  test('refuses an isolation other than its own', () => {
    expect(laneFlagProblem(['--bail', '--isolate=modules'])).toBe(
      '--isolate is set by the harness: every spec file runs in a fresh process state.'
    );
  });

  test.each([{ flags: [] }, { flags: ['--isolate'] }, { flags: ['--bail', '--timeout=5'] }])(
    'leaves the flags $flags alone',
    ({ flags }) => {
      expect(laneFlagProblem(flags)).toBeUndefined();
    }
  );
});

describe('picksTestsByName', () => {
  test.each([
    { flags: ['-t', 'x'], picks: true },
    { flags: ['--bail', '--test-name-pattern=x'], picks: true },
    { flags: ['--bail', '--timeout', '5'], picks: false },
    { flags: [], picks: false }
  ])('says $picks for the flags $flags', ({ flags, picks }) => {
    expect(picksTestsByName(flags)).toBe(picks);
  });
});

describe('parallelProblem', () => {
  test.each([{ flag: '--parallel' }, { flag: '--parallel=4' }])(
    'refuses $flag, naming the variable that sets the workers',
    ({ flag }) => {
      expect(parallelProblem(['--bail', flag])).toBe(
        '--parallel is set by the harness: use BFLOO_TEST_WORKERS (the container lane always runs one file at a time).'
      );
    }
  );

  test.each([{ flag: '--parallel-delay' }, { flag: '--shard=1/2' }, { flag: '--timings=t.json' }])(
    'leaves $flag alone',
    ({ flag }) => {
      expect(parallelProblem([flag])).toBeUndefined();
    }
  );
});

describe('lanesOf', () => {
  test('puts the files named *.docker.spec.ts in the container lane and every other in the quick', () => {
    expect(lanesOf(FILES)).toEqual({
      quick: [
        'src/config/read.unit.spec.ts',
        'src/config/read.integration.spec.ts',
        'src/main.binary.spec.ts'
      ],
      container: ['src/lib/docker.docker.spec.ts', 'src/pipeline/throwaway.docker.spec.ts']
    });
  });

  test('leaves a lane with no file empty', () => {
    expect(lanesOf(['src/a.unit.spec.ts'])).toEqual({
      quick: ['src/a.unit.spec.ts'],
      container: []
    });
  });
});

describe('holdsBinarySpec', () => {
  test('finds a binary spec among the planned files', () => {
    expect(holdsBinarySpec(FILES)).toBe(true);
    expect(holdsBinarySpec(['src/a.unit.spec.ts', 'src/commands/b.binary.spec.ts'])).toBe(true);
  });

  test('finds none among files that are no binary spec, nor in no file', () => {
    expect(holdsBinarySpec(['src/a.unit.spec.ts', 'src/b.docker.spec.ts'])).toBe(false);
    expect(holdsBinarySpec(['src/binary.spec.ts', 'src/x.binary.ts'])).toBe(false);
    expect(holdsBinarySpec([])).toBe(false);
  });
});

describe('splitArguments', () => {
  test('tells path filters from flags, in order', () => {
    expect(splitArguments(['src/config', '--randomize', './src/a.unit.spec.ts', '--bail'])).toEqual(
      {
        filters: ['src/config', './src/a.unit.spec.ts'],
        flags: ['--randomize', '--bail']
      }
    );
  });

  test.each([
    { flag: '--test-name-pattern' },
    { flag: '-t' },
    { flag: '--timeout' },
    { flag: '--timings' }
  ])('keeps the value of $flag, given as the next argument, with the flag', ({ flag }) => {
    expect(splitArguments([flag, 'password', 'src/a'])).toEqual({
      filters: ['src/a'],
      flags: [flag, 'password']
    });
  });

  test('keeps a value written after `=` in the flag', () => {
    expect(splitArguments(['--test-name-pattern=password', '--timings=t.json'])).toEqual({
      filters: [],
      flags: ['--test-name-pattern=password', '--timings=t.json']
    });
  });

  test('takes the word after a flag with an optional value as a filter', () => {
    expect(splitArguments(['--bail', 'src/a'])).toEqual({ filters: ['src/a'], flags: ['--bail'] });
  });

  test('keeps a flag that ends the arguments with no value', () => {
    expect(splitArguments(['--test-name-pattern'])).toEqual({
      filters: [],
      flags: ['--test-name-pattern']
    });
  });
});

describe('selectFiles', () => {
  test('selects every file when there is no filter', () => {
    expect(selectFiles(FILES, [], '/repo/packages/cli')).toEqual(FILES);
  });

  test('selects the files whose path holds a filter, as Bun does', () => {
    expect(selectFiles(FILES, ['config/read', 'docker'], '/repo/packages/cli')).toEqual([
      'src/config/read.unit.spec.ts',
      'src/config/read.integration.spec.ts',
      'src/lib/docker.docker.spec.ts',
      'src/pipeline/throwaway.docker.spec.ts'
    ]);
  });

  test('selects one file, exactly, for a path that starts with ./', () => {
    expect(selectFiles(FILES, ['./src/config/read.unit.spec.ts'], '/repo/packages/cli')).toEqual([
      'src/config/read.unit.spec.ts'
    ]);
  });

  test('selects the files under a folder for a path that starts with ./ and names one', () => {
    expect(selectFiles(FILES, ['./src/config'], '/repo/packages/cli')).toEqual([
      'src/config/read.unit.spec.ts',
      'src/config/read.integration.spec.ts'
    ]);
  });

  test('selects one file, exactly, for an absolute path', () => {
    expect(
      selectFiles(FILES, ['/repo/packages/cli/src/main.binary.spec.ts'], '/repo/packages/cli')
    ).toEqual(['src/main.binary.spec.ts']);
  });

  test('selects nothing for an exact path that is only part of a file path', () => {
    expect(selectFiles(FILES, ['./src/config/read'], '/repo/packages/cli')).toEqual([]);
  });

  test('selects nothing for a filter no path holds', () => {
    expect(selectFiles(FILES, ['nowhere'], '/repo/packages/cli')).toEqual([]);
  });
});

describe('workerCount', () => {
  test('gives the cores the machine offers when the variable is unset', () => {
    expect(workerCount(undefined, 12)).toEqual({ workers: 12 });
  });

  test.each([
    { value: '2', workers: 2 },
    { value: '16', workers: 16 },
    { value: '007', workers: 7 }
  ])('gives $workers workers for BFLOO_TEST_WORKERS=$value', ({ value, workers }) => {
    expect(workerCount(value, 12)).toEqual({ workers });
  });

  test.each([
    { value: '0' },
    { value: '-2' },
    { value: '2.5' },
    { value: 'many' },
    { value: '' },
    { value: ' 4' },
    { value: '1e3' },
    { value: '99999999999999999999' }
  ])('refuses BFLOO_TEST_WORKERS=$value, quoting it', ({ value }) => {
    expect(workerCount(value, 12)).toEqual({
      problem: `BFLOO_TEST_WORKERS must be a positive whole number of workers, such as 4: it holds ${JSON.stringify(value)}.`
    });
  });
});

describe('binaryPath', () => {
  test.each([
    { platform: 'darwin', path: '/repo/packages/cli/dist/bfloo' },
    { platform: 'linux', path: '/repo/packages/cli/dist/bfloo' },
    { platform: 'win32', path: '/repo/packages/cli/dist/bfloo.exe' }
  ] as const)('finds the binary the build leaves on $platform', ({ platform, path }) => {
    expect(binaryPath('/repo/packages/cli', platform)).toBe(path);
  });
});

describe('inCi', () => {
  test.each([
    { value: 'true', ci: true },
    { value: '1', ci: true },
    { value: 'false', ci: false },
    { value: '0', ci: false },
    { value: '', ci: false }
  ])('reads CI=$value as $ci', ({ value, ci }) => {
    expect(inCi({ CI: value })).toBe(ci);
  });

  test('reads no CI variable as not in CI', () => {
    expect(inCi({})).toBe(false);
  });
});

describe('runName', () => {
  test('names a run by its machine and its process', () => {
    expect(runName('laptop.local', 4242)).toBe('laptop.local/4242');
  });
});

describe('leftovers', () => {
  // Process 100 runs; 200 doesn't
  const isRunning = (pid: number) => pid === 100;

  test("picks this machine's containers whose run is gone, and nothing else", () => {
    const containers = [
      { id: 'gone', run: 'laptop/200' },
      { id: 'live', run: 'laptop/100' },
      { id: 'elsewhere', run: 'server/200' },
      { id: 'no-process', run: 'laptop/x' },
      { id: 'no-machine', run: '200' }
    ];

    expect(leftovers(containers, 'laptop', isRunning)).toEqual(['gone']);
  });

  test("reads a machine name with a slash in it up to the run's last one", () => {
    expect(leftovers([{ id: 'gone', run: 'a/b/200' }], 'a/b', isRunning)).toEqual(['gone']);
  });
});

describe('optInReport', () => {
  test('lists one opt-in suite with the variable that runs it, and notes it', () => {
    expect(optInReport(['src/a.docker.spec.ts > the image: BFLOO_TEST_X=1'])).toEqual({
      list: '1 opt-in suite skipped: they run only when their variable is set, never in CI:\n  src/a.docker.spec.ts > the image: BFLOO_TEST_X=1',
      note: '1 opt-in suite skipped: it runs only when asked'
    });
  });

  test('lists a suite once however often it was logged, and counts in the plural', () => {
    const report = optInReport(['a > x: A=1', 'b > y: B=1', 'a > x: A=1']);

    expect(report.list.split('\n')).toEqual([
      '2 opt-in suites skipped: they run only when their variable is set, never in CI:',
      '  a > x: A=1',
      '  b > y: B=1'
    ]);
    expect(report.note).toBe('2 opt-in suites skipped: they run only when asked');
  });
});

describe('skipReport', () => {
  test('lists one suite skipped for want of PostgreSQL, and notes it', () => {
    expect(
      skipReport(['src/a.integration.spec.ts > check'], "Docker isn't running", 'postgres')
    ).toEqual({
      list: "1 PostgreSQL suite skipped: Docker isn't running. They run when Docker does:\n  src/a.integration.spec.ts > check",
      note: "1 PostgreSQL suite skipped: Docker isn't running"
    });
  });

  test('lists one suite skipped for want of TLS, and notes it', () => {
    expect(
      skipReport(['src/a.integration.spec.ts > over TLS'], "openssl isn't installed", 'tls')
    ).toEqual({
      list: "1 TLS suite skipped: openssl isn't installed. They run when openssl does:\n  src/a.integration.spec.ts > over TLS",
      note: "1 TLS suite skipped: openssl isn't installed"
    });
  });

  test('counts several suites in the plural', () => {
    expect(skipReport(['a > x', 'b > y'], "Docker isn't installed", 'postgres').note).toBe(
      "2 PostgreSQL suites skipped: Docker isn't installed"
    );
  });
});
