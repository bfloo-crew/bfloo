// The install script, install.sh at the repository's root, run under every POSIX shell this machine
// has (sh, bash --posix, dash) against a made-up world: a release of four archives and a SHA256SUMS
// in a temporary folder, served through BFLOO_INSTALL_BASE_URL=file://, and stand-ins for `uname`,
// `sysctl`, `ldd`, `tar` and `curl` first on a PATH that holds nothing else. The script is given on
// standard input, as `curl … | sh` gives it. What it installs, what it refuses and says, that a
// refusal leaves nothing behind, that a script cut short runs nothing, and that its platforms are
// the release table's

import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync
} from 'node:fs';
import { join } from 'node:path';

import { type ProcessRun, runProcess, tempFolder } from '@bfloo/test-harness';

import { RELEASE_TARGETS } from './release-targets.ts';
import { ROOT } from './test/checks.ts';
import { TAG_ROWS } from './test/release-tags.fixtures.ts';

// The script under test
const SCRIPT = join(ROOT, 'install.sh');

// The script's text, which the cases give on standard input and the cut-off cases slice
const SCRIPT_TEXT = readFileSync(SCRIPT, 'utf8');

// The tag of the release most cases install
const TAG = 'v1.2.3';

// The version the program of that release reports, the tag without its `v`
const VERSION = '1.2.3';

// What an older install holds, which a refused run must leave as it is
const OLD_PROGRAM = '#!/bin/sh\necho old\n';

// GitHub's address of the releases, which the script uses when BFLOO_INSTALL_BASE_URL is unset
const GITHUB = 'https://github.com/bfloo-crew/bfloo/releases';

// The flags every download is made with, as the stand-in `curl` logs them, for a protocol: `-q`
// first, so curl reads no `~/.curlrc`
const flagsFor = (protocol: string) =>
  `-q --proto =${protocol} --tlsv1.2 --proto-redir =${protocol} -fsSL`;

// Each shell the machine has, by the name the cases show, as the command that starts it
const SHELLS = [
  { name: 'sh', command: ['sh'] },
  { name: 'bash --posix', command: ['bash', '--posix'] },
  { name: 'dash', command: ['dash'] }
].flatMap(({ name, command }) => {
  const path = Bun.which(command[0] ?? '');
  return path === null ? [] : [{ name, command: [path, ...command.slice(1)] }];
});

// What `uname -s` and `uname -m` say on each platform of the release table, as that system says it
const MACHINES = [
  { platform: 'darwin-arm64', system: 'Darwin', machine: 'arm64' },
  { platform: 'darwin-x64', system: 'Darwin', machine: 'x86_64' },
  { platform: 'linux-x64', system: 'Linux', machine: 'x86_64' },
  { platform: 'linux-arm64', system: 'Linux', machine: 'aarch64' }
];

// The tools the script and the stand-ins need, linked into the world's PATH folder from the real
// one, the sha tools apart. Everything else the script uses is the shell's own
const TOOLS = [
  'awk',
  'cat',
  'chmod',
  'cp',
  'grep',
  'gzip',
  'mkdir',
  'mktemp',
  'mv',
  'rm',
  'rmdir',
  'tr'
];

// Whether this machine holds a musl loader, which the script looks for in the real /lib when it
// finds no `ldd`, and which a case can't change
const MUSL_LOADER_HERE =
  existsSync('/lib') && readdirSync('/lib').some((name) => name.startsWith('ld-musl-'));

// What a run with no `ldd` on the PATH leaves on this machine, as `withoutLdd` reads it: the script
// goes by the real /lib, so it installs where that holds no musl loader, and refuses where it does
const NO_LDD_OUTCOME = MUSL_LOADER_HERE
  ? { exitCode: 1, files: [], saysMusl: true }
  : { exitCode: 0, files: ['bfloo'], saysMusl: false };

// The tools that make a sha256, which a case may leave out of the PATH
const SHA_TOOLS = ['sha256sum', 'shasum'];

// The sha tools this machine has, one case each
const SHA_TOOLS_HERE = SHA_TOOLS.filter((tool) => Bun.which(tool) !== null);

// The real curl, which the `curl` stand-in hands the file:// downloads to
const REAL_CURL = Bun.which('curl') ?? '';

// The real tar, which the `tar` stand-in hands every call to after logging it
const REAL_TAR = Bun.which('tar') ?? '';

// The stand-ins, as the body of the script of each. Each first copies its standard input to a log,
// which stays empty when the script closed it, as it must: the script itself may be arriving there
const STAND_INS: Record<string, string> = {
  // Says what the case says the system and the processor are
  uname: [
    'cat >> "$FAKE_STDIN_LOG"',
    'case "$1" in',
    '  -s) printf "%s\\n" "$FAKE_UNAME_S" ;;',
    '  -m) printf "%s\\n" "$FAKE_UNAME_M" ;;',
    'esac'
  ].join('\n'),
  // Says what a Rosetta shell says, or, with the variable empty, fails as a Mac without the key does
  sysctl: [
    'cat >> "$FAKE_STDIN_LOG"',
    '[ -n "${FAKE_TRANSLATED:-}" ] || exit 1',
    'printf "%s\\n" "$FAKE_TRANSLATED"'
  ].join('\n'),
  // Says what glibc's and musl's `ldd --version` say
  ldd: [
    'cat >> "$FAKE_STDIN_LOG"',
    'if [ "${FAKE_MUSL:-0}" = 1 ]; then',
    '  printf "musl libc (x86_64)\\nVersion 1.2.4\\n" >&2',
    '  exit 1',
    'fi',
    'printf "ldd (GNU libc) 2.35\\n"'
  ].join('\n'),
  // Logs the call, then runs the real tar with the same arguments
  tar: [
    'cat >> "$FAKE_STDIN_LOG"',
    'printf "%s\\n" "$*" >> "$FAKE_TAR_LOG"',
    'exec "$FAKE_REAL_TAR" "$@"'
  ].join('\n'),
  // Logs the call, then either does what curl does for a file:// folder, in `github` mode answers
  // GitHub's two addresses from the release folder, or in `term` mode ends the script's shell
  // with a TERM signal (the stand-in is run from `main` itself, so its parent is that shell)
  curl: [
    'cat >> "$FAKE_STDIN_LOG"',
    'printf "%s\\n" "$*" >> "$FAKE_CURL_LOG"',
    'if [ "${FAKE_CURL_MODE:-real}" = term ]; then kill -TERM "$PPID"; exit 0; fi',
    'if [ "${FAKE_CURL_MODE:-real}" = real ]; then exec "$FAKE_REAL_CURL" "$@"; fi',
    "out=''; url=''",
    'while [ $# -gt 0 ]; do',
    '  case "$1" in',
    '    -o) out=$2; shift ;;',
    '    -w | --proto | --proto-redir) shift ;;',
    '    -*) ;;',
    '    *) url=$1 ;;',
    '  esac',
    '  shift',
    'done',
    'case "$url" in',
    `  ${GITHUB}/latest) printf "%s" "${GITHUB}/tag/$FAKE_LATEST_TAG" ;;`,
    `  ${GITHUB}/download/*) cp "$FAKE_RELEASES/\${url#${GITHUB}/download/}" "$out" 2>/dev/null || exit 22 ;;`,
    '  *) exit 6 ;;',
    'esac'
  ].join('\n')
};

