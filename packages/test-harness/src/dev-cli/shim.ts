// Development only: what `install` puts on the machine (src/dev-cli.ts): the small shell script
// that is the `bfloo-dev` command, written as text; the launcher, a bundled copy of bfloo-dev's
// own code, with a bunfig.toml beside it that keeps a project's settings out; and their removal.
// Every file carries a line that says it was written here, and only such a file is ever replaced
// or removed

import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { delimiter, join, resolve } from 'node:path';

import { xdgFolder } from './cache.ts';
import {
  AT_OPTION,
  BUNFIG_FILE,
  DEFAULT_BIN_FOLDER,
  ENTRY_WORDS,
  LAUNCHER_FILE,
  MADE_BY,
  MADE_BY_LINES,
  NAME,
  ORIGIN_VARIABLE,
  REPOSITORY_VARIABLE,
  SHIM_FILE,
  TRASH_PROGRAM,
  WORDS
} from './constants.ts';
import type { Env, Problem } from './types.ts';

/** What the shell script holds of the machine it was installed on. */
export interface ShimFacts {
  /** The absolute path of the Bun that installs it, which it runs the launcher with. */
  bun: string;
  /** The user's repository, which the launcher builds from and looks refs up in. */
  repository: string;
  /** The launcher's folder: its bundle and its bunfig.toml. */
  dataFolder: string;
  /** Where the launcher came from, such as `chore/dev-cli b49dc18`. */
  origin: string;
}

/** Where `install` and `uninstall` work. */
export interface Places {
  /** The folder the shell script is in. */
  binFolder: string;
  /** The folder the launcher and its bunfig.toml are in. */
  dataFolder: string;
}

/** What `install` is given. */
export interface InstallPlan extends Places {
  /** The Bun that installs, which the script runs the launcher with. */
  bun: string;
  /** The user's repository. */
  repository: string;
  /** Where the launcher came from: its branch and commit. */
  origin: string;
  /** The file bundled into the launcher: the entry, `src/dev-cli.ts`. */
  entry: string;
}

/**
 * Gives the folder the launcher is kept in: `bfloo-dev` in `$XDG_DATA_HOME`, else in
 * `~/.local/share`.
 *
 * @param env - The environment.
 * @param home - The home folder.
 * @returns The folder, absolute; it may not exist yet.
 */
export function dataFolderOf(env: Env, home: string): string {
  return join(xdgFolder('XDG_DATA_HOME', ['.local', 'share'], env, home), NAME);
}

/**
 * Gives the folder the shell script is installed in when `--dir` does not say: `~/.local/bin`.
 *
 * @param home - The home folder.
 * @returns The folder, absolute.
 */
export function defaultBinFolder(home: string): string {
  return join(home, ...DEFAULT_BIN_FOLDER);
}

/**
 * Tells whether a folder is on the `PATH`, which decides whether the command will be found.
 *
 * @param folder - The folder.
 * @param path - The `PATH`'s value; left out where it is not set.
 * @returns `true` when one of its folders is the folder.
 */
export function isOnPath(folder: string, path: string | undefined): boolean {
  return (path ?? '')
    .split(delimiter)
    .some((entry) => entry !== '' && resolve(entry) === resolve(folder));
}

// Text as a shell reads it whole: in single quotes, a quote in it closed, escaped and reopened
function quoted(text: string): string {
  return `'${text.replaceAll("'", "'\\''")}'`;
}

/**
 * Writes the shell script: the `bfloo-dev` command. It asks the launcher for the binary of the
 * target, giving it no input and taking only the binary's path from its output, then replaces
 * itself with that binary (`exec`), so signals, the terminal, piped input and exit codes are the
 * CLI's own. Its own words go to the launcher as they are. A launcher that cannot say gives 125.
 *
 * @param facts - What it holds of the machine.
 * @returns The script's text.
 */
