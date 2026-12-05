// Development only: bfloo-dev's cache (src/dev-cli.ts): where it is, the finished builds in it, a
// build published by renaming its folder into place, the five last used kept and the rest removed,
// the trees a killed run left behind swept, and the whole cache emptied. It removes only inside
// its own cache folder, whatever it is told

import {
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync
} from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';

import { errorCode } from '@bfloo/error-code';

import { BINARY_NAME, BUILDS_FOLDER, NAME, TREES_FOLDER } from './constants.ts';
import type { Env } from './types.ts';

/** A finished build, as the cache holds it. */
export interface CachedBuild {
  /** Its key, the name of its folder. */
  key: string;
  /** When it was last used, in milliseconds since the epoch: its folder's modification time. */
  used: number;
}

/**
 * Finds one of the folders of the XDG base directory specification: the variable's folder when it
 * is set to an absolute path (a relative one is to be ignored, as the specification says), else
 * the folder under the home folder.
 *
 * @param variable - The variable, such as `XDG_CACHE_HOME`.
 * @param fallback - The folder from the home folder when the variable gives none, as segments.
 * @param env - The environment.
 * @param home - The home folder.
 * @returns The folder, absolute.
 */
export function xdgFolder(
  variable: string,
  fallback: readonly string[],
  env: Env,
  home: string
): string {
  const given = env[variable];
  return given !== undefined && isAbsolute(given) ? given : join(home, ...fallback);
}

/**
 * Gives the cache folder: `bfloo-dev` in `$XDG_CACHE_HOME`, else in `~/.cache`, on every system.
 *
 * @param env - The environment.
 * @param home - The home folder.
 * @returns The folder, absolute; it may not exist yet.
 */
export function cacheFolder(env: Env, home: string): string {
  return join(xdgFolder('XDG_CACHE_HOME', ['.cache'], env, home), NAME);
}

/**
 * Gives where a build's folder is, and where its binary is, in the cache.
 *
 * @param cache - The cache folder.
 * @param key - The build's key.
 * @returns Its folder and the binary in it.
 */
export function buildPaths(cache: string, key: string): { folder: string; binary: string } {
  const folder = join(cache, BUILDS_FOLDER, key);
  return { folder, binary: join(folder, BINARY_NAME) };
}

/**
 * Gives where the tree of one run is made, in the cache: a folder of its own for each run.
 *
 * @param cache - The cache folder.
 * @param id - A name no other run has.
 * @returns The tree's folder.
 */
export function treeFolder(cache: string, id: string): string {
  return join(cache, TREES_FOLDER, id);
}

/**
 * Removes a file or a folder, and only if it is inside the cache folder: a path that is the cache
 * folder itself, or outside it, is a bug and throws before anything is removed.
 *
 * @param cache - The cache folder.
 * @param path - What to remove; one that is not there is no error.
 * @throws {Error} When the path is not inside the cache folder.
 */
export function removeInside(cache: string, path: string): void {
  // 1. Inside, strictly: the way from the cache to it goes down, never up and never nowhere
  const way = relative(cache, path);
  if (way === '' || way === '..' || way.startsWith(`..${sep}`) || isAbsolute(way)) {
    throw new Error(`bfloo-dev would remove ${path}, outside its cache ${cache}.`);
  }

  // 2. Gone, whatever it is
  rmSync(path, { recursive: true, force: true });
}

/**
 * Finds a finished build and marks it used now, so the five kept are the five last used.
 *
 * @param cache - The cache folder.
 * @param key - The build's key.
 * @param now - The moment of the use.
 * @returns The binary's path and when it was built; or `undefined` when the cache has no such
 * build.
 */
export function useBuild(
  cache: string,
  key: string,
  now: Date
): { binary: string; built: number } | undefined {
  // 1. Found, or not
  const found = findBuild(cache, key);
  if (found === undefined) {
    return undefined;
  }

  // 2. Its folder marked used; the binary keeps the date it was built
  utimesSync(buildPaths(cache, key).folder, now, now);
  return found;
}

/**
 * Finds a finished build without marking it used, as `which` does.
 *
 * @param cache - The cache folder.
 * @param key - The build's key.
 * @returns The binary's path and when it was built, in milliseconds since the epoch; or
 * `undefined` when the cache has no such build.
 */
export function findBuild(
  cache: string,
  key: string
): { binary: string; built: number } | undefined {
  const { binary } = buildPaths(cache, key);
  return existsSync(binary) ? { binary, built: statSync(binary).mtimeMs } : undefined;
}

// Whether a rename failed because the folder it was to become is already there, with things in it
function isTaken(error: unknown): boolean {
  const code = errorCode(error);
  return code === 'ENOTEMPTY' || code === 'EEXIST';
}

