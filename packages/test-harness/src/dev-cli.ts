#!/usr/bin/env -S bun --no-env-file
// Development only: `bfloo-dev`, one command that runs the Bfloo CLI of any branch or folder of
// this repository, as `bfloo`. It is never part of the binary. This is its launcher: the program
// the installed shell script (shim.ts) asks which binary to run. Its words:
// - `install` and `uninstall`, from the repository (`bun run dev-cli install`): put the shell
//   script in ~/.local/bin and a bundled copy of this file in ~/.local/share/bfloo-dev, or remove
//   them to the Trash; only files they wrote are ever replaced or removed;
// - `resolve <bfloo's arguments>`, for the shell script: finds the target (`--at`, else the one
//   `use` kept, else the repository's own checkout), keys its content, builds it into the cache
//   when no build has that key, and prints the binary's path, the only thing it prints on stdout;
// - `use`, `which`, `clean` and `--dev-help`: point it at a target, say what it runs, empty the
//   cache, and its help. They print on stdout; why one failed is on stderr.
// Nothing here ever fetches, and git in a folder or a repository is only read. It never writes in
// a target's folder: builds are made in a tree of the cache (`build.ts`).
// Exit codes: 0 done; 125 a call it could not carry out, git bisect's code for "cannot test",
// never one of bfloo's 0 to 4. The first line, and the root package.json's script, turn off Bun's
// own `.env` loading, as the playground's do

import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

import type { LookLine } from '@bfloo/terminal';

import { parseCall, parseFolderOption } from './dev-cli/args.ts';
import { buildTarget, spawnRunner } from './dev-cli/build.ts';
import {
  buildPaths,
  cacheFolder,
  emptyCache,
  findBuild,
  pruneBuilds,
  sweepTrees,
  useBuild
} from './dev-cli/cache.ts';
import {
  CANNOT_RUN,
  ENTRY_WORDS,
  KEPT_BUILDS,
  ORIGIN_VARIABLE,
  REPOSITORY_VARIABLE,
  SHOWN_COMMIT_LENGTH,
  STALE_TREE_MS,
  WORDS
} from './dev-cli/constants.ts';
import { fingerprintFolder, fingerprintRef, readGit } from './dev-cli/fingerprint.ts';
import {
  dataFolderOf,
  defaultBinFolder,
  install,
  isOnPath,
  moveToTrash,
  uninstall
} from './dev-cli/shim.ts';
import {
  checkTarget,
  configFolder,
  forgetTarget,
  keepTarget,
  locate,
  readKept
} from './dev-cli/target.ts';
import type { Checked, Keyed, Problem, Target } from './dev-cli/types.ts';
import {
  buildDoneLine,
  buildingLine,
  cleanedLines,
  helpLines,
  installedLines,
  pathWarningLines,
  problemLines,
  renderOn,
  tilded,
  uninstalledLines,
  usedLines,
  whichLines
} from './dev-cli/words.ts';

// The environment this call runs in
const env = process.env;

// The home folder, which `~` and the default folders are under
const home = homedir();

// The repository bfloo-dev looks refs up in and builds from by default: the one the shell script
// holds, or, run from the repository itself, the one this file is in
const repository = env[REPOSITORY_VARIABLE] ?? resolve(join(import.meta.dirname, '..', '..', '..'));

// Where its builds are kept
const cache = cacheFolder(env, home);

// Where the target `use` kept is
const config = configFolder(env, home);

// What besides a build's files its key holds: this Bun, and this platform
const keyFacts = { bunVersion: Bun.version, platform: `${process.platform}-${process.arch}` };

// Writes lines on a stream as the CLI would: in colour on a terminal, plain in a pipe
function say(lines: readonly LookLine[], stream: 'stdout' | 'stderr'): void {
  process[stream].write(renderOn(lines, process[stream], env));
}

// Says why a call could not be carried out, on stderr, and gives the exit code it ends with
function fail(problem: Problem): number {
  say(problemLines(problem, home), 'stderr');
  return CANNOT_RUN;
}

// Where the launcher came from, as the shell script tells it, or as git says of the repository
function originOf(): string {
  // 1. What the shell script holds
  const given = env[ORIGIN_VARIABLE];
  if (given !== undefined) {
    return given;
  }

  // 2. Otherwise the repository's own branch and commit
  const branch = readGit(repository, ['rev-parse', '--abbrev-ref', 'HEAD'], env);
  const commit = readGit(repository, ['rev-parse', '--short', 'HEAD'], env);
  return 'output' in branch && 'output' in commit
    ? `${branch.output.trim()} ${commit.output.trim()}`
    : 'an unknown commit';
}

