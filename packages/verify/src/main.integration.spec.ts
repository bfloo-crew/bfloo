// `bun run verify` as a program, started as `bun src/main.ts` with only the checks that run in a
// moment (the Bun version, the lockfile), so no spec here runs the repository's tests: how a call
// is read, what a run prints piped, what `--quiet` and `--verbose` say, the exit codes, and the
// Tests check refusing a package off the harness, in a throwaway repository, before anything runs,
// and holding the count of spec files to what each package announces as its real run starts

import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { runProcess, tempFolder } from '@bfloo/test-harness';

import { fakeRepository } from './test/fake-repository.ts';

// The program, by its path
const MAIN = join(import.meta.dirname, 'main.ts');

// Runs verify with arguments, in its package's folder, with the environment of a plain pipe: no
// `CI`, no `FORCE_COLOR`, so nothing of the developer's shell or of CI changes what it prints
function verify(...args: string[]) {
  return runProcess([process.execPath, MAIN, ...args], {
    cwd: join(import.meta.dirname, '..'),
    env: {},
    timeout: 60_000
  });
}

describe('verify', () => {
  test('prints one line and exits 0 for a quiet run that passed', async () => {
    const run = await verify('bun', '-q');

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toMatch(/^✓ verify passed: 1 of 6 checks in \S+\n$/);
    expect(run.stderr).toBe('');
  });

  test('runs the Bun version first whichever checks are named', async () => {
    const run = await verify('lockfile', '-q');

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toMatch(/^✓ verify passed: 2 of 6 checks in /);
  });

  test('prints a plain checklist when piped: no escape codes, no spinner', async () => {
    const run = await verify('bun');

    expect(run.exitCode).toBe(0);
    expect(run.stdout).not.toContain('\x1b');
    expect(run.stdout).not.toMatch(/[⠁-⣿]/);
    expect(run.stdout).toMatch(/✓ Bun version/);
    expect(run.stdout).toMatch(/1 of 6 checks passed in /);
  });

  test('says how many of the checks it ran when verbose with names', async () => {
    const run = await verify('bun', '-v');

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toMatch(/All 1 of 6 checks passed in /);
  });

  test('refuses a misspelt check name with the nearest, on stderr, exit code 2', async () => {
    const run = await verify('tset');

    expect(run.exitCode).toBe(2);
    expect(run.stdout).toBe('');
    expect(run.stderr).toContain('verify has no check tset. Did you mean tests?');
  });

  test('refuses -q and -v together with exit code 2', async () => {
    const run = await verify('-v', '-q');

    expect(run.exitCode).toBe(2);
    expect(run.stderr).toContain('exclude each other');
  });

  test('never echoes an escape code of a wrong argument to the terminal', async () => {
    const run = await verify('\x1b]0;x\x07');

    expect(run.exitCode).toBe(2);
    expect(run.stderr).not.toContain('\x1b');
  });

  test('shows the usage for --help', async () => {
    const run = await verify('--help');

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toContain('Usage: bun run verify [options] [check...]');
  });
});

// How each form of a run is asked: the environment it adds, and its arguments
const FORMS: [string, Record<string, string>, string[]][] = [
  ['a pipe', {}, []],
  ['CI', { CI: 'true' }, []],
  ['-v', {}, ['-v']],
  ['-q', {}, ['-q']]
];

