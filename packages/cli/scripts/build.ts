// Builds the CLI into one binary: dist/bfloo, or dist/bfloo.exe on Windows if Bun adds the
// extension there as expected (untested on Windows as of 2026-10-16). `--version <x.y.z>` stamps a
// release's version into it, `--outfile <path>` writes it elsewhere, and `--target <name>` with
// `--compile-executable-path <path>` builds it for another platform on a pinned Bun executable
// (build-options.ts). The licence texts of everything inside go into it too, as one file that
// `bfloo licenses` reads (licence-texts.ts); a package without a text ends the build, with no binary

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { LICENCES_FILE } from '../src/licences/constants.ts';
import { Licences_BunSchema } from '../src/licences/schema.ts';
import { releaseRef } from '../src/version/release-ref.ts';
import { VERSION } from '../src/version/version.ts';
import {
  BUILD_USAGE,
  type BuildOptions,
  parseBuildOptions,
  resolveCompileExecutable
} from './build-options.ts';
import {
  decodeText,
  type FoundPart,
  licenceTexts,
  type PackageFolder,
  packagesInside,
  programLicences
} from './licence-texts.ts';

// The CLI's package folder, the parent of this script's folder
const PACKAGE_DIR = join(import.meta.dirname, '..');

// The repository's folder, which holds Bfloo's own licence
const REPOSITORY_DIR = join(PACKAGE_DIR, '..', '..');

// Where the binary is built when no `--outfile` says otherwise
const DIST = join(PACKAGE_DIR, 'dist');

// The name `bfloo` has in dist, and the one Bun may give it on Windows: only the dist build uses
// these names, an `--outfile` build removes just the path it was given and the `.map` beside it
const DIST_NAMES = ['bfloo', 'bfloo.exe'];

// Compiles the CLI as `options` ask, and returns the exit code the script ends with: that of
// `makeBinary`, or 2 for a wrong call
function compile(options: BuildOptions): number {
  // 1. Where the binary goes: `--outfile` resolves against the folder the script was started from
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

  // 2. The Bun executable to compile on, when the call named one, resolved against the same
  // folder: a path that is no file is a wrong call too, answered before anything is removed or made
  let executable: string | undefined;
  if (options.compileExecutablePath !== undefined) {
    const resolved = resolveCompileExecutable(options.compileExecutablePath, process.cwd());
    if ('problem' in resolved) {
      console.error(`${resolved.problem}\n${BUILD_USAGE}`);
      return 2;
    }
    executable = resolved.path;
  }

  // 3. The outfile's folder, made, which the compile runs from
  const folder = dirname(outfile);
  mkdirSync(folder, { recursive: true });

  // 4. The previous binary goes first, so a failed build leaves nothing behind that could be run
  // instead: the file at the path, and for dist the Windows name too
  const stale =
    options.outfile === undefined ? DIST_NAMES.map((name) => join(DIST, name)) : [outfile];
  for (const path of stale) rmSync(path, { force: true });

  // 5. The binary, made with a folder of this run's own for what is needed on the way. What is
  // removed after it is removed when making it throws too
  const work = mkdtempSync(join(tmpdir(), 'bfloo-build-'));
  let code = 1;
  try {
    code = makeBinary(options, { outfile, executable, folder, work });
  } finally {
    rmSync(work, { recursive: true, force: true });

    // The source map, which is in the binary too: Bun writes it beside it in every form of the flag
    // (as of 2026-12-29, Bun 1.5.0)
    rmSync(`${outfile}.map`, { force: true });

    // 6. A failed build leaves nothing at the path: neither a partial file a compile might write
    // before it fails (Bun 1.4.4 writes none on the failures measured: the spec holds that, not
    // this removal), nor a binary without all its licence texts
    if (code !== 0) rmSync(outfile, { force: true });
  }
  return code;
}