// The repository's own checkout, as it is: where a call goes when nothing says otherwise
function defaultTarget(): Target {
  return { kind: 'folder', folder: repository, typed: repository };
}

// The target a call is about: the one it names, else the one `use` kept, else the default
function chosenTarget(at: string | undefined): { target: Target; kept: boolean } {
  if (at !== undefined) {
    return { target: locate(at, process.cwd(), home), kept: false };
  }
  const kept = readKept(config);
  return kept === undefined
    ? { target: defaultTarget(), kept: false }
    : { target: kept, kept: true };
}

// The key of a checked target's content, and what to build it from
function keyOf(checked: Checked): Keyed | { problem: Problem } {
  const keyed =
    checked.kind === 'folder'
      ? fingerprintFolder(checked.folder, keyFacts, env)
      : fingerprintRef(repository, checked.commit, keyFacts, env);
  const where = checked.kind === 'folder' ? checked.folder : repository;
  return 'problem' in keyed
    ? { problem: { kind: 'git', where, output: keyed.problem.split('\n') } }
    : keyed;
}

// What a build is called in a failure: a ref and its commit, or a folder
function labelOf(checked: Checked): string {
  if (checked.kind === 'folder') {
    return tilded(checked.folder, home);
  }
  const short = checked.commit.slice(0, SHOWN_COMMIT_LENGTH);
  return checked.what === 'commit' ? short : `${checked.ref} ${short}`;
}

// Builds a target that has no build yet, telling a terminal so, and prints nothing: the caller
// does. The notice goes on stderr, only where it is a terminal, and ends with the time it took
async function buildWithNotice(
  checked: Checked,
  keyed: Keyed
): Promise<{ binary: string } | { problem: Problem }> {
  // 1. The start of the notice, left open so the time can end the same line
  const noticed = process.stderr.isTTY === true;
  const started = performance.now();
  if (noticed) {
    process.stderr.write(
      renderOn([buildingLine(checked, home, SHOWN_COMMIT_LENGTH)], process.stderr, env).slice(0, -1)
    );
  }

  // 2. The build
  const built = await buildTarget(
    { keyed, label: labelOf(checked), cache, bun: process.execPath },
    spawnRunner
  );

  // 3. The notice ended: with the time, or, for a failure, a line break, so the error starts on a
  // line of its own
  if (noticed) {
    process.stderr.write(
      'problem' in built
        ? '\n'
        : renderOn([buildDoneLine(performance.now() - started)], process.stderr, env)
    );
  }
  return built;
}

// `resolve`: finds the binary for a call, building it when it must, and prints its path
async function runResolve(args: readonly string[]): Promise<number> {
  // 1. Only the shell script asks, with bfloo's arguments
  const call = parseCall(args);
  if ('problem' in call) {
    return fail({ kind: 'said', message: call.problem });
  }
  if (call.call !== 'run') {
    return fail({
      kind: 'said',
      message: `${call.call} is bfloo-dev's own word, not for resolve.`
    });
  }

  // 2. The target, checked, and the key of its content
  const { target, kept } = chosenTarget(call.at);
  const checked = checkTarget(target, { repository, kept }, env);
  if ('problem' in checked) {
    return fail(checked.problem);
  }
  const keyed = keyOf(checked.checked);
  if ('problem' in keyed) {
    return fail(keyed.problem);
  }

  // 3. A build with that key, marked used, or a new one; after a build, the cache tidied
  const have = useBuild(cache, keyed.key, new Date());
  if (have === undefined) {
    const built = await buildWithNotice(checked.checked, keyed);
    if ('problem' in built) {
      return fail(built.problem);
    }
    pruneBuilds(cache, KEPT_BUILDS, keyed.key);
    sweepTrees(cache, STALE_TREE_MS, new Date());
  }

  // 4. The binary's path: the only thing on stdout
  process.stdout.write(`${buildPaths(cache, keyed.key).binary}\n`);
  return 0;
}

// `use`: checks a target, keeps it, and says what bfloo-dev now runs
function runUse(typed: string | undefined): number {
  // 1. The target: the one typed, or the default when none is
  const target = typed === undefined ? defaultTarget() : locate(typed, process.cwd(), home);
  const checked = checkTarget(target, { repository, kept: false }, env);
  if ('problem' in checked) {
    return fail(checked.problem);
  }

  // 2. Kept, or, for the default, forgotten, so the default is whatever it is then
  if (typed === undefined) {
    forgetTarget(config);
  } else {
    keepTarget(config, target);
  }
  say(usedLines(checked.checked, typed === undefined, home, SHOWN_COMMIT_LENGTH), 'stdout');
  return 0;
}