// One made-up world of a case: its folders and the logs the stand-ins write
interface World {
  /** The case's folder, which the script runs in. */
  root: string;
  /** The PATH folder, with the stand-ins and the linked tools only. */
  bin: string;
  /** The release folder, `<tag>/<file>` under it. */
  releases: string;
  /** The install folder, `BFLOO_INSTALL_DIR`. */
  installDir: string;
  /** A home folder with nothing in it. */
  home: string;
  /** Every call of `curl`, one line each, the arguments as the script gave them. */
  curlLog: string;
  /** What the stand-ins read from their standard input: nothing. */
  stdinLog: string;
  /** Every call of `tar`, one line each, the arguments as the script gave them. */
  tarLog: string;
  /** The path each run of the stand-in `bfloo` was started by (its `$0`), one line each. */
  programLog: string;
}

// What a world may differ in
interface WorldOptions {
  /** Whether the PATH has no `ldd`; default it has the stand-in. */
  noLdd?: boolean;
  /** Which sha tools the PATH has; default every one the machine has. */
  shaTools?: string[];
  /** Whether the install folder exists before the run; default yes, empty. */
  installDirExists?: boolean;
  /** An older install, which the folder holds before the run; default none. */
  older?: boolean;
}

// What a release holds, where a case changes it
interface ReleaseOptions {
  /** The release's tag; default the one most cases use. */
  tag?: string;
  /** The version the stand-in program prints; default the tag's, without its `v`. */
  reported?: string;
  /** Changes the lines of SHA256SUMS, `<sha256>  <name>`, before they are written. */
  sums?: (lines: string[]) => string[];
  /** Files the archives hold beside `bfloo`. */
  extra?: string[];
  /** Whether each archive gets more bytes after its sha256 was taken. */
  corrupt?: boolean;
  /** Whether SHA256SUMS is left out. */
  noSums?: boolean;
  /** What the member `bfloo` is in each archive; default a plain executable file. */
  member?: 'file' | 'mode-0644' | 'symlink' | 'directory';
}

// How a case runs the script
interface RunOptions {
  /** The script's arguments; default `--version v1.2.3`. */
  args?: readonly string[];
  /** Variables added to the environment, or replacing its defaults. */
  env?: Record<string, string>;
  /** The platform of the release table the stand-ins say the machine is; default `linux-x64`. */
  platform?: string;
  /** The script text given on standard input; default the whole script. */
  script?: string;
  /** Whether the shell runs the script from its file, with other text on standard input. */
  fromFile?: boolean;
}

// What a run that installed leaves, as one value a case compares
interface Installed {
  exitCode: number | null;
  stdout: string;
  /** The `Installed …` line, the one that says what was installed and where. */
  said: string[];
  /** What the install folder holds. */
  files: string[];
  /** Whether the program in it can be executed. */
  executable: boolean;
  /** The platform the program says it was built for, from the stand-in's own line. */
  builtFor: string;
  /** What `bfloo --version` printed. */
  printed: string;
  /** What the stand-ins read from standard input. */
  stdinRead: string;
}

// What a run that refused leaves, as one value a case compares
interface Refused {
  exitCode: number | null;
  stdout: string;
  /** The problem lines, each `error: <a sentence>`. */
  errors: string[];
  /** Whether any `Installed …` line was said. */
  saidInstalled: boolean;
  /** What the install folder holds. */
  files: string[];
  /** What the program in it holds, or `null` when there is none. */
  program: string | null;
  /** What the stand-ins read from standard input. */
  stdinRead: string;
}

