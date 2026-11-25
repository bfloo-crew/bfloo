// Development only: the named settings of bfloo-dev (src/dev-cli.ts): its exit code, its words, the
// shape that tells a folder from a ref, the files and folders it makes, what a checkout of this
// repository looks like, and how many builds it keeps

/**
 * The exit code of a call bfloo-dev could not carry out: git bisect's code for "cannot test",
 * never one of the CLI's own, 0 to 4, so a script can tell bfloo-dev's failure from bfloo's answer.
 */
export const CANNOT_RUN = 125;

/** How many of the most recently used builds the cache keeps, the one just built among them. */
export const KEPT_BUILDS = 5;

/**
 * The GIT_ variables git still gets: its configuration's, never the ones that say which repository
 * to read.
 */
export const KEPT_GIT_VARIABLES: readonly string[] = ['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM'];

/** How old a tree a killed run left behind must be to be swept, in milliseconds: an hour. */
export const STALE_TREE_MS = 60 * 60 * 1000;

/** The program's name, which every message begins with and every folder it makes is named by. */
export const NAME = 'bfloo-dev';

/**
 * Its own words, the first argument of a call. bfloo has no command named `use`, `which` or `clean`;
 * if it ever gains one, bfloo-dev's word is renamed here, and nowhere else.
 */
export const WORDS = {
  use: 'use',
  which: 'which',
  clean: 'clean',
  help: '--dev-help'
} as const;

/** The option that points one call at a target, only as the first argument. */
export const AT_OPTION = '--at';

/** The option of `install` and `uninstall` that names the folder the command is put in. */
export const DIR_OPTION = '--dir';

/** The words of the entry that only the script and the repository's own script use. */
export const ENTRY_WORDS = {
  install: 'install',
  uninstall: 'uninstall',
  resolve: 'resolve'
} as const;

/**
 * What a target starts with to be a folder: an absolute path, `./`, `../` or `~/`. A target that
 * is exactly {@link CURRENT_FOLDER} is one too. Anything else is a branch, a tag or a commit.
 */
export const FOLDER_PREFIXES: readonly string[] = ['/', './', '../', '~/'];

/** The target that is the folder the call runs in. */
export const CURRENT_FOLDER = '.';

/** The variable that holds the user's repository: the shell script passes it to the launcher. */
export const REPOSITORY_VARIABLE = 'BFLOO_DEV_REPOSITORY';

/** The variable that holds where the launcher came from: its branch and commit. */
export const ORIGIN_VARIABLE = 'BFLOO_DEV_ORIGIN';

/** The `name` of the workspace's root `package.json`: what makes a folder a checkout. */
export const WORKSPACE_NAME = 'bfloo-workspace';

/** The file, from a checkout's root, whose presence makes a folder a checkout. */
export const BUILD_SCRIPT = 'packages/cli/scripts/build.ts';

/** Where the repository's build leaves the binary, from a checkout's root. */
export const BUILT_BINARY: readonly string[] = ['packages', 'cli', 'dist', 'bfloo'];

/** The name a binary has in the cache, and the program the shell script runs. */
export const BINARY_NAME = 'bfloo';

/** How many characters of a build's key name its folder. */
export const KEY_LENGTH = 16;

/** How many characters of a build's key `which` shows. */
export const SHOWN_KEY_LENGTH = 8;

/** How many characters of a commit are shown. */
export const SHOWN_COMMIT_LENGTH = 7;

/** How many of the last lines of an install's or a build's output a failure shows. */
export const OUTPUT_LINES = 10;

/** The folder in the cache that holds the finished builds, one folder for each key. */
export const BUILDS_FOLDER = 'builds';

/** The folder in the cache where a build is made, one tree for each run. */
export const TREES_FOLDER = 'trees';

/** The file in the configuration folder that holds the target `use` kept. */
export const TARGET_FILE = 'target';

/** The launcher's file in the data folder: the bundled copy of this program. */
export const LAUNCHER_FILE = 'launcher.js';

/** The file in the data folder that keeps the project's own settings out of the launcher. */
export const BUNFIG_FILE = 'bunfig.toml';

/** The shell script's file name in the folder it is installed in. */
export const SHIM_FILE = 'bfloo-dev';

/** Where the shell script goes when `--dir` does not say, from the home folder. */
export const DEFAULT_BIN_FOLDER: readonly string[] = ['.local', 'bin'];

/**
 * The words a file written by `install` carries, on a comment line of its own, so `uninstall` and a
 * second `install` replace only what they wrote.
 */
export const MADE_BY =
  "Made by `bun run dev-cli install` in bfloo's repository: `bun run dev-cli uninstall` removes it.";

/** How many lines from the top of a file the {@link MADE_BY} words are looked for in. */
export const MADE_BY_LINES = 3;

/** The program macOS ships to move a file to the Trash. */
export const TRASH_PROGRAM = '/usr/bin/trash';

/** What `bun install` says when the lockfile asks for a change, which a frozen install refuses. */
export const FROZEN_LOCKFILE_SAYING = 'lockfile had changes';