describe('verify, the packages’ test scripts', () => {
  test.each(FORMS)(
    'fails the Tests check before it counts or runs, in %s',
    async (_, env, args) => {
      // A repository whose second package runs its tests with a bare `bun test`
      const marks = tempFolder();
      const { main, root } = fakeRepository({ packages: 2, testScripts: { 2: 'bun test' } });

      const run = await runProcess([process.execPath, main, 'tests', ...args], {
        cwd: root,
        env: { ...env, FAKE_MARK_DIR: marks },
        timeout: 60_000
      });

      // The package is named, the rule is said, and neither the count nor the run started
      expect(run.exitCode).toBe(1);
      expect(run.stdout).toContain('packages/fake-2 runs its tests with "bun test"');
      expect(run.stdout).not.toContain('packages/fake-1');
      expect(run.stdout).toContain(
        "A package's test script is bfloo-test, so the test harness runs it (docs/testing/README.md)."
      );
      expect(existsSync(join(marks, 'counting'))).toBe(false);
      expect(existsSync(join(marks, 'ran'))).toBe(false);
    }
  );

  test('says on the Tests line how many problems there are, in the detail column', async () => {
    const { main, root } = fakeRepository({
      packages: 2,
      testScripts: { 1: 'bun test' },
      withoutTests: [2]
    });

    const run = await runProcess([process.execPath, main, 'tests'], {
      cwd: root,
      env: {},
      timeout: 60_000
    });

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toMatch(/^ {2}✗ Tests {8}1 test script problem {8}\S+$/m);
  });

  test('says the plural on the Tests line when several packages break the rule', async () => {
    const { main, root } = fakeRepository({
      packages: 2,
      testScripts: { 1: 'bun test', 2: 'jest' }
    });

    const run = await runProcess([process.execPath, main, 'tests'], {
      cwd: root,
      env: {},
      timeout: 60_000
    });

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toMatch(/^ {2}✗ Tests {8}2 test script problems {7}\S+$/m);
  });

  // The stand-in repository's own promise, which the specs of verify's Tests check rest on
  test('finds the stand-in’s bfloo-test from the root and from a package, as bun run does', async () => {
    const { root } = fakeRepository({ packages: 2 });

    const fromRoot = await runProcess([process.execPath, 'run', 'test'], {
      cwd: root,
      env: {},
      timeout: 60_000
    });
    const fromPackage = await runProcess([process.execPath, 'run', 'test'], {
      cwd: join(root, 'packages', 'fake-2'),
      env: {},
      timeout: 60_000
    });

    expect(fromRoot.exitCode).toBe(0);
    expect(fromRoot.stdout).toContain('@bfloo/fake-1 test: (pass) tool output of file 1');
    expect(fromRoot.stdout).toContain('@bfloo/fake-2 test: (pass) tool output of file 1');
    expect(fromPackage.exitCode).toBe(0);
    // (from a package alone, Bun's lines stay on the standard error they were written to)
    expect(fromPackage.stderr).toContain('(pass) tool output of file 1');
  });

  test('lets a repository where every package is on bfloo-test, or has no test, run', async () => {
    const { main, root } = fakeRepository({ packages: 2, withoutTests: [2] });

    const run = await runProcess([process.execPath, main, 'tests'], {
      cwd: root,
      env: {},
      timeout: 60_000
    });

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toMatch(/^ {2}✓ Tests +\S+$/m);
  });
});

