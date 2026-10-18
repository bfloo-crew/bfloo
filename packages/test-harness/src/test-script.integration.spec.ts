// Packages
import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

// Project
import { eventually } from './eventually.ts';
import { runProcess } from './process.ts';
import { tempFolder } from './temp-folder.ts';
import { findBinarySpecs, HARNESS_FOLDER } from './test-script.ts';

const RUN_SCRIPT = join(HARNESS_FOLDER, 'src', 'run.ts');
const HARNESS_INDEX = join(HARNESS_FOLDER, 'src', 'index.ts');

// A run of a throwaway project's specs takes a few hundred milliseconds, more with a build
const SLOW = 20_000;

// A throwaway project holding the given files, its paths relative to the project's folder
function project(files: Record<string, string>): string {
  const folder = tempFolder();
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  return folder;
}

// Runs a project's specs as a package's `bfloo-test` command does: the script itself, started by
// its first line, with only PATH and what the test gives from this run's environment, so nothing of
// the developer's shell reaches the project
function testScript(folder: string, args: string[] = [], env: Record<string, string> = {}) {
  return runProcess([RUN_SCRIPT, ...args], { cwd: folder, env, timeout: 15_000 });
}

// A package whose build leaves at dist/bfloo a stand-in binary that prints its arguments, and
// counts its builds in builds.log
const BUILDS = {
  'package.json': '{ "name": "fixture", "private": true, "scripts": { "build": "sh build.sh" } }\n',
  'build.sh':
    'echo built >> builds.log\nmkdir -p dist\nprintf \'#!/bin/sh\\necho "bfloo $*"\\n\' > dist/bfloo\nchmod +x dist/bfloo\n'
};

// A binary spec that runs the stand-in binary and checks what it printed
const binarySpec = (name: string) =>
  "import { expect, test } from 'bun:test';\n" +
  `import { runBfloo, tempFolder } from '${HARNESS_INDEX}';\n` +
  `test('${name}', async () => {\n` +
  "  const run = await runBfloo(['--version'], { cwd: tempFolder() });\n" +
  "  expect(run).toEqual({ exitCode: 0, signal: null, stdout: 'bfloo --version\\n', stderr: '' });\n" +
  '});\n';

// A unit spec that leaves a file named after it in the project's folder, so a test can see it ran
const markingSpec = (name: string) =>
  "import { expect, test } from 'bun:test';\n" +
  "import { writeFileSync } from 'node:fs';\n" +
  `test('${name}', () => { writeFileSync('${name}.ran', ''); expect(true).toBe(true); });\n`;

describe('findBinarySpecs', () => {
  test('lists the binary specs under src/, in order, and nothing else', () => {
    const folder = project({
      'src/z.binary.spec.ts': '',
      'src/commands/a.binary.spec.ts': '',
      'src/a.unit.spec.ts': '',
      'scripts/b.binary.spec.ts': ''
    });

    expect(findBinarySpecs(folder)).toEqual([
      'src/commands/a.binary.spec.ts',
      'src/z.binary.spec.ts'
    ]);
  });
});

describe('the test script, in a package with binary specs', () => {
  test(
    'builds the binary once, before the specs, and runBfloo runs it',
    async () => {
      const folder = project({
        ...BUILDS,
        'src/a.binary.spec.ts': binarySpec('first'),
        'src/b.binary.spec.ts': binarySpec('second')
      });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(0);
      expect(readFileSync(join(folder, 'builds.log'), 'utf8')).toBe('built\n');
    },
    SLOW
  );

  test(
    'stops before the specs when the build fails',
    async () => {
      const folder = project({
        'package.json':
          '{ "name": "fixture", "private": true, "scripts": { "build": "exit 3" } }\n',
        'src/a.binary.spec.ts': markingSpec('binary')
      });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(1);
      expect(run.stderr).toContain('The build failed, so the binary specs have no binary to run.');
      expect(existsSync(join(folder, 'binary.ran'))).toBe(false);
    },
    SLOW
  );
});

