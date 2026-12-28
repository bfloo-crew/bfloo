// The log the test script keeps of a failed run, on throwaway projects: written for a failing test
// and for a run that fails with no test's name, never for a passing run, its path the script's last
// line and in verify's progress file, the whole output of the failed lane in it, the folder pruned,
// two runs never overwriting each other; a lane a test ended with exit code 0, which fails; and
// the count only run (BFLOO_TEST_COUNT_ONLY), which announces its files and ends; one lane alone
// (BFLOO_TEST_LANE: refused values, its files announced, the binary built only for a binary spec in
// the lane) and a part with nothing to run, which announces 0 files; and the JUnit
// report each lane is asked for, its flags refused and its folder removed; and what the log says of
// each lane's result (runner/lane-result.ts): failed tests, files that failed to load, files with
// no tests, a lane with no report and one with a refused report; and the JSON of the run's failures
// written beside the log (runner/failure-json.ts), with its progress line; and the environment the
// tests get (no `GITHUB_ACTIONS`, no `GIT_` variable of a git hook). No spec here
// starts a container, so it runs in the quick lane; the script's other behaviour is in
// run.docker.spec.ts

import { describe, expect, test } from 'bun:test';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync
} from 'node:fs';
import { join } from 'node:path';

import { eventually } from './eventually.ts';
import { createRepo, git } from './git.ts';
import { FAILURE_LOG_FOLDER, KEPT_LOGS, logName } from './runner/failure-log.ts';
import { tempFolder } from './temp-folder.ts';
import { project } from './test/project.fixtures.ts';
import { RUN_SCRIPT, SLOW, testScript } from './test/run-script.fixtures.ts';

// A spec with a test that passes, and one that fails, in a suite
const FAILING_SPEC =
  "import { describe, expect, test } from 'bun:test';\n" +
  "describe('outer', () => {\n" +
  "  test('passes', () => { expect(1).toBe(1); });\n" +
  "  test('breaks here', () => { expect(1).toBe(2); });\n" +
  '});\n';

// A spec that passes
const PASSING_SPEC =
  "import { expect, test } from 'bun:test';\n" + "test('fine', () => { expect(1).toBe(1); });\n";

// A spec that prints a long output before it fails, the first and the last lines marked, as a
// failed test with a long output is, which the report of a failed check cuts to its first lines
const LOUD_SPEC =
  "import { expect, test } from 'bun:test';\n" +
  "test('says a lot', () => {\n" +
  "  for (let line = 0; line < 400; line += 1) { console.log(line === 399 ? 'LAST LINE' : `noise ${line}`); }\n" +
  '  expect(1).toBe(2);\n' +
  '});\n';

// A spec that fails to load, so the run fails with no failed test to name
const BROKEN_SPEC = "import { missing } from './nowhere.ts';\nmissing();\n";

// The environment of a nested run of two or more files where one fails to load, and the spec reads
// where its console block was paired: one worker, so Bun prints each file's output in order and the
// block sits under its own file's header. With several workers Bun may print it under another
// file's, which `pairBlocks` (runner/lane-result.ts) rightly refuses to pair
const ONE_WORKER = { BFLOO_TEST_WORKERS: '1' };

// The files a run left in a project's logs folder with an extension, as their names
function filesOf(folder: string, extension: '.log' | '.json'): string[] {
  const logs = join(folder, FAILURE_LOG_FOLDER);
  return existsSync(logs)
    ? readdirSync(logs)
        .filter((name) => name.endsWith(extension))
        .sort()
    : [];
}

// The logs a run left in a project's logs folder, as their names
function logsOf(folder: string): string[] {
  return filesOf(folder, '.log');
}

// The JSONs of failures a run left beside its logs, as their names
function jsonsOf(folder: string): string[] {
  return filesOf(folder, '.json');
}

// The JSON of failures the one failed run of a project left, read
function theFailures(folder: string): unknown {
  const [name = ''] = jsonsOf(folder);
  return JSON.parse(readFileSync(join(folder, FAILURE_LOG_FOLDER, name), 'utf8'));
}

// Fills a project's logs folder with old logs, one for each minute of an hour in January, a JSON
// of failures beside each when asked, and gives the logs' names, the oldest first
function writeOldLogs(folder: string, count: number, withJson = false): string[] {
  const logs = join(folder, FAILURE_LOG_FOLDER);
  mkdirSync(logs);
  const names = Array.from({ length: count }, (_, minute) =>
    logName(new Date(Date.UTC(2026, 0, 1, 8, minute)), 'old', 1)
  );
  for (const name of names) {
    writeFileSync(join(logs, name), 'old log\n');
    if (withJson) {
      writeFileSync(join(logs, name.replace(/\.log$/, '.json')), '{ "old": true }\n');
    }
  }
  return names;
}

// The text of the one log a project holds
function theLog(folder: string): string {
  const [name = ''] = logsOf(folder);
  return readFileSync(join(folder, FAILURE_LOG_FOLDER, name), 'utf8');
}

