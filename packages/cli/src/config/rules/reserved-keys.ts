// The rule that no key of the config is `__proto__`: found by reading the file's value as YAML
// gave it, so it reports even where the schema found other problems

import { asKey, say } from '@bfloo/words';

import { keyPath, type Problem } from '../../lib/problems.ts';
import { nodes } from '../../lib/utils/nodes.ts';
import type { YamlFile } from '../../lib/yaml/read.ts';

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
      message: say`${asKey('__proto__')} can't be a key in this file: rename it.`
    }));
}