// `which`: says what bfloo-dev runs and where its build is, building nothing
function runWhich(): number {
  // 1. The target, checked, and the key of its content
  const { target, kept } = chosenTarget(undefined);
  const checked = checkTarget(target, { repository, kept }, env);
  if ('problem' in checked) {
    return fail(checked.problem);
  }
  const keyed = keyOf(checked.checked);
  if ('problem' in keyed) {
    return fail(keyed.problem);
  }

  // 2. What it runs, and the build with that key, if there is one
  const found = findBuild(cache, keyed.key);
  say(
    whichLines(
      checked.checked,
      { key: keyed.key, ...found },
      { home, now: Date.now(), shortCommit: SHOWN_COMMIT_LENGTH }
    ),
    'stdout'
  );
  return 0;
}

// `clean`: empties the cache and says what it removed
function runClean(): number {
  say(cleanedLines(emptyCache(cache), cache, home), 'stdout');
  return 0;
}

// `install`: bundles the launcher and writes the shell script, from the repository
async function runInstall(args: readonly string[]): Promise<number> {
  // 1. Where: the folder `--dir` names, else ~/.local/bin
  const options = parseFolderOption(args);
  if ('problem' in options) {
    return fail({ kind: 'said', message: options.problem });
  }
  const binFolder = options.dir === undefined ? defaultBinFolder(home) : resolve(options.dir);

  // 2. Installed, or why not
  const origin = originOf();
  const done = await install({
    binFolder,
    dataFolder: dataFolderOf(env, home),
    bun: process.execPath,
    repository,
    origin,
    entry: import.meta.path
  });
  if ('problem' in done) {
    return fail(done.problem);
  }

  // 3. Said, and a warning when the shell would not find the command yet
  const [shim = ''] = done.written;
  say(installedLines({ shim, origin, repository }, home), 'stdout');
  if (!isOnPath(binFolder, env.PATH)) {
    say(pathWarningLines(binFolder, home), 'stdout');
  }
  return 0;
}

// `uninstall`: removes what `install` wrote, to the Trash, and refuses any file it did not write
function runUninstall(args: readonly string[]): number {
  // 1. Where: the folder `--dir` names, else ~/.local/bin
  const options = parseFolderOption(args);
  if ('problem' in options) {
    return fail({ kind: 'said', message: options.problem });
  }
  const binFolder = options.dir === undefined ? defaultBinFolder(home) : resolve(options.dir);

  // 2. What was removed and what was left; a file left is a failure
  const done = uninstall({ binFolder, dataFolder: dataFolderOf(env, home) }, moveToTrash);
  const refused = done.refused.length > 0;
  say(uninstalledLines(done, binFolder, home), refused ? 'stderr' : 'stdout');
  return refused ? CANNOT_RUN : 0;
}

// The call: its own words, from the shell script or from the repository's script
async function main(args: readonly string[]): Promise<number> {
  // 1. The words only the script and the repository use
  const [word, ...rest] = args;
  if (word === ENTRY_WORDS.install) {
    return runInstall(rest);
  }
  if (word === ENTRY_WORDS.uninstall) {
    return runUninstall(rest);
  }
  if (word === ENTRY_WORDS.resolve) {
    return runResolve(rest);
  }

  // 2. bfloo-dev's own words, as a person says them to `bfloo-dev`; bare, its help
  const call = args.length === 0 ? { call: 'help' as const } : parseCall(args);
  if ('problem' in call) {
    return fail({ kind: 'said', message: call.problem });
  }
  switch (call.call) {
    case 'use':
      return runUse(call.target);
    case 'which':
      return runWhich();
    case 'clean':
      return runClean();
    case 'help':
      say(helpLines(originOf()), 'stdout');
      return 0;
    case 'run':
      return fail({
        kind: 'said',
        message: `${call.args[0] ?? ''} is bfloo's: only the installed bfloo-dev runs bfloo`,
        note: `Install it with bun run dev-cli install; ${WORDS.help} lists what this takes.`
      });
  }
}

// The call, ended with the code it gives; anything thrown (a folder it can't write, a program it
// can't start) is a call it could not carry out, said in words, never a stack
try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  process.exitCode = fail({
    kind: 'said',
    message: error instanceof Error ? error.message : String(error)
  });
}
