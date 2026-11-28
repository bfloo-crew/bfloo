// `bun run verify` in CI and outside it, as a program in a throwaway repository whose test script
// is a stand-in (test/fake-tests.ts): CI prints the checklist a pipe gets, and the progress of the
// run's spec files, across packages, by tenths of a total counted first; `-v` streams there too; a
// failure there is shown whole from the harness's results, with its lane, only the lanes that
// failed, then the log in a fenced group after the verdict and before `Everything:`, and cut to 150
// lines between failures, the log's path after them, on the step summary; each kind of failure the
// results hold, and a package with no results shown by its console; a count that could not be
// made, or that the run's announcements differ from, fails the Tests check with the reason or the
// lines; a signal during the count stops the run before the real one; outside CI, a pipe prints no
// progress lines and a failure is cut between failures, with the lane it ran in, and the log by
// its path; in CI, every line a test's message holds that GitHub would run as a command lies
// inside a fence, in the failure's report, with `-q` and with `-v`, and outside CI there is no
// fence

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

// Runs a failing verify in CI and says the token that fences its log in the group, or nothing
// when the log is not there between the two lines of a fence, `::group::` before and
// `::endgroup::` after, whole, its own `::endgroup::` and `::error` lines inside
async function fenceOfFailedRun(): Promise<string> {
  const run = await verify({ ci: true, fake: { FAKE_ERROR_LINES: '3' } });
  const fenced =
    /::group::Failed tests' full output: \S+\n::stop-commands::(\w+)\nTHE WHOLE LOG\nof the failed run\n::endgroup::\n::error file=a\.ts::annotation\n::\1::\n::endgroup::\n/.exec(
      run.stdout
    );
  return fenced?.[1] ?? '';
}

// What an output's lines say of workflow commands, as GitHub's runner reads them (a line is a
// command when it starts with `::` after any spaces): `bare` holds the lines that are one outside
// every fence and are not verify's own (a fence's two lines, the log group's title and its end),
// `inside` every line inside a fence, `fences` how many fences there are, `tokens` each
// fence's token, `held` the tokens a line inside its own fence holds, and `open` whether a fence
// is left unclosed
function commandsOf(output: string) {
  const bare: string[] = [];
  const inside: string[] = [];
  const tokens: string[] = [];
  const held: string[] = [];
  let token: string | undefined;
  for (const line of output.split('\n')) {
    if (token === undefined) {
      const opening = /^::stop-commands::([0-9a-f]{32})$/.exec(line)?.[1];
      if (opening !== undefined) {
        token = opening;
        tokens.push(opening);
      } else if (
        line.trimStart().startsWith('::') &&
        !line.startsWith("::group::Failed tests' full output: ") &&
        line !== '::endgroup::'
      ) {
        bare.push(line);
      }
    } else if (line === `::${token}::`) {
      token = undefined;
    } else {
      if (line.includes(token)) {
        held.push(token);
      }
      inside.push(line);
    }
  }
  return { bare, inside, fences: tokens.length, tokens, held, open: token !== undefined };
}

