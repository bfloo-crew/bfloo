// `bun run verify` in CI and outside it, as a program in a throwaway repository whose test script
// is a stand-in (test/fake-tests.ts): CI prints the checklist a pipe gets, and the progress of the
// run's spec files, across packages, by tenths of a total counted first; `-v` streams there too; a
// failure there is shown whole with its lane and the log, and cut to 150 lines, the log's path
// after them, on the step summary; a count that could not be made, or that the run's announcements
// differ from, fails the Tests check with the reason or the lines; a signal during the count stops
// the run before the real one; outside CI, a pipe prints no progress lines and a failure is still
// trimmed

import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { eventually, runProcess, tempFolder } from '@bfloo/test-harness';

import { fakeRepository } from './test/fake-repository.ts';

// Runs verify for the two checks the stand-in repository has (the Bun version and the tests) with
// the environment of a plain pipe, plus what the call adds: `ci` sets `CI`, `fake` the stand-in's
// own variables, `packages` how many stand-in packages the repository has (one when left out)
async function verify(
  options: { ci: boolean; fake: Record<string, string>; packages?: number },
  ...args: string[]
) {
  const { main, root } = fakeRepository({ packages: options.packages ?? 1 });
  return runProcess([process.execPath, main, 'tests', ...args], {
    cwd: root,
    env: { ...(options.ci ? { CI: 'true' } : {}), ...options.fake },
    timeout: 120_000
  });
}

// The progress lines of a run's output, in the order they were printed: each one's share, with no
// name in the line
const sharesOf = (output: string) =>
  [...output.matchAll(/^ {2}– Tests {8}(\d+)% of spec files/gm)].map((match) => Number(match[1]));

// What the run's shares must look like however late a poll fell: a late poll reads several tenths
// at once and tells each, so they run from 10 to the last told with none missing, repeated, out of
// order, off a tenth or at 100%
function expectRisingTenths(percents: number[]) {
  expect(percents.length).toBeGreaterThan(0);
  expect(percents.every((percent) => percent % 10 === 0 && percent >= 10 && percent <= 90)).toBe(
    true
  );
  expect(percents).toEqual(percents.map((_, index) => (index + 1) * 10));
}

