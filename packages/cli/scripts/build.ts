// Builds the CLI into one binary: dist/bfloo, or dist/bfloo.exe on Windows if Bun adds the
// extension there as expected (untested on Windows as of 2026-10-16). `--version <x.y.z>` stamps a
// release's version into it, and `--outfile <path>` writes it elsewhere (build-options.ts)

import { Glob } from 'bun';
import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { BUILD_USAGE, type BuildOptions, parseBuildOptions } from './build-options.ts';

// The CLI's package folder, the parent of this script's folder
const PACKAGE_DIR = join(import.meta.dirname, '..');

// Where the binary is built when no `--outfile` says otherwise
const DIST = join(PACKAGE_DIR, 'dist');

// The name `bfloo` has in dist, and the one Bun may give it on Windows: only the dist build uses
// these names, an `--outfile` build removes just the path it was given
const DIST_NAMES = ['bfloo', 'bfloo.exe'];

// Compiles the CLI as `options` ask, and returns the exit code the script ends with: the compile's
// own, or 1 for a compile killed by a signal
function compile(options: BuildOptions): number {
  // 1. Where the binary goes, and the folder the compile runs from: `--outfile` resolves against
  // the folder the script was started from, and its folder is made
  const outfile =
    options.outfile === undefined ? join(DIST, 'bfloo') : resolve(process.cwd(), options.outfile);

  // A folder at the path is a wrong call, answered as one rather than with a stack trace from the
  // removal below. It is named as the call gave it, or by its path when the call gave none
  if (existsSync(outfile) && statSync(outfile).isDirectory()) {
    console.error(
      `'${options.outfile ?? outfile}' is a folder, not a file to write the binary to\n${BUILD_USAGE}`
    );
    return 2;
  }
  const folder = dirname(outfile);
  mkdirSync(folder, { recursive: true });

  // 2. The previous binary goes first, so a failed build leaves nothing behind that could be run
  // instead: the file at the path, and for dist the Windows name too
  const stale =
    options.outfile === undefined ? DIST_NAMES.map((name) => join(DIST, name)) : [outfile];
  for (const path of stale) rmSync(path, { force: true });

  // 3. The compile, by the Bun that runs this script
  const build = Bun.spawnSync(
    [
      process.execPath,
      'build',
      '--compile',
      // A binary built with Bun's defaults reads `.env` and `bunfig.toml` from the folder it runs
      // in: a project's bunfig.toml `preload` would run inside bfloo, and its `.env` would reach
      // bfloo's environment. The binary test holds both halves
      '--no-compile-autoload-dotenv',
      '--no-compile-autoload-bunfig',
      // The version replaces `BFLOO_VERSION` in the source, as one argument whose value is a JSON
      // string: the form of the version was checked, so nothing in it reaches the flag's syntax
      ...(options.version === undefined
        ? []
        : ['--define', `BFLOO_VERSION=${JSON.stringify(options.version)}`]),
      join(PACKAGE_DIR, 'src', 'main.ts'),
      '--outfile',
      outfile
    ],
    // From the binary's folder: each compile leaves a full copy of the binary,
    // `.<hex>-00000000.bun-build`, in the folder it runs from (oven-sh/bun#14020, open as of
    // 2026-10-16), and the loop below removes it
    { cwd: folder, stdout: 'inherit', stderr: 'inherit' }
  );

  // 4. The copies the compile left behind, removed with `force`, so a second build running at the
  // same time can't fail on a copy this one removed
  for (const leftover of new Glob('.*.bun-build').scanSync({ cwd: folder, dot: true })) {
    rmSync(join(folder, leftover), { force: true });
  }

  // 5. The compile's own exit code. A compile killed by a signal has no exit code, which
  // `process.exit` would read as success
  return build.success ? 0 : (build.exitCode ?? 1);
}

// The call: a wrong one says what is wrong, above the usage, on standard error, with exit code 2
// (as the repository's other scripts end on a wrong call), never the compile's; anything else
// compiles
const call = parseBuildOptions(process.argv.slice(2));
if ('problem' in call) {
  console.error(`${call.problem}\n${BUILD_USAGE}`);
  process.exitCode = 2;
} else {
  process.exit(compile(call.options));
}