// Runs a failing verify whose failing test's error holds lines that are workflow commands, in the
// form given, and says what its output shows of them (`commandsOf`), with its exit code and text
async function commandsRun(ci: boolean, ...args: string[]) {
  const run = await verify(
    { ci, fake: { FAKE_ERROR_LINES: '3', FAKE_COMMAND_LINES: '1' } },
    ...args
  );
  return { exitCode: run.exitCode, stdout: run.stdout, ...commandsOf(run.stdout) };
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
    expect(run.stdout).toContain('✗ thing > fails here');
    expect(run.stdout).toContain('The count of spec files failed too: its run exited with code 1');
    expect(run.stdout.indexOf('✗ thing > fails here')).toBeLessThan(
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
    expect(run.stdout).toMatch(/^ {2}✗ Tests {8}3 passed, 1 failed +\S+$/m);
    expect(run.stdout).toContain('  @bfloo/fake-1   2 counted, 3 run');
    expect(run.stdout.indexOf('✗ thing > fails here')).toBeGreaterThan(-1);
    expect(run.stdout.indexOf('✗ thing > fails here')).toBeLessThan(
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
    // (`bun run --workspaces` writes each package's two streams to its standard output)
    expect(run.stdout).toContain('(pass) tool output of file 3');
    expect(sharesOf(run.stdout)).toEqual([]);
  });

  // The lanes of a failing run: the first two pass, the last, `Quick lane, PostgreSQL 18`, fails
  const THREE_LANES = { FAKE_LANES: '3', FAKE_FILES: '3', FAKE_ERROR_LINES: '300' };

  test('shows a failure whole with its lane, and nothing of the lanes that passed', async () => {
    const run = await verify({ ci: true, fake: THREE_LANES });

    expect(run.exitCode).toBe(1);
    // Beyond the 150 lines it would be cut to outside CI: the first and the last of the error
    expect(run.stdout).toContain('error line 1\n');
    expect(run.stdout).toContain('error line 300\n');
    expect(run.stdout).not.toContain('more lines');
    expect(run.stdout).not.toContain('more failure');
    expect(run.stdout).toContain(
      '@bfloo/fake-1\n  Quick lane, PostgreSQL 18: 3 spec files, 4 workers'
    );
    expect(run.stdout).toContain(
      '✗ thing > fails here\n    src/lane-3-file-3.unit.spec.ts:12:21\n'
    );

    // The lanes that passed leave nothing: not their line, their files, their counts or tests
    expect(run.stdout).not.toContain('Quick lane: 3 spec files');
    expect(run.stdout).not.toContain('Container lane');
    expect(run.stdout).not.toContain('(pass)');
    expect(run.stdout).not.toContain('src/lane-1-file-1');
    // The report is made from the harness's results, not the console's counts
    expect(run.stdout).not.toMatch(/^ {2}Ran /m);
  });

  test('puts the log in a collapsed group after the failure and the verdict, before Everything', async () => {
    const run = await verify({ ci: true, fake: THREE_LANES });

    const verdictAt = run.stdout.indexOf('1 of 2 checks failed');
    const failureAt = run.stdout.indexOf('✗ thing > fails here');
    const groupAt = run.stdout.indexOf('::group::');
    const everythingAt = run.stdout.indexOf('Everything: ');

    expect(verdictAt).toBeGreaterThan(-1);
    expect(verdictAt).toBeLessThan(failureAt);
    expect(failureAt).toBeLessThan(groupAt);
    expect(groupAt).toBeLessThan(everythingAt);
    // The group's title is the log's path: no line of the path besides it
    expect(run.stdout.match(/Failed tests' full output:/g)).toHaveLength(1);
    expect(run.stdout).toMatch(/^::group::Failed tests' full output: \S+failure\.log$/m);
  });

  test('fences the log so that nothing in it is a command, with a token made for each run', async () => {
    const [first, second] = await Promise.all([fenceOfFailedRun(), fenceOfFailedRun()]);

    // The log holds an `::endgroup::` and an `::error` line: both stay between the fence's lines
    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(second).toMatch(/^[0-9a-f]{32}$/);
    expect(first).not.toBe(second);
  });

  // The forms: the failure's report, `-q`'s, and `-v`'s streamed output with the fence's lines
  // printed before each tool starts and after it ends
  const COMMAND_FORMS = [
    { form: 'the normal form', args: [] },
    { form: '-q', args: ['-q'] },
    { form: '-v', args: ['-v'] }
  ];

  // (with `-v`, `bun run --workspaces` begins each streamed line with the package's name, so that
  // none starts with `::` and `bare` is empty whatever the fence does: the lines `inside` and the
  // fence left closed are what hold it there, and a tool that prints unprefixed lines is the one
  // the fence is for)
  test.each(COMMAND_FORMS)(
    'fences every line a test made that GitHub would run as a command, with $form',
    async ({ args }) => {
      const run = await commandsRun(true, ...args);

      // None lies outside a fence but verify's own lines, no fence is left open, and no line
      // inside a fence holds its token
      expect(run).toMatchObject({ exitCode: 1, bare: [], open: false, held: [] });
      expect(run.fences).toBeGreaterThan(0);

      // Every kind of line the stand-in wrote is inside one, the one it indented too (the report
      // indents each line, and `bun run --workspaces` begins each of a package's with its name,
      // so only what each says is compared)
      const said = run.inside.map((line) => line.replace(/^@bfloo\/fake-\d+ test: /, '').trim());

      expect(said).toEqual(
        expect.arrayContaining(['::error::x', '::add-mask::x', '::stop-commands::x', '::x::'])
      );

      // Not the token that the test's own `::stop-commands::x` and `::x::` hold
      expect(run.tokens).not.toContain('x');
    }
  );

  test.each(COMMAND_FORMS)('makes no fence outside CI, with $form', async ({ args }) => {
    const run = await commandsRun(false, ...args);

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toContain('::error::x');
    expect(run.fences).toBe(0);
  });

  test('closes the fence of a tool whose last line has no newline on a line of its own', async () => {
    const run = await verify({ ci: true, fake: { FAKE_NO_NEWLINE: '1' } }, '-v');

    expect(run.exitCode).toBe(0);
    // A fence's closing line follows nothing on its line: the tool's last words are before it
    // (`bun run --workspaces` ends a package's last line itself, so this holds the stand-in's
    // case only; a tool run by a bare `bun run` that ends without a newline is what the `\n`
    // before the closing line is for)
    expect(run.stdout).toContain('last words');
    expect(run.stdout).not.toMatch(/[^\n]::[0-9a-f]{32}::/);
    expect(commandsOf(run.stdout)).toMatchObject({ open: false });
  });

  test('keeps the log’s path line, and makes no group, with -q', async () => {
    const run = await verify({ ci: true, fake: { FAKE_ERROR_LINES: '3' } }, '-q');

    expect(run.exitCode).toBe(1);
    expect(run.stdout).not.toContain('::group::');
    expect(run.stdout.match(/Failed tests' full output: \S+failure\.log/g)).toHaveLength(1);
  });

  test('keeps the path line of a log that could not be read, and makes no group of it', async () => {
    const run = await verify({ ci: true, fake: { FAKE_ERROR_LINES: '3', FAKE_NO_LOG: '1' } });

    expect(run.exitCode).toBe(1);
    expect(run.stdout).not.toContain('::group::');
    expect(run.stdout).toMatch(/^ {2}Failed tests' full output: \S+failure\.log$/m);
  });

  test('prints the group after the summary of a verbose run, before Everything', async () => {
    const run = await verify({ ci: true, fake: { FAKE_ERROR_LINES: '3' } }, '-v');

    expect(run.exitCode).toBe(1);
    expect(run.stdout.match(/::group::/g)).toHaveLength(1);
    expect(run.stdout.indexOf('checks failed')).toBeLessThan(run.stdout.indexOf('::group::'));
    expect(run.stdout.indexOf('::group::')).toBeLessThan(run.stdout.indexOf('Everything: '));

    // A blank line sets the group apart from the summary above and from `Everything:` below
    const lines = run.stdout.split('\n');
    const start = lines.findIndex((line) => line.startsWith('::group::'));
    const end = lines.findIndex((line) => line.includes('Everything: '));

    expect(lines[start - 1]).toBe('');
    expect(lines[end - 1]).toBe('');
  });

  test('shows none of the console: no runner line, no count, no line of the harness’s end', async () => {
    const run = await verify({ ci: true, fake: { FAKE_ERROR_LINES: '3' } });

    expect(run.stdout).not.toContain('Exited with code');
    expect(run.stdout).not.toContain('Log of this failed run');
    expect(run.stdout).not.toContain('$ bun run --workspaces');
    expect(run.stdout).not.toContain('error: script "test" exited with code');
    expect(run.stdout).not.toContain('Ran 2 tests');
    expect(run.stdout).not.toContain('(fail) thing');
    expect(run.stdout).not.toContain('1 PostgreSQL suite skipped');
  });

  test('says each kind of failure the harness wrote: a file that failed to load, a lane with no report, a step', async () => {
    const run = await verify({
      ci: true,
      fake: { FAKE_ERROR_LINES: '2', FAKE_FAILURE_KINDS: 'test,load,no-report,step' }
    });

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toContain('✗ Build: The build failed: exit code 1');
    expect(run.stdout).toContain('✗ thing > fails here');
    expect(run.stdout).toContain('✗ src/broken-load.unit.spec.ts failed to load');
    expect(run.stdout).toContain('  # Unhandled error between tests');
    expect(run.stdout).toContain(
      "✗ Container lane ended without Bun's summary: a test may have ended the process"
    );
    expect(run.stdout).toContain(
      "    Bun wrote no report\n    Its output, but for its passing tests' lines:\n    src/a-exits.docker.spec.ts:"
    );
  });

  test('shows a package whose results file is missing by its console, never an empty failure', async () => {
    const run = await verify({ ci: true, fake: { FAKE_ERROR_LINES: '3', FAKE_NO_JSON: '1' } });

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toMatch(
      /@bfloo\/fake-1\n\n {2}✗ No results to show: its failed run wrote a log but no results file\n/
    );
    expect(run.stdout).toContain("    Its output, but for its passing tests' lines:");
    expect(run.stdout).toContain('    error line 3');
    expect(run.stdout).toContain('    (fail) thing > fails here');
    expect(run.stdout).not.toContain('(pass)');
    expect(run.stdout).not.toContain('Exited with code');
  });

  test('says why a results file is refused, and shows the console', async () => {
    const run = await verify({ ci: true, fake: { FAKE_ERROR_LINES: '3', FAKE_BAD_JSON: '1' } });

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toMatch(
      /✗ No results to show: its results file \S+failures\.json .*version 2/
    );
    expect(run.stdout).toContain('    error line 3');
  });

  test('fences the whole report, so no line a test wrote is a command', async () => {
    const run = await verify({
      ci: true,
      fake: {
        FAKE_ERROR_LINES: '2',
        FAKE_COMMAND_LINES: '1',
        FAKE_FAILURE_KINDS: 'test,load,no-report'
      }
    });

    const { bare, open } = commandsOf(run.stdout);

    expect(bare).toEqual([]);
    expect(open).toBe(false);
    expect(run.stdout).toContain('✗ thing > fails here ::error::x');
  });

  test('shows the lines of source around the place the results name', async () => {
    const run = await verify({
      ci: true,
      fake: { FAKE_ERROR_LINES: '2', FAKE_SOURCE: '1' }
    });

    // The six lines up to the place's line 12, then a caret under its column 21
    expect(run.stdout).toContain('\n     7 | source line 7\n');
    expect(run.stdout).toContain('\n    12 | source line 12\n');
    expect(run.stdout).toContain(`\n${' '.repeat(2 + 2 + 2 + 3 + 20)}^\n`);
    expect(run.stdout).not.toContain('source line 13');
  });
});

describe('verify in CI, with a step summary', () => {
  test('cuts the failures to 150 lines there, between them, keeps the log line, and the job log whole', async () => {
    const summary = join(tempFolder(), 'summary.md');
    const run = await verify({
      ci: true,
      fake: {
        FAKE_ERROR_LINES: '40',
        FAKE_FAILED_TESTS: '10',
        GITHUB_STEP_SUMMARY: summary
      }
    });

    expect(run.exitCode).toBe(1);

    // The job's output holds every failure whole
    expect(run.stdout.match(/^ {4}error line 40$/gm)).toHaveLength(10);
    expect(run.stdout).not.toContain('more failure');

    // The summary holds at most 150 lines of the failures' own text: some of them whole, the rest
    // named one line each, then the log's path line (the page is not indented as the screen is)
    const page = readFileSync(summary, 'utf8');
    const section = page.split('── Tests\n')[1] ?? '';
    const [failure = '', logLine = ''] = section.split('\n\nFailed tests');
    const shown = failure.match(/^ {2}error line 40$/gm)?.length ?? 0;

    expect(failure.split('\n').length).toBeLessThanOrEqual(150);
    expect(shown).toBeGreaterThan(0);
    expect(shown).toBeLessThan(10);
    expect(failure.match(/^ {2}error line 1$/gm)).toHaveLength(shown);
    expect(failure).toContain(`${10 - shown} more failure`);
    expect(failure).toContain('✗ thing > fails here 10  src/lane-1-file-1.unit.spec.ts:12:21');
    expect(logLine).toMatch(/^' full output: \S+failure\.log/);
  });
});

describe('verify in CI, with a text that holds a Markdown fence', () => {
  test('fences the step summary with more backticks than any line in it holds', async () => {
    const summary = join(tempFolder(), 'summary.md');
    const run = await verify({
      ci: true,
      fake: { FAKE_ERROR_LINES: '2', FAKE_FENCE_LINES: '1', GITHUB_STEP_SUMMARY: summary }
    });

    expect(run.exitCode).toBe(1);

    // The page's block opens and closes with five backticks, the longest run in it being four
    const page = readFileSync(summary, 'utf8');

    expect(page).toStartWith('`````\n');
    expect(page).toEndWith('\n`````\n');
    expect(page).toContain('\n  ````\n');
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

  test('cuts the failures to 150 lines between them, naming the rest, log by path', async () => {
    const run = await verify({
      ci: false,
      fake: { FAKE_ERROR_LINES: '40', FAKE_FAILED_TESTS: '10' }
    });

    const shown = run.stdout.match(/^ {4}error line 40$/gm)?.length ?? 0;

    expect(run.exitCode).toBe(1);
    expect(shown).toBeGreaterThan(0);
    expect(shown).toBeLessThan(10);
    // Each failure shown is whole, and each left out is named
    expect(run.stdout.match(/^ {4}error line 1$/gm)).toHaveLength(shown);
    expect(run.stdout).toContain(`${10 - shown} more failure`);
    expect(run.stdout).toContain('✗ thing > fails here 10  src/lane-1-file-1.unit.spec.ts:12:21');
    // The lane it ran in is shown outside CI too
    expect(run.stdout).toContain('Quick lane: 1 spec file, 4 workers');
    expect(run.stdout).toMatch(/Failed tests' full output: \S+failure\.log/);
    expect(run.stdout).not.toContain('::group::');
  });

  test('shows one failure whole outside CI, however long its error', async () => {
    const run = await verify({ ci: false, fake: { FAKE_ERROR_LINES: '300' } });

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toContain('  error line 1\n');
    expect(run.stdout).toContain('  error line 300\n');
    expect(run.stdout).not.toContain('more failure');
    expect(run.stdout).not.toContain('more lines');
  });

  test('shows a failure on a later lane, after lanes of passing tests that would fill 150 lines', async () => {
    // Four lanes of twenty files: the first three pass, with three lines a file in the stand-in's
    // output, 180 lines before the lane that fails
    const run = await verify({
      ci: false,
      fake: { FAKE_LANES: '4', FAKE_FILES: '20', FAKE_ERROR_LINES: '10' }
    });

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toContain('Container lane, PostgreSQL 18: 20 spec files, 4 workers');
    expect(run.stdout).toContain('error line 10\n');
    expect(run.stdout).toContain('✗ thing > fails here');
    expect(run.stdout).not.toContain('more lines');
    expect(run.stdout).not.toContain('(pass)');
    expect(run.stdout).not.toContain('Quick lane: ');
  });
});
