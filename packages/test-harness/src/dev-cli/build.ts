// Development only: the build of one target's binary (src/dev-cli.ts): a tree of its own made in
// the cache, from a commit by `git archive` or from a folder by copying exactly its files, its
// dependencies installed from the lockfile as it is, the repository's own build run in it, the
// binary published by renaming its folder into place, and the tree removed whatever happens.
// Nothing is ever written in the folder or the repository the content comes from

import { copyFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { buildPaths, publish, removeInside, treeFolder } from './cache.ts';
import { BINARY_NAME, BUILT_BINARY, FROZEN_LOCKFILE_SAYING } from './constants.ts';
import { withoutRepositoryVariables } from './fingerprint.ts';
import type { Keyed, Outcome, Problem, Runner, Source } from './types.ts';

/** What one build is asked for. */
export interface BuildRequest {
  /** The key and what to build from. */
  keyed: Keyed;
  /** What is being built, in the words a failure names it by: `feat/x 1a2b3c4`, or a folder. */
  label: string;
  /** The cache folder, where the tree is made and the build published. */
  cache: string;
  /** The Bun that installs and builds: the one that runs bfloo-dev. */
  bun: string;
}

/**
 * Runs a program to its end, with the caller's environment and nothing on its input, reading both
 * its output streams as it runs so neither can fill and stall it.
 *
 * @param command - The program and its arguments.
 * @param cwd - The folder it runs in.
 * @returns How it ended and what it printed, standard output then standard error.
 */
export const spawnRunner: Runner = async (command, cwd) => {
  const child = Bun.spawn([...command], {
    cwd,
    env: withoutRepositoryVariables(process.env),
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe'
  });
  const [out, err, code] = await Promise.all([
    child.stdout.text(),
    child.stderr.text(),
    child.exited
  ]);
  return { code: child.signalCode === null ? code : null, output: `${out}${err}` };
};

// What a program printed as lines, without the carriage returns of a terminal's progress and the
// blank lines at the end
function linesOf({ output }: Outcome): string[] {
  const lines = output.replaceAll('\r', '').split('\n');
  while (lines.at(-1)?.trim() === '') {
    lines.pop();
  }
  return lines;
}

// Puts a source's content in a tree: a commit unpacked from `git archive`, a folder's files copied
async function fill(
  source: Source,
  tree: string,
  archive: string,
  run: Runner
): Promise<{ problem: Problem } | undefined> {
  // 1. A folder: exactly the files in its list, each in the same place in the tree
  if (source.kind === 'folder') {
    for (const path of source.files) {
      const to = join(tree, path);
      mkdirSync(dirname(to), { recursive: true });
      copyFileSync(join(source.folder, path), to);
    }
    return undefined;
  }

  // 2. A commit: its archive made beside the tree, then unpacked into it
  const archived = await run(
    ['git', 'archive', '--format=tar', '-o', archive, source.commit],
    source.repository
  );
  const unpacked =
    archived.code === 0 ? await run(['tar', '-xf', archive, '-C', tree], tree) : archived;
  return unpacked.code === 0
    ? undefined
    : { problem: { kind: 'git', where: source.repository, output: linesOf(unpacked) } };
}

/**
 * Builds a target's binary into the cache: its content put in a tree of its own, `bun install
 * --frozen-lockfile --ignore-scripts` run there, then the repository's `bun run build`, which
 * turns off the binary's reading of `.env` and `bunfig.toml`, and the binary's folder renamed
 * into the cache. The tree is removed when it ends, failed or not, so a failure caches nothing
 * and leaves nothing behind.
 *
 * @param request - What to build, and where.
 * @param run - How programs are run; the specs pass a fake.
 * @returns The binary's path in the cache; or `{ problem }` for a tree that could not be made,
 * a lockfile out of date, an install that failed, or a build that failed, with the program's
 * output.
 */
export async function buildTarget(
  request: BuildRequest,
  run: Runner
): Promise<{ binary: string } | { problem: Problem }> {
  // 1. A tree and an output folder of this run's own, named by no other run
  const { keyed, label, cache, bun } = request;
  const id = `${process.pid}-${crypto.randomUUID().slice(0, 8)}`;
  const tree = treeFolder(cache, id);
  const staged = treeFolder(cache, `${id}-out`);
  const archive = `${tree}.tar`;

  try {
    // 2. The content
    mkdirSync(tree, { recursive: true });
    const filled = await fill(keyed.source, tree, archive, run);
    if (filled !== undefined) {
      return filled;
    }

    // 3. The dependencies, exactly as the lockfile says: a lockfile out of date is said so, and
    // never installed loosely
    const installed = await run([bun, 'install', '--frozen-lockfile', '--ignore-scripts'], tree);
    if (installed.code !== 0) {
      const kind = installed.output.includes(FROZEN_LOCKFILE_SAYING) ? 'lockfile' : 'install';
      return { problem: { kind, label, output: linesOf(installed) } };
    }

    // 4. The repository's own build, which leaves the binary in the tree
    const built = await run([bun, 'run', 'build'], tree);
    const made = join(tree, ...BUILT_BINARY);
    if (built.code !== 0 || !existsSync(made)) {
      const output =
        built.code === 0 ? [`The build wrote no ${BUILT_BINARY.join('/')}.`] : linesOf(built);
      return { problem: { kind: 'build', label, output } };
    }

    // 5. The binary alone in a folder of its own, which is renamed into the cache: whole or not
    // there, and a second run to finish the same key leaves the first's
    mkdirSync(staged);
    renameSync(made, join(staged, BINARY_NAME));
    publish(cache, keyed.key, staged);
    return { binary: buildPaths(cache, keyed.key).binary };
  } finally {
    // 6. The tree, its archive and what was left unpublished, gone
    for (const path of [tree, archive, staged]) {
      removeInside(cache, path);
    }
  }
}
