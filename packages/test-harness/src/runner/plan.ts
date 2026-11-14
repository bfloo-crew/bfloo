// Test only: what the test script (run.ts) decides, apart from the running it does, and the facts
// the playground script (playground.ts) shares with it: the image, the labels, the binary's path

import { Glob } from 'bun';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The harness package's own folder. */
export const HARNESS_FOLDER = join(import.meta.dirname, '..', '..');

/** The file that names the PostgreSQL image the specs run against, pinned by digest. */
export const POSTGRES_DOCKERFILE = join(HARNESS_FOLDER, 'postgres.Dockerfile');

/**
 * How long a test may run before Bun fails it, in milliseconds (as of 2026-11-12): above the 15
 * seconds a program a test runs may take (`RunOptions.timeout`), with room to spare, so a program
 * that hangs fails with its own message before Bun's.
 */
export const TEST_TIME_LIMIT = 20_000;

/** The label on every PostgreSQL container the test script starts, its value the run's name. */
export const RUN_LABEL = 'bfloo-test.run';

/**
 * The label on every playground's container, its value the playground's name: a key apart from
 * {@link RUN_LABEL}'s, so a test run's sweep never removes one.
 */
export const PLAYGROUND_LABEL = 'bfloo-playground.name';

/**
 * Builds the `bun test` command the test script runs: every spec file in a fresh process state
 * (`--isolate`), {@link TEST_TIME_LIMIT} for every test, no `.env` file read, the harness's
 * settings and its setup for every file, then the arguments the person passed, such as a spec's
 * path or `--test-name-pattern`.
 *
 * @param bun - The Bun executable to run.
 * @param args - The arguments the person passed to the test script.
 * @returns The command and its arguments.
 */
export function testCommand(bun: string, args: readonly string[]): string[] {
  return [
    bun,
    'test',
    // The `--config=` form: written as `bun --config X test`, Bun runs no test at all and exits 0
    // (as of 2026-10-17)
    `--config=${join(HARNESS_FOLDER, 'bunfig.toml')}`,
    '--isolate',
    // The `--timeout=` flag: a `timeout` under `[test]` in bunfig.toml isn't read (Bun 1.4.4)
    `--timeout=${TEST_TIME_LIMIT}`,
    '--no-env-file',
    '--preload',
    join(HARNESS_FOLDER, 'src', 'setup.ts'),
    ...args
  ];
}

/**
 * Lists a package's binary specs, which need the compiled binary.
 *
 * @param folder - The package's folder.
 * @returns Their paths under `src/`, relative to the folder, in order.
 */
export function findBinarySpecs(folder: string): string[] {
  return [...new Glob('src/**/*.binary.spec.ts').scanSync({ cwd: folder })].sort();
}

/**
 * Lists a package's test files that call `describePostgres`, which need the test script to start
 * PostgreSQL: its specs, its `*.fixtures.ts` files and the files in its `src/test/`.
 *
 * @param folder - The package's folder.
 * @returns Their paths under `src/`, relative to the folder, in order.
 */
