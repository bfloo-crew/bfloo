// Builds the CLI into one binary: dist/bfloo, or dist/bfloo.exe on Windows if Bun adds the extension
// there as expected (untested on Windows as of 2026-10-16)

// Packages
import { Glob } from 'bun';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const PACKAGE_DIR = join(import.meta.dirname, '..');
const DIST = join(PACKAGE_DIR, 'dist');

// The previous binary goes first, so a failed build leaves nothing behind that could be run instead
mkdirSync(DIST, { recursive: true });
for (const name of ['bfloo', 'bfloo.exe']) {
  rmSync(join(DIST, name), { force: true });
}

const build = Bun.spawnSync(
  [
    process.execPath,
    'build',
    '--compile',
    // A binary built with Bun's defaults reads `.env` and `bunfig.toml` from the folder it runs
    // in: a project's bunfig.toml `preload` would run inside bfloo, and its `.env` would reach
    // bfloo's environment. The binary test holds the bunfig.toml half; the `.env` half waits for a
    // variable whose effect a test can see: only colour reads any, and a test's pipe gets none
    // (as of 2026-10-18)
    '--no-compile-autoload-dotenv',
    '--no-compile-autoload-bunfig',
    join(PACKAGE_DIR, 'src', 'main.ts'),
    '--outfile',
    join(DIST, 'bfloo')
  ],
  // From dist: each compile leaves a full copy of the binary, `.<hex>-00000000.bun-build`, in the
  // folder it runs from (oven-sh/bun#14020, open as of 2026-10-16), and the loop below removes it.
  // `force`, so a second build running at the same time can't fail on a copy this one removed
  { cwd: DIST, stdout: 'inherit', stderr: 'inherit' }
);

for (const leftover of new Glob('.*.bun-build').scanSync({ cwd: DIST, dot: true })) {
  rmSync(join(DIST, leftover), { force: true });
}

// A compile killed by a signal has no exit code, which `process.exit` would read as success
process.exit(build.success ? 0 : (build.exitCode ?? 1));
