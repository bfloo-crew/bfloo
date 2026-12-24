// The schemas a pull request took off the config's list: read from the config as the merge base
// holds it and set against the list the review runs on (as of 2026-12-24), so a review says that
// the list became shorter and never leaves it to the person to notice the edit

import { readConfig } from '../config/read.ts';
import { showFile } from '../lib/git.ts';
import { CONFIG_FILE } from '../project/constants.ts';
import { folderInRepository } from '../project/in-repository.ts';
import { databaseSchemasOf } from './review-schemas.ts';

/**
 * Finds the schemas the config at the merge base lists for the run's databases that the list the
 * review runs on does not: the ones this pull request took off. The merge base's config is read
 * as git holds it, never the working folder's, and only for its `schemas`: a merge base with no
 * config, one git can't show, a config with problems or a project outside the repository says
 * nothing, as nothing can be told from it.
 *
 * @param input - What to read.
 * @param input.root - The repository's root.
 * @param input.project - The project's folder: the one that holds the config the command read.
 * @param input.base - The merge base's full hash.
 * @param input.database - The one database `--db` names; left out for every database of the config.
 * @param input.schemas - The schemas the review compares: the list of the config it read.
 * @param input.shell - The process's environment, which git runs with.
 * @returns The schemas the merge base's config lists and this list does not, in the merge base's
 * order, each once.
 * @throws {unknown} What reading the paths or starting git throws that is no state of the disk: a
 * bug.
 */
export function removedSchemas(input: {
  root: string;
  project: string;
  base: string;
  database?: string;
  schemas: readonly string[];
  shell: Readonly<Record<string, string | undefined>>;
}): string[] {
  // 1. The config's path in the repository: a project outside it has none to read
  const folder = folderInRepository(input.root, input.project);
  if (folder === undefined) return [];
  const path = folder === '' ? CONFIG_FILE : `${folder}/${CONFIG_FILE}`;

  // 2. The config as the merge base holds it, when it holds a sound one
  const shown = showFile(input.root, input.base, path, input.shell);
  if (shown.found !== 'file') return [];
  const read = readConfig(shown.text);
  if ('problems' in read) return [];

  // 3. The schemas it lists for the databases the review runs, each once, that the list now lacks
  const before = databaseSchemasOf(read.config.databases, input.database).flatMap(
    ({ schemas }) => schemas
  );
  return [...new Set(before)].filter((name) => !input.schemas.includes(name));
}