describe('verify in CI', () => {
  test('prints the checklist and a line for each tenth, with no tool output', async () => {
    // Ten files, each long enough for a poll of the progress file to fall between two ends
    const run = await verify({ ci: true, fake: { FAKE_FILES: '10', FAKE_FILE_MS: '750' } });

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toMatch(/^ {2}✓ Bun version {2}\S+ +\S+$/m);
    expect(run.stdout).toMatch(/^ {2}✓ Tests +\S+$/m);
    expect(run.stdout).toMatch(/2 of 6 checks passed in /);
    expect(run.stdout).not.toContain('(pass)');
    expect(run.stdout).not.toContain('::group::');
    expect(run.stdout).not.toContain('\x1b');

    // Every tenth in order, none missing even when a poll crossed two, no package named, and the
    // check's own line after the last
    const shares = sharesOf(run.stdout);
    expectRisingTenths(shares);

    expect(shares).toEqual([10, 20, 30, 40, 50, 60, 70, 80, 90]);

    expect(run.stdout).not.toContain('@bfloo/fake');
    expect(run.stdout.lastIndexOf('% of spec files')).toBeLessThan(run.stdout.indexOf('✓ Tests'));
  });

  test('prints every tenth the files cross when there are fewer than ten', async () => {
    const run = await verify({ ci: true, fake: { FAKE_FILES: '4', FAKE_FILE_MS: '750' } });

    // One of four is 25%, two 50%, three 75%: a poll tells every tenth below them that it finds
    // crossed together, none left out
    expectRisingTenths(sharesOf(run.stdout));

    // The line has the checklist's time column, as its other lines
    expect(run.stdout).toMatch(/^ {2}– Tests {8}\d+% of spec files +\S+s$/m);
  });

  test('gives the whole run one rising share across packages, none restarting', async () => {
    const run = await verify({
      ci: true,
      packages: 2,
      fake: { FAKE_FILES: '4', FAKE_FILE_MS: '750' }
    });

    // One sequence of tenths for the eight files of both packages, no name in any line, and the
    // share goes past the half the first package alone makes
    const shares = sharesOf(run.stdout);

    expectRisingTenths(shares);

    expect(Math.max(...shares)).toBeGreaterThan(50);
    expect(run.stdout).not.toContain('@bfloo/fake');
  });

  test('prints no progress line when the count fails, and fails the check with the reason', async () => {
    const run = await verify({
      ci: true,
      fake: { FAKE_FILES: '3', FAKE_FILE_MS: '300', FAKE_COUNT_FAILS: '1' }
    });

    expect(run.exitCode).toBe(1);
    expect(sharesOf(run.stdout)).toEqual([]);
    expect(run.stdout).toMatch(/^ {2}✗ Tests {8}count failed +\S+$/m);
    expect(run.stdout).toContain(
      "The count of spec files could not be made, so the progress shown was not the run's: its run exited with code 1"
    );
  });

  test('fails the check when the run announces other files than the count, naming each package', async () => {
    const run = await verify({
      ci: true,
      packages: 2,
      fake: { FAKE_FILES: '4', FAKE_COUNT_DIFFERS: '1' }
    });

    // Each package's count is one short of its run: both lines, the numbers lined up
    expect(run.exitCode).toBe(1);
    // (the stand-in prints no summary, so there is no count of tests to put the words after)
    expect(run.stdout).toMatch(/^ {2}✗ Tests {8}count differs +\S+$/m);
    // (the report is indented under the check's heading, its own lines two more)
    expect(run.stdout).toContain(
      '  The count of spec files and the run disagree (a spec file or Docker changed between them, or the harness broke):\n' +
        '    @bfloo/fake-1   3 counted, 4 run\n' +
        '    @bfloo/fake-2   3 counted, 4 run'
    );
  });

  test('keeps the tests’ own failure and adds the count’s under it, in the summary too', async () => {
    const summary = join(tempFolder(), 'summary.md');
    const run = await verify({
      ci: true,
      fake: {
        FAKE_ERROR_LINES: '3',
        FAKE_COUNT_FAILS: '1',
        GITHUB_STEP_SUMMARY: summary
      }
    });

    // The tests' detail and failure stand, the count's reason is one line after them
    expect(run.exitCode).toBe(1);
    expect(run.stdout).toMatch(/^ {2}✗ Tests {8}1 passed, 1 failed +\S+$/m);
    expect(run.stdout).toContain('(fail) thing > fails here');
    expect(run.stdout).toContain('The count of spec files failed too: its run exited with code 1');
    expect(run.stdout.indexOf('(fail) thing')).toBeLessThan(
      run.stdout.indexOf('The count of spec files failed too')
    );
    expect(readFileSync(summary, 'utf8')).toContain('The count of spec files failed too');
  });

  test('keeps the tests’ own failure and adds the count’s differing lines under it', async () => {
    const run = await verify({
      ci: true,
      fake: { FAKE_ERROR_LINES: '3', FAKE_FILES: '3', FAKE_COUNT_DIFFERS: '1' }
    });

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toMatch(/^ {2}✗ Tests {8}1 passed, 1 failed +\S+$/m);
    expect(run.stdout).toContain('  @bfloo/fake-1   2 counted, 3 run');
    expect(run.stdout.indexOf('(fail) thing')).toBeLessThan(
      run.stdout.indexOf('  @bfloo/fake-1   2 counted')
    );
  });

  test('still prints every tenth in order when lanes end with files that died', async () => {
    // Four lanes of five files, the last two of each dying before they note their end: the lane
    // lines make them done, so the share reaches the end though no file line says so. Whether every
    // tenth is told depends on how the polls fall, so only rising and in order is held here; that a
    // shrunk total tells every tenth it crossed is held by test-progress.unit.spec.ts
    const run = await verify({
      ci: true,
      fake: {
        FAKE_LANES: '4',
        FAKE_FILES: '5',
        FAKE_NO_FILE_LINES: '2',
        FAKE_FILE_MS: '300'
      }
    });

    expect(run.exitCode).toBe(0);
    expect(run.stdout).not.toContain('count differs');

    expectRisingTenths(sharesOf(run.stdout));
  });

  test('streams every tool’s own output with -v, and prints no progress line', async () => {
    const run = await verify({ ci: true, fake: { FAKE_FILES: '3', FAKE_FILE_MS: '300' } }, '-v');

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toContain('(pass) tool output of file 3');
    expect(sharesOf(run.stdout)).toEqual([]);
  });

  test('shows a failure whole with its lane, then the log in a group', async () => {
    const run = await verify({ ci: true, fake: { FAKE_ERROR_LINES: '300' } });

    expect(run.exitCode).toBe(1);
    // Beyond the 150 lines it would be cut to outside CI: the first and the last of the error
    expect(run.stdout).toContain('error line 1\n');
    expect(run.stdout).toContain('error line 300\n');
    expect(run.stdout).not.toContain('more lines');
    expect(run.stdout).toContain('Quick lane, PostgreSQL 18: 3 spec files, 4 workers');
    expect(run.stdout).toContain('(fail) thing > fails here');

    // The log's path line, then its whole content in a collapsed group
    expect(run.stdout).toMatch(/Failed tests' full output: \S+failure\.log/);
    expect(run.stdout).toMatch(
      /::group::Failed tests' full output: \S+\nTHE WHOLE LOG\nof the failed run\n::endgroup::/
    );
  });
});

describe('verify in CI, with a step summary', () => {
  test('cuts a failure to 150 lines there, keeps the log line, and the job log whole', async () => {
    const summary = join(tempFolder(), 'summary.md');
    const run = await verify({
      ci: true,
      fake: { FAKE_ERROR_LINES: '300', GITHUB_STEP_SUMMARY: summary }
    });

    expect(run.exitCode).toBe(1);

    // The job's output holds the whole failure
    expect(run.stdout).toContain('error line 1\n');
    expect(run.stdout).toContain('error line 300\n');

    // The summary holds at most 150 lines of the failure's own text, then the log's path line
    const page = readFileSync(summary, 'utf8');
    const section = page.split('── Tests\n')[1] ?? '';
    const [failure = '', logLine = ''] = section.split('\n\nFailed tests');

    expect(failure.split('\n').length).toBeLessThanOrEqual(150);
    expect(failure).toContain('error line 1\n');
    expect(page).not.toContain('error line 300');
    expect(failure).toMatch(/… \d+ more lines/);
    expect(logLine).toMatch(/^' full output: \S+failure\.log/);
  });
});

describe('verify stopped during the count', () => {
  test('does not start the real run of the tests', async () => {
    // A count only run that lasts a while, and marks its start and the real run's in a folder
    const marks = tempFolder();
    const { main, root } = fakeRepository();
    const child = Bun.spawn([process.execPath, main, 'tests'], {
      cwd: root,
      env: {
        PATH: process.env.PATH ?? '',
        CI: 'true',
        FAKE_FILES: '3',
        FAKE_MARK_DIR: marks,
        FAKE_COUNT_MS: '3000'
      },
      stdin: 'ignore',
      stdout: 'ignore',
      stderr: 'ignore'
    });

    // Once the count runs, the signal that stops verify
    await eventually(() => expect(existsSync(join(marks, 'counting'))).toBe(true), {
      timeout: 15_000
    });
    child.kill('SIGTERM');
    const code = await child.exited;

    expect(code).toBe(143);
    expect(existsSync(join(marks, 'ran'))).toBe(false);
  }, 30_000);
});

describe('verify outside CI, piped', () => {
  test('prints no progress line and no tool output', async () => {
    const run = await verify({ ci: false, fake: { FAKE_FILES: '4', FAKE_FILE_MS: '750' } });

    expect(run.exitCode).toBe(0);
    expect(sharesOf(run.stdout)).toEqual([]);
    expect(run.stdout).not.toContain('% of spec files');
    expect(run.stdout).not.toContain('(pass)');
    expect(run.stdout).toMatch(/^ {2}✓ Tests +\S+$/m);
  });

  test('still trims a failure to the failing tests and 150 lines, log by path', async () => {
    const run = await verify({ ci: false, fake: { FAKE_ERROR_LINES: '300' } });

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toContain('error line 1\n');
    expect(run.stdout).not.toContain('error line 300\n');
    expect(run.stdout).toMatch(/… \d+ more lines: bun run verify tests -v shows everything/);
    expect(run.stdout).not.toContain('Quick lane, PostgreSQL 18');
    expect(run.stdout).toMatch(/Failed tests' full output: \S+failure\.log/);
    expect(run.stdout).not.toContain('::group::');
  });
});