describe('the test script, on a failing run', () => {
  test(
    'writes a log that names the failed test with its suite and its spec file',
    async () => {
      const folder = project({ 'src/a.unit.spec.ts': FAILING_SPEC });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(1);
      expect(logsOf(folder)).toHaveLength(1);
      expect(theLog(folder)).toContain(
        'Quick lane:\n  Failed tests (1):\n    src/a.unit.spec.ts\n      outer > breaks here  (src/a.unit.spec.ts:4:41)\n'
      );
      // The lane's output was shown as it came, not only kept
      expect(run.stderr + run.stdout).toContain('breaks here');
    },
    SLOW
  );

  test(
    'says the log path as its last line',
    async () => {
      const folder = project({ 'src/a.unit.spec.ts': FAILING_SPEC });

      const run = await testScript(folder);

      const [name = ''] = logsOf(folder);

      expect(run.stderr.trimEnd().split('\n').at(-1)).toBe(
        `Log of this failed run: ${join(folder, FAILURE_LOG_FOLDER, name)}`
      );
    },
    SLOW
  );

  test(
    'holds the whole output of the lane, not a cut of it',
    async () => {
      const folder = project({ 'src/a.unit.spec.ts': LOUD_SPEC });

      await testScript(folder);

      const text = theLog(folder);

      expect([text.includes('noise 0\n'), text.includes('LAST LINE\n')]).toEqual([true, true]);
      expect(text).toContain('(fail) says a lot');
    },
    SLOW
  );

  test(
    'holds the lane that failed and its command, the package, the workers and the order',
    async () => {
      const folder = project({
        'package.json': '{ "name": "@bfloo/fixture", "private": true }\n',
        'src/a.unit.spec.ts': FAILING_SPEC
      });

      await testScript(folder, [], { BFLOO_TEST_WORKERS: '2' });

      const text = theLog(folder);

      expect(text).toContain('Package: @bfloo/fixture');
      expect(text).toContain('Workers: 2 in the quick lane');
      expect(text).toContain("Order: the files' own order");
      expect(text).toMatch(/Quick lane: failed, exit code 1\n {2}Command: .*bun test .*--isolate/);
    },
    SLOW
  );

  test(
    'names the seed of a random order',
    async () => {
      const folder = project({ 'src/a.unit.spec.ts': FAILING_SPEC });

      await testScript(folder, ['--seed=424242']);

      expect(theLog(folder)).toContain('Order: random, seed 424242');
    },
    SLOW
  );

  test(
    'logs the lane that failed, whole, and the one that passed as passed, when only one fails',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts': FAILING_SPEC,
        'src/b.docker.spec.ts': PASSING_SPEC.replace('fine', 'container fine')
      });

      await testScript(folder);

      const text = theLog(folder);

      expect(text).toContain('Quick lane: failed, exit code 1');
      expect(text).toContain('Container lane: passed');
      expect(text).not.toContain('===== Container lane');
    },
    SLOW
  );

  test(
    'writes a log for a run that fails with no failed test, holding what it printed',
    async () => {
      const folder = project({ 'src/a.unit.spec.ts': BROKEN_SPEC });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(1);
      expect(theLog(folder)).not.toContain('Failed tests');
      expect(theLog(folder)).toContain('===== Quick lane: its whole output =====');
      expect(theLog(folder)).toContain('nowhere.ts');
    },
    SLOW
  );

  test(
    'writes the log all the same where git is not on the PATH, the commit unknown',
    async () => {
      const folder = project({ 'src/a.unit.spec.ts': FAILING_SPEC });
      const bin = tempFolder();
      symlinkSync(process.execPath, join(bin, 'bun'));

      const run = await testScript(folder, [], { PATH: bin });

      expect(run.exitCode).toBe(1);
      expect(theLog(folder)).toContain('Commit: unknown, not a git repository');
    },
    SLOW
  );

  test(
    'writes a log when the build fails, with what the build printed',
    async () => {
      const folder = project({
        'package.json':
          '{ "name": "fixture", "private": true, "scripts": { "build": "echo BUILD BROKE; exit 3" } }\n',
        'src/a.binary.spec.ts': PASSING_SPEC
      });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(1);
      expect(theLog(folder)).toContain('Build: failed, exit code 3');
      expect(theLog(folder)).toContain('BUILD BROKE');
      expect(run.stderr.trimEnd().split('\n').at(-1)).toStartWith('Log of this failed run: ');
    },
    SLOW
  );

  test(
    'holds what a built binary that does not start printed',
    async () => {
      const folder = project({
        'package.json':
          '{ "name": "fixture", "private": true, "scripts": { "build": "mkdir -p dist && printf \'#!/bin/sh\\\\necho BOOM >&2\\\\nexit 1\\\\n\' > dist/bfloo && chmod +x dist/bfloo" } }\n',
        'src/a.binary.spec.ts': PASSING_SPEC
      });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(1);
      expect(theLog(folder)).toContain('Built binary: failed');
      expect(theLog(folder)).toContain('BOOM');
    },
    SLOW
  );

  test(
    'logs a failing container lane whole, and a passing quick lane as passed',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts': PASSING_SPEC.replace('fine', 'quick fine'),
        'src/b.docker.spec.ts': FAILING_SPEC.replace('breaks here', 'container breaks')
      });

      await testScript(folder);

      const text = theLog(folder);

      expect(text).toContain('Quick lane: passed');
      expect(text).toContain('Container lane: failed, exit code 1');
      expect(text).toContain('===== Container lane: its whole output =====');
      expect(text).toContain('(fail) outer > container breaks');
      expect(text).not.toContain('===== Quick lane');
      expect(text).not.toContain('quick fine');
    },
    SLOW
  );

  test(
    'writes a log when CI has no Docker for the PostgreSQL specs',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts':
          "import { describePostgres } from '@bfloo/test-harness';\n" +
          "describePostgres('db', () => {});\n"
      });

      const run = await testScript(folder, [], {
        CI: 'true',
        DOCKER_HOST: 'unix:///nonexistent/docker.sock'
      });

      expect(run.exitCode).toBe(1);
      expect(theLog(folder)).toContain('the run needs Docker');
    },
    SLOW
  );

  test(
    'notes the log path for verify, as the package, failure-log and the path',
    async () => {
      const folder = project({
        'package.json': '{ "name": "@bfloo/fixture", "private": true }\n',
        'src/a.unit.spec.ts': FAILING_SPEC
      });
      const progress = join(tempFolder(), 'progress.txt');

      await testScript(folder, [], { BFLOO_TEST_PROGRESS: progress });

      const [name = ''] = logsOf(folder);

      expect(readFileSync(progress, 'utf8').split('\n')).toContain(
        `@bfloo/fixture\tfailure-log\t${join(folder, FAILURE_LOG_FOLDER, name)}`
      );
    },
    SLOW
  );

  test(
    'writes the log at the repository root, with the commit and whether the tree is dirty',
    async () => {
      const repo = createRepo();
      mkdirSync(join(repo, 'packages', 'fixture', 'src'), { recursive: true });
      const folder = join(repo, 'packages', 'fixture');
      writeFileSync(join(folder, 'src', 'a.unit.spec.ts'), FAILING_SPEC);
      // The logs' folder ignored, as in the repository, so the first run's log never makes the
      // second run's tree dirty: only the changed file does
      writeFileSync(join(repo, '.gitignore'), `${FAILURE_LOG_FOLDER}/\n`);
      git(repo, 'add', '.');
      git(repo, 'commit', '--message', 'a fixture', '--no-gpg-sign');
      const commit = git(repo, 'rev-parse', '--short', 'HEAD').trim();

      await testScript(folder);
      writeFileSync(join(repo, 'changed.txt'), 'not committed');
      await testScript(folder);

      expect(logsOf(folder)).toEqual([]);

      // Each log's commit line, sorted, as the two runs of one second have no order a name gives
      const commits = readdirSync(join(repo, FAILURE_LOG_FOLDER))
        .filter((name) => name.endsWith('.log'))
        .map((name) => readFileSync(join(repo, FAILURE_LOG_FOLDER, name), 'utf8'))
        .map((text) => /^Commit: (.*)$/m.exec(text)?.[1])
        .sort();

      expect(commits).toEqual([`${commit}, clean`, `${commit}, with uncommitted changes`]);
    },
    SLOW * 2
  );
});

