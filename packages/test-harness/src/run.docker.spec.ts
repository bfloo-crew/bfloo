// The test script run as a package runs it, on throwaway projects: PostgreSQL with and without
// Docker, binary specs, the quick and the container lane, the guard that keeps docker out of the
// quick lane, the workers, the person's path filters and flags, the progress file, the run's
// options and environment, signals, a bare `bun test`, and git variables kept out. It runs docker
// itself, so it is a `*.docker.spec.ts` and runs in the container lane

import { describe, expect, onTestFinished, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { availableParallelism, hostname } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { eventually } from './eventually.ts';
import { imagesFrom, PRIMARY_MAJOR } from './harness-env.ts';
import { describePostgres } from './postgres.ts';
import { runProcess } from './process.ts';
import { HARNESS_FOLDER, POSTGRES_DOCKERFILE, RUN_LABEL } from './runner/plan.ts';
import { flagsOfPass, primaryOnlyNote } from './runner/versions.ts';
import { tempFolder } from './temp-folder.ts';
import { project } from './test/project.fixtures.ts';
import { RUN_SCRIPT, SLOW, testScript } from './test/run-script.fixtures.ts';

// The harness's entry, for the throwaway projects' specs to import by its path
const HARNESS_INDEX = join(HARNESS_FOLDER, 'src', 'index.ts');

// pg as the harness has it: a project in a temporary folder has no node_modules of its own
const PG_MODULE = Bun.resolveSync('pg', HARNESS_FOLDER);

// How long a nested run over all four majors may take, in milliseconds (as of 2026-11-25): four
// servers started one after another, each ready in under a second where the images are on the
// machine, and a pull of the images that are not
const FOUR_SERVERS = 90_000;

// A test's own limit for such a nested run, above the run's, so the run's own message comes first
const FOUR_SERVERS_TEST = 100_000;

// How long a test waits for a nested run to have its PostgreSQL started and its first spec
// running: up to 6.4 s on CI's two-core runner with the CLI's tests beside it (measured on
// 2026-11-22), so 20 s, with room, leaves the rest of the test inside its 35
const STARTED_LIMIT = 20_000;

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
      expect(run.stderr).toMatch(
        /^Docker isn't running, and CI runs every PostgreSQL spec: the run needs Docker\.\nLog of this failed run: \S+\n$/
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
      const folder = project({ 'src/a.docker.spec.ts': postgresSpec(then) });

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
        'src/a.docker.spec.ts': postgresSpec('await Bun.sleep(10_000);')
      });
      const script = Bun.spawn([RUN_SCRIPT], {
        cwd: folder,
        env: { PATH: process.env.PATH ?? '', ...dockerEnvironment() },
        stdout: 'ignore',
        stderr: 'ignore'
      });
      const name = await eventually(() => readFileSync(join(folder, 'run.txt'), 'utf8'), {
        timeout: STARTED_LIMIT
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
      const folder = project({ 'src/a.docker.spec.ts': postgresSpec() });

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
      const image = imagesFrom(readFileSync(POSTGRES_DOCKERFILE, 'utf8'))[PRIMARY_MAJOR];
      // A process that has ended, so its run is gone; this test's own is still running
      const ended = Bun.spawnSync(['true']).pid;
      const [left, running] = [`${hostname()}/${ended}`, `${hostname()}/${process.pid}`];
      const ids = [left, running].map((run) => createContainer(image, run));
      onTestFinished(() => {
        Bun.spawnSync(['docker', 'rm', '--force', '--volumes', ...ids]);
      });
      const folder = project({ 'src/a.docker.spec.ts': postgresSpec() });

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
      const folder = project({ 'src/a.docker.spec.ts': postgresSpec() });

      // Held to 15 seconds, half the 30 the script waits for a server that never answers: a run
      // that waited it out fails there, however busy the machine, so no clock is read here
      const run = await testScript(
        folder,
        [],
        { ...dockerEnvironment(), PATH: `${bin}:${plain}` },
        15_000
      );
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
        'src/b.docker.spec.ts': postgresSpec()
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
      expect(run.stderr).toMatch(
        /^openssl isn't installed, and CI runs every TLS spec: the run needs openssl\.\nLog of this failed run: \S+\n$/
      );
      expect(existsSync(join(folder, 'run.txt'))).toBe(false);
    },
    SLOW
  );

  test(
    'makes a tls_only role a plain one where the run had no openssl, so no group is there to refuse it',
    async () => {
      const folder = project({
        'src/a.integration.spec.ts':
          "import { expect, test } from 'bun:test';\n" +
          "import { writeFileSync } from 'node:fs';\n" +
          `import { Client } from '${PG_MODULE}';\n` +
          `import { describePostgres, freshDatabase, testRole } from '${HARNESS_INDEX}';\n` +
          "describePostgres('roles', () => {\n" +
          "  test('connects', async () => {\n" +
          '    const { connection, sql } = await freshDatabase();\n' +
          "    const role = await testRole(connection, sql, 'tls_only');\n" +
          '    const client = new Client({ ...connection, ...role, ssl: false });\n' +
          '    await client.connect();\n' +
          "    expect((await client.query('SELECT 1 AS one')).rows).toEqual([{ one: 1 }]);\n" +
          '    await client.end();\n' +
          "    writeFileSync('connected.txt', '');\n" +
          '  });\n' +
          '});\n'
      });

      const run = await testScript(folder, [], { ...dockerEnvironment(), PATH: withoutOpenssl() });

      expect({
        exitCode: run.exitCode,
        connected: existsSync(join(folder, 'connected.txt'))
      }).toEqual({
        exitCode: 0,
        connected: true
      });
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

// The option that declares a suite for every major, written in two pieces: the test script reads a
// spec file's text loosely and refuses `*.docker.spec.ts` files that hold it (versions.ts), as this
// one is
const EVERY_OPTION = "versions: 'ev" + "ery'";

// A spec file of three suites, each of whose tests notes the suite's kind, the major and the port
// of its server in ran.log: one declared for every major, a plain one, and one declared for every
// major that waits. `inEvery` is more code for the test of the suite for every major
const versionsSpec = (inEvery = '') =>
  "import { expect, test } from 'bun:test';\n" +
  "import { appendFileSync } from 'node:fs';\n" +
  `import { describePostgres, freshDatabase } from '${HARNESS_INDEX}';\n` +
  'async function noted(kind: string) {\n' +
  '  const { connection } = await freshDatabase();\n' +
  '  appendFileSync("ran.log", `${kind} ${connection.major} ${connection.port}\\n`);\n' +
  '  expect([15, 16, 17, 18]).toContain(connection.major);\n' +
  '  return connection;\n' +
  '}\n' +
  "describePostgres('everywhere', () => {\n" +
  "  test('works', async () => {\n" +
  "    const connection = await noted('every');\n" +
  `    ${inEvery}\n` +
  '  });\n' +
  `}, { ${EVERY_OPTION} });\n` +
  "describePostgres('plain', () => {\n" +
  "  test('works', async () => { await noted('plain'); });\n" +
  '});\n' +
  "describePostgres('waiting', () => {\n" +
  "  test('works', async () => { await noted('waiting'); });\n" +
  `}, { ${EVERY_OPTION}, waits: 'TODO(spec): later' });\n`;

// A spec file of two suites, each with one test that notes itself in ran.log: a suite declared for
// every major, and a plain `describe` that needs no server (its line has major 0 and port 0). Their
// tests are named `everything works` and `serverless works`, for a test name pattern to tell apart
const serverlessSpec =
  "import { describe, expect, test } from 'bun:test';\n" +
  "import { appendFileSync } from 'node:fs';\n" +
  `import { describePostgres, freshDatabase } from '${HARNESS_INDEX}';\n` +
  "describePostgres('everything', () => {\n" +
  "  test('works', async () => {\n" +
  '    const { connection } = await freshDatabase();\n' +
  '    appendFileSync("ran.log", `every ${connection.major} ${connection.port}\\n`);\n' +
  '    expect(connection.major).toBeGreaterThan(0);\n' +
  '  });\n' +
  `}, { ${EVERY_OPTION} });\n` +
  "describe('serverless', () => {\n" +
  "  test('works', () => {\n" +
  "    appendFileSync('ran.log', 'serverless 0 0\\n');\n" +
  '    expect(1).toBe(1);\n' +
  '  });\n' +
  '});\n';

// What ran.log of a nested run says ran, as `<kind> <major>`, in order, and the ports of the
// servers it ran against; nothing ran when the run wrote no ran.log. A suite that ran against no
// server writes the port 0, which is left out: Docker's `publish=0` filter matches containers
// that publish other ports, such as another project's
function ranIn(folder: string): { ran: string[]; ports: string[] } {
  if (!existsSync(join(folder, 'ran.log'))) {
    return { ran: [], ports: [] };
  }
  const lines = readFileSync(join(folder, 'ran.log'), 'utf8').split('\n').filter(Boolean);
  return {
    ran: lines.map((line) => line.split(' ').slice(0, 2).join(' ')),
    ports: lines.map((line) => line.split(' ')[2] ?? '').filter((port) => port !== '0')
  };
}

// The IDs of the containers, running or not, that publish a port
function publishing(port: string): string {
  return Bun.spawnSync([
    'docker',
    'ps',
    '--all',
    '--quiet',
    '--filter',
    `publish=${port}`
  ]).stdout.toString();
}

// These run the script over all four servers, which Docker starts one after another
describePostgres('the test script, over the PostgreSQL majors', () => {
  // What a whole run over all four majors left, read once for the three tests below: a nested run
  // takes a minute, and its folder is removed when the test that made it ends, so what they check
  // is read from it before
  let whole:
    | Promise<{
        run: Awaited<ReturnType<typeof testScript>>;
        announced: string[];
        laneLines: string[];
        ran: string[];
        containersLeft: string;
      }>
    | undefined;

  // The whole run, made by the first test that asks and shared with the others
  const wholeRun = () =>
    (whole ??= (async () => {
      const folder = project({ 'src/a.integration.spec.ts': versionsSpec() });
      const progress = join(tempFolder(), 'progress.txt');

      const run = await testScript(
        folder,
        [],
        { ...dockerEnvironment(), BFLOO_TEST_WORKERS: '2', BFLOO_TEST_PROGRESS: progress },
        FOUR_SERVERS
      );
      const { ran, ports } = ranIn(folder);
      return {
        run,
        announced: readFileSync(progress, 'utf8')
          .split('\n')
          .filter((line) => line.includes('\tfiles\t'))
          .map((line) => line.replace(`${basename(folder)}\t`, '')),
        laneLines: readFileSync(progress, 'utf8')
          .split('\n')
          .filter((line) => line.includes('\tlane\t'))
          .map((line) => line.replace(`${basename(folder)}\t`, '')),
        ran,
        containersLeft: ports.map(publishing).join('')
      };
    })());

  test(
    'writes one lane line for the quick lane of each of the four passes',
    async () => {
      const { laneLines } = await wholeRun();

      expect(laneLines).toEqual(['lane\t1', 'lane\t1', 'lane\t1', 'lane\t1']);
    },
    FOUR_SERVERS_TEST
  );

  test(
    'runs a whole run in a pass for each major, with a lane for each, announces the files of all of them once, and leaves no container',
    async () => {
      const { run, announced, containersLeft } = await wholeRun();

      expect({
        exitCode: run.exitCode,
        announced,
        containersLeft,
        lanes: run.stderr.split('\n').filter((line) => line.startsWith('Quick lane')),
        primaryOnly: run.stderr.includes('PostgreSQL 16 only')
      }).toEqual({
        exitCode: 0,
        announced: ['files\t4'],
        containersLeft: '',
        lanes: [
          'Quick lane: 1 spec file, 2 workers',
          'Quick lane, PostgreSQL 15: 1 spec file, 2 workers',
          'Quick lane, PostgreSQL 17: 1 spec file, 2 workers',
          'Quick lane, PostgreSQL 18: 1 spec file, 2 workers'
        ],
        primaryOnly: false
      });
    },
    FOUR_SERVERS_TEST
  );

  test(
    'runs a suite for every major on each of the four, and a plain one and the one that waits on the primary only',
    async () => {
      const { ran } = await wholeRun();

      expect(ran).toEqual([
        'every 16',
        'plain 16',
        'waiting 16',
        'every 15',
        'every 17',
        'every 18'
      ]);
    },
    FOUR_SERVERS_TEST
  );

  test(
    'lists the suite that waits once, though three passes skipped it',
    async () => {
      const { run } = await wholeRun();

      const heading =
        '1 PostgreSQL suite waits to run on every major (they run on PostgreSQL 16 only):';
      const lines = run.stdout.split('\n');

      expect({
        headings: lines.filter((line) => line === heading).length,
        suites: lines.filter((line) => line.startsWith('  src/a.integration.spec.ts > waiting'))
      }).toEqual({
        headings: 1,
        suites: ['  src/a.integration.spec.ts > waiting: TODO(spec): later']
      });
    },
    FOUR_SERVERS_TEST
  );

  test(
    'runs a run given a path over the primary major only, and says so before its lanes',
    async () => {
      const folder = project({ 'src/a.integration.spec.ts': versionsSpec() });

      const run = await testScript(folder, ['src/a.integration'], dockerEnvironment());
      const { ran, ports } = ranIn(folder);

      expect({
        exitCode: run.exitCode,
        ran,
        containersLeft: ports.map(publishing).join(''),
        said: run.stderr.startsWith(`${primaryOnlyNote()}\nQuick lane: 1 spec file`),
        waiting: run.stdout.includes('suite waits to run')
      }).toEqual({
        exitCode: 0,
        ran: ['every 16', 'plain 16', 'waiting 16'],
        containersLeft: '',
        said: true,
        waiting: false
      });
    },
    SLOW
  );

  test(
    "runs only the suite for every major when the variable names one major, on that major's server alone",
    async () => {
      const folder = project({ 'src/a.integration.spec.ts': versionsSpec() });

      const run = await testScript(folder, [], {
        ...dockerEnvironment(),
        BFLOO_TEST_POSTGRES_VERSIONS: '17',
        BFLOO_TEST_WORKERS: '2'
      });
      const { ran, ports } = ranIn(folder);

      expect({
        exitCode: run.exitCode,
        ran,
        containersLeft: ports.map(publishing).join(''),
        lanes: run.stderr.split('\n').filter((line) => line.startsWith('Quick lane')),
        waiting: run.stdout.includes(
          '1 PostgreSQL suite waits to run on every major (they run on PostgreSQL 16 only):\n  src/a.integration.spec.ts > waiting: TODO(spec): later\n'
        )
      }).toEqual({
        exitCode: 0,
        ran: ['every 17'],
        containersLeft: '',
        lanes: ['Quick lane, PostgreSQL 17: 1 spec file, 2 workers'],
        waiting: true
      });
    },
    SLOW
  );

  test(
    "runs on the primary major's pass every suite of a file",
    async () => {
      const folder = project({ 'src/a.integration.spec.ts': serverlessSpec });

      const run = await testScript(folder, ['src/a.integration'], dockerEnvironment());
      const { ran, ports } = ranIn(folder);

      expect({
        exitCode: run.exitCode,
        ran,
        containersLeft: ports.map(publishing).join('')
      }).toEqual({ exitCode: 0, ran: ['every 16', 'serverless 0'], containersLeft: '' });
    },
    SLOW
  );

  test(
    "runs on another major's pass only the suite for every major",
    async () => {
      const folder = project({ 'src/a.integration.spec.ts': serverlessSpec });

      const run = await testScript(folder, [], {
        ...dockerEnvironment(),
        BFLOO_TEST_POSTGRES_VERSIONS: '17'
      });
      const { ran, ports } = ranIn(folder);

      expect({
        exitCode: run.exitCode,
        ran,
        containersLeft: ports.map(publishing).join('')
      }).toEqual({ exitCode: 0, ran: ['every 17'], containersLeft: '' });
    },
    SLOW
  );

  test(
    "joins the person's -t to the version's pattern on another major's pass",
    async () => {
      const folder = project({ 'src/a.integration.spec.ts': serverlessSpec });

      const run = await testScript(folder, ['-t', 'everything'], {
        ...dockerEnvironment(),
        BFLOO_TEST_POSTGRES_VERSIONS: '17'
      });

      expect([run.exitCode, ranIn(folder).ran]).toEqual([0, ['every 17']]);
    },
    SLOW
  );

  test(
    "passes when the person's -t matches no test of another major's pass",
    async () => {
      const folder = project({ 'src/a.integration.spec.ts': serverlessSpec });

      const run = await testScript(folder, ['-t', 'serverless'], {
        ...dockerEnvironment(),
        BFLOO_TEST_POSTGRES_VERSIONS: '17'
      });

      expect([run.exitCode, ranIn(folder).ran]).toEqual([0, []]);
    },
    SLOW
  );

  test(
    "reads an empty BFLOO_TEST_POSTGRES_VERSIONS as unset: a run given a path takes the primary major's pass alone",
    async () => {
      const folder = project({ 'src/a.integration.spec.ts': versionsSpec() });

      const run = await testScript(folder, ['src/a.integration'], {
        ...dockerEnvironment(),
        BFLOO_TEST_POSTGRES_VERSIONS: ''
      });
      const { ran, ports } = ranIn(folder);

      expect({
        exitCode: run.exitCode,
        ran,
        containersLeft: ports.map(publishing).join(''),
        said: run.stderr.startsWith(`${primaryOnlyNote()}\nQuick lane: 1 spec file`)
      }).toEqual({
        exitCode: 0,
        ran: ['every 16', 'plain 16', 'waiting 16'],
        containersLeft: '',
        said: true
      });
    },
    SLOW
  );

  test(
    "names the version of a suite for every major that fails on one, in the output and in the run's log, and runs the passes after it",
    async () => {
      const folder = project({
        'src/a.integration.spec.ts': versionsSpec('expect(connection.major).not.toBe(17);')
      });

      const run = await testScript(folder, [], dockerEnvironment(), FOUR_SERVERS);
      const logs = readdirSync(join(folder, '.test-failures')).filter((name) =>
        name.endsWith('.log')
      );
      const log = readFileSync(join(folder, '.test-failures', logs[0] ?? ''), 'utf8');

      expect({
        exitCode: run.exitCode,
        output: run.stderr.includes('(fail) everywhere (PostgreSQL 17) > works'),
        logs: logs.length,
        logNamesLane: log.includes('Quick lane, PostgreSQL 17: failed'),
        logNamesTest: log.includes('(fail) everywhere (PostgreSQL 17) > works'),
        laterPass: ranIn(folder).ran.at(-1)
      }).toEqual({
        exitCode: 1,
        output: true,
        logs: 1,
        logNamesLane: true,
        logNamesTest: true,
        laterPass: 'every 18'
      });
    },
    FOUR_SERVERS_TEST
  );
});

// These end the run before a server starts, or need none, so no Docker is needed
describe('the test script, given the PostgreSQL majors to take', () => {
  test.each([{ value: '14' }, { value: 'every' }, { value: '17,18' }])(
    'refuses the value $value of BFLOO_TEST_POSTGRES_VERSIONS before any build or container, with exit code 1',
    async ({ value }) => {
      const folder = project({
        ...BUILDS,
        'src/a.integration.spec.ts': postgresSpec()
      });

      const run = await testScript(folder, [], {
        ...NO_DOCKER,
        BFLOO_TEST_POSTGRES_VERSIONS: value
      });

      expect({
        exitCode: run.exitCode,
        stderr: run.stderr,
        built: existsSync(join(folder, 'builds.log'))
      }).toEqual({
        exitCode: 1,
        stderr: `BFLOO_TEST_POSTGRES_VERSIONS must be all, 15, 16, 17, 18: it holds ${JSON.stringify(value)}.\n`,
        built: false
      });
    },
    SLOW
  );

  test(
    'refuses a suite for every major declared outside a spec file, before any build or container',
    async () => {
      const folder = project({
        ...BUILDS,
        'src/a.integration.spec.ts': postgresSpec(),
        'src/test/suites.fixtures.ts':
          `import { describePostgres } from '${HARNESS_INDEX}';\n` +
          `describePostgres('shared', () => {}, { ${EVERY_OPTION} });\n`
      });

      const run = await testScript(folder, [], NO_DOCKER);

      expect({ exitCode: run.exitCode, stderr: run.stderr }).toEqual({
        exitCode: 1,
        stderr:
          "A suite for every PostgreSQL major is declared in its spec file, not in src/test/suites.fixtures.ts: the test script finds the files for the other majors' passes by their spec files.\n"
      });
    },
    SLOW
  );

  test(
    'refuses a suite for every major declared in a *.docker.spec.ts file, before any build or container',
    async () => {
      const folder = project({
        ...BUILDS,
        'src/a.integration.spec.ts': postgresSpec(),
        'src/b.docker.spec.ts':
          `import { describePostgres } from '${HARNESS_INDEX}';\n` +
          `describePostgres('shared', () => {}, { ${EVERY_OPTION} });\n`
      });

      const run = await testScript(folder, [], NO_DOCKER);

      expect({
        exitCode: run.exitCode,
        stderr: run.stderr,
        built: existsSync(join(folder, 'builds.log'))
      }).toEqual({
        exitCode: 1,
        stderr:
          'A suite for every PostgreSQL major cannot be declared in a *.docker.spec.ts file: only the quick lane runs on the other majors: src/b.docker.spec.ts\n',
        built: false
      });
    },
    SLOW
  );

  test(
    'says there is nothing to run when one major is asked for and no spec holds a suite for every major, and exits 0',
    async () => {
      const folder = project({
        'src/a.integration.spec.ts': postgresSpec(),
        'src/b.unit.spec.ts': markingSpec('unit')
      });

      const run = await testScript(folder, [], {
        ...NO_DOCKER,
        BFLOO_TEST_POSTGRES_VERSIONS: '18'
      });

      expect({
        exitCode: run.exitCode,
        stdout: run.stdout,
        stderr: run.stderr,
        ran: existsSync(join(folder, 'unit.ran'))
      }).toEqual({
        exitCode: 0,
        stdout:
          'No spec file holds a suite for every PostgreSQL major, so PostgreSQL 18 has nothing to run here.\n',
        stderr: '',
        ran: false
      });
    },
    SLOW
  );

  test(
    'runs only the first pass, and lists the suites it skips once, where no Docker runs',
    async () => {
      const folder = project({ 'src/a.integration.spec.ts': versionsSpec() });

      const run = await testScript(folder, [], { ...NO_DOCKER, BFLOO_TEST_WORKERS: '2' });

      expect({
        exitCode: run.exitCode,
        lanes: run.stderr.split('\n').filter((line) => line.startsWith('Quick lane')),
        listed: run.stdout.slice(run.stdout.indexOf('\n3 PostgreSQL'))
      }).toEqual({
        exitCode: 0,
        lanes: ['Quick lane: 1 spec file, 2 workers'],
        listed:
          "\n3 PostgreSQL suites skipped: Docker isn't running. They run when Docker does:\n" +
          '  src/a.integration.spec.ts > everywhere\n' +
          '  src/a.integration.spec.ts > plain\n' +
          '  src/a.integration.spec.ts > waiting\n'
      });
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
    'notes the files the run will run, each test and each file that ends, and each lane that ends, by the name its package.json gives',
    async () => {
      const folder = project({
        'package.json': '{ "name": "@bfloo/fixture", "private": true }\n',
        'src/a.unit.spec.ts':
          "import { expect, test } from 'bun:test';\n" +
          "test('one', () => { expect(1).toBe(1); });\n",
        'src/b.docker.spec.ts': markingSpec('b')
      });
      const progress = join(tempFolder(), 'progress.txt');

      const run = await testScript(folder, [], { BFLOO_TEST_PROGRESS: progress });

      expect(run.exitCode).toBe(0);
      expect(readFileSync(progress, 'utf8').split('\n').sort()).toEqual([
        '',
        '@bfloo/fixture\tfile',
        '@bfloo/fixture\tfile',
        '@bfloo/fixture\tfiles\t2',
        '@bfloo/fixture\tlane\t1',
        '@bfloo/fixture\tlane\t1',
        '@bfloo/fixture\ttest',
        '@bfloo/fixture\ttest'
      ]);
    },
    SLOW
  );

  test(
    'announces the files of both lanes once, as one total, before the first lane runs',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts': markingSpec('a'),
        'src/b.unit.spec.ts': markingSpec('b'),
        'src/c.docker.spec.ts': markingSpec('c')
      });
      const progress = join(tempFolder(), 'progress.txt');

      const run = await testScript(folder, [], { BFLOO_TEST_PROGRESS: progress });
      const announced = readFileSync(progress, 'utf8')
        .split('\n')
        .filter((line) => line.includes('\tfiles\t'))
        .map((line) => line.replace(`${basename(folder)}\t`, ''));

      expect(run.exitCode).toBe(0);
      expect(announced).toEqual(['files\t3']);
    },
    SLOW
  );

  test(
    'notes a line with the package folder when there is no package name',
    async () => {
      const folder = project({ 'src/a.unit.spec.ts': markingSpec('a') });
      const progress = join(tempFolder(), 'progress.txt');

      const run = await testScript(folder, [], { BFLOO_TEST_PROGRESS: progress });

      expect(run.exitCode).toBe(0);
      expect(readFileSync(progress, 'utf8').split('\n')[0]).toBe(`${basename(folder)}\tfiles\t1`);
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
    'passes a signal on to the tests it runs, leaves none running, starts no lane after it and removes the container',
    async () => {
      // A PostgreSQL spec in the quick lane that writes its process down and waits, so the script
      // has a container running when the signal comes
      const folder = project({
        'src/a.integration.spec.ts': postgresSpec(
          "writeFileSync('tests.pid', String(process.pid)); await Bun.sleep(10_000);"
        ),
        'src/b.docker.spec.ts': markingSpec('container')
      });
      const script = Bun.spawn([RUN_SCRIPT], {
        cwd: folder,
        env: { ...dockerEnvironment(), PATH: process.env.PATH ?? '' },
        stdout: 'ignore',
        stderr: 'ignore'
      });
      const testsPid = await eventually(
        () => Number(readFileSync(join(folder, 'tests.pid'), 'utf8')),
        { timeout: STARTED_LIMIT }
      );

      script.kill('SIGTERM');

      expect(await script.exited).toBe(143);

      await eventually(() => {
        expect(() => process.kill(testsPid, 0)).toThrow('ESRCH');
      });

      expect(existsSync(join(folder, 'container.ran'))).toBe(false);
      expect(containersOf(readFileSync(join(folder, 'run.txt'), 'utf8'))).toBe('');
    },
    SLOW
  );

  test(
    'passes a signal on to the binary it warms up, and ends with the signal’s code, not a lane',
    async () => {
      // A build whose binary writes its process down and waits, as `--version` does not
      const folder = project({
        'package.json': BUILDS['package.json'],
        'build.sh':
          "mkdir -p dist\nprintf '#!/bin/sh\\necho $$ > binary.pid\\nexec sleep 30\\n' > dist/bfloo\nchmod +x dist/bfloo\n",
        'src/a.binary.spec.ts': binarySpec('first'),
        'src/b.unit.spec.ts': markingSpec('b')
      });
      const script = Bun.spawn([RUN_SCRIPT], {
        cwd: folder,
        env: { PATH: process.env.PATH ?? '' },
        stdout: 'ignore',
        stderr: 'ignore'
      });
      const binaryPid = await eventually(() =>
        Number(readFileSync(join(folder, 'binary.pid'), 'utf8'))
      );

      script.kill('SIGTERM');

      expect(await script.exited).toBe(143);

      await eventually(() => {
        expect(() => process.kill(binaryPid, 0)).toThrow('ESRCH');
      });

      expect(existsSync(join(folder, 'b.ran'))).toBe(false);
    },
    SLOW
  );
});

// A spec that adds a line to order.log when it starts and another when it ends, with a pause
// between: two of them running at once would show lines of one between the other's
const pausingSpec = (name: string) =>
  "import { expect, test } from 'bun:test';\n" +
  "import { appendFileSync } from 'node:fs';\n" +
  `test('${name}', async () => {\n` +
  `  appendFileSync('order.log', 'start ${name}\\n');\n` +
  '  await Bun.sleep(300);\n' +
  `  appendFileSync('order.log', 'end ${name}\\n');\n` +
  '  expect(true).toBe(true);\n' +
  '});\n';

// A spec that adds a line to order.log when it runs
const loggingSpec = (name: string) =>
  "import { expect, test } from 'bun:test';\n" +
  "import { appendFileSync } from 'node:fs';\n" +
  `test('${name}', () => { appendFileSync('order.log', '${name}\\n'); expect(true).toBe(true); });\n`;

// A spec that says it is here, then waits for the other spec to say so: if the two never run at
// the same time, neither sees the other and both fail after ten seconds
const meetingSpec = (me: string, other: string) =>
  "import { expect, test } from 'bun:test';\n" +
  "import { existsSync, writeFileSync } from 'node:fs';\n" +
  `test('meets ${other}', async () => {\n` +
  `  writeFileSync('${me}.here', '');\n` +
  '  const deadline = Date.now() + 10_000;\n' +
  `  while (!existsSync('${other}.here') && Date.now() < deadline) { await Bun.sleep(20); }\n` +
  `  expect(existsSync('${other}.here')).toBe(true);\n` +
  '});\n';

// A spec with two tests, `keep <name>` and `drop <name>`, each leaving a file when it runs
const keepAndDropSpec = (name: string) =>
  "import { expect, test } from 'bun:test';\n" +
  "import { writeFileSync } from 'node:fs';\n" +
  `test('keep ${name}', () => { writeFileSync('${name}.kept', ''); expect(true).toBe(true); });\n` +
  `test('drop ${name}', () => { writeFileSync('${name}.dropped', ''); expect(true).toBe(true); });\n`;

// A spec that runs `docker --version` and expects it to work, with nothing on stderr: a failure
// shows what docker said, as a spec that reports its program's stderr does
const dockerSpec = () =>
  "import { expect, test } from 'bun:test';\n" +
  "test('runs docker', () => {\n" +
  "  const run = Bun.spawnSync(['docker', '--version']);\n" +
  "  expect([run.exitCode, run.stderr.toString()]).toEqual([0, '']);\n" +
  '});\n';

// A PATH with a docker that prints `fake` and exits 0, in front of the test's own
function withFakeDocker(): { bin: string; PATH: string } {
  const bin = tempFolder();
  writeFileSync(join(bin, 'docker'), '#!/bin/sh\necho fake\n', { mode: 0o755 });
  return { bin, PATH: `${bin}:${process.env.PATH ?? ''}` };
}

// A number of workers in words, as the script says it: `1 worker`, `12 workers`
function workersWord(count: number): string {
  return `${count} ${count === 1 ? 'worker' : 'workers'}`;
}

// The test script's two lanes: which spec files run in each, in what order, how, the guard on the
// quick lane's PATH, the workers, and what a person's path filters and flags select
describe('the test script, with its two lanes', () => {
  test(
    'runs the quick lane first and the container lane after it, its files one at a time',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts': loggingSpec('quick'),
        'src/c.docker.spec.ts': pausingSpec('c'),
        'src/d.docker.spec.ts': pausingSpec('d')
      });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(0);
      expect(readFileSync(join(folder, 'order.log'), 'utf8')).toBe(
        'quick\nstart c\nend c\nstart d\nend d\n'
      );
    },
    SLOW
  );

  test(
    'runs the quick lane files together, in as many workers as BFLOO_TEST_WORKERS says',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts': meetingSpec('a', 'b'),
        'src/b.unit.spec.ts': meetingSpec('b', 'a')
      });

      const run = await testScript(folder, [], { BFLOO_TEST_WORKERS: '2' });

      expect(run.exitCode).toBe(0);
      expect(run.stderr).toContain('Quick lane: 2 spec files, 2 workers\n');
    },
    SLOW
  );

  test(
    'gives the quick lane as many workers as the machine has cores when the variable is unset',
    async () => {
      const folder = project({ 'src/a.unit.spec.ts': markingSpec('a') });

      const run = await testScript(folder);

      expect(run.stderr).toContain(
        `Quick lane: 1 spec file, ${workersWord(availableParallelism())}\n`
      );
    },
    SLOW
  );

  test.each([{ value: '0' }, { value: '-1' }, { value: '2.5' }, { value: 'many' }, { value: '' }])(
    'refuses BFLOO_TEST_WORKERS=$value before it builds or runs anything',
    async ({ value }) => {
      const folder = project({
        ...BUILDS,
        'src/a.binary.spec.ts': binarySpec('first'),
        'src/b.unit.spec.ts': markingSpec('b')
      });

      const run = await testScript(folder, [], { BFLOO_TEST_WORKERS: value });

      expect(run.exitCode).toBe(1);
      expect(run.stderr).toBe(
        `BFLOO_TEST_WORKERS must be a positive whole number of workers, such as 4: it holds ${JSON.stringify(value)}.\n`
      );
      expect([existsSync(join(folder, 'builds.log')), existsSync(join(folder, 'b.ran'))]).toEqual([
        false,
        false
      ]);
    },
    SLOW
  );

  test(
    'runs a lane that has files and leaves the other out, with no heading for it',
    async () => {
      const quick = project({ 'src/a.unit.spec.ts': markingSpec('a') });
      const container = project({ 'src/b.docker.spec.ts': markingSpec('b') });

      const [quickRun, containerRun] = [await testScript(quick), await testScript(container)];

      expect([
        quickRun.stderr.includes('Quick lane:') && !quickRun.stderr.includes('Container lane:'),
        containerRun.stderr.includes('Container lane: 1 spec file, one at a time\n') &&
          !containerRun.stderr.includes('Quick lane:'),
        existsSync(join(quick, 'a.ran')),
        existsSync(join(container, 'b.ran'))
      ]).toEqual([true, true, true, true]);
    },
    SLOW
  );

  test(
    'runs the container lane when the quick lane failed, and fails with the quick lane’s code',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts':
          "import { expect, test } from 'bun:test';\ntest('fails', () => { expect(1).toBe(2); });\n",
        'src/b.docker.spec.ts': markingSpec('container')
      });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(1);
      expect(existsSync(join(folder, 'container.ran'))).toBe(true);
    },
    SLOW
  );

  test(
    'fails when the container lane fails and the quick lane passed',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts': markingSpec('quick'),
        'src/b.docker.spec.ts':
          "import { expect, test } from 'bun:test';\ntest('fails', () => { expect(1).toBe(2); });\n"
      });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(1);
      expect(existsSync(join(folder, 'quick.ran'))).toBe(true);
    },
    SLOW
  );

  test(
    'fails a quick lane spec that runs docker, saying to name it *.docker.spec.ts',
    async () => {
      const { PATH } = withFakeDocker();
      const folder = project({ 'src/a.integration.spec.ts': dockerSpec() });

      const run = await testScript(folder, [], { PATH });

      expect(run.exitCode).toBe(1);
      expect(run.stderr).toContain(
        'This spec runs docker: name it *.docker.spec.ts, so it runs in the container lane.'
      );
    },
    SLOW
  );

  test(
    'lets the same spec run docker, named *.docker.spec.ts, in the container lane',
    async () => {
      const { PATH } = withFakeDocker();
      const folder = project({ 'src/a.docker.spec.ts': dockerSpec() });

      const run = await testScript(folder, [], { PATH });

      expect(run.exitCode).toBe(0);
    },
    SLOW
  );

  test(
    'leaves a quick lane spec that sets its own PATH, with a docker of its own, alone',
    async () => {
      const folder = project({
        'src/a.integration.spec.ts':
          "import { expect, test } from 'bun:test';\n" +
          "import { writeFileSync } from 'node:fs';\n" +
          "import { join } from 'node:path';\n" +
          `import { tempFolder } from '${HARNESS_INDEX}';\n` +
          "test('runs its own docker', () => {\n" +
          '  const bin = tempFolder();\n' +
          "  writeFileSync(join(bin, 'docker'), '#!/bin/sh\\necho own\\n', { mode: 0o755 });\n" +
          "  const run = Bun.spawnSync(['docker'], { env: { PATH: bin } });\n" +
          "  expect(run.stdout.toString()).toBe('own\\n');\n" +
          '});\n'
      });

      const run = await testScript(folder);

      expect(run.exitCode).toBe(0);
    },
    SLOW
  );

  test(
    'puts the stand-in docker first on the quick lane’s PATH only, and removes it after the run',
    async () => {
      const { bin, PATH } = withFakeDocker();
      const finds = (name: string) =>
        "import { expect, test } from 'bun:test';\n" +
        "import { writeFileSync } from 'node:fs';\n" +
        `test('finds docker', () => { writeFileSync('${name}.docker', String(Bun.which('docker'))); expect(true).toBe(true); });\n`;
      const folder = project({
        'src/a.unit.spec.ts': finds('quick'),
        'src/b.docker.spec.ts': finds('container')
      });

      const run = await testScript(folder, [], { PATH });
      const quickDocker = readFileSync(join(folder, 'quick.docker'), 'utf8');

      expect(run.exitCode).toBe(0);
      expect(readFileSync(join(folder, 'container.docker'), 'utf8')).toBe(join(bin, 'docker'));
      expect(quickDocker).not.toBe(join(bin, 'docker'));
      expect(existsSync(quickDocker)).toBe(false);
    },
    SLOW
  );

  test(
    'runs the files its path filters select in each lane, and no other',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts': markingSpec('a'),
        'src/b.unit.spec.ts': markingSpec('b'),
        'src/c.docker.spec.ts': markingSpec('c'),
        'src/d.docker.spec.ts': markingSpec('d')
      });

      const run = await testScript(folder, ['src/a', 'c.docker']);

      expect(run.exitCode).toBe(0);
      expect(['a', 'b', 'c', 'd'].map((name) => existsSync(join(folder, `${name}.ran`)))).toEqual([
        true,
        false,
        true,
        false
      ]);
    },
    SLOW
  );

  test(
    'runs one file, exactly, for a path filter that starts with ./',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts': markingSpec('a'),
        'src/a.unit.spec.tsx.unit.spec.ts': markingSpec('longer'),
        'src/c.docker.spec.ts': markingSpec('c')
      });

      const run = await testScript(folder, ['./src/a.unit.spec.ts']);

      expect(run.exitCode).toBe(0);
      expect(['a', 'longer', 'c'].map((name) => existsSync(join(folder, `${name}.ran`)))).toEqual([
        true,
        false,
        false
      ]);
    },
    SLOW
  );

  test(
    'runs only the container lane for a path filter that selects only its files',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts': markingSpec('a'),
        'src/c.docker.spec.ts': markingSpec('c')
      });

      const run = await testScript(folder, ['docker']);

      expect(run.exitCode).toBe(0);
      expect(run.stderr).not.toContain('Quick lane:');
      expect([existsSync(join(folder, 'a.ran')), existsSync(join(folder, 'c.ran'))]).toEqual([
        false,
        true
      ]);
    },
    SLOW
  );

  test(
    'fails, running nothing, for path filters that select no file',
    async () => {
      const folder = project({ 'src/a.unit.spec.ts': markingSpec('a') });

      const run = await testScript(folder, ['nowhere', './src/b.unit.spec.ts']);

      expect(run.exitCode).toBe(1);
      expect(run.stderr).toBe("No spec file matches 'nowhere', './src/b.unit.spec.ts'.\n");
      expect(existsSync(join(folder, 'a.ran'))).toBe(false);
    },
    SLOW
  );

  test(
    'passes its flags to both lanes, a flag’s value with it',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts': keepAndDropSpec('a'),
        'src/c.docker.spec.ts': keepAndDropSpec('c')
      });

      const run = await testScript(folder, ['--test-name-pattern', 'keep']);

      expect(run.exitCode).toBe(0);
      expect(
        ['a.kept', 'a.dropped', 'c.kept', 'c.dropped'].map((name) => existsSync(join(folder, name)))
      ).toEqual([true, false, true, false]);
    },
    SLOW
  );

  test(
    'passes when a test name pattern matches in one lane only',
    async () => {
      const folder = project({
        'src/a.unit.spec.ts': markingSpec('quickone'),
        'src/c.docker.spec.ts': markingSpec('containerone')
      });

      const run = await testScript(folder, ['-t', 'quickone']);

      expect(run.exitCode).toBe(0);
      expect([
        existsSync(join(folder, 'quickone.ran')),
        existsSync(join(folder, 'containerone.ran'))
      ]).toEqual([true, false]);
    },
    SLOW
  );

  test.each([{ flag: '--parallel' }, { flag: '--parallel=2' }])(
    'refuses $flag before it builds or runs anything',
    async ({ flag }) => {
      const folder = project({
        ...BUILDS,
        'src/a.binary.spec.ts': binarySpec('first'),
        'src/b.unit.spec.ts': markingSpec('b')
      });

      const run = await testScript(folder, [flag]);

      expect(run.exitCode).toBe(1);
      expect(run.stderr).toBe(
        '--parallel is set by the harness: use BFLOO_TEST_WORKERS (the container lane always runs one file at a time).\n'
      );
      expect([existsSync(join(folder, 'builds.log')), existsSync(join(folder, 'b.ran'))]).toEqual([
        false,
        false
      ]);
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
  const server = { host: '127.0.0.1', port: 1, user: 'postgres', password: 'unused', major: 16 };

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
    },
    {
      situation: 'no major',
      described: { host: server.host, port: server.port, user: server.user, password: 'unused' },
      said: "BFLOO_TEST_POSTGRES doesn't describe a server's major: "
    },
    {
      situation: 'a major the harness does not run',
      described: { ...server, major: 14 },
      said: "BFLOO_TEST_POSTGRES doesn't describe a server's major: "
    },
    {
      situation: "a major written as text, which only the variable's own value may be",
      described: { ...server, major: '16' },
      said: "BFLOO_TEST_POSTGRES doesn't describe a server's major: "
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

// A pass on another major than the primary, given a server without TLS, for a suite for every
// major that asks for it: the suite must fail there, and not be filtered out of the pass
describe('describePostgres for every major asking for TLS, in the pass of another major', () => {
  test(
    'fails the pass when the server has no TLS, and names the problem',
    async () => {
      const folder = project({
        'src/a.integration.spec.ts':
          "import { expect, test } from 'bun:test';\n" +
          `import { describePostgres } from '${HARNESS_INDEX}';\n` +
          "describePostgres('encrypted', () => {\n" +
          "  test('runs', () => { expect(true).toBe(true); });\n" +
          `}, { tls: true, ${EVERY_OPTION} });\n`
      });
      const server = {
        host: '127.0.0.1',
        port: 1,
        user: 'postgres',
        password: 'unused',
        major: 17
      };

      // The flags the pass of PostgreSQL 17 gives bun test, for a run with no test name pattern
      const run = await runProcess(
        [process.execPath, 'test', '--no-env-file', '--pass-with-no-tests', ...flagsOfPass([], 17)],
        {
          cwd: folder,
          env: { BFLOO_TEST_HARNESS: '1', BFLOO_TEST_POSTGRES: JSON.stringify(server) },
          timeout: 15_000
        }
      );

      expect(run.exitCode).toBe(1);
      expect(run.stderr).toContain('found a PostgreSQL without TLS');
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
