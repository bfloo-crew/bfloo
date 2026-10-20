// The rules of `bfloo/config.yaml` a schema can't hold: one part of the file checked against
// another, and every value looked into. They read the file's value as YAML gave it, so they
// report even where the schema found other problems, and every problem shows at once

import { keyPath, type Problem } from '../lib/problems.ts';
import { nearest } from '../lib/utils/nearest.ts';
import { asKey, listedKeys, say } from '../lib/utils/words.ts';
import type { YamlFile } from '../lib/yaml/read.ts';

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
              ? say`'${asKey(name)}' isn't one of the databases, which are ${listedKeys(databases)}.`
              : say`'${asKey(name)}' isn't one of the databases: did you mean '${asKey(meant)}'?`
        };
      });
  });
}

/**
 * Finds every value that holds an address with a password in it, wherever it is written: a
 * `postgres://user:password@host` URL, the same without its scheme (`user:password@host`), or a
 * password setting (`password=<value>`, `DB_PASSWORD=<value>`), pasted into `host`, a file's name
 * or anywhere else. The file is committed, so the password would be too. Each points at the value.
 *
 * @param file - The config, read as YAML.
 * @returns A problem for each such value, in the order of the file.
 */
export function addressesWithPasswords({ value, at }: YamlFile): Problem[] {
  return nodes(value)
    .filter(({ node }) => typeof node === 'string' && holdsPassword(node))
    .map(({ path }) => ({
      ...at(path).value,
      path: keyPath(path),
      message: [
        "An address with a password in it can't be written in this file: read it from a " +
          'variable, { env: NAME }.'
      ]
    }));
}

/**
 * Finds every key named `__proto__`, which JavaScript keeps for an object's prototype: zod passes
 * over it without a word, so a database by that name would be checked by nothing. Each points at
 * the key.
 *
 * @param file - The config, read as YAML.
 * @returns A problem for each such key, in the order of the file.
 */
export function reservedKeys({ value, at }: YamlFile): Problem[] {
  return nodes(value)
    .filter(({ path }) => path.at(-1) === '__proto__')
    .map(({ path }) => ({
      ...at(path).key,
      path: keyPath(path),
      message: say`'${asKey('__proto__')}' can't be a key in this file: rename it.`
    }));
}

// Whether a text carries a password: as a setting, in an address without a scheme, or in a URL
function holdsPassword(text: string): boolean {
  // 1. A setting, in libpq's keyword form or a variable's, and an address with no scheme
  if (/password\s*=\s*\S/i.test(text) || /^[^\s:/@]+:[^\s/@]+@\S/.test(text)) {
    return true;
  }

  // 2. A URL with a password in it
  try {
    return new URL(text).password !== '';
  } catch {
    // 3. Not an address at all
    return false;
  }
}

// Every value in a value, itself included, with its path, in the order it is written. The YAML
// reader refuses a file nested deeply enough to strain the recursion (`readYaml`)
function nodes(
  value: unknown,
  path: (string | number)[] = []
): { path: (string | number)[]; node: unknown }[] {
  // The value itself first, then each item of a list or entry of a mapping, all the way down
  const found = [{ path, node: value }];
  if (Array.isArray(value)) {
    value.forEach((item, index) => found.push(...nodes(item, [...path, index])));
  } else if (isMapping(value)) {
    for (const [key, item] of Object.entries(value)) {
      found.push(...nodes(item, [...path, key]));
    }
  }
  return found;
}

// Whether a value read from YAML is a mapping: an object, neither a list nor `null`
function isMapping(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
