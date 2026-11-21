// The test script run as a package runs it, on throwaway projects: PostgreSQL with and without
// Docker, binary specs, the run's options and environment, signals, a bare `bun test`, and git
// variables kept out

import { describe, expect, onTestFinished, test } from 'bun:test';
import { existsSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { eventually } from './eventually.ts';
import { describePostgres } from './postgres.ts';
import { runProcess } from './process.ts';
import { HARNESS_FOLDER, imageFrom, POSTGRES_DOCKERFILE, RUN_LABEL } from './runner/plan.ts';
import { tempFolder } from './temp-folder.ts';
import { project } from './test/project.fixtures.ts';

// The test script, run as a program
const RUN_SCRIPT = join(HARNESS_FOLDER, 'src', 'run.ts');

// The harness's entry, for the throwaway projects' specs to import by its path
const HARNESS_INDEX = join(HARNESS_FOLDER, 'src', 'index.ts');

// pg as the harness has it: a project in a temporary folder has no node_modules of its own
const PG_MODULE = Bun.resolveSync('pg', HARNESS_FOLDER);

// A run of a throwaway project's specs takes a few hundred milliseconds; a build or PostgreSQL's
// start adds a second or two, and a startup that fails waits five seconds for a port
const SLOW = 20_000;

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

// A PostgreSQL spec whose test writes down the containers labelled with its run while it runs, and
// the run (the test script is its process's parent), queries a database of its own, then does
// `then`
const postgresSpec = (then = '') =>
  "import { expect, test } from 'bun:test';\n" +
  "import { writeFileSync } from 'node:fs';\n" +
  "import { hostname } from 'node:os';\n" +
  `import { describePostgres, freshDatabase } from '${HARNESS_INDEX}';\n` +
  "describePostgres('database', () => {\n" +
  "  test('answers', async () => {\n" +
  '    const run = `${hostname()}/${process.ppid}`;\n' +
  `    writeFileSync('during.txt', Bun.spawnSync(['docker', 'ps', '--all', '--quiet', '--filter', 'label=${RUN_LABEL}=' + run]).stdout.toString());\n` +
  "    writeFileSync('run.txt', run);\n" +
  '    const { sql } = await freshDatabase();\n' +
  "    expect((await sql.query('SELECT 1 AS one')).rows).toEqual([{ one: 1 }]);\n" +
  `    ${then}\n` +
  '  }, 15_000);\n' +
  '});\n';

// A suite that needs the server's TLS, and asserts nothing more
const tlsSpec =
  "import { expect, test } from 'bun:test';\n" +
  `import { describePostgres } from '${HARNESS_INDEX}';\n` +
  "describePostgres('encrypted', () => {\n" +
  "  test('runs', () => { expect(true).toBe(true); });\n" +
  '}, { tls: true });\n';

// A PATH holding Bun and docker alone, as on a machine with no openssl
function withoutOpenssl(): string {
  const docker = Bun.which('docker');
  if (docker === null) {
    throw new Error('No docker on the PATH, which the suite needs.');
  }
  const bin = tempFolder();
  symlinkSync(process.execPath, join(bin, 'bun'));
  symlinkSync(docker, join(bin, 'docker'));
  return bin;
}

// Docker's own settings from this run, so a project's test script reaches the same Docker
function dockerEnvironment(): Record<string, string> {
  return Object.fromEntries(
    ['HOME', 'DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_CONFIG'].flatMap((name) => {
      const value = process.env[name];
      return value === undefined ? [] : [[name, value]];
    })
  );
}

// Docker as it is on a machine where it doesn't run: a socket that isn't there
const NO_DOCKER = { DOCKER_HOST: 'unix:///nonexistent/docker.sock' };

// Creates a container, not started, labelled with a run, and returns its ID
function createContainer(image: string, run: string): string {
  const created = Bun.spawnSync(['docker', 'create', '--label', `${RUN_LABEL}=${run}`, image]);
  if (!created.success) {
    throw new Error(`docker create failed: ${created.stderr.toString()}`);
  }
  return created.stdout.toString().trim();
}

// A PATH whose docker answers every call with nothing, and exit code 0, then Bun's own folder
function silentDocker(): { PATH: string } {
  const bin = tempFolder();
  writeFileSync(join(bin, 'docker'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  return { PATH: `${bin}:${dirname(process.execPath)}` };
}

// The run named on the `docker run` call a docker stand-in logged
function loggedRun(log: string): string {
  const run = /--label bfloo-test\.run=(\S+)/.exec(readFileSync(log, 'utf8'))?.[1];
  if (run === undefined) {
    throw new Error(`No docker run call in ${log}.`);
  }
  return run;
}

// The IDs of the containers labelled with a run, one per line
function containersOf(run: string): string {
  return Bun.spawnSync([
    'docker',
    'ps',
    '--all',
    '--quiet',
    '--filter',
    `label=${RUN_LABEL}=${run}`
  ]).stdout.toString();
}

describe('the test script, in a package whose specs use PostgreSQL, without Docker', () => {
  test.each([
    { case: "Docker isn't running", reason: "Docker isn't running", env: () => NO_DOCKER },
    // A docker whose info exits 0 with no server version, as GitHub's runner does unreachable
    { case: 'docker info gives no version', reason: "Docker isn't running", env: silentDocker },
    // Only Bun's own folder on the PATH: no docker command at all
    {
      case: "Docker isn't installed",
      reason: "Docker isn't installed",
      env: () => ({ PATH: dirname(process.execPath) })
    }
  ])(
    'skips the PostgreSQL suites when $case, lists them, and runs the rest',
    async ({ reason, env }) => {
      const folder = project({
        'src/a.integration.spec.ts': postgresSpec(),
        'src/b.unit.spec.ts': markingSpec('unit')
      });
      const notes = join(tempFolder(), 'notes.txt');

      const run = await testScript(folder, [], { ...env(), BFLOO_TEST_NOTES: notes });

      expect(run.exitCode).toBe(0);
      expect(run.stdout).toContain(
        `1 PostgreSQL suite skipped: ${reason}. They run when Docker does:\n  src/a.integration.spec.ts > database\n`
      );
      expect(existsSync(join(folder, 'unit.ran'))).toBe(true);
      expect(readFileSync(notes, 'utf8')).toBe(`1 PostgreSQL suite skipped: ${reason}\n`);
    },
    SLOW
  );

  test(
    'fails before the first spec in CI',
    async () => {
      const folder = project({
        'src/a.integration.spec.ts': postgresSpec(),
        'src/b.unit.spec.ts': markingSpec('unit')
      });

      const run = await testScript(folder, [], { ...NO_DOCKER, CI: 'true' });

      expect(run.exitCode).toBe(1);
      expect(run.stderr).toBe(
        "Docker isn't running, and CI runs every PostgreSQL spec: the run needs Docker.\n"
      );
      expect(existsSync(join(folder, 'unit.ran'))).toBe(false);
    },
    SLOW
  );
});

// These start containers of their own, so they need Docker as the PostgreSQL specs do
describePostgres('the test script, in a package whose specs use PostgreSQL, with Docker', () => {
  test.each([
    { outcome: 'passes', then: '', exitCode: 0 },
    { outcome: 'fails', then: "expect('failed').toBe('passed');", exitCode: 1 }
  ])(
    'starts PostgreSQL for a run whose test $outcome, and removes it after',
    async ({ then, exitCode }) => {
      const folder = project({ 'src/a.integration.spec.ts': postgresSpec(then) });

      const run = await testScript(folder, [], dockerEnvironment());
      const name = readFileSync(join(folder, 'run.txt'), 'utf8');

      expect(run.exitCode).toBe(exitCode);
      // The positive control: the run's container was there while its test ran
      expect(readFileSync(join(folder, 'during.txt'), 'utf8')).toMatch(/^\w+\n$/);
      expect(containersOf(name)).toBe('');
    },
    SLOW
  );

  test(
    'removes the container when the run is stopped',
    async () => {
      const folder = project({
        'src/a.integration.spec.ts': postgresSpec('await Bun.sleep(10_000);')
      });
      const script = Bun.spawn([RUN_SCRIPT], {
        cwd: folder,
        env: { PATH: process.env.PATH ?? '', ...dockerEnvironment() },
        stdout: 'ignore',
        stderr: 'ignore'
      });
      const name = await eventually(() => readFileSync(join(folder, 'run.txt'), 'utf8'), {
        timeout: 10_000
      });

      script.kill('SIGTERM');

      expect(await script.exited).toBe(143);
      expect(containersOf(name)).toBe('');
    },
    SLOW
  );

  test(
    "removes what it started when PostgreSQL doesn't start, and fails",
    async () => {
      // A docker that never names the container's port, and logs every call
      const bin = tempFolder();
      writeFileSync(
        join(bin, 'docker'),
        `#!/bin/sh\necho "$@" >> '${join(bin, 'calls.log')}'\n[ "$1" = port ] && exit 1\nexec '${Bun.which('docker')}' "$@"\n`,
        { mode: 0o755 }
      );
      const folder = project({ 'src/a.integration.spec.ts': postgresSpec() });

      const run = await testScript(folder, [], {
        ...dockerEnvironment(),
        PATH: `${bin}:${process.env.PATH ?? ''}`
      });
      const name = loggedRun(join(bin, 'calls.log'));

      expect(run.exitCode).toBe(1);
      expect(run.stderr).toContain(
        "PostgreSQL didn't start, so its specs can't run. Docker named no port on 127.0.0.1 for the PostgreSQL container"
      );
      expect(containersOf(name)).toBe('');
    },
    SLOW
  );

  test(
    "removes the containers finished runs left behind, and keeps a running run's",
    async () => {
      const image = imageFrom(readFileSync(POSTGRES_DOCKERFILE, 'utf8'));
      // A process that has ended, so its run is gone; this test's own is still running
      const ended = Bun.spawnSync(['true']).pid;
      const [left, running] = [`${hostname()}/${ended}`, `${hostname()}/${process.pid}`];
      const ids = [left, running].map((run) => createContainer(image, run));
      onTestFinished(() => {
        Bun.spawnSync(['docker', 'rm', '--force', '--volumes', ...ids]);
      });
      const folder = project({ 'src/a.integration.spec.ts': postgresSpec() });

      const run = await testScript(folder, [], dockerEnvironment());

      expect(run.exitCode).toBe(0);
      expect([containersOf(left), containersOf(running)]).toEqual([
        '',
        expect.stringMatching(/^\w+\n$/)
      ]);
    },
    SLOW
  );

  test(
    "says why when PostgreSQL stops as it starts, with its container's last lines, at once",
    async () => {
      // Without openssl, so the server starts as the image does and the setting reaches it; in
      // front, a docker that hands the server a setting it doesn't know, so it stops as it
      // starts, and logs every call
      const plain = withoutOpenssl();
      const docker = join(plain, 'docker');
      const bin = tempFolder();
      writeFileSync(
        join(bin, 'docker'),
        `#!/bin/sh\necho "$@" >> '${join(bin, 'calls.log')}'\n` +
          `[ "$1" = run ] && exec '${docker}' "$@" -c no_such_setting=1\nexec '${docker}' "$@"\n`,
        { mode: 0o755 }
      );
      const folder = project({ 'src/a.integration.spec.ts': postgresSpec() });

      // Held to testScript's 15 seconds, half the 30 the script waits for a server that never
      // answers: a run that waited it out fails there, however busy the machine, so no clock is
      // read here
      const run = await testScript(folder, [], {
        ...dockerEnvironment(),
        PATH: `${bin}:${plain}`
      });
      const name = loggedRun(join(bin, 'calls.log'));

      expect(run.exitCode).toBe(1);
      expect(run.stderr).toContain(
        "PostgreSQL didn't start, so its specs can't run. Its container stopped before it answered.\nIts container's last lines:\n"
      );
      expect(run.stderr).toContain('unrecognized configuration parameter "no_such_setting"');
      expect(containersOf(name)).toBe('');
    },
    SLOW
  );

  test(
    'skips the TLS suites without openssl, lists them, and runs the rest',
    async () => {
      const folder = project({
        'src/a.integration.spec.ts': tlsSpec,
        'src/b.integration.spec.ts': postgresSpec()
      });
      const notes = join(tempFolder(), 'notes.txt');

      const run = await testScript(folder, [], {
        ...dockerEnvironment(),
        PATH: withoutOpenssl(),
        BFLOO_TEST_NOTES: notes
      });

      expect(run.exitCode).toBe(0);
      expect(run.stdout).toContain(
        "1 TLS suite skipped: openssl isn't installed. They run when openssl does:\n  src/a.integration.spec.ts > encrypted\n"
      );
      expect(existsSync(join(folder, 'run.txt'))).toBe(true);
      expect(readFileSync(notes, 'utf8')).toBe("1 TLS suite skipped: openssl isn't installed\n");
    },
    SLOW
  );

  test(
    'fails before the first spec without openssl in CI',
    async () => {
      const folder = project({
        'src/a.integration.spec.ts': tlsSpec,
        'src/b.integration.spec.ts': postgresSpec()
      });

      const run = await testScript(folder, [], {
        ...dockerEnvironment(),
        PATH: withoutOpenssl(),
        CI: 'true'
      });

      expect(run.exitCode).toBe(1);
      expect(run.stderr).toBe(
        "openssl isn't installed, and CI runs every TLS spec: the run needs openssl.\n"
      );
      expect(existsSync(join(folder, 'run.txt'))).toBe(false);
    },
    SLOW
  );

  test(
    'fails a test that leaves a connection to its database open',
    async () => {
      const folder = project({
        'src/a.integration.spec.ts':
          "import { expect, test } from 'bun:test';\n" +
          `import { Client } from '${PG_MODULE}';\n` +
          `import { describePostgres, freshDatabase } from '${HARNESS_INDEX}';\n` +
          "describePostgres('database', () => {\n" +
          "  test('leaks', async () => {\n" +
          '    const { connection } = await freshDatabase();\n' +
          '    const client = new Client(connection);\n' +
          '    await client.connect();\n' +
          "    expect((await client.query('SELECT 1 AS one')).rows).toEqual([{ one: 1 }]);\n" +
          '  });\n' +
          '});\n'
      });

      const run = await testScript(folder, [], dockerEnvironment());

      expect(run.exitCode).toBe(1);
      expect(run.stderr).toContain(
        "A connection to the test's database was still open when the test ended: the code under test, or the test, left one behind."
      );
    },
    SLOW
  );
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
    'runs the built binary once before the specs, so none of them is its first launch',
    async () => {
      const folder = project({
        'package.json':
          '{ "name": "fixture", "private": true, "scripts": { "build": "sh build.sh" } }\n',
        'build.sh': 'mkdir -p dist\ncp stand-in.sh dist/bfloo\nchmod +x dist/bfloo\n',
        'stand-in.sh':
          '#!/bin/sh\necho "$*" >> "$(dirname "$0")/../launches.log"\necho "bfloo $*"\n',
        // A spec that copies down the launches the binary had when the specs began
        'src/a.binary.spec.ts':
          "import { expect, test } from 'bun:test';\n" +
          "import { copyFileSync } from 'node:fs';\n" +
          "test('sees the launches', () => { copyFileSync('launches.log', 'seen.log'); expect(true).toBe(true); });\n"
      });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(0);
      expect(readFileSync(join(folder, 'seen.log'), 'utf8')).toBe('--version\n');
      expect(readFileSync(join(folder, 'launches.log'), 'utf8')).toBe('--version\n');
    },
    SLOW
  );

  // A binary that exits with a code, and one that can't be launched at all
  test.each([
    {
      case: 'exits with a code',
      build: "printf '#!/bin/sh\\nexit 4\\n' > dist/bfloo\nchmod +x dist/bfloo\n"
    },
    { case: "can't be launched", build: "echo 'not a program' > dist/bfloo\n" }
  ])(
    'stops before the specs when the built binary $case',
    async ({ build }) => {
      const folder = project({
        'package.json':
          '{ "name": "fixture", "private": true, "scripts": { "build": "sh build.sh" } }\n',
        'build.sh': `mkdir -p dist\n${build}`,
        'src/a.binary.spec.ts': markingSpec('binary')
      });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(1);
      expect(run.stderr).toContain(
        "The built binary didn't start, so the binary specs have no binary to run."
      );
      expect(existsSync(join(folder, 'binary.ran'))).toBe(false);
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
    'needs no Docker in a package with no PostgreSQL specs, even in CI',
    async () => {
      const folder = project({ 'src/a.unit.spec.ts': markingSpec('unit') });

      const run = await testScript(folder, [], { ...NO_DOCKER, CI: 'true' });

      expect(run.exitCode).toBe(0);
      expect(existsSync(join(folder, 'unit.ran'))).toBe(true);
    },
    SLOW
  );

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
    'notes each test by the name its package.json gives, which may differ from the folder’s',
    async () => {
      const folder = project({
        'package.json': '{ "name": "@bfloo/fixture", "private": true }\n',
        'src/a.unit.spec.ts':
          "import { expect, test } from 'bun:test';\n" +
          "test('one', () => { expect(1).toBe(1); });\n"
      });
      const progress = join(tempFolder(), 'progress.txt');

      const run = await testScript(folder, [], { BFLOO_TEST_PROGRESS: progress });

      expect(run.exitCode).toBe(0);
      expect(readFileSync(progress, 'utf8')).toBe('@bfloo/fixture\n');
    },
    SLOW
  );

  test(
    'notes each test that ends in the progress file it is given, a line with the package folder when there is no name',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts':
          "import { expect, test } from 'bun:test';\n" +
          "test('one', () => { expect(1).toBe(1); });\n" +
          "test('two', () => { expect(1).toBe(1); });\n",
        'src/b.unit.spec.ts': markingSpec('b')
      });
      const progress = join(tempFolder(), 'progress.txt');

      const run = await testScript(folder, [], { BFLOO_TEST_PROGRESS: progress });

      expect(run.exitCode).toBe(0);
      expect(readFileSync(progress, 'utf8')).toBe(`${basename(folder)}\n`.repeat(3));
    },
    SLOW
  );

  test(
    'writes no progress file unless it is given one',
    async () => {
      const folder = project({ 'src/a.unit.spec.ts': markingSpec('a') });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(0);
      expect(existsSync(join(folder, 'progress.txt'))).toBe(false);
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

  // pg would read them for any option a connection isn't given
  test(
    "keeps libpq's PG variables away from the specs",
    async () => {
      const folder = project({
        'src/a.unit.spec.ts':
          "import { expect, test } from 'bun:test';\n" +
          "test('reads the environment', () => { expect([process.env.PGSSLMODE, process.env.PGPASSWORD]).toEqual([undefined, undefined]); });\n"
      });

      const run = await testScript(folder, [], { PGSSLMODE: 'verify-full', PGPASSWORD: 'x' });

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

  // A suite skipped there would pass as one skipped for want of Docker
  test(
    'fails the suites of describePostgres, saying how to run the tests',
    async () => {
      const folder = project({ 'src/a.integration.spec.ts': postgresSpec() });

      const run = await runProcess([process.execPath, 'test', '--no-env-file'], {
        cwd: folder,
        timeout: 15_000
      });

      expect(run.exitCode).toBe(1);
      expect(run.stderr).toContain(
        "describePostgres() needs the test script's setup: run the tests with `bun run test`, not a bare `bun test`."
      );
      expect(run.stderr).toContain('(fail) database > needs PostgreSQL from the test script');
    },
    SLOW
  );
});

// A run that described its server wrong, which must not pass as one that skipped the suite
describe('describePostgres asking for TLS, given a server described wrong', () => {
  // A server described rightly, but for its TLS, which no test reaches
  const server = { host: '127.0.0.1', port: 1, user: 'postgres', password: 'unused' };

  test.each([
    {
      situation: 'a server without TLS, and no reason for it',
      described: server,
      said: 'describePostgres(…, { tls: true }) found a PostgreSQL without TLS: the test script starts it with TLS whenever openssl runs.'
    },
    {
      situation: 'TLS without its names',
      described: { ...server, tls: { authority: 'a', otherAuthority: 'b' } },
      said: "BFLOO_TEST_POSTGRES doesn't describe a server's TLS: "
    }
  ])(
    'fails the suite for $situation',
    async ({ described, said }) => {
      const folder = project({ 'src/a.integration.spec.ts': tlsSpec });

      const run = await runProcess([process.execPath, 'test', '--no-env-file'], {
        cwd: folder,
        env: { BFLOO_TEST_HARNESS: '1', BFLOO_TEST_POSTGRES: JSON.stringify(described) },
        timeout: 15_000
      });

      expect(run.exitCode).toBe(1);
      expect(run.stderr).toContain(said);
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
