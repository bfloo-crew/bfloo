// Development only: the key of a build (src/dev-cli.ts): a hash of Bun's version, the platform and
// every file git does not ignore with its content's hash, for a commit and for a folder, read with
// git's read-only plumbing. Same content, same key, whatever the branch it is on or the date its
// files carry

import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { join } from 'node:path';

import { KEPT_GIT_VARIABLES, KEY_LENGTH } from './constants.ts';
import type { Env, Keyed, KeyFacts } from './types.ts';

// How many paths one `git hash-object` is given, so the command line stays far below any limit
const HASH_CHUNK = 200;

// One file of a build's content: where it is in the tree, and git's hash of its content
interface Entry {
  path: string;
  blob: string;
}

// One record of `git ls-tree -r -z`: `<mode> <type> <hash>`, a tab, the path
const TREE_RECORD = /^\d+ (\w+) ([0-9a-f]+)\t(.*)$/s;

/**
 * Takes out of an environment the `GIT_` variables that say which repository git reads (such as
 * `GIT_DIR` and `GIT_INDEX_FILE`, which a git hook of another project exports), so git reads the
 * folder it runs in; git's configuration variables stay.
 *
 * @param env - The environment.
 * @returns A copy without those variables.
 */
export function withoutRepositoryVariables(env: Env): Env {
  return Object.fromEntries(
    Object.entries(env).filter(
      ([name]) => !name.startsWith('GIT_') || KEPT_GIT_VARIABLES.includes(name)
    )
  );
}

/**
 * Runs git in a folder, only to read: it never takes the optional locks `git status` and others
 * take to refresh the index (`GIT_OPTIONAL_LOCKS=0`), so nothing in the folder's `.git` is written.
 *
 * @param folder - Where git runs.
 * @param args - git's arguments.
 * @param env - The environment git gets: the caller's, but for the GIT_ variables that choose a
 * repository.
 * @returns What git printed on standard output; or `{ problem }` with what it said on standard
 * error, or that it is not installed.
 */
export function readGit(
  folder: string,
  args: readonly string[],
  env: Env
): { output: string } | { problem: string } {
  // 1. git run to its end, a missing git said
  let done: Bun.SyncSubprocess<'pipe', 'pipe'>;
  try {
    done = Bun.spawnSync(['git', ...args], {
      cwd: folder,
      env: { ...withoutRepositoryVariables(env), GIT_OPTIONAL_LOCKS: '0' },
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe'
    });
  } catch (error) {
    return { problem: `git could not be run: ${error instanceof Error ? error.message : error}` };
  }

  // 2. What it printed, or what it said when it failed
  return done.success
    ? { output: done.stdout.toString() }
    : { problem: done.stderr.toString().trim() || `git ${args.join(' ')} failed` };
}

// Orders two paths by their characters, the same on every machine: never by a locale's rules
function byPath(a: Entry, b: Entry): number {
  if (a.path === b.path) {
    return 0;
  }
  return a.path < b.path ? -1 : 1;
}

// The key of a build: Bun's version, the platform and each file's path and hash, in path order
function keyOf(entries: readonly Entry[], facts: KeyFacts): string {
  // 1. What is not a file: the Bun and the platform that built it
  const hash = createHash('sha256');
  hash.update(`bun ${facts.bunVersion}\nplatform ${facts.platform}\n`);

  // 2. Each file, in an order that does not depend on how git listed them
  for (const { path, blob } of [...entries].sort(byPath)) {
    hash.update(`${path}\0${blob}\n`);
  }
  return hash.digest('hex').slice(0, KEY_LENGTH);
}

/**
 * Makes the key of a commit's content, from the commit itself: its files and their hashes, as
 * `git ls-tree` lists them. Nothing is written, in the repository or anywhere.
 *
 * @param repository - The repository's folder.
 * @param commit - The commit, in full.
 * @param facts - Bun's version and the platform.
 * @param env - The environment git gets.
 * @returns The key and what to build from; or `{ problem }` with what git said.
 */
export function fingerprintRef(
  repository: string,
  commit: string,
  facts: KeyFacts,
  env: Env
): Keyed | { problem: string } {
  // 1. The commit's whole tree, each file once
  const listed = readGit(repository, ['ls-tree', '-r', '-z', '--full-tree', commit], env);
  if ('problem' in listed) {
    return listed;
  }

  // 2. Its files: a blob each; a submodule, the only other thing a tree lists, is no file
  const entries: Entry[] = [];
  for (const record of listed.output.split('\0')) {
    const [, type, blob, path] = TREE_RECORD.exec(record) ?? [];
    if (type === 'blob' && blob !== undefined && path !== undefined) {
      entries.push({ path, blob });
    }
  }
  return { key: keyOf(entries, facts), source: { kind: 'ref', repository, commit } };
}

// Whether a path in a folder is a file now: git still lists a tracked file that was deleted
function isFile(folder: string, path: string): boolean {
  try {
    return statSync(join(folder, path)).isFile();
  } catch {
    return false;
  }
}

/**
 * Makes the key of a folder's content, as it is now: the files git tracks and the new ones it
 * does not ignore, uncommitted edits included, a deleted file gone, each hashed as git would hash
 * it if committed (`git hash-object`, which writes nothing), so a folder's key equals the key of
 * the commit that holds the same content.
 *
 * @param folder - The folder: the root of a checkout.
 * @param facts - Bun's version and the platform.
 * @param env - The environment git gets.
 * @returns The key and the files to build from; or `{ problem }` with what git said.
 */
export function fingerprintFolder(
  folder: string,
  facts: KeyFacts,
  env: Env
): Keyed | { problem: string } {
  // 1. The tracked files and the new ones, those that still exist, each once
  const listed = readGit(
    folder,
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    env
  );
  if ('problem' in listed) {
    return listed;
  }
  const files = [...new Set(listed.output.split('\0'))]
    .filter((path) => path !== '' && isFile(folder, path))
    .sort();

  // 2. Each file's hash, a few paths to a command, answered in the order they were given
  const entries: Entry[] = [];
  for (let start = 0; start < files.length; start += HASH_CHUNK) {
    const chunk = files.slice(start, start + HASH_CHUNK);
    const hashed = readGit(folder, ['hash-object', '--', ...chunk], env);
    if ('problem' in hashed) {
      return hashed;
    }
    const blobs = hashed.output.split('\n').filter((line) => line !== '');
    chunk.forEach((path, index) => entries.push({ path, blob: blobs[index] ?? '' }));
  }
  return { key: keyOf(entries, facts), source: { kind: 'folder', folder, files } };
}
