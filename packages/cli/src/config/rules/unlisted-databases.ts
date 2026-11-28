// The rule that a connection names a database the config lists: found by reading the file's value
// as YAML gave it, so it reports even where the schema found other problems

import { asKey, asTyped, listedKeys, say } from '@bfloo/words';

import { keyPath, type Problem } from '../../lib/problems.ts';
import { isMapping } from '../../lib/utils/mapping.ts';
import { nearest } from '../../lib/utils/nearest.ts';
import type { YamlFile } from '../../lib/yaml/read.ts';

/**
 * Finds each connection that names a database the config doesn't list under `databases`, with
 * the listed one it most likely meant. Each points at the connection's name.
 *
 * Says nothing where `databases` or a `connections` isn't a mapping, or lists no database: the
 * schema reports those.
 *
 * @param file - The config, read as YAML.
 * @returns A problem for each connection to a database not listed, in the order of the file.
 */
export function unlistedDatabases({ value, at }: YamlFile): Problem[] {
  // 1. The databases listed; nothing to check against when the blocks aren't mappings or none is
  // listed
  if (!isMapping(value) || !isMapping(value.databases) || !isMapping(value.environments)) {
    return [];
  }
  const databases = Object.keys(value.databases);
  if (databases.length === 0) {
    return [];
  }

  // 2. Every environment's connections, each name checked against them
  return Object.entries(value.environments).flatMap(([environment, settings]) => {
    if (!isMapping(settings) || !isMapping(settings.connections)) {
      return [];
    }
    return Object.keys(settings.connections)
      .filter((name) => !databases.includes(name))
      .map((name) => {
        // 3. The connection's name, with the listed database it most likely meant
        const path = ['environments', environment, 'connections', name];
        const meant = nearest(name, databases);
        return {
          ...at(path).key,
          path: keyPath(path),
          message:
            meant === undefined
              ? say`${asTyped(asKey(name))} isn't one of the databases, which are ${listedKeys(databases)}.`
              : say`${asTyped(asKey(name))} isn't one of the databases: did you mean ${asKey(meant)}?`
        };
      });
  });
}