describe('verify, the count of spec files held to the run', () => {
  // Runs verify's Tests check in a stand-in repository with the stand-in's own variables
  function verifyTests(
    packages: number,
    env: Record<string, string>,
    fake: Record<string, string>,
    args: string[]
  ) {
    const { main, root } = fakeRepository({ packages });
    return runProcess([process.execPath, main, 'tests', ...args], {
      cwd: root,
      env: { ...env, ...fake },
      timeout: 60_000
    });
  }

  test.each(FORMS)(
    'fails the check when the count differs from the run, in %s',
    async (_, env, args) => {
      // Two packages, each counted one file short of what its run announces
      const run = await verifyTests(2, env, { FAKE_FILES: '3', FAKE_COUNT_DIFFERS: '1' }, args);

      // The check fails, in its detail and with a line for each package
      expect(run.exitCode).toBe(1);
      expect(run.stdout).toContain('count differs');
      expect(run.stdout).toContain('The count of spec files and the run disagree (');
      expect(run.stdout).toContain('  @bfloo/fake-1   2 counted, 3 run');
      expect(run.stdout).toContain('  @bfloo/fake-2   2 counted, 3 run');
    }
  );

  test.each(FORMS)(
    'fails the check when the count could not be made, in %s',
    async (_, env, args) => {
      const run = await verifyTests(1, env, { FAKE_COUNT_FAILS: '1' }, args);

      // The count's exit is the reason, though the tests themselves passed
      expect(run.exitCode).toBe(1);
      expect(run.stdout).toContain('count failed');
      expect(run.stdout).toContain(
        "The count of spec files could not be made, so the progress shown was not the run's: its run exited with code 1"
      );
    }
  );

  test.each(FORMS)(
    'fails a run that passed when a package counted announced nothing, in %s',
    async (_, env, args) => {
      // The second package's real run announces no files, though it passes
      const run = await verifyTests(2, env, { FAKE_FILES: '3', FAKE_NO_ANNOUNCE: '2' }, args);

      expect(run.exitCode).toBe(1);
      expect(run.stdout).toContain('count differs');
      expect(run.stdout).toContain('  @bfloo/fake-2   3 counted, none announced');
      expect(run.stdout).not.toContain('@bfloo/fake-1   ');
    }
  );

  test('leaves out a package that announced nothing in a run that failed, showing its failure', async () => {
    // The second package's run announces nothing and fails: its own failure is the fault
    const run = await verifyTests(
      2,
      {},
      { FAKE_FILES: '3', FAKE_NO_ANNOUNCE: '2', FAKE_ERROR_LINES: '1', FAKE_FAILING_PACKAGE: '2' },
      []
    );

    expect(run.exitCode).toBe(1);
    expect(run.stdout).not.toContain('none announced');
    expect(run.stdout).not.toContain('count differs');
  });

  test.each(FORMS)(
    'says nothing of the count when it agrees with the run, in %s',
    async (_, env, args) => {
      // Two lanes of three files in each of two packages: the count announces all six of each
      const run = await verifyTests(2, env, { FAKE_FILES: '3', FAKE_LANES: '2' }, args);

      expect(run.exitCode).toBe(0);
      expect(run.stdout).not.toContain('count');
    }
  );
});

