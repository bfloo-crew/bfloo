// Test only: what the test script (run.ts) decides, apart from the running it does

// Packages
import { Glob } from 'bun';
import { join } from 'node:path';

/** The harness package's own folder. */
export const HARNESS_FOLDER = join(import.meta.dirname, '..');

/**
 * Builds the `bun test` command the test script runs: every spec file in a fresh process state
 * (`--isolate`), no `.env` file read, the harness's settings and its setup for every file, then the
 * arguments the person passed, such as a spec's path or `--test-name-pattern`.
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