// Makes the binary at `outfile`, with the licence texts of everything inside it: `folder` is where
// Bun runs, `work` where the files needed on the way go. Returns Bun's own exit code, or 1 when a
// licence text is missing, said on standard error
function makeBinary(
  options: BuildOptions,
  paths: { outfile: string; executable: string | undefined; folder: string; work: string }
): number {
  const { outfile, executable, folder, work } = paths;

  // 1. What Bun is given each time: the file the CLI starts from, and the version, which replaces
  // `BFLOO_VERSION` in the source, as one argument whose value is a JSON string: the form of the
  // version was checked, so nothing in it reaches the flag's syntax
  const cli = [
    ...(options.version === undefined
      ? []
      : ['--define', `BFLOO_VERSION=${JSON.stringify(options.version)}`]),
    join(PACKAGE_DIR, 'src', 'main.ts')
  ];

  // 2. The npm packages that go in, by the bundler's own list, as the file of their texts has to be
  // there before the compile
  const bundleList = join(work, 'bundle.json');
  const bundled = bunBuild(folder, 'ignore', [
    '--target=bun',
    `--outdir=${work}`,
    `--metafile=${bundleList}`,
    ...cli
  ]);
  if (bundled !== 0) return bundled;
  const packages = packagesOf(bundleList, folder);

  // 3. Their licence texts, with Bun's and Bfloo's own, in the file that goes in too. Bun's are for
  // one version of it: when the Bun running this goes in and is another, the binary is still made,
  // but the person building it is told. An executable the call names isn't asked, as it can be for
  // another platform: the release workflow asks the binary made of it
  const bun = Licences_BunSchema.parse(JSON.parse(read(join(PACKAGE_DIR, 'licences', 'bun.json'))));
  if (executable === undefined && bun.itself.version !== Bun.version) {
    console.error(
      `The licence texts are for Bun ${bun.itself.version}, and Bun ${Bun.version} goes into this binary`
    );
  }
  const made = programLicences(ownPart(options.version ?? VERSION), bun, packages.map(folderAt));
  if ('problems' in made) return refuse(made.problems);
  const licences = join(work, LICENCES_FILE);
  writeFileSync(licences, JSON.stringify(made.licences));

  // 4. The compile
  const binaryList = join(work, 'binary.json');
  const compiled = compileTrimmed(folder, [
    '--compile',
    // The platform to compile for, and the Bun executable to build it on. The options refuse the
    // executable without a target (it builds on another runtime or fails); a target alone builds
    // on the running Bun or downloads a runtime, so a release always gives both. Each is one
    // argument, `--flag=value`: the target's form was checked, so nothing in it reaches the
    // flag's syntax, and the path is absolute
    ...(options.target === undefined ? [] : [`--target=${options.target}`]),
    ...(executable === undefined ? [] : [`--compile-executable-path=${executable}`]),
    // A binary built with Bun's defaults reads `.env` and `bunfig.toml` from the folder it runs
    // in: a project's bunfig.toml `preload` would run inside bfloo, and its `.env` would reach
    // bfloo's environment. The binary test holds both halves
    '--no-compile-autoload-dotenv',
    '--no-compile-autoload-bunfig',
    // Only the code inside runs: a script that a variable of Bun's own names (`BUN_OPTIONS`) would
    // run first in bfloo otherwise, in the process that holds a database's address. The binary test
    // holds it
    '--disallow-code-generation-from-strings=strict',
    // A crash names the lines of the source files, not of the bundle
    '--sourcemap',
    // The code is parsed now and not at each start, which is faster then. Only an ES module may await
    // at its top level, as main.ts does, and bytecode makes CommonJS unless told
    '--bytecode',
    '--format=esm',
    `--asset=${licences}`,
    `--metafile=${binaryList}`,
    ...cli,
    '--outfile',
    outfile
  ]);
  if (compiled !== 0) return compiled;

  // 5. The compile's own list, held to the first: a package only it has is inside without its text
  // (none as of Bun 1.5.0, whose compile puts in what its bundle does)
  const others = packagesOf(binaryList, folder).filter((path) => !packages.includes(path));
  return others.length === 0
    ? 0
    : refuse(others.map((path) => `${path} went in after the texts were gathered`));
}

// The reason Bun gives when it can't trim a Bun because nothing in it says where its parts are. Only
// the ones that Bun publishes say it: not Homebrew's, nor one a person built (as of 2026-12-29, Bun
// 1.5.0). Any other reason, such as a file that is no Bun, fails the build
const UNTRIMMABLE = 'NoTrimTable';

// Compiles with Bun's own command line left out (`--trim`), which bfloo never uses: nearly half of
// the binary, and what `BUN_BE_BUN` would run in bfloo's place. On a Bun that can't be trimmed, the
// whole of it goes in, which is said, so that anyone can build bfloo on a Bun of their own
// (`manual/cli/licenses.md`); the release refuses such a binary. Returns Bun's own exit code
function compileTrimmed(folder: string, options: readonly string[]): number {
  // 1. Trimmed, what Bun says on standard error kept until it is known whether it could be
  const command = [process.execPath, 'build', '--trim', ...options];
  const build = Bun.spawnSync(command, { cwd: folder, stdout: 'inherit', stderr: 'pipe' });
  const said = build.stderr.toString();
  if (build.success || !said.includes(UNTRIMMABLE)) {
    if (said !== '') console.error(said.trimEnd());
    return build.success ? 0 : (build.exitCode ?? 1);
  }

  // 2. Whole
  console.log(
    'This Bun is not one that Bun publishes, so its command line cannot be left out:\n' +
      'the binary is about twice as big, and acts as Bun where BUN_BE_BUN=1 is set.'
  );
  return bunBuild(folder, 'inherit', options);
}

// Runs `bun build` by the Bun that runs this script, from the binary's folder, where the paths of the
// lists it writes start. Returns its exit code, or 1 for a run killed by a signal, which has none and
// which `process.exit` would read as success
function bunBuild(
  folder: string,
  stdout: 'ignore' | 'inherit',
  options: readonly string[]
): number {
  const command = [process.execPath, 'build', ...options];
  const build = Bun.spawnSync(command, { cwd: folder, stdout, stderr: 'inherit' });
  return build.success ? 0 : (build.exitCode ?? 1);
}

// The folders of the npm packages in a list the bundler wrote. Its paths start at the folder Bun
// ran in, any symbolic link on the way there followed
function packagesOf(list: string, folder: string): string[] {
  return packagesInside(JSON.parse(read(list)), realpathSync(folder));
}

// Bfloo's own part of the binary: its licence files are the repository's
function ownPart(version: string): FoundPart {
  return {
    name: 'Bfloo',
    version,
    licence: 'Apache 2.0',
    source: `https://github.com/bfloo-crew/bfloo/tree/${releaseRef(version)}`,
    texts: licenceTexts(folderAt(REPOSITORY_DIR))
  };
}

// A folder on the disk, as the licence texts of a package are looked for in it
function folderAt(folder: string): PackageFolder {
  const files = readdirSync(folder, { withFileTypes: true }).filter((one) => !one.isDirectory());
  return { names: files.map(({ name }) => name), read: (name) => read(join(folder, name)) };
}

// The text of a file
function read(path: string): string {
  return decodeText(readFileSync(path));
}

// Ends the build for want of a licence text: says each problem, and gives the exit code
function refuse(problems: readonly string[]): number {
  console.error(
    `No binary was built, as it can't be passed on without every licence text:\n` +
      problems.map((problem) => `  ${problem}`).join('\n')
  );
  return 1;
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