/**
 * Publishes a finished build by renaming its folder into place, so a build is whole or not there.
 * When another run published the same key first, that build stays and this run's folder is
 * removed: two terminals building the same content end with one build.
 *
 * @param cache - The cache folder.
 * @param key - The build's key.
 * @param staged - The folder that holds the binary, inside the cache, on the same disk.
 * @throws {Error} When the rename fails for any reason but the key being taken.
 */
export function publish(cache: string, key: string, staged: string): void {
  // 1. The folder builds go in
  const { folder } = buildPaths(cache, key);
  mkdirSync(join(cache, BUILDS_FOLDER), { recursive: true });

  // 2. The rename: the second run to finish finds the folder taken, and drops its own
  try {
    renameSync(staged, folder);
  } catch (error) {
    if (!isTaken(error)) {
      throw error;
    }
    removeInside(cache, staged);
  }
}

/**
 * Lists the finished builds.
 *
 * @param cache - The cache folder.
 * @returns Each build's key and last use; none when the cache has no builds yet.
 */
export function listBuilds(cache: string): CachedBuild[] {
  const builds = join(cache, BUILDS_FOLDER);
  if (!existsSync(builds)) {
    return [];
  }
  return readdirSync(builds, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({ key: entry.name, used: statSync(join(builds, entry.name)).mtimeMs }));
}

/**
 * Decides which builds to remove: all but the most recently used `keep`, and never `protect`, the
 * one just built, which stays whatever its date.
 *
 * @param builds - The builds in the cache.
 * @param keep - How many of the most recently used stay.
 * @param protect - The key of the build that stays whatever its date; left out: none.
 * @returns The keys to remove, the least recently used first.
 */
export function buildsToRemove(
  builds: readonly CachedBuild[],
  keep: number,
  protect?: string
): string[] {
  // 1. The most recently used first; two used at the same moment, in the order of their keys
  const ordered = [...builds].sort(
    (a, b) => b.used - a.used || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
  );

  // 2. Everything after the kept ones, but the one just built
  return ordered
    .slice(keep)
    .map(({ key }) => key)
    .filter((key) => key !== protect)
    .reverse();
}

/**
 * Removes the builds beyond the most recently used ones kept, the one just built among them.
 *
 * @param cache - The cache folder.
 * @param keep - How many of the most recently used stay.
 * @param protect - The key of the build just built, which stays.
 * @returns The keys it removed.
 */
export function pruneBuilds(cache: string, keep: number, protect: string): string[] {
  const removed = buildsToRemove(listBuilds(cache), keep, protect);
  for (const key of removed) {
    removeInside(cache, buildPaths(cache, key).folder);
  }
  return removed;
}

/**
 * Removes the trees a killed run left behind: those whose folder was not changed for `olderThan`
 * milliseconds, a run that is still building having changed it lately.
 *
 * @param cache - The cache folder.
 * @param olderThan - How old a tree must be to go, in milliseconds.
 * @param now - The moment it is judged at.
 * @returns How many it removed.
 */
export function sweepTrees(cache: string, olderThan: number, now: Date): number {
  // 1. Nothing to sweep without a folder of trees
  const trees = join(cache, TREES_FOLDER);
  if (!existsSync(trees)) {
    return 0;
  }

  // 2. Each entry untouched for longer than the limit, removed
  let removed = 0;
  for (const name of readdirSync(trees)) {
    const path = join(trees, name);
    if (now.getTime() - statSync(path).mtimeMs > olderThan) {
      removeInside(cache, path);
      removed += 1;
    }
  }
  return removed;
}

// The bytes of a folder's files, all the way down
function sizeOf(path: string): number {
  const stat = statSync(path);
  if (!stat.isDirectory()) {
    return stat.size;
  }
  return readdirSync(path).reduce((sum, name) => sum + sizeOf(join(path, name)), 0);
}

/**
 * Empties the cache: every finished build and every tree. The folder itself, and anything in it
 * that bfloo-dev did not put there, stays.
 *
 * @param cache - The cache folder.
 * @returns How many builds it removed and how many bytes they held.
 */
export function emptyCache(cache: string): { builds: number; bytes: number } {
  // 1. What the builds held, counted before they go
  const builds = listBuilds(cache);
  const bytes = builds.reduce((sum, { key }) => sum + sizeOf(buildPaths(cache, key).folder), 0);

  // 2. Both folders gone, with whatever a run in progress had made
  for (const name of [BUILDS_FOLDER, TREES_FOLDER]) {
    removeInside(cache, join(cache, name));
  }
  return { builds: builds.length, bytes };
}