describe('the test script', () => {
  test(
    'builds nothing in a package with no binary specs',
    async () => {
      const folder = project({ ...BUILDS, 'src/a.unit.spec.ts': markingSpec('unit') });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(0);
      expect(existsSync(join(folder, 'builds.log'))).toBe(false);
    },
    SLOW
  );

  test(
    'passes its arguments on: a path runs that spec alone',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts': markingSpec('a'),
        'src/b.unit.spec.ts': markingSpec('b')
      });

      const run = await testScript(folder, ['src/a.unit.spec.ts']);

      expect(run.exitCode).toBe(0);
      expect([existsSync(join(folder, 'a.ran')), existsSync(join(folder, 'b.ran'))]).toEqual([
        true,
        false
      ]);
    },
    SLOW
  );

  test(
    'gives each spec file a fresh process state',
    async () => {
      // Each file checks that nothing is left from the other, then leaves something behind: in a
      // shared process, whichever runs second fails
      const leaves =
        "import { expect, test } from 'bun:test';\n" +
        "test('finds nothing left behind', () => {\n" +
        "  expect([process.env.LEFT_BEHIND, Reflect.get(globalThis, 'leftBehind')]).toEqual([undefined, undefined]);\n" +
        "  process.env.LEFT_BEHIND = '1';\n" +
        "  Reflect.set(globalThis, 'leftBehind', true);\n" +
        '});\n';
      const folder = project({ 'src/a.unit.spec.ts': leaves, 'src/b.unit.spec.ts': leaves });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(0);
    },
    SLOW
  );

  test(
    'fails a test that asserts nothing',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts':
          "import { test } from 'bun:test';\ntest('asserts nothing', () => {});\n"
      });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(1);
      expect(run.stderr).toContain('(fail) asserts nothing');
    },
    SLOW
  );

  test(
    'keeps a .env file in the folder away from the specs',
    async () => {
      const folder = project({
        '.env': 'FROM_DOTENV=leaked\n',
        'src/a.unit.spec.ts':
          "import { expect, test } from 'bun:test';\n" +
          "test('reads the environment', () => { expect(process.env.FROM_DOTENV).toBeUndefined(); });\n"
      });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(0);
    },
    SLOW
  );

  test(
    'restores a spy after the test that made it',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts':
          "import { expect, spyOn, test } from 'bun:test';\n" +
          "const greeter = { greet: () => 'real' };\n" +
          "test('spies', () => { spyOn(greeter, 'greet').mockReturnValue('fake'); expect(greeter.greet()).toBe('fake'); });\n" +
          "test('finds the real method', () => { expect(greeter.greet()).toBe('real'); });\n"
      });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(0);
    },
    SLOW
  );

  test(
    "clears a double's calls after each test, and keeps what it answers",
    async () => {
      const folder = project({
        'src/a.unit.spec.ts':
          "import { expect, mock, test } from 'bun:test';\n" +
          "const double = mock(() => 'kept');\n" +
          "test('calls it', () => { expect(double()).toBe('kept'); });\n" +
          "test('finds no calls, and the same answer', () => { expect([double.mock.calls.length, double()]).toEqual([0, 'kept']); });\n"
      });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(0);
    },
    SLOW
  );

  test(
    'puts the real timers and the real date back after each test',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts':
          "import { expect, jest, setSystemTime, test } from 'bun:test';\n" +
          "test('fakes both', () => { jest.useFakeTimers(); setSystemTime(new Date('2000-01-01T00:00:00Z')); expect(new Date().getUTCFullYear()).toBe(2000); });\n" +
          "test('finds both real', () => { expect([jest.isFakeTimers(), new Date().getUTCFullYear() > 2000]).toEqual([false, true]); });\n"
      });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(0);
    },
    SLOW
  );

  test(
    "removes a test's temporary folder when the test ends",
    async () => {
      const folder = project({
        'src/a.unit.spec.ts':
          "import { expect, test } from 'bun:test';\n" +
          "import { writeFileSync } from 'node:fs';\n" +
          `import { tempFolder } from '${HARNESS_INDEX}';\n` +
          "test('makes a folder', () => { const made = tempFolder(); writeFileSync('made.txt', made); expect(made).toBeString(); });\n"
      });

      const run = await testScript(folder);
      const made = readFileSync(join(folder, 'made.txt'), 'utf8');

      expect(run.exitCode).toBe(0);
      expect(existsSync(made)).toBe(false);
    },
    SLOW
  );

  test(
    'removes a temporary folder a test made read-only',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts':
          "import { expect, test } from 'bun:test';\n" +
          "import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';\n" +
          "import { join } from 'node:path';\n" +
          `import { tempFolder } from '${HARNESS_INDEX}';\n` +
          "test('locks a folder', () => {\n" +
          "  const made = tempFolder(); writeFileSync('made.txt', made);\n" +
          "  mkdirSync(join(made, 'inner')); writeFileSync(join(made, 'inner', 'file'), '');\n" +
          "  chmodSync(join(made, 'inner'), 0o500); chmodSync(made, 0o500);\n" +
          '  expect(made).toBeString();\n' +
          '});\n'
      });

      const run = await testScript(folder);
      const made = readFileSync(join(folder, 'made.txt'), 'utf8');

      expect(run.exitCode).toBe(0);
      expect(existsSync(made)).toBe(false);
    },
    SLOW
  );

  test(
    'refuses a temporary folder made in a beforeAll',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts':
          "import { beforeAll, expect, test } from 'bun:test';\n" +
          `import { tempFolder } from '${HARNESS_INDEX}';\n` +
          'beforeAll(() => { tempFolder(); });\n' +
          "test('runs', () => { expect(true).toBe(true); });\n"
      });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(1);
      expect(run.stderr).toContain(
        'tempFolder() makes a folder for one test: call it in the test or a beforeEach.'
      );
    },
    SLOW
  );

  test(
    'leaves test-only code out of coverage',
    async () => {
      const folder = project({
        'src/shipped.ts': 'export const shipped = () => 1;\n',
        'src/builder.fixtures.ts': 'export const built = () => 1;\n',
        'src/test/tooling.ts': 'export const tooling = () => 1;\n',
        'src/shipped.unit.spec.ts':
          "import { expect, test } from 'bun:test';\n" +
          "import { built } from './builder.fixtures.ts';\n" +
          "import { shipped } from './shipped.ts';\n" +
          "import { tooling } from './test/tooling.ts';\n" +
          "test('uses all three', () => { expect([shipped(), built(), tooling()]).toEqual([1, 1, 1]); });\n"
      });

      const run = await testScript(folder, ['--coverage']);
      const report = `${run.stdout}${run.stderr}`;

      expect(run.exitCode).toBe(0);
      expect([
        report.includes('src/shipped.ts'),
        report.includes('builder.fixtures.ts'),
        report.includes('tooling.ts'),
        report.includes('test-harness')
      ]).toEqual([true, false, false, false]);
    },
    SLOW
  );

  test(
    'passes a signal on to the tests it runs, and leaves none running',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts':
          "import { expect, test } from 'bun:test';\n" +
          "import { writeFileSync } from 'node:fs';\n" +
          "test('waits', async () => { writeFileSync('tests.pid', String(process.pid)); await Bun.sleep(10_000); expect(true).toBe(true); }, 15_000);\n"
      });
      const script = Bun.spawn([RUN_SCRIPT], {
        cwd: folder,
        env: { PATH: process.env.PATH ?? '' },
        stdout: 'ignore',
        stderr: 'ignore'
      });
      const testsPid = await eventually(() =>
        Number(readFileSync(join(folder, 'tests.pid'), 'utf8'))
      );

      script.kill('SIGTERM');

      expect(await script.exited).not.toBe(0);

      await eventually(() => {
        expect(() => process.kill(testsPid, 0)).toThrow('ESRCH');
      });
    },
    SLOW
  );
});