describe('the test script, on a passing run', () => {
  test(
    'writes no log and says nothing of one',
    async () => {
      const folder = project({ 'src/a.unit.spec.ts': PASSING_SPEC });
      const progress = join(tempFolder(), 'progress.txt');

      const run = await testScript(folder, [], { BFLOO_TEST_PROGRESS: progress });

      expect(run.exitCode).toBe(0);
      expect(existsSync(join(folder, FAILURE_LOG_FOLDER))).toBe(false);
      expect(run.stdout + run.stderr).not.toContain('Log of this failed run');
      expect(readFileSync(progress, 'utf8')).not.toContain('failure-log');
      expect(readFileSync(progress, 'utf8')).not.toContain('\tfailures\t');
      expect(jsonsOf(folder)).toEqual([]);
    },
    SLOW
  );
});

describe("the test script, writing the JSON of a failed run's failures", () => {
  test(
    'writes it beside the log, under the log name with the extension .json, and says its path',
    async () => {
      const folder = project({
        'package.json': '{ "name": "@bfloo/fixture", "private": true }\n',
        'src/a.unit.spec.ts': FAILING_SPEC
      });
      const progress = join(tempFolder(), 'progress.txt');

      await testScript(folder, [], { BFLOO_TEST_PROGRESS: progress });

      const [log = ''] = logsOf(folder);
      const json = join(folder, FAILURE_LOG_FOLDER, log.replace(/\.log$/, '.json'));

      expect(jsonsOf(folder)).toEqual([log.replace(/\.log$/, '.json')]);
      expect(readFileSync(progress, 'utf8').split('\n')).toContain(
        `@bfloo/fixture\tfailures\t${json}`
      );
    },
    SLOW
  );

  test(
    "holds the package, and the lane's line, exit code and failed tests with their place",
    async () => {
      const folder = project({
        'package.json': '{ "name": "@bfloo/fixture", "private": true }\n',
        'src/a.unit.spec.ts': FAILING_SPEC
      });

      await testScript(folder, [], { BFLOO_TEST_WORKERS: '2' });

      const failures = theFailures(folder);

      expect(failures).toMatchObject({
        version: 1,
        package: { name: '@bfloo/fixture', folder: '.' },
        steps: [],
        lanes: [
          {
            name: 'Quick lane',
            line: 'Quick lane: 1 spec file, 2 workers',
            exitCode: 1,
            failed: [
              {
                file: 'src/a.unit.spec.ts',
                describes: ['outer'],
                name: 'breaks here',
                type: 'AssertionError',
                place: { file: 'src/a.unit.spec.ts', line: 4, column: 41 }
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
      });
    },
    SLOW
  );

  test(
    "says the package's folder relative to the repository's root",
    async () => {
      const repo = createRepo();
      mkdirSync(join(repo, 'packages', 'fixture', 'src'), { recursive: true });
      const folder = join(repo, 'packages', 'fixture');
      writeFileSync(join(folder, 'src', 'a.unit.spec.ts'), FAILING_SPEC);

      await testScript(folder);

      const [name = ''] = jsonsOf(repo);

      expect(name).not.toBe('');
      expect(JSON.parse(readFileSync(join(repo, FAILURE_LOG_FOLDER, name), 'utf8'))).toMatchObject({
        package: { folder: 'packages/fixture' }
      });
    },
    SLOW
  );

  test(
    'says a file that failed to load, with the console block for it',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts': PASSING_SPEC,
        'src/b.unit.spec.ts': BROKEN_SPEC
      });

      await testScript(folder, [], ONE_WORKER);

      const failures = theFailures(folder);

      expect(failures).toMatchObject({
        lanes: [
          {
            name: 'Quick lane',
            exitCode: 1,
            failed: [],
            loadFailures: [{ file: 'src/b.unit.spec.ts' }],
            noTests: []
          }
        ]
      });
      expect(JSON.stringify(failures)).toContain('# Unhandled error between tests');
    },
    SLOW
  );

  test(
    "says a step that is no lane by its name, exit code and the script's sentence",
    async () => {
      const folder = project({
        'src/a.unit.spec.ts':
          "import { describePostgres } from '@bfloo/test-harness';\n" +
          "describePostgres('db', () => {});\n"
      });

      await testScript(folder, [], { CI: 'true', DOCKER_HOST: 'unix:///nonexistent/docker.sock' });

      const failures = theFailures(folder);

      expect(failures).toMatchObject({
        steps: [{ name: 'Docker', exitCode: 1 }],
        lanes: []
      });
      expect(JSON.stringify(failures)).toContain('the run needs Docker');
    },
    SLOW
  );

  test(
    'is the same run as its log: one run leaves one of each',
    async () => {
      const folder = project({ 'src/a.unit.spec.ts': FAILING_SPEC });

      await Promise.all([testScript(folder), testScript(folder)]);

      expect(logsOf(folder).map((name) => name.replace(/\.log$/, ''))).toEqual(
        jsonsOf(folder).map((name) => name.replace(/\.json$/, ''))
      );
    },
    SLOW
  );

  test(
    'is pruned with its log: the newest runs stay as pairs and the older go as pairs',
    async () => {
      const folder = project({ 'src/a.unit.spec.ts': FAILING_SPEC });
      writeOldLogs(folder, KEPT_LOGS + 4, true);

      await testScript(folder);

      const logs = logsOf(folder);

      expect(logs).toHaveLength(KEPT_LOGS);
      expect(jsonsOf(folder)).toEqual(logs.map((name) => name.replace(/\.log$/, '.json')));
    },
    SLOW
  );
});

// A spec that fails unless GITHUB_ACTIONS is unset in the tests' environment
const NO_GITHUB_ACTIONS_SPEC =
  "import { expect, test } from 'bun:test';\n" +
  "test('GITHUB_ACTIONS is not set', () => { expect(process.env.GITHUB_ACTIONS).toBeUndefined(); });\n";

describe("the test script, run with GitHub's GITHUB_ACTIONS in its environment", () => {
  test(
    'keeps it out of the tests, so a spec that asserts it is unset passes',
    async () => {
      const folder = project({ 'src/a.unit.spec.ts': NO_GITHUB_ACTIONS_SPEC });

      const run = await testScript(folder, [], { GITHUB_ACTIONS: 'true' });

      expect(run.exitCode).toBe(0);
    },
    SLOW
  );

  test(
    "shows a failure in Bun's plain form, with none of GitHub's groups or annotations",
    async () => {
      const folder = project({ 'src/a.unit.spec.ts': FAILING_SPEC });

      const run = await testScript(folder, [], { GITHUB_ACTIONS: 'true' });

      const output = run.stdout + run.stderr;

      expect(run.exitCode).toBe(1);
      expect(output).toContain('breaks here');
      expect(output.match(/::(group|error|endgroup)/g)).toBeNull();
      expect(theLog(folder).match(/::(group|error|endgroup)/g)).toBeNull();
    },
    SLOW
  );
});

// A spec that fails unless git, run in the project's folder, finds the project's own repository:
// the project's folder with `.git`, whatever repository the script's environment pointed at
const OWN_REPOSITORY_SPEC =
  "import { expect, test } from 'bun:test';\n" +
  "test('git finds the folder\\'s own repository', () => {\n" +
  "  const run = Bun.spawnSync(['git', 'rev-parse', '--absolute-git-dir'], { cwd: process.cwd() });\n" +
  "  expect(run.stdout.toString().trim()).toBe(process.cwd() + '/.git');\n" +
  '});\n';

// A spec that fails unless no `GIT_` variable reaches the tests
const NO_GIT_VARIABLES_SPEC =
  "import { expect, test } from 'bun:test';\n" +
  "test('no GIT_ variable is set', () => {\n" +
  "  expect(Object.keys(process.env).filter((name) => name.startsWith('GIT_'))).toEqual([]);\n" +
  '});\n';

describe("the test script, run inside a git hook, with git's variables in its environment", () => {
  test(
    "keeps them out of the tests, so a spec's git finds the folder's own repository",
    async () => {
      // 1. A project that is a repository, and another repository the hook's variables name
      const folder = project({ 'src/a.unit.spec.ts': OWN_REPOSITORY_SPEC });
      git(folder, 'init', '--quiet');
      const hook = createRepo('hook');

      // 2. The script run with the variables a hook exports, of the other repository
      const run = await testScript(folder, [], {
        GIT_DIR: join(hook, '.git'),
        GIT_WORK_TREE: hook,
        GIT_INDEX_FILE: join(hook, '.git', 'index')
      });

      expect(run.exitCode).toBe(0);
    },
    SLOW
  );

  test(
    'keeps every GIT_ variable out of the tests, those that locate no repository too',
    async () => {
      const folder = project({ 'src/a.unit.spec.ts': NO_GIT_VARIABLES_SPEC });

      const run = await testScript(folder, [], {
        GIT_DIR: join(folder, '.git'),
        GIT_AUTHOR_DATE: '2000-01-01T00:00:00Z',
        GIT_CONFIG_PARAMETERS: "'commit.gpgsign=false'"
      });

      expect(run.exitCode).toBe(0);
    },
    SLOW
  );
});

// A spec whose test ends the whole process with exit code 0, as a test that calls
// `process.exit(0)` does
const EXITING_SPEC =
  "import { test } from 'bun:test';\n" + "test('ends the process', () => { process.exit(0); });\n";

describe('the test script, on a lane that a test ended with exit code 0', () => {
  test(
    'fails the run, says why on stderr and holds the sentence in the log',
    async () => {
      // Two container lane files, run one at a time: the second's test ends the process
      const folder = project({
        'src/a.docker.spec.ts': PASSING_SPEC,
        'src/b.docker.spec.ts': EXITING_SPEC
      });
      const sentence =
        "Container lane ended without Bun's summary: a test may have ended the process";

      const run = await testScript(folder);

      expect(run.exitCode).toBe(1);
      expect(run.stderr).toContain(sentence);
      expect(theLog(folder)).toContain(sentence);

      // The result's console, which `verify` prints under a heading, is Bun's own: the sentence is
      // in the log and the result's `sentence`, never in the console
      const failures = theFailures(folder);

      expect(failures).toMatchObject({
        lanes: [{ name: 'Container lane', sentence, console: expect.any(String) }]
      });
      expect(failures).toMatchObject({
        lanes: [{ console: expect.not.stringContaining(sentence) }]
      });
    },
    SLOW
  );

  test(
    'passes a lane in which a test name pattern matches nothing',
    async () => {
      const folder = project({ 'src/a.unit.spec.ts': PASSING_SPEC });

      const run = await testScript(folder, ['-t', 'matches nothing']);

      expect(run.exitCode).toBe(0);
      expect(run.stderr).not.toContain('ended without Bun');
      expect(existsSync(join(folder, FAILURE_LOG_FOLDER))).toBe(false);
    },
    SLOW
  );
});

describe('the test script, keeping the logs', () => {
  test(
    'keeps the newest logs and removes the older ones',
    async () => {
      const folder = project({ 'src/a.unit.spec.ts': FAILING_SPEC });
      const old = writeOldLogs(folder, KEPT_LOGS + 4);

      await testScript(folder);

      const left = logsOf(folder);

      expect(left).toHaveLength(KEPT_LOGS);
      expect(left).not.toContain(old[0]);
      expect(left.filter((name) => !old.includes(name))).toHaveLength(1);
    },
    SLOW
  );

  test(
    'never overwrites a log when two runs fail at once',
    async () => {
      const folder = project({ 'src/a.unit.spec.ts': FAILING_SPEC });

      const runs = await Promise.all([testScript(folder), testScript(folder)]);

      expect(runs.map((run) => run.exitCode)).toEqual([1, 1]);
      expect(logsOf(folder)).toHaveLength(2);
    },
    SLOW
  );
});

// The lines a progress file holds that announce files, as the package's name, `files` and a number
function announcementsIn(progress: string): string[] {
  return readFileSync(progress, 'utf8')
    .split('\n')
    .filter((line) => line.includes('\tfiles\t'));
}

// A spec whose one test kills the worker process it runs in, as a crash does
const KILLING_SPEC =
  "import { test } from 'bun:test';\n" +
  "test('kills its own worker', () => { process.kill(process.pid, 'SIGKILL'); });\n";

describe('the test script, writing its lanes into the progress file', () => {
  test(
    'writes one lane line for the quick lane, with the files the lane was given',
    async () => {
      const folder = project({
        'package.json': '{ "name": "@bfloo/fixture", "private": true }\n',
        'src/a.unit.spec.ts': PASSING_SPEC,
        'src/b.unit.spec.ts': PASSING_SPEC
      });
      const progress = join(tempFolder(), 'progress.txt');

      const run = await testScript(folder, [], { BFLOO_TEST_PROGRESS: progress });
      const lines = readFileSync(progress, 'utf8').split('\n');

      expect({
        exitCode: run.exitCode,
        lanes: lines.filter((line) => line.includes('\tlane\t')),
        last: lines.at(-2)
      }).toEqual({
        exitCode: 0,
        lanes: ['@bfloo/fixture\tlane\t2'],
        last: '@bfloo/fixture\tlane\t2'
      });
    },
    SLOW
  );

  test(
    'writes the lane line after every file line, naming all its files, when a test kills its worker',
    async () => {
      const folder = project({
        'package.json': '{ "name": "@bfloo/fixture", "private": true }\n',
        'src/a.unit.spec.ts': PASSING_SPEC,
        'src/b.unit.spec.ts': PASSING_SPEC,
        'src/c.unit.spec.ts': PASSING_SPEC,
        'src/d.unit.spec.ts': KILLING_SPEC
      });
      const progress = join(tempFolder(), 'progress.txt');

      const run = await testScript(folder, [], {
        BFLOO_TEST_PROGRESS: progress,
        BFLOO_TEST_WORKERS: '3'
      });
      const lines = readFileSync(progress, 'utf8').split('\n').filter(Boolean);
      const laneAt = lines.findIndex((line) => line.includes('\tlane\t'));

      expect({
        failed: run.exitCode !== 0,
        lanes: lines.filter((line) => line.includes('\tlane\t')),
        filesBeforeLane:
          lines.slice(0, laneAt).filter((line) => line.endsWith('\tfile')).length > 0,
        filesAfterLane: lines.slice(laneAt + 1).filter((line) => line.endsWith('\tfile'))
      }).toEqual({
        failed: true,
        lanes: ['@bfloo/fixture\tlane\t4'],
        filesBeforeLane: true,
        filesAfterLane: []
      });
    },
    SLOW
  );

  test(
    'writes one lane line, with its files, when a signal stops the lane',
    async () => {
      // A spec that writes a marker and waits, so the signal comes while the lane runs
      const folder = project({
        'package.json': '{ "name": "@bfloo/fixture", "private": true }\n',
        'src/a.unit.spec.ts':
          "import { test } from 'bun:test';\n" +
          "import { writeFileSync } from 'node:fs';\n" +
          "test('waits', async () => { writeFileSync('started', 'x'); await Bun.sleep(10_000); });\n"
      });
      const progress = join(tempFolder(), 'progress.txt');
      const script = Bun.spawn([RUN_SCRIPT], {
        cwd: folder,
        env: { PATH: process.env.PATH ?? '', BFLOO_TEST_PROGRESS: progress },
        stdout: 'ignore',
        stderr: 'ignore'
      });
      await eventually(() => readFileSync(join(folder, 'started'), 'utf8'), { timeout: 20_000 });

      script.kill('SIGTERM');
      const exitCode = await script.exited;
      const lanes = readFileSync(progress, 'utf8')
        .split('\n')
        .filter((line) => line.includes('\tlane\t'));

      expect({ exitCode, lanes }).toEqual({ exitCode: 143, lanes: ['@bfloo/fixture\tlane\t1'] });
    },
    SLOW
  );
});

describe('the test script, only counting its files', () => {
  test(
    'exits 0 and announces the files a real run announces, with no test run',
    async () => {
      const folder = project({
        'package.json': '{ "name": "@bfloo/fixture", "private": true }\n',
        'src/a.unit.spec.ts': PASSING_SPEC,
        'src/b.unit.spec.ts': PASSING_SPEC
      });
      const counted = join(tempFolder(), 'counted.txt');
      const real = join(tempFolder(), 'real.txt');

      const count = await testScript(folder, [], {
        BFLOO_TEST_COUNT_ONLY: '1',
        BFLOO_TEST_PROGRESS: counted
      });
      await testScript(folder, [], { BFLOO_TEST_PROGRESS: real });

      expect(count.exitCode).toBe(0);
      expect(announcementsIn(counted)).toEqual(['@bfloo/fixture\tfiles\t2']);
      expect(announcementsIn(counted)).toEqual(announcementsIn(real));
      expect(readFileSync(counted, 'utf8')).not.toContain('\ttest');
      expect(readFileSync(counted, 'utf8')).not.toContain('\tfile\n');
      expect(count.stdout + count.stderr).not.toContain('(pass)');
      expect(logsOf(folder)).toEqual([]);
    },
    SLOW * 2
  );

  test(
    'builds nothing, though the package has binary specs and its build would fail',
    async () => {
      const folder = project({
        'package.json':
          '{ "name": "fixture", "private": true, "scripts": { "build": "touch built; exit 3" } }\n',
        'src/a.binary.spec.ts': PASSING_SPEC
      });
      const progress = join(tempFolder(), 'progress.txt');

      const run = await testScript(folder, [], {
        BFLOO_TEST_COUNT_ONLY: '1',
        BFLOO_TEST_PROGRESS: progress
      });

      expect(run.exitCode).toBe(0);
      expect(existsSync(join(folder, 'built'))).toBe(false);
      expect(announcementsIn(progress)).toEqual(['fixture\tfiles\t1']);
      expect(logsOf(folder)).toEqual([]);
    },
    SLOW
  );

  test(
    'calls docker only to ask whether it runs, never to pull or start a container',
    async () => {
      const folder = project({
        'package.json': '{ "name": "@bfloo/fixture", "private": true }\n',
        'src/a.unit.spec.ts': PASSING_SPEC,
        'src/db.integration.spec.ts':
          "import { describePostgres } from '@bfloo/test-harness';\n" +
          "describePostgres('db', () => {});\n"
      });
      const bin = tempFolder();
      symlinkSync(process.execPath, join(bin, 'bun'));
      const calls = join(tempFolder(), 'docker-calls.txt');
      // A docker that records each call and answers `info` with a server version
      writeFileSync(
        join(bin, 'docker'),
        `#!/bin/sh\necho "$@" >> '${calls}'\nif [ "$1" = info ]; then echo 27.0.0; fi\n`
      );
      chmodSync(join(bin, 'docker'), 0o755);
      const progress = join(tempFolder(), 'progress.txt');

      const run = await testScript(folder, [], {
        PATH: bin,
        BFLOO_TEST_COUNT_ONLY: '1',
        BFLOO_TEST_PROGRESS: progress
      });
      const asked = readFileSync(calls, 'utf8').split('\n').filter(Boolean);

      expect(run.exitCode).toBe(0);
      expect(asked.length).toBeGreaterThan(0);
      expect(asked.every((call) => call.startsWith('info '))).toBe(true);
      expect(announcementsIn(progress)).toEqual(['@bfloo/fixture\tfiles\t2']);
    },
    SLOW
  );
});

// The package of the parts' specs: a quick spec, a spec of the container lane and a binary spec,
// none of which starts a container, and a build that records itself and fails
const PARTS = {
  'package.json':
    '{ "name": "fixture", "private": true, "scripts": { "build": "touch built; exit 3" } }\n',
  'src/a.unit.spec.ts': PASSING_SPEC,
  'src/b.docker.spec.ts': PASSING_SPEC,
  'src/c.binary.spec.ts': PASSING_SPEC
};

describe('the test script, given one lane or one major of a package', () => {
  test.each([{ value: 'Quick' }, { value: 'both' }, { value: 'quick,container' }])(
    'refuses the value $value of BFLOO_TEST_LANE before any build, with exit code 1',
    async ({ value }) => {
      const folder = project(PARTS);
      const progress = join(tempFolder(), 'progress.txt');

      const run = await testScript(folder, [], {
        BFLOO_TEST_LANE: value,
        BFLOO_TEST_PROGRESS: progress
      });

      expect({
        exitCode: run.exitCode,
        stdout: run.stdout,
        stderr: run.stderr,
        built: existsSync(join(folder, 'built')),
        progress: existsSync(progress)
      }).toEqual({
        exitCode: 1,
        stdout: '',
        stderr: `BFLOO_TEST_LANE must be quick or container: it holds ${JSON.stringify(value)}.\n`,
        built: false,
        progress: false
      });
    },
    SLOW
  );

  test.each([
    { lane: 'quick', files: 2 },
    { lane: 'container', files: 1 },
    { lane: '', files: 3 }
  ])(
    'announces $files files for BFLOO_TEST_LANE=$lane in a count only run',
    async ({ lane, files }) => {
      const folder = project(PARTS);
      const counted = join(tempFolder(), 'counted.txt');

      const count = await testScript(folder, [], {
        BFLOO_TEST_COUNT_ONLY: '1',
        BFLOO_TEST_LANE: lane,
        BFLOO_TEST_PROGRESS: counted
      });

      expect(count.exitCode).toBe(0);
      expect(announcementsIn(counted)).toEqual([`fixture\tfiles\t${files}`]);
    },
    SLOW
  );

  test(
    'builds only when a binary spec is in the lane: the container lane builds nothing, the quick lane does',
    async () => {
      const folder = project(PARTS);

      const container = await testScript(folder, [], { BFLOO_TEST_LANE: 'container' });
      const builtByContainer = existsSync(join(folder, 'built'));
      const quick = await testScript(folder, [], { BFLOO_TEST_LANE: 'quick' });

      expect({
        container: container.exitCode,
        builtByContainer,
        quick: quick.exitCode,
        builtByQuick: existsSync(join(folder, 'built'))
      }).toEqual({ container: 0, builtByContainer: false, quick: 1, builtByQuick: true });
    },
    SLOW * 2
  );

  // The parts with nothing to run: what asks for the part, and the spec files of a package with no
  // PostgreSQL spec, so no docker call
  const EMPTY_PARTS: { given: string; env: Record<string, string>; files: string[] }[] = [
    {
      given: 'a lane with no file',
      env: { BFLOO_TEST_LANE: 'container' },
      files: ['src/a.unit.spec.ts']
    },
    {
      given: 'a major other than the primary and no suite for every major',
      env: { BFLOO_TEST_POSTGRES_VERSIONS: '17' },
      files: ['src/a.unit.spec.ts']
    },
    {
      given: 'a lane and a major that has none of it',
      env: { BFLOO_TEST_LANE: 'container', BFLOO_TEST_POSTGRES_VERSIONS: '15' },
      files: ['src/a.unit.spec.ts', 'src/b.docker.spec.ts']
    }
  ];

  test.each(EMPTY_PARTS)(
    'says why a part has nothing to run, announces 0 files and exits 0, given $given',
    async ({ env, files }) => {
      const folder = project({
        'package.json': '{ "name": "fixture", "private": true }\n',
        ...Object.fromEntries(files.map((file) => [file, PASSING_SPEC]))
      });
      const counted = join(tempFolder(), 'counted.txt');
      const real = join(tempFolder(), 'real.txt');

      const count = await testScript(folder, [], {
        ...env,
        BFLOO_TEST_COUNT_ONLY: '1',
        BFLOO_TEST_PROGRESS: counted
      });
      const run = await testScript(folder, [], { ...env, BFLOO_TEST_PROGRESS: real });

      expect({
        count: [count.exitCode, count.stderr],
        run: [run.exitCode, run.stderr],
        said:
          run.stdout.startsWith('Nothing to run here') ||
          run.stdout.startsWith('No spec file holds'),
        countedSame: count.stdout === run.stdout,
        counted: readFileSync(counted, 'utf8'),
        real: readFileSync(real, 'utf8'),
        logs: logsOf(folder)
      }).toEqual({
        count: [0, ''],
        run: [0, ''],
        said: true,
        countedSame: true,
        counted: 'fixture\tfiles\t0\n',
        real: 'fixture\tfiles\t0\n',
        logs: []
      });
    },
    SLOW * 2
  );

  test(
    'ends with no match for a path as before, with exit code 1, whatever the lane',
    async () => {
      const folder = project(PARTS);

      const run = await testScript(folder, ['src/nowhere'], { BFLOO_TEST_LANE: 'quick' });

      expect([run.exitCode, run.stderr]).toEqual([1, "No spec file matches 'src/nowhere'.\n"]);
    },
    SLOW
  );
});

// The folders the test script made for its lanes' reports, in a temporary folder, as their names
function reportFoldersIn(tmp: string): string[] {
  return readdirSync(tmp).filter((name) => name.startsWith('bfloo-test-reports-'));
}

describe("the test script, asking Bun for each lane's JUnit report", () => {
  test.each([
    {
      flag: '--reporter=dots',
      why: '--reporter is set by the harness: it asks Bun for a JUnit report of each lane, to tell which tests failed.'
    },
    {
      flag: '--reporter-outfile=x.xml',
      why: '--reporter-outfile is set by the harness: it asks Bun for a JUnit report of each lane, to tell which tests failed.'
    },
    {
      flag: '--isolate=modules',
      why: '--isolate is set by the harness: every spec file runs in a fresh process state.'
    }
  ])(
    'refuses $flag before it runs anything',
    async ({ flag, why }) => {
      const folder = project({
        'src/a.unit.spec.ts':
          "import { expect, test } from 'bun:test';\n" +
          "import { writeFileSync } from 'node:fs';\n" +
          "test('ran', () => { writeFileSync('a.ran', ''); expect(1).toBe(1); });\n"
      });

      const run = await testScript(folder, [flag]);

      expect(run.exitCode).toBe(1);
      expect(run.stderr).toBe(`${why}\n`);
      expect(existsSync(join(folder, 'a.ran'))).toBe(false);
      expect(logsOf(folder)).toEqual([]);
    },
    SLOW
  );

  test(
    "names the report's file in the lane's command, in a folder of the run's own that the run removes",
    async () => {
      const folder = project({ 'src/a.unit.spec.ts': FAILING_SPEC });
      const tmp = tempFolder();

      const run = await testScript(folder, [], { TMPDIR: tmp });

      // The log's command holds the report's file, in the temporary folder the run was given
      expect(run.exitCode).toBe(1);
      expect(theLog(folder)).toContain(
        ` --reporter=junit --reporter-outfile=${tmp}/bfloo-test-reports-`
      );
      expect(theLog(folder)).toMatch(/--reporter-outfile=\S+\/pg16-quick\.xml /);
      expect(reportFoldersIn(tmp)).toEqual([]);
    },
    SLOW
  );

  test(
    'leaves no folder of reports behind a passing run or a count only run',
    async () => {
      const folder = project({ 'src/a.unit.spec.ts': PASSING_SPEC });
      const tmp = tempFolder();

      const passed = await testScript(folder, [], { TMPDIR: tmp });
      const counted = await testScript(folder, [], { TMPDIR: tmp, BFLOO_TEST_COUNT_ONLY: '1' });

      expect([passed.exitCode, counted.exitCode]).toEqual([0, 0]);
      expect(reportFoldersIn(tmp)).toEqual([]);
    },
    SLOW * 2
  );
});

// A spec whose test fails in a helper's file, which the failure's first frame names
const HELPER_FAILING_SPEC =
  "import { test } from 'bun:test';\n" +
  "import { boom } from './helper.ts';\n" +
  "test('fails in a helper', () => { boom(); });\n";

// The part of a project's log before the steps' whole output: what the lanes' results say
function saidByLanes(folder: string): string {
  return theLog(folder).split('\n===== ')[0] ?? '';
}

describe("the test script, telling each lane's failures from Bun's report", () => {
  test(
    'names each failed test under its own file, with its place, and each once',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts': FAILING_SPEC,
        'src/b.unit.spec.ts': FAILING_SPEC.replace('breaks here', 'breaks there')
      });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(1);

      const said = saidByLanes(folder);

      expect(said).toContain(
        '  Failed tests (2):\n' +
          '    src/a.unit.spec.ts\n' +
          '      outer > breaks here  (src/a.unit.spec.ts:4:41)\n' +
          '    src/b.unit.spec.ts\n' +
          '      outer > breaks there  (src/b.unit.spec.ts:4:42)\n'
      );
      expect(said).not.toContain('none named');
    },
    SLOW
  );

  test(
    "names a failure from a helper's file by the helper's place, under the spec's file",
    async () => {
      const folder = project({
        'src/a.unit.spec.ts': HELPER_FAILING_SPEC,
        'src/helper.ts': 'export function boom() { throw new Error("from helper"); }\n'
      });

      await testScript(folder);

      expect(saidByLanes(folder)).toContain(
        '    src/a.unit.spec.ts\n      fails in a helper  (src/helper.ts:1:'
      );
    },
    SLOW
  );

  test(
    'passes a lane whose files register no test, and writes no log',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts': "import './helper.ts';\n",
        'src/helper.ts': 'export {};\n'
      });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(0);
      expect(existsSync(join(folder, FAILURE_LOG_FOLDER))).toBe(false);
    },
    SLOW
  );

  test(
    'notes a file with no tests beside a failing one, as a note and not a failure',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts': "import './helper.ts';\n",
        'src/helper.ts': 'export {};\n',
        'src/b.unit.spec.ts': FAILING_SPEC
      });

      await testScript(folder);

      const said = saidByLanes(folder);

      expect(said).toContain('  Failed tests (1):\n    src/b.unit.spec.ts\n');
      expect(said).toContain(
        '  Files with no test in the report and no error of their own (no test registered, or never run): src/a.unit.spec.ts\n'
      );
      expect(said).not.toContain('failed to load');
    },
    SLOW
  );

  test.each([
    {
      cause: 'a syntax error',
      spec: "import { test } from 'bun:test';\nconst x = => 1;\n",
      message: 'error: Unexpected =>'
    },
    {
      // Bun's report says nothing of these: the file's suite is empty (as of 2026-12-29, Bun 1.5.0)
      cause: 'two syntax errors',
      spec: "import { test } from 'bun:test';\ntest('x', () => { const = ; });\n",
      message: 'error: This constant must be initialized'
    },
    {
      cause: 'a missing import',
      spec: "import { gone } from './nowhere.ts';\ngone();\n",
      message: "error: Cannot find module './nowhere.ts'"
    },
    {
      cause: 'a helper that throws as it loads',
      spec: "import './helper.ts';\nimport { test } from 'bun:test';\ntest('x', () => {});\n",
      message: 'error: helper at load'
    }
  ])(
    'names a file that failed to load, with its block, beside a failing test: $cause',
    async ({ spec, message }) => {
      const folder = project({
        'src/a.unit.spec.ts': spec,
        'src/helper.ts': "throw new Error('helper at load');\n",
        'src/b.unit.spec.ts': FAILING_SPEC
      });

      const run = await testScript(folder, [], ONE_WORKER);

      expect(run.exitCode).toBe(1);

      const said = saidByLanes(folder);

      expect(said).toContain('  Failed tests (1):\n    src/b.unit.spec.ts\n');
      expect(said).toContain(
        '  Files that failed to load (1):\n    src/a.unit.spec.ts\n      # Unhandled error between tests\n'
      );
      expect(said).toContain(`      ${message}`);
      expect(said).not.toContain('Files with no test in the report');
    },
    SLOW
  );

  test(
    'names a file that failed to load beside a passing one, with no failed test',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts': BROKEN_SPEC,
        'src/b.unit.spec.ts': PASSING_SPEC
      });

      const run = await testScript(folder, [], ONE_WORKER);

      expect(run.exitCode).toBe(1);
      expect(saidByLanes(folder)).toContain(
        'Quick lane:\n  Files that failed to load (1):\n    src/a.unit.spec.ts\n'
      );
      expect(saidByLanes(folder)).not.toContain('none named');
    },
    SLOW
  );

  test(
    'names the files of a lane in which every one failed to load',
    async () => {
      const folder = project({ 'src/a.unit.spec.ts': BROKEN_SPEC });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(1);
      expect(saidByLanes(folder)).toContain(
        'Quick lane:\n  Files that failed to load (1):\n    src/a.unit.spec.ts\n'
      );
      expect(theLog(folder)).toContain('nowhere.ts');
    },
    SLOW
  );

  test(
    'says Bun wrote no report for a lane run one file at a time that a test ended with exit code 0',
    async () => {
      const folder = project({
        'src/a.docker.spec.ts': PASSING_SPEC,
        'src/b.docker.spec.ts': EXITING_SPEC
      });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(1);
      expect(saidByLanes(folder)).toContain(
        'Container lane:\n  Bun wrote no report.\n' +
          "  Container lane ended without Bun's summary: a test may have ended the process.\n"
      );
    },
    SLOW
  );

  test(
    'names a failed test beside one whose name holds a character XML refuses',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts':
          "import { expect, test } from 'bun:test';\n" +
          "test('name with \\uFFFE inside', () => {});\n" +
          "test('breaks', () => { expect(1).toBe(2); });\n"
      });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(1);

      const said = saidByLanes(folder);

      expect(said).toContain('      breaks  (src/a.unit.spec.ts:3:');
      expect(said).not.toContain('could not be read');
    },
    SLOW
  );

  test(
    "never reads the quick lane's report for the container lane that follows it",
    async () => {
      // The quick lane fails and leaves a report; the container lane then ends with no report of
      // its own, and must say so rather than show the quick lane's
      const folder = project({
        'src/a.unit.spec.ts': FAILING_SPEC,
        'src/b.docker.spec.ts': EXITING_SPEC
      });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(1);

      const said = saidByLanes(folder);

      expect(said).toContain('Quick lane:\n  Failed tests (1):\n    src/a.unit.spec.ts\n');
      expect(said).toContain('Container lane:\n  Bun wrote no report.\n');
      expect(said).not.toContain('src/b.docker.spec.ts\n      outer');
    },
    SLOW
  );

  test(
    'tells a failed test in the lane run one file at a time from its own report',
    async () => {
      const folder = project({
        'src/a.docker.spec.ts': PASSING_SPEC,
        'src/b.docker.spec.ts': FAILING_SPEC
      });

      await testScript(folder);

      expect(saidByLanes(folder)).toContain(
        'Container lane:\n  Failed tests (1):\n    src/b.docker.spec.ts\n      outer > breaks here  (src/b.docker.spec.ts:4:41)\n'
      );
    },
    SLOW
  );
});