// Builds a world in a folder of the running test: the folders, the stand-ins and the tool links
function makeWorld(options: WorldOptions = {}): World {
  // 1. The folders and the logs
  const root = tempFolder();
  const world: World = {
    root,
    bin: join(root, 'bin'),
    releases: join(root, 'releases'),
    installDir: join(root, 'install'),
    home: join(root, 'home'),
    curlLog: join(root, 'curl.log'),
    stdinLog: join(root, 'stdin.log'),
    tarLog: join(root, 'tar.log'),
    programLog: join(root, 'program.log')
  };
  for (const folder of [world.bin, world.releases, world.home]) {
    mkdirSync(folder);
  }
  if (options.installDirExists ?? true) {
    mkdirSync(world.installDir);
  }
  writeFileSync(world.stdinLog, '');

  // 2. The stand-ins, each a script of its own
  for (const [name, body] of Object.entries(STAND_INS)) {
    if (name === 'ldd' && options.noLdd) {
      continue;
    }
    writeFileSync(join(world.bin, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(world.bin, name), 0o755);
  }

  // 3. The real tools the script and the stand-ins use, as links
  for (const name of [...TOOLS, ...(options.shaTools ?? SHA_TOOLS_HERE)]) {
    symlinkSync(Bun.which(name) ?? '', join(world.bin, name));
  }

  // 4. An older install, when the case has one
  if (options.older) {
    writeFileSync(join(world.installDir, 'bfloo'), OLD_PROGRAM);
    chmodSync(join(world.installDir, 'bfloo'), 0o755);
  }
  return world;
}

// Makes a release in the world's folder: for each platform of the table an archive holding a
// stand-in `bfloo` that prints a version, and a SHA256SUMS with the line `sha256sum` writes for each
function makeRelease(world: World, options: ReleaseOptions = {}): void {
  // 1. The release's folder
  const tag = options.tag ?? TAG;
  const folder = join(world.releases, tag);
  mkdirSync(folder, { recursive: true });

  // 2. One archive for each platform, holding the program and any extra files
  const lines: string[] = [];
  for (const target of RELEASE_TARGETS) {
    const stage = join(world.root, 'stage', target.platform);
    mkdirSync(stage, { recursive: true });
    writeStandInProgram(stage, target.platform, options);
    for (const name of options.extra ?? []) {
      writeFileSync(join(stage, name), 'extra\n');
    }
    const archive = join(folder, target.asset);
    tarUp(archive, stage, ['bfloo', ...(options.extra ?? [])]);

    // 3. Its line, from the archive as it is now
    lines.push(`${sha256Of(archive)}  ${target.asset}`);
    if (options.corrupt) {
      appendFileSync(archive, 'more bytes');
    }
  }

  // 4. SHA256SUMS, as the case changes it
  if (!options.noSums) {
    const written = options.sums ? options.sums(lines) : lines;
    writeFileSync(join(folder, 'SHA256SUMS'), `${written.join('\n')}\n`);
  }
}

// Writes the stand-in `bfloo` of a platform into a stage folder, as the release's `member` says:
// a script that logs the path it was started by and copies its standard input to the stdin log
// (which stays empty, as the script closes it), then prints the version. Its second line says
// which platform it was built for
function writeStandInProgram(stage: string, platform: string, options: ReleaseOptions): void {
  // 1. The program's text
  const program = join(stage, 'bfloo');
  const reported = options.reported ?? (options.tag ?? TAG).slice(1);
  rmSync(program, { recursive: true, force: true });
  const text = [
    '#!/bin/sh',
    `# platform: ${platform}`,
    'cat >> "${FAKE_STDIN_LOG:-/dev/null}"',
    'printf "%s\\n" "$0" >> "${FAKE_PROGRAM_LOG:-/dev/null}"',
    `printf '%s\\n' '${reported}'`,
    ''
  ].join('\n');

  // 2. What the member is: a link and a folder are what the script must refuse
  const member = options.member ?? 'file';
  if (member === 'symlink') {
    writeFileSync(join(stage, 'target'), text);
    symlinkSync('target', program);
  } else if (member === 'directory') {
    mkdirSync(program);
  } else {
    writeFileSync(program, text);
    chmodSync(program, member === 'mode-0644' ? 0o644 : 0o755);
  }
}

// Makes a world with a release in it, for the many cases that need no more
function releaseWorld(world: WorldOptions = {}, release: ReleaseOptions = {}): World {
  const made = makeWorld(world);
  makeRelease(made, release);
  return made;
}

// Packs files of a folder into a gzipped archive, as the release's own archives are
function tarUp(archive: string, folder: string, members: string[]): void {
  const made = Bun.spawnSync(['tar', '-czf', archive, '-C', folder, ...members]);
  if (made.exitCode !== 0) {
    throw new Error(`tar could not make ${archive}: ${made.stderr.toString()}`);
  }
}

// A file's sha256, in the lowercase hexadecimal `sha256sum` writes
function sha256Of(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

// Runs the script under a shell with the script on standard input, as `curl … | sh` does, in the
// world
async function install(
  world: World,
  shell: { command: string[] },
  options: RunOptions = {}
): Promise<ProcessRun> {
  // 1. What the stand-ins say the machine is
  const machine = MACHINES.find((each) => each.platform === (options.platform ?? 'linux-x64'));
  if (machine === undefined) {
    throw new Error(`No machine for ${options.platform}.`);
  }

  // 2. The run: the PATH holds the world's folder only, and the base is the release folder
  const args = options.args ?? ['--version', TAG];
  return runProcess(
    options.fromFile
      ? [...shell.command, SCRIPT, ...args]
      : [...shell.command, '-s', '--', ...args],
    {
      cwd: world.root,
      stdin: options.fromFile ? 'this must never be read\n' : (options.script ?? SCRIPT_TEXT),
      env: {
        PATH: world.bin,
        HOME: world.home,
        BFLOO_INSTALL_DIR: world.installDir,
        BFLOO_INSTALL_BASE_URL: `file://${world.releases}`,
        FAKE_UNAME_S: machine.system,
        FAKE_UNAME_M: machine.machine,
        FAKE_RELEASES: world.releases,
        FAKE_CURL_LOG: world.curlLog,
        FAKE_STDIN_LOG: world.stdinLog,
        FAKE_REAL_CURL: REAL_CURL,
        FAKE_TAR_LOG: world.tarLog,
        FAKE_REAL_TAR: REAL_TAR,
        FAKE_PROGRAM_LOG: world.programLog,
        ...options.env
      }
    }
  );
}

// The calls of curl a run made, one line each: what the script asked it to fetch
function curlCalls(world: World): string[] {
  return existsSync(world.curlLog)
    ? readFileSync(world.curlLog, 'utf8').split('\n').filter(Boolean)
    : [];
}

// The names of the archives a run asked curl for
function archivesAsked(world: World): string[] {
  return curlCalls(world)
    .map((call) => call.split('/').at(-1) ?? '')
    .filter((name) => name.endsWith('.tar.gz'));
}

// The lines of a log a stand-in or the stand-in program wrote; none when it wrote nothing
function logLines(file: string): string[] {
  return existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
}

// What the install folder holds, sorted; nothing when it does not exist
function installed(world: World): string[] {
  return existsSync(world.installDir) ? readdirSync(world.installDir).sort() : [];
}

// What the stand-ins read from standard input, which must be nothing
function stdinRead(world: World): string {
  return readFileSync(world.stdinLog, 'utf8');
}

// What a run that installed left, to compare with `installedAs`
async function afterInstall(world: World, run: ProcessRun): Promise<Installed> {
  // 1. The program in place, run for its version
  const program = join(world.installDir, 'bfloo');
  const printed = await runProcess([program, '--version'], { cwd: world.root });

  // 2. The facts a case compares
  return {
    exitCode: run.exitCode,
    stdout: run.stdout,
    said: run.stderr.split('\n').filter((line) => line.startsWith('Installed bfloo')),
    files: installed(world),
    executable: (statSync(program).mode & 0o111) !== 0,
    builtFor: readFileSync(program, 'utf8').split('\n')[1] ?? '',
    printed: printed.stdout,
    stdinRead: stdinRead(world)
  };
}

// What a good install of a platform's release leaves
function installedAs(world: World, platform: string, version = VERSION): Installed {
  return {
    exitCode: 0,
    stdout: '',
    said: [`Installed bfloo ${version} (${platform}) in ${world.installDir}/bfloo.`],
    files: ['bfloo'],
    executable: true,
    builtFor: `# platform: ${platform}`,
    printed: `${version}\n`,
    stdinRead: ''
  };
}

// What a run that refused left, to compare with `refusedWith`
function afterRefusal(world: World, run: ProcessRun): Refused {
  const program = join(world.installDir, 'bfloo');
  return {
    exitCode: run.exitCode,
    stdout: run.stdout,
    errors: run.stderr.split('\n').filter((line) => line.startsWith('error: ')),
    saidInstalled: run.stderr.includes('Installed bfloo'),
    files: installed(world),
    program: existsSync(program) ? readFileSync(program, 'utf8') : null,
    stdinRead: stdinRead(world)
  };
}

// What a run with no `ldd` on the PATH left, to compare with `NO_LDD_OUTCOME`
function withoutLdd(world: World, run: ProcessRun): typeof NO_LDD_OUTCOME {
  return {
    exitCode: run.exitCode ?? -1,
    files: installed(world),
    saysMusl: run.stderr.includes('This Linux uses musl')
  };
}

// What a refusal leaves: its exit code, one problem sentence holding these words, nothing said as
// installed, and the install folder as it was (empty, or holding the older program)
function refusedWith(exitCode: number, words: string, older = false): Refused {
  return {
    exitCode,
    stdout: '',
    errors: [expect.stringContaining(words)],
    saidInstalled: false,
    files: older ? ['bfloo'] : [],
    program: older ? OLD_PROGRAM : null,
    stdinRead: ''
  };
}

// The script's lines, which the cut-off cases slice
const SCRIPT_LINES = SCRIPT_TEXT.split('\n');

// The count of lines up to and with the one `set -eu` is on
const SET_LINES = SCRIPT_LINES.findIndex((line) => line === 'set -eu') + 1;

// The count of lines up to and with each function's closing `}`: the script defined so far, with
// nothing called yet
const FUNCTION_ENDS = SCRIPT_LINES.flatMap((line, index) => (line === '}' ? [index + 1] : []));

// The count of lines up to and with the closing `}` of `main`, the last function
const MAIN_END = FUNCTION_ENDS.at(-1) ?? 0;

// The count of lines before the step of `main` that sets its trap, and before the one that makes
// the first download: cuts inside `main`, whose brace is then never closed
const INSIDE_MAIN = [
  SCRIPT_LINES.findIndex((line) => line.includes('# 2. Every way out')),
  SCRIPT_LINES.findIndex((line) => line.includes('# 9. The checksums'))
];

// The script cut off after each of these counts of lines, before the call of `main`, as rows: after
// `set -eu`, after each function, and inside `main`
const CUT_ROWS = [...new Set([SET_LINES, ...FUNCTION_ENDS, ...INSIDE_MAIN])].map((lines) => ({
  lines,
  script: `${SCRIPT_LINES.slice(0, lines).join('\n')}\n`
}));

// The cuts before the end of `main`: an unfinished function or a few definitions, which run nothing
const CUTS = CUT_ROWS.filter(({ lines }) => lines < MAIN_END);

// The cuts at or after the end of `main`: a complete script that only defines functions, so it
// must say nothing and do nothing at all
const COMPLETE_CUTS = CUT_ROWS.filter(({ lines }) => lines >= MAIN_END);

// The call of `main`, the script's last line
const CALL = 'main "$@" --end-of-script';

// The script with its last line cut to each of these ends, as rows
const callCut = (end: string) => ({
  end,
  script: `${SCRIPT_TEXT.slice(0, SCRIPT_TEXT.lastIndexOf(CALL))}${end}`
});

// The last line cut inside a word or a quote, which is a syntax error
const CALL_CUTS = ['main "', 'main "$', 'main "$@'].map(callCut);

// The last line cut where what is left is a complete command (`main ` alone is one): `main` runs,
// and refuses, with exit code 2 and what `words` says
const CALL_CUTS_COMPLETE = [
  { end: 'main', words: 'cut short' },
  { end: 'main ', words: 'cut short' },
  { end: 'main "$@"', words: 'cut short' },
  { end: 'main "$@" ', words: 'cut short' },
  { end: 'main "$@" --end-of', words: "'--end-of' is not an option" }
].map(({ end, words }) => ({ ...callCut(end), words }));

// What shellcheck says of the script, as lines: none when it is clean. Where shellcheck is not on
// the PATH it is a problem (the case that calls this is skipped outside CI, which must have it)
async function shellcheckProblems(): Promise<string[]> {
  // 1. Not installed: a problem
  const shellcheck = Bun.which('shellcheck');
  if (shellcheck === null) {
    return ['shellcheck is not on the PATH, and CI must have it to check install.sh.'];
  }

  // 2. Installed: its report, line by line
  const run = await runProcess([shellcheck, '--shell=sh', SCRIPT], { cwd: ROOT });
  return `${run.stdout}${run.stderr}`.split('\n').filter(Boolean);
}

describe.each(SHELLS)('install.sh under $name', (shell) => {
  test.each(MACHINES)(
    'installs the $platform release, chosen by $system $machine',
    async ({ platform }) => {
      const world = releaseWorld();

      const run = await install(world, shell, { platform });

      expect(await afterInstall(world, run)).toEqual(installedAs(world, platform));
      expect(curlCalls(world).map((call) => call.split(' ').at(-1))).toEqual([
        `file://${world.releases}/${TAG}/SHA256SUMS`,
        `file://${world.releases}/${TAG}/bfloo-${platform}.tar.gz`
      ]);
    }
  );

  test('says the base address is replaced, on a line of its own', async () => {
    const world = releaseWorld();

    const run = await install(world, shell);

    expect(run.stderr).toContain(
      `! BFLOO_INSTALL_BASE_URL is set: downloading from file://${world.releases} and not from GitHub.\n`
    );
  });

  test('gives curl the same flags for every download, file only for a folder', async () => {
    const world = releaseWorld();

    await install(world, shell);

    expect(curlCalls(world).map((call) => call.split(' -o ')[0])).toEqual([
      flagsFor('file'),
      flagsFor('file')
    ]);
  });

  test('downloads from GitHub over https, the newest tag looked up once', async () => {
    const world = releaseWorld();

    const run = await install(world, shell, {
      args: [],
      env: { BFLOO_INSTALL_BASE_URL: '', FAKE_CURL_MODE: 'github', FAKE_LATEST_TAG: TAG }
    });

    expect(await afterInstall(world, run)).toEqual(installedAs(world, 'linux-x64'));
    expect(run.stderr).not.toContain('BFLOO_INSTALL_BASE_URL');

    const calls = curlCalls(world);

    expect(calls).toHaveLength(3);
    expect(calls[0]).toBe(`${flagsFor('https')} -o /dev/null -w %{url_effective} ${GITHUB}/latest`);
    expect(calls[1]).toStartWith(`${flagsFor('https')} -o `);
    expect(calls[1]).toEndWith(` ${GITHUB}/download/${TAG}/SHA256SUMS`);
    expect(calls[2]).toStartWith(`${flagsFor('https')} -o `);
    expect(calls[2]).toEndWith(` ${GITHUB}/download/${TAG}/bfloo-linux-x64.tar.gz`);
  });

  test('installs an explicit --version from GitHub without looking up the newest', async () => {
    const world = releaseWorld();

    const run = await install(world, shell, {
      env: { BFLOO_INSTALL_BASE_URL: '', FAKE_CURL_MODE: 'github', FAKE_LATEST_TAG: 'v9.9.9' }
    });

    expect(await afterInstall(world, run)).toEqual(installedAs(world, 'linux-x64'));
    expect(curlCalls(world).filter((call) => call.endsWith('/latest'))).toEqual([]);
  });

  test('takes arm64 for an x86-64 shell that Rosetta translates', async () => {
    const world = releaseWorld();

    const run = await install(world, shell, {
      platform: 'darwin-x64',
      env: { FAKE_TRANSLATED: '1' }
    });

    expect(await afterInstall(world, run)).toEqual(installedAs(world, 'darwin-arm64'));
  });

  test.each([
    { what: 'says 0', translated: '0' },
    { what: 'has no such key', translated: '' }
  ])('takes x64 for an Intel Mac whose sysctl $what', async ({ translated }) => {
    const world = releaseWorld();

    const run = await install(world, shell, {
      platform: 'darwin-x64',
      env: { FAKE_TRANSLATED: translated }
    });

    expect(await afterInstall(world, run)).toEqual(installedAs(world, 'darwin-x64'));
  });

  test('replaces an older install', async () => {
    const world = releaseWorld({ older: true });

    const run = await install(world, shell);

    expect(await afterInstall(world, run)).toEqual(installedAs(world, 'linux-x64'));
  });

  test('makes the install folder when it is missing, and installs in it', async () => {
    const world = releaseWorld({ installDirExists: false });
    const target = join(world.root, 'deep', 'new', 'bin');

    const run = await install(world, shell, { env: { BFLOO_INSTALL_DIR: target } });

    expect(run.exitCode).toBe(0);
    expect(readdirSync(target)).toEqual(['bfloo']);
  });

  test('installs in $HOME/.local/bin when BFLOO_INSTALL_DIR is unset', async () => {
    const world = releaseWorld();

    const run = await install(world, shell, { env: { BFLOO_INSTALL_DIR: '' } });

    expect(run.exitCode).toBe(0);
    expect(readdirSync(join(world.home, '.local', 'bin'))).toEqual(['bfloo']);
  });

  test('says how to put the folder on the PATH when it is not there, and edits no file', async () => {
    const world = releaseWorld();

    const run = await install(world, shell);

    expect(run.stderr).toContain(`${world.installDir} is not on your PATH.`);
    expect(run.stderr).toContain(`  export PATH="${world.installDir}:$PATH"\n`);
    expect(readdirSync(world.home)).toEqual([]);
  });

  test('says nothing of the PATH when the folder is on it', async () => {
    const world = releaseWorld();

    const run = await install(world, shell, {
      env: { PATH: `${world.bin}:${world.installDir}` }
    });

    expect(run.exitCode).toBe(0);
    expect(run.stderr).not.toContain('PATH');
  });

  test('unpacks only the member bfloo, owned by whoever runs it', async () => {
    const world = releaseWorld({}, { extra: ['README', 'other'] });

    const run = await install(world, shell);

    expect(await afterInstall(world, run)).toEqual(installedAs(world, 'linux-x64'));

    const calls = logLines(world.tarLog);

    expect(calls).toHaveLength(1);
    expect(calls[0]).toEndWith(' --no-same-owner bfloo');
  });

  test('takes linux-x64 on an x86-64 Linux whose sysctl says 1, as Rosetta is only a Mac matter', async () => {
    const world = releaseWorld();

    const run = await install(world, shell, { env: { FAKE_TRANSLATED: '1' } });

    expect(await afterInstall(world, run)).toEqual(installedAs(world, 'linux-x64'));
  });

  test.each([
    { machine: 'amd64', platform: 'linux-x64' },
    { machine: 'arm64', platform: 'linux-arm64' }
  ])('takes $platform for a Linux whose uname -m says $machine', async ({ machine, platform }) => {
    const world = releaseWorld();

    const run = await install(world, shell, { env: { FAKE_UNAME_M: machine } });

    expect(await afterInstall(world, run)).toEqual(installedAs(world, platform));
    expect(archivesAsked(world)).toEqual([`bfloo-${platform}.tar.gz`]);
  });

  test('runs the program from a temporary folder inside the install folder, for an atomic rename', async () => {
    const world = releaseWorld();

    const run = await install(world, shell);

    expect(run.exitCode).toBe(0);

    const started = logLines(world.programLog);

    expect(started).toHaveLength(1);
    expect(started[0]).toStartWith(`${world.installDir}/.bfloo-install.`);
  });

  test('closes the standard input of the program it runs', async () => {
    const world = releaseWorld();

    const run = await install(world, shell, { fromFile: true });

    expect(run.exitCode).toBe(0);
    expect(logLines(world.programLog)).toHaveLength(1);
    expect(stdinRead(world)).toBe('');
  });

  test('gives curl -q first, so a ~/.curlrc changes no download', async () => {
    const world = releaseWorld();
    const hijacked = join(world.root, 'hijacked');
    writeFileSync(join(world.home, '.curlrc'), `output = "${hijacked}"\ninsecure\n`);

    const run = await install(world, shell);

    expect(await afterInstall(world, run)).toEqual(installedAs(world, 'linux-x64'));
    expect(existsSync(hijacked)).toBe(false);
    expect(curlCalls(world).every((call) => call.startsWith('-q '))).toBe(true);
  });

  test('installs a program whose member has mode 0644, made executable', async () => {
    const world = releaseWorld({}, { member: 'mode-0644' });

    const run = await install(world, shell);

    expect(await afterInstall(world, run)).toEqual(installedAs(world, 'linux-x64'));
    expect(statSync(join(world.installDir, 'bfloo')).mode & 0o111).not.toBe(0);
  });

  test.each([
    { what: 'a symbolic link', member: 'symlink' as const },
    { what: 'a folder', member: 'directory' as const }
  ])('installs nothing when the member bfloo is $what', async ({ member }) => {
    const world = releaseWorld({ older: true }, { member });

    const run = await install(world, shell);

    expect(afterRefusal(world, run)).toEqual({
      ...refusedWith(1, '', true),
      errors: [expect.stringMatching(/not a plain file|Could not unpack bfloo/)]
    });
  });

  test('refuses an install place that is a folder, and leaves it as it is', async () => {
    const world = releaseWorld();
    mkdirSync(join(world.installDir, 'bfloo'));

    const run = await install(world, shell);

    expect(run.exitCode).toBe(1);
    expect(run.stderr).toContain(`${world.installDir}/bfloo is a folder`);
    expect(installed(world)).toEqual(['bfloo']);
    expect(statSync(join(world.installDir, 'bfloo')).isDirectory()).toBe(true);
    expect(readdirSync(join(world.installDir, 'bfloo'))).toEqual([]);
    expect(curlCalls(world)).toEqual([]);
  });

  test('refuses an install folder it cannot make, and leaves nothing behind', async () => {
    const world = releaseWorld({ installDirExists: false });
    const blocker = join(world.root, 'a-file');
    writeFileSync(blocker, 'kept');

    const run = await install(world, shell, { env: { BFLOO_INSTALL_DIR: join(blocker, 'sub') } });

    expect(run.exitCode).toBe(1);
    expect(run.stderr).toContain('Could not make the folder');
    expect(readFileSync(blocker, 'utf8')).toBe('kept');
    expect(curlCalls(world)).toEqual([]);
  });

  test('goes by the musl loader in /lib on a machine with no ldd', async () => {
    const world = releaseWorld({ noLdd: true });

    const run = await install(world, shell);

    expect(withoutLdd(world, run)).toEqual(NO_LDD_OUTCOME);
  });

  test('removes what it made when it is ended by a TERM signal', async () => {
    const world = releaseWorld();

    const run = await install(world, shell, { env: { FAKE_CURL_MODE: 'term' } });

    expect(run.exitCode).toBe(143);
    expect(run.stderr).not.toContain('Installed bfloo');
    expect(installed(world)).toEqual([]);
    expect(curlCalls(world)).toHaveLength(1);
  });

  test('runs the same from a file as from a pipe, and reads nothing from standard input', async () => {
    const world = releaseWorld();

    const run = await install(world, shell, { fromFile: true });

    expect(await afterInstall(world, run)).toEqual(installedAs(world, 'linux-x64'));
  });

  test('prints its help on standard output with --help, exit code 0, and does nothing else', async () => {
    const world = makeWorld();

    const run = await install(world, shell, { args: ['--help'] });

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toContain('Usage: install.sh [--version <tag>] [--help]');
    expect(run.stderr).toBe('');
    expect(curlCalls(world)).toEqual([]);
    expect(installed(world)).toEqual([]);
  });

  test.each([
    { what: 'an unknown option', args: ['--force'], words: "'--force' is not an option" },
    { what: 'a bare word', args: ['v1.2.3'], words: "'v1.2.3' is not an option" },
    {
      what: 'a --version with no tag',
      args: ['--version'],
      words: '--version needs a release tag'
    },
    {
      what: 'a second --version',
      args: ['--version', TAG, '--version', TAG],
      words: '--version was given twice'
    }
  ])('refuses $what, exit code 2, before any download', async ({ args, words }) => {
    const world = releaseWorld();

    const run = await install(world, shell, { args });

    expect(afterRefusal(world, run)).toEqual(refusedWith(2, words));
    expect(curlCalls(world)).toEqual([]);
  });

  test.each([
    { what: 'a command after a semicolon', tag: 'v1.2.3; rm -rf x' },
    { what: 'a command substitution', tag: 'v1.2.3$(id)' },
    { what: 'a backquoted command', tag: 'v1.2.3`id`' },
    { what: 'a leading dash', tag: '-v1.2.3' },
    { what: 'an option as the tag', tag: '--help' },
    { what: 'a path', tag: '../v1.2.3' },
    // The shapes that are no tag come from the table the drift spec uses
    ...TAG_ROWS.filter((row) => !row.isTag).map(({ what, text }) => ({ what, tag: text }))
  ])('refuses a --version with $what, before any download', async ({ tag }) => {
    const world = releaseWorld();
    writeFileSync(join(world.root, 'x'), 'kept');

    const run = await install(world, shell, { args: ['--version', tag] });

    expect(afterRefusal(world, run)).toEqual(refusedWith(2, 'is not a release tag'));
    expect(curlCalls(world)).toEqual([]);
    expect(readFileSync(join(world.root, 'x'), 'utf8')).toBe('kept');
    expect(run.stderr).not.toContain('uid=');
  });

  test('refuses a release candidate that is the newest', async () => {
    const world = releaseWorld({}, { tag: 'v1.3.0-rc.1' });

    const run = await install(world, shell, {
      args: [],
      env: { BFLOO_INSTALL_BASE_URL: '', FAKE_CURL_MODE: 'github', FAKE_LATEST_TAG: 'v1.3.0-rc.1' }
    });

    expect(afterRefusal(world, run)).toEqual(refusedWith(1, 'v1.3.0-rc.1, is a release candidate'));
    expect(run.stderr).toContain('--version v1.3.0-rc.1');
    expect(curlCalls(world)).toHaveLength(1);
  });

  test('installs a release candidate that --version names', async () => {
    const world = releaseWorld({}, { tag: 'v1.3.0-rc.1' });

    const run = await install(world, shell, {
      args: ['--version', 'v1.3.0-rc.1'],
      env: { BFLOO_INSTALL_BASE_URL: '', FAKE_CURL_MODE: 'github', FAKE_LATEST_TAG: TAG }
    });

    expect(await afterInstall(world, run)).toEqual(installedAs(world, 'linux-x64', '1.3.0-rc.1'));
  });

  // The shapes that are a tag come from the table the drift spec uses
  test.each(TAG_ROWS.filter((row) => row.isTag).map(({ what, text }) => ({ what, tag: text })))(
    'installs $what that --version names',
    async ({ tag }) => {
      const world = releaseWorld({}, { tag });

      const run = await install(world, shell, { args: ['--version', tag] });

      expect(await afterInstall(world, run)).toEqual(installedAs(world, 'linux-x64', tag.slice(1)));
    }
  );

  test('refuses a newest-release address that does not end in a tag', async () => {
    const world = makeWorld();

    const run = await install(world, shell, {
      args: [],
      env: { BFLOO_INSTALL_BASE_URL: '', FAKE_CURL_MODE: 'github', FAKE_LATEST_TAG: 'nightly' }
    });

    expect(afterRefusal(world, run)).toEqual(refusedWith(1, 'does not end in a release tag'));
  });

  test.each([
    { what: 'http://', base: 'http://example.com/releases' },
    { what: 'ftp://', base: 'ftp://example.com/releases' },
    { what: 'a bare path', base: '/tmp/releases' },
    { what: 'nothing after file://', base: 'file://' }
  ])('refuses a base address that is $what, before any download', async ({ base }) => {
    const world = releaseWorld();

    const run = await install(world, shell, { env: { BFLOO_INSTALL_BASE_URL: base } });

    expect(afterRefusal(world, run)).toEqual(
      refusedWith(1, 'BFLOO_INSTALL_BASE_URL must start with https:// or file://')
    );
    expect(curlCalls(world)).toEqual([]);
  });

  test('refuses a base address with no --version, since a folder has no newest release', async () => {
    const world = releaseWorld();

    const run = await install(world, shell, { args: [] });

    expect(afterRefusal(world, run)).toEqual(refusedWith(2, 'has no newest release to look up'));
    expect(curlCalls(world)).toEqual([]);
  });

  test('refuses an install folder that is not an absolute path', async () => {
    const world = releaseWorld();

    const run = await install(world, shell, { env: { BFLOO_INSTALL_DIR: 'bin' } });

    expect(afterRefusal(world, run)).toEqual(
      refusedWith(1, 'BFLOO_INSTALL_DIR must be an absolute path')
    );
    expect(curlCalls(world)).toEqual([]);
  });

  test('refuses a default install folder when HOME is unset', async () => {
    const world = releaseWorld();

    const run = await install(world, shell, { env: { BFLOO_INSTALL_DIR: '', HOME: '' } });

    expect(afterRefusal(world, run)).toEqual(refusedWith(1, 'HOME is not set'));
    expect(curlCalls(world)).toEqual([]);
  });

  test('installs nothing when the checksum differs, and leaves an older install as it was', async () => {
    const world = releaseWorld(
      { older: true },
      { sums: (lines) => lines.map((line) => `${'0'.repeat(64)}  ${line.split('  ')[1]}`) }
    );

    const run = await install(world, shell);

    expect(afterRefusal(world, run)).toEqual(
      refusedWith(1, 'is not the one SHA256SUMS lists', true)
    );
  });

  test('installs nothing when the archive changed after its checksum was taken', async () => {
    const world = releaseWorld({}, { corrupt: true });

    const run = await install(world, shell);

    expect(afterRefusal(world, run)).toEqual(refusedWith(1, 'is not the one SHA256SUMS lists'));
  });

  test('installs nothing when the line for the archive is missing', async () => {
    const world = releaseWorld(
      { older: true },
      { sums: (lines) => lines.filter((line) => !line.includes('linux-x64')) }
    );

    const run = await install(world, shell);

    expect(afterRefusal(world, run)).toEqual(
      refusedWith(1, 'has no line for bfloo-linux-x64.tar.gz', true)
    );
  });

  test('installs nothing when SHA256SUMS is empty', async () => {
    const world = releaseWorld({}, { sums: () => [] });

    const run = await install(world, shell);

    expect(afterRefusal(world, run)).toEqual(
      refusedWith(1, 'has no line for bfloo-linux-x64.tar.gz')
    );
  });

  test('installs nothing when two lines name the archive', async () => {
    const world = releaseWorld(
      {},
      { sums: (lines) => [...lines, ...lines.filter((line) => line.includes('linux-x64'))] }
    );

    const run = await install(world, shell);

    expect(afterRefusal(world, run)).toEqual(
      refusedWith(1, 'has 2 lines for bfloo-linux-x64.tar.gz')
    );
  });

  test('installs nothing when two lines name it with different sums', async () => {
    const world = releaseWorld(
      {},
      { sums: (lines) => [...lines, `${'1'.repeat(64)}  bfloo-linux-x64.tar.gz`] }
    );

    const run = await install(world, shell);

    expect(afterRefusal(world, run)).toEqual(
      refusedWith(1, 'has 2 lines for bfloo-linux-x64.tar.gz')
    );
  });

  test.each([
    { what: 'a longer name that starts like it', name: 'xbfloo-linux-x64.tar.gz' },
    { what: 'a longer name that ends like it', name: 'bfloo-linux-x64.tar.gz.sig' },
    { what: 'a name with a folder in front', name: 'dist/bfloo-linux-x64.tar.gz' },
    { what: 'a name that is a prefix of it', name: 'bfloo-linux-x64.tar' }
  ])('does not take $what for its line', async ({ name }) => {
    const world = releaseWorld(
      {},
      {
        sums: (lines) => [
          ...lines.filter((line) => !line.includes('linux-x64')),
          `${'a'.repeat(64)}  ${name}`
        ]
      }
    );

    const run = await install(world, shell);

    expect(afterRefusal(world, run)).toEqual(
      refusedWith(1, 'has no line for bfloo-linux-x64.tar.gz')
    );
  });

  test('picks the line of the archive among lines of longer names that look like it', async () => {
    const world = releaseWorld(
      {},
      {
        sums: (lines) => [
          `${'a'.repeat(64)}  xbfloo-linux-x64.tar.gz`,
          ...lines,
          `${'b'.repeat(64)}  bfloo-linux-x64.tar.gz.sig`
        ]
      }
    );

    const run = await install(world, shell);

    expect(await afterInstall(world, run)).toEqual(installedAs(world, 'linux-x64'));
  });

  test('reads the line of a sha256sum in binary mode, with its star', async () => {
    const world = releaseWorld(
      {},
      { sums: (lines) => lines.map((line) => line.replace('  ', ' *')) }
    );

    const run = await install(world, shell);

    expect(await afterInstall(world, run)).toEqual(installedAs(world, 'linux-x64'));
  });

  test.each([
    { what: 'not hexadecimal', sha: 'g'.repeat(64) },
    { what: 'too short', sha: 'a'.repeat(63) },
    { what: 'too long', sha: 'a'.repeat(65) }
  ])('installs nothing when the listed sha256 is $what', async ({ sha }) => {
    const world = releaseWorld(
      {},
      { sums: (lines) => lines.map((line) => `${sha}  ${line.split('  ')[1]}`) }
    );

    const run = await install(world, shell);

    expect(afterRefusal(world, run)).toEqual(refusedWith(1, 'does not hold a sha256'));
  });

  test('installs nothing when SHA256SUMS cannot be fetched', async () => {
    const world = releaseWorld({ older: true }, { noSums: true });

    const run = await install(world, shell);

    expect(afterRefusal(world, run)).toEqual(
      refusedWith(1, 'Could not download SHA256SUMS of release v1.2.3', true)
    );
  });

  test('installs nothing when the release has no archive for the platform', async () => {
    const world = releaseWorld();
    rmSync(join(world.releases, TAG, 'bfloo-linux-x64.tar.gz'));

    const run = await install(world, shell);

    expect(afterRefusal(world, run)).toEqual(
      refusedWith(1, 'Could not download bfloo-linux-x64.tar.gz of release v1.2.3')
    );
  });

  test('installs nothing when the archive has no bfloo in it', async () => {
    const world = releaseWorld();
    const stage = join(world.root, 'wrong');
    mkdirSync(stage);
    writeFileSync(join(stage, 'other'), 'x');
    const archive = join(world.releases, TAG, 'bfloo-linux-x64.tar.gz');
    tarUp(archive, stage, ['other']);
    writeFileSync(
      join(world.releases, TAG, 'SHA256SUMS'),
      `${sha256Of(archive)}  bfloo-linux-x64.tar.gz\n`
    );

    const run = await install(world, shell);

    expect(afterRefusal(world, run)).toEqual(
      refusedWith(1, 'Could not unpack bfloo from bfloo-linux-x64.tar.gz')
    );
  });

  test.each(SHA_TOOLS_HERE)('installs with only %s on the PATH', async (only) => {
    const world = releaseWorld({ shaTools: [only] });

    const run = await install(world, shell);

    expect(await afterInstall(world, run)).toEqual(installedAs(world, 'linux-x64'));
  });

  test('installs nothing when the machine has neither sha256sum nor shasum, and downloads nothing', async () => {
    const world = releaseWorld({ shaTools: [], older: true });

    const run = await install(world, shell);

    expect(afterRefusal(world, run)).toEqual(refusedWith(1, 'neither sha256sum nor shasum', true));
    expect(curlCalls(world)).toEqual([]);
  });

  test('installs nothing when the program says another version than the tag', async () => {
    const world = releaseWorld({ older: true }, { reported: '1.2.4' });

    const run = await install(world, shell);

    expect(afterRefusal(world, run)).toEqual(
      refusedWith(1, "says it is version '1.2.4' and not 1.2.3", true)
    );
  });

  test('installs nothing when the program prints more than the version', async () => {
    const world = releaseWorld({}, { reported: '1.2.3 and more' });

    const run = await install(world, shell);

    expect(afterRefusal(world, run)).toEqual(refusedWith(1, 'and not 1.2.3'));
  });

  test('removes the install folder it made when the run fails', async () => {
    const world = releaseWorld({ installDirExists: false }, { reported: '9.9.9' });

    const run = await install(world, shell);

    expect(run.exitCode).toBe(1);
    expect(existsSync(world.installDir)).toBe(false);
  });

  test('refuses a musl system, saying the binary needs glibc', async () => {
    const world = releaseWorld();

    const run = await install(world, shell, { env: { FAKE_MUSL: '1' } });

    expect(afterRefusal(world, run)).toEqual(
      refusedWith(1, 'uses musl, and the bfloo binary needs glibc')
    );
    expect(curlCalls(world)).toEqual([]);
  });

  test.each([
    { what: 'FreeBSD', system: 'FreeBSD', machine: 'amd64' },
    { what: 'SunOS', system: 'SunOS', machine: 'x86_64' }
  ])('refuses an unknown system, $what', async ({ system, machine }) => {
    const world = releaseWorld();

    const run = await install(world, shell, {
      env: { FAKE_UNAME_S: system, FAKE_UNAME_M: machine }
    });

    expect(afterRefusal(world, run)).toEqual(
      refusedWith(1, `'${system}' is not a system bfloo is built for`)
    );
    expect(curlCalls(world)).toEqual([]);
  });

  test.each(['MINGW64_NT-10.0-26100', 'MSYS_NT-10.0-26100', 'CYGWIN_NT-10.0-26100'])(
    'refuses the Windows shell %s, saying to use WSL 2',
    async (system) => {
      const world = releaseWorld();

      const run = await install(world, shell, { env: { FAKE_UNAME_S: system } });

      expect(afterRefusal(world, run)).toEqual(
        refusedWith(1, 'bfloo runs on Windows inside WSL 2')
      );
      expect(curlCalls(world)).toEqual([]);
    }
  );

  test.each(['i686', 'riscv64', 'ppc64le'])('refuses the processor %s', async (machine) => {
    const world = releaseWorld();

    const run = await install(world, shell, { env: { FAKE_UNAME_M: machine } });

    expect(afterRefusal(world, run)).toEqual(
      refusedWith(1, `'${machine}' is not a processor bfloo is built for`)
    );
    expect(curlCalls(world)).toEqual([]);
  });

  test.each(CUTS)('runs nothing when the script is cut after line $lines', async ({ script }) => {
    const world = releaseWorld({ installDirExists: false });

    const run = await install(world, shell, { script });

    expect(run.stdout).toBe('');
    expect(curlCalls(world)).toEqual([]);
    expect(existsSync(world.installDir)).toBe(false);
  });

  test.each(COMPLETE_CUTS)(
    'says and does nothing when the script is cut after line $lines, with only its definitions',
    async ({ script }) => {
      const world = releaseWorld({ installDirExists: false });

      const run = await install(world, shell, { script });

      expect({ exitCode: run.exitCode, stdout: run.stdout, stderr: run.stderr }).toEqual({
        exitCode: 0,
        stdout: '',
        stderr: ''
      });
      expect(curlCalls(world)).toEqual([]);
      expect(existsSync(world.installDir)).toBe(false);
    }
  );

  test.each(CALL_CUTS)('runs nothing when the call is cut to `$end`', async ({ script }) => {
    const world = releaseWorld({ installDirExists: false });

    const run = await install(world, shell, { script });

    expect(run.stdout).toBe('');
    expect(run.exitCode).not.toBe(0);
    expect(run.stderr).not.toContain('Installed bfloo');
    expect(curlCalls(world)).toEqual([]);
    expect(existsSync(world.installDir)).toBe(false);
  });

  test.each(CALL_CUTS_COMPLETE)(
    'refuses, exit code 2, and installs nothing when the call is cut to `$end`',
    async ({ script, words }) => {
      const world = releaseWorld({ installDirExists: false });

      const run = await install(world, shell, { script });

      expect(run.stdout).toBe('');
      expect(run.exitCode).toBe(2);
      expect(run.stderr).toContain(words);
      expect(curlCalls(world)).toEqual([]);
      expect(existsSync(world.installDir)).toBe(false);
    }
  );
});

describe('install.sh and the release table', () => {
  test('names exactly the platforms of the table', () => {
    const named = [...new Set(SCRIPT_TEXT.match(/\b(?:darwin|linux)-(?:x64|arm64)\b/g) ?? [])];

    expect(named.sort()).toEqual(RELEASE_TARGETS.map((target) => target.platform).sort());
  });

  test('names no asset but the one it builds from a platform', () => {
    const assets = [...new Set(SCRIPT_TEXT.match(/\bbfloo-[\w$-]+\.tar\.gz\b/g) ?? [])];

    expect(assets).toEqual(['bfloo-$platform.tar.gz']);
  });

  test('has a machine for every platform of the table', () => {
    expect(MACHINES.map((machine) => machine.platform).sort()).toEqual(
      RELEASE_TARGETS.map((target) => target.platform).sort()
    );
  });
});

describe('install.sh and shellcheck', () => {
  // Skipped where shellcheck is not installed and this is not CI, which must have it: there the
  // case runs, and fails when the tool is missing
  // eslint-disable-next-line no-restricted-syntax -- TODO(test-harness): a gate of the harness for a tool a machine may lack, which lists the suite it skipped after the run as it does for Docker
  test.skipIf(Bun.which('shellcheck') === null && (process.env.CI ?? '') === '')(
    'is clean under shellcheck',
    async () => {
      expect(await shellcheckProblems()).toEqual([]);
    }
  );
});