describe('a bare bun test, which bypasses the test script', () => {
  test.each([
    { helper: 'tempFolder', call: 'tempFolder()' },
    { helper: 'runBfloo', call: "await runBfloo([], { cwd: '.' })" }
  ])(
    'tells $helper how to run the tests',
    async ({ helper, call }) => {
      const folder = project({
        'src/a.unit.spec.ts':
          "import { expect, test } from 'bun:test';\n" +
          `import { runBfloo, tempFolder } from '${HARNESS_INDEX}';\n` +
          `test('uses it', async () => { ${call}; expect(true).toBe(true); });\n`
      });

      const run = await runProcess([process.execPath, 'test', '--no-env-file'], {
        cwd: folder,
        timeout: 15_000
      });

      expect(run.exitCode).toBe(1);
      expect(run.stderr).toContain(
        `${helper}() needs the test script's setup: run the tests with \`bun run test\`, not a bare \`bun test\`.`
      );
    },
    SLOW
  );
});

describe('createRepo, run where git variables are set', () => {
  test(
    'keeps them away from the repository it makes',
    async () => {
      const folder = project({
        'src/a.integration.spec.ts':
          "import { expect, test } from 'bun:test';\n" +
          `import { createRepo, git } from '${HARNESS_INDEX}';\n` +
          "test('commits as the test author', () => {\n" +
          "  const repo = createRepo(); git(repo, 'commit', '--quiet', '--allow-empty', '--message', 'x');\n" +
          "  expect(git(repo, 'log', '-1', '--format=%an')).toBe('Test Author\\n');\n" +
          '});\n'
      });

      const run = await testScript(folder, [], {
        GIT_DIR: join(folder, 'not-a-repository'),
        GIT_AUTHOR_NAME: 'Someone Else'
      });

      expect(run.exitCode).toBe(0);
    },
    SLOW
  );
});