export function shimText(facts: ShimFacts): string {
  const launcher = join(facts.dataFolder, LAUNCHER_FILE);
  const bunfig = join(facts.dataFolder, BUNFIG_FILE);
  return [
    '#!/bin/sh',
    `# ${MADE_BY}`,
    '#',
    '# bfloo-dev: the Bfloo CLI of a branch or a folder of the repository it was installed from,',
    '# as `bfloo`. `bfloo-dev --dev-help` says how it is used.',
    '',
    'set -u',
    '',
    `bun=${quoted(facts.bun)}`,
    `repository=${quoted(facts.repository)}`,
    `launcher=${quoted(launcher)}`,
    `bunfig=${quoted(bunfig)}`,
    `origin=${quoted(facts.origin)}`,
    '',
    '# The Bun that installed this, or else the one on the PATH',
    'if [ ! -x "$bun" ]; then',
    '  bun=$(command -v bun) || {',
    `    echo "${NAME}: Bun is not found: the one that installed ${NAME} is gone, and none is on the PATH." >&2`,
    '    exit 125',
    '  }',
    'fi',
    '',
    "# The launcher, run so that it reads neither the caller's .env nor its bunfig.toml",
    'launch() {',
    `  ${REPOSITORY_VARIABLE}="$repository" ${ORIGIN_VARIABLE}="$origin" \\`,
    '    "$bun" --no-env-file "--config=$bunfig" "$launcher" "$@"',
    '}',
    '',
    `# ${NAME}'s own words, as the first argument, go to the launcher as they are`,
    'case "${1-}" in',
    `  ${WORDS.use} | ${WORDS.which} | ${WORDS.clean} | ${WORDS.help})`,
    '    launch "$@" || exit 125',
    '    exit 0',
    '    ;;',
    'esac',
    '',
    '# Anything else is for bfloo: the launcher says which binary, building it when it must, with no',
    '# input and only the path on its output',
    `binary=$(launch ${ENTRY_WORDS.resolve} "$@" </dev/null) || exit 125`,
    '[ -n "$binary" ] || exit 125',
    '',
    "# --at and its target were the launcher's, not bfloo's",
    `if [ "\${1-}" = "${AT_OPTION}" ] && [ "$#" -ge 2 ]; then`,
    '  shift 2',
    'fi',
    '',
    '# Replaced by bfloo, which then has the terminal, the signals and the input',
    'exec "$binary" "$@"',
    ''
  ].join('\n');
}

// Whether a file's first lines carry the words that say bfloo-dev wrote it
function isOurs(path: string): boolean {
  const top = readFileSync(path, 'utf8').split('\n').slice(0, MADE_BY_LINES);
  return top.some((line) => line.includes(MADE_BY));
}

// Writes a file by a temporary file and a rename, so a call running at the same moment never reads
// half of it
function write(path: string, text: string, mode: number): void {
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, text, { mode });
  chmodSync(temporary, mode);
  renameSync(temporary, path);
}

// A bundle with the words that say bfloo-dev wrote it on a line of its own: the first, or the one
// after a shebang, which must stay the first line for Bun to read the file
function marked(bundle: string): string {
  const [first = '', ...rest] = bundle.split('\n');
  return first.startsWith('#!')
    ? [first, `// ${MADE_BY}`, ...rest].join('\n')
    : `// ${MADE_BY}\n${bundle}`;
}

// Bundles a file and what it imports into one file's text for Bun to run; or why it can't: Bun
// either throws for a file it can't read, or says in its logs what it can't build
async function bundled(entry: string): Promise<{ text: string } | { problem: Problem }> {
  // 1. The bundle, a throw turned into words
  const failed = (note: string): { problem: Problem } => ({
    problem: { kind: 'said', message: "the launcher couldn't be bundled", note }
  });
  try {
    const bundle = await Bun.build({ entrypoints: [entry], target: 'bun', format: 'esm' });
    const [output] = bundle.outputs;
    return bundle.success && output !== undefined
      ? { text: await output.text() }
      : failed(bundle.logs.map(String).join('\n'));
  } catch (error) {
    // 2. Why not
    return failed(error instanceof Error ? error.message : String(error));
  }
}