export function findPostgresSpecs(folder: string): string[] {
  // The test files under src/, then those whose text calls it, in order
  return [...new Glob('src/**/*.ts').scanSync({ cwd: folder })]
    .filter(
      (path) =>
        path.endsWith('.spec.ts') || path.endsWith('.fixtures.ts') || path.startsWith('src/test/')
    )
    .filter((path) => /\bdescribePostgres\(/.test(readFileSync(join(folder, path), 'utf8')))
    .sort();
}

/**
 * Reads the image a Dockerfile names on its `FROM` line.
 *
 * @param text - The Dockerfile's text.
 * @returns The image, such as `postgres:16-alpine@sha256:…`.
 * @throws {Error} When the text has no `FROM` line, or more than one.
 */
export function imageFrom(text: string): string {
  // Every image a `FROM` line names, of which there must be exactly one
  const images = [...text.matchAll(/^FROM\s+(\S+)\s*$/gm)].map((match) => match[1]);
  const [image] = images;
  if (images.length !== 1 || image === undefined) {
    throw new Error(`The Dockerfile names ${images.length} images on FROM lines, not one.`);
  }
  return image;
}

/**
 * Says whether the tests run in CI, as GitHub Actions and most other CI services tell by setting
 * `CI`, read the way `verify` reads it.
 *
 * @param env - The environment the test script runs in.
 * @returns `true` when `CI` is set to anything but an empty string, `0` or `false`.
 */
export function inCi(env: Record<string, string | undefined>): boolean {
  return !['', '0', 'false', undefined].includes(env.CI);
}

/**
 * Names a run of the test script, as the value of its container's {@link RUN_LABEL}: the machine
 * and the script's process.
 *
 * @param host - The machine's name.
 * @param pid - The test script's process.
 * @returns The name, `<host>/<pid>`.
 */
export function runName(host: string, pid: number): string {
  return `${host}/${pid}`;
}

/**
 * Picks the containers that runs of the test script left behind on this machine: those whose run
 * has ended, by a crash or a kill, without removing them. Another machine's runs, sharing a Docker,
 * and this machine's live ones keep theirs.
 *
 * @param containers - The containers carrying {@link RUN_LABEL}, each with its ID and the run's
 * name.
 * @param host - This machine's name.
 * @param isRunning - Says whether a process is running on this machine.
 * @returns The IDs of the containers to remove.
 */
export function leftovers(
  containers: readonly { id: string; run: string }[],
  host: string,
  isRunning: (pid: number) => boolean
): string[] {
  return containers
    .filter(({ run }) => {
      // The run's name split at its last `/`: this machine's, a real process, no longer running
      const at = run.lastIndexOf('/');
      const pid = Number(run.slice(at + 1));
      return run.slice(0, at) === host && Number.isInteger(pid) && pid > 0 && !isRunning(pid);
    })
    .map(({ id }) => id);
}

// The suites a run can skip: those that need PostgreSQL, without Docker, and those that need its
// TLS, without openssl. A run skips one kind only, as without Docker every PostgreSQL suite goes
const SKIPPED = {
  postgres: { suites: 'PostgreSQL', when: 'Docker does' },
  tls: { suites: 'TLS', when: 'openssl does' }
} as const;

/**
 * Words what a run skipped for want of PostgreSQL, or of its TLS: the list the test script prints
 * after the run, and the note `verify` shows on its Tests line.
 *
 * @param suites - The suites skipped, each `<spec file> > <suite>`, as `describePostgres` logs
 * them.
 * @param reason - Why they were skipped, such as `Docker isn't running` or
 * `openssl isn't installed`.
 * @param kind - What they needed: `postgres`, the server, or `tls`, the server's TLS.
 * @returns `list`, a heading that says what runs them and a line per suite, and `note`, one line.
 */
export function skipReport(
  suites: readonly string[],
  reason: string,
  kind: keyof typeof SKIPPED
): { list: string; note: string } {
  // How many were skipped, in words, then the list under a heading and the one-line note
  const { suites: noun, when } = SKIPPED[kind];
  const counted = `${suites.length} ${noun} ${suites.length === 1 ? 'suite' : 'suites'} skipped`;
  return {
    list: [
      `${counted}: ${reason}. They run when ${when}:`,
      ...suites.map((suite) => `  ${suite}`)
    ].join('\n'),
    note: `${counted}: ${reason}`
  };
}

/**
 * Says where a package's build leaves the binary: `dist/bfloo`, as `packages/cli/scripts/build.ts`
 * builds it, with `.exe` on Windows.
 *
 * @param folder - The package's folder.
 * @param platform - The system it runs on, as `process.platform` names it.
 * @returns The binary's path.
 */
export function binaryPath(folder: string, platform: NodeJS.Platform): string {
  return join(folder, 'dist', platform === 'win32' ? 'bfloo.exe' : 'bfloo');
}