describe('verify, a failure of the tests as each form shows it', () => {
  // Runs verify's Tests check in a stand-in repository whose second lane fails, with the form's
  // environment and arguments
  function failing(env: Record<string, string>, args: string[]) {
    const { main, root } = fakeRepository();
    return runProcess([process.execPath, main, 'tests', ...args], {
      cwd: root,
      env: { ...env, FAKE_LANES: '2', FAKE_FILES: '2', FAKE_ERROR_LINES: '4' },
      timeout: 60_000
    });
  }

  test('shows the failing lane alone, then the log’s path line, then Everything, on a pipe', async () => {
    const run = await failing({}, []);

    expect(run.exitCode).toBe(1);
    // The lane that failed is the second, the container lane; the first left nothing
    expect(run.stdout).toContain('@bfloo/fake-1\n  Container lane: 2 spec files, 4 workers');
    expect(run.stdout).not.toContain('Quick lane');
    expect(run.stdout).not.toContain('(pass)');
    expect(run.stdout).not.toContain('(fail)');
    expect(run.stdout).not.toContain('::group::');
    expect(run.stdout).not.toContain('::stop-commands::');

    // The failed test, its place and its error's whole text, and none of Bun's counts
    expect(run.stdout).toContain(
      '  ✗ thing > fails here\n    src/lane-2-file-2.unit.spec.ts:12:21\n'
    );
    expect(run.stdout).toContain(
      '    error line 4\n        at src/lane-2-file-2.unit.spec.ts:12:21'
    );
    expect(run.stdout).not.toMatch(/Ran \d+ tests/);

    // After the verdict and the failure, the path once, then the pointer to everything
    const verdictAt = run.stdout.indexOf('1 of 2 checks failed');
    const failureAt = run.stdout.indexOf('✗ thing > fails here');
    const pathAt = run.stdout.indexOf("Failed tests' full output:");
    const everythingAt = run.stdout.indexOf('Everything: bun run verify tests -v');

    expect(verdictAt).toBeLessThan(failureAt);
    expect(failureAt).toBeLessThan(pathAt);
    expect(pathAt).toBeLessThan(everythingAt);
    expect(run.stdout.match(/Failed tests' full output:/g)).toHaveLength(1);
  });

  test('is the same on a pipe and in CI but for the log’s group', async () => {
    const piped = await failing({}, []);
    const inCi = await failing({ CI: 'true' }, []);

    // Both show the same failure: the package, the lane, the test, its place and its error
    const failureOf = (stdout: string) =>
      stdout.slice(
        stdout.indexOf('@bfloo/fake-1'),
        stdout.indexOf('at src/lane-2-file-2.unit.spec.ts:12:21')
      );

    expect(failureOf(piped.stdout)).toContain('✗ thing > fails here');
    expect(failureOf(piped.stdout)).toBe(failureOf(inCi.stdout));
    // In CI the report sits between a fence's lines, which a pipe has none of
    expect(inCi.stdout).toMatch(/^::stop-commands::[0-9a-f]{32}\n {2}@bfloo\/fake-1$/m);
  });

  test.each([
    ['a pipe', {}, false],
    ['CI', { CI: 'true' }, true]
  ])(
    'keeps the verdict and the failure, with the log by its path, with -q, in %s',
    async (_, env, fenced) => {
      const run = await failing(env, ['-q']);

      expect(run.exitCode).toBe(1);
      expect(run.stdout).toMatch(/^✗ Tests: \d+ passed, 1 failed\n/);
      expect(run.stdout).toContain('Container lane: 2 spec files, 4 workers');
      expect(run.stdout).toContain('✗ thing > fails here');
      expect(run.stdout).toMatch(/Failed tests' full output: \S+failure\.log/);
      expect(run.stdout).not.toContain('::group::');
      expect(run.stdout).toMatch(/verify failed: 1 of 2 checks in /);
      expect(run.stdout.includes('::stop-commands::')).toBe(fenced);
    }
  );

  test('streams the console as it is with -v, and shows none of the report', async () => {
    const run = await failing({}, ['-v']);

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toContain('(fail) thing > fails here');
    expect(run.stdout).not.toContain('✗ thing > fails here');
    expect(run.stdout).not.toContain('No results to show');
  });

  test('puts the failure on the step summary page without colour, cut, with the log’s path', async () => {
    const summary = join(tempFolder(), 'summary.md');
    const { main, root } = fakeRepository();

    const run = await runProcess([process.execPath, main, 'tests'], {
      cwd: root,
      env: {
        FAKE_LANES: '2',
        FAKE_FILES: '2',
        FAKE_ERROR_LINES: '20',
        FAKE_FAILED_TESTS: '12',
        GITHUB_STEP_SUMMARY: summary
      },
      timeout: 60_000
    });

    const page = readFileSync(summary, 'utf8');

    expect(run.exitCode).toBe(1);
    expect(page).toContain('── Tests\n@bfloo/fake-1\nContainer lane: 2 spec files, 4 workers\n');
    expect(page).toContain('✗ thing > fails here\n  src/lane-2-file-2.unit.spec.ts:12:21\n');
    expect(page).toMatch(/\n\d+ more failures, one line each:\n✗ thing > fails here \d+ {2}src\//);
    expect(page).toContain(
      '\n✗ thing > fails here 12  src/lane-2-file-2.unit.spec.ts:12:21  (@bfloo/fake-1, Container lane)\n'
    );
    expect(page.split('\n').length).toBeLessThan(150 + 12);
    expect(page).toMatch(/Failed tests' full output: \S+failure\.log/);
    expect(page).not.toContain('\x1b');
    expect(page).not.toContain('::stop-commands::');
  });
});