/**
 * Installs bfloo-dev: bundles the launcher from its own source into one file, writes it with an
 * empty bunfig.toml beside it, and writes the shell script. A file already there that bfloo-dev did
 * not write is never replaced. So checking out an older branch, or editing bfloo-dev's code, never
 * breaks the installed command: only installing again changes it.
 *
 * @param plan - Where to install, what to install it from, and what the script holds.
 * @returns The three files written; or `{ problem }` when one of those places holds a file that is
 * not bfloo-dev's, or the bundle could not be made.
 */
export async function install(
  plan: InstallPlan
): Promise<{ written: string[] } | { problem: Problem }> {
  // 1. The three files, and none of them somebody else's
  const shim = join(plan.binFolder, SHIM_FILE);
  const launcher = join(plan.dataFolder, LAUNCHER_FILE);
  const bunfig = join(plan.dataFolder, BUNFIG_FILE);
  for (const path of [shim, launcher, bunfig]) {
    if (existsSync(path) && !isOurs(path)) {
      return {
        problem: {
          kind: 'said',
          message: `${path} is not a file bfloo-dev wrote`,
          note: 'It is left as it is: remove it, or install somewhere else with --dir <folder>.'
        }
      };
    }
  }

  // 2. The launcher: this program and what it imports, in one file Bun runs
  const bundle = await bundled(plan.entry);
  if ('problem' in bundle) {
    return bundle;
  }

  // 3. The files, the shell script last, so a command is never installed before what it runs
  mkdirSync(plan.dataFolder, { recursive: true });
  mkdirSync(plan.binFolder, { recursive: true });
  write(launcher, marked(bundle.text), 0o644);
  write(bunfig, `# ${MADE_BY}\n`, 0o644);
  write(
    shim,
    shimText({
      bun: plan.bun,
      repository: plan.repository,
      dataFolder: plan.dataFolder,
      origin: plan.origin
    }),
    0o755
  );
  return { written: [shim, launcher, bunfig] };
}

/**
 * Moves a file to the Trash where the system has a program for it (macOS's), and deletes it where
 * it has none: it is a small file `install` writes again.
 *
 * @param path - The file.
 * @throws {Error} When the Trash program refuses.
 */
export function moveToTrash(path: string): void {
  // 1. Where there is no Trash program, the file is deleted
  if (!existsSync(TRASH_PROGRAM)) {
    rmSync(path, { force: true });
    return;
  }

  // 2. Where there is, it takes the file, and a refusal is said
  const done = Bun.spawnSync([TRASH_PROGRAM, path], { stdin: 'ignore' });
  if (!done.success) {
    throw new Error(`${TRASH_PROGRAM} could not move ${path}: ${done.stderr.toString().trim()}`);
  }
}

/**
 * Uninstalls bfloo-dev: removes the shell script, the launcher and its bunfig.toml, each only if
 * it carries the words that say bfloo-dev wrote it, and the launcher's folder when that is left
 * empty. The target `use` kept and the cache stay.
 *
 * @param places - Where the files are.
 * @param remove - How a file is removed: to the Trash, as {@link moveToTrash} does.
 * @returns The files removed, and the files left because bfloo-dev did not write them.
 */
export function uninstall(
  places: Places,
  remove: (path: string) => void
): { removed: string[]; refused: string[] } {
  // 1. Each file there: removed when it is ours, refused when it is not
  const removed: string[] = [];
  const refused: string[] = [];
  const files = [
    join(places.binFolder, SHIM_FILE),
    join(places.dataFolder, LAUNCHER_FILE),
    join(places.dataFolder, BUNFIG_FILE)
  ];
  for (const path of files) {
    if (!existsSync(path)) {
      continue;
    }
    if (isOurs(path)) {
      remove(path);
      removed.push(path);
    } else {
      refused.push(path);
    }
  }

  // 2. The launcher's folder, when nothing is left in it
  if (existsSync(places.dataFolder) && readdirSync(places.dataFolder).length === 0) {
    rmdirSync(places.dataFolder);
  }
  return { removed, refused };
}
