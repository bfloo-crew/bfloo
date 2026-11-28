// The rule that no value of the config holds an address with a password in it: found by reading
// the file's value as YAML gave it, so it reports even where the schema found other problems

import { keyPath, type Problem } from '../../lib/problems.ts';
import { nodes } from '../../lib/utils/nodes.ts';
import type { YamlFile } from '../../lib/yaml/read.ts';

// What a value holding a password is told, by how it holds it (`passwordIn`): an address or a
// setting; or the shape of one, `user:password@host`, which a name may only look like
const PASSWORD_MESSAGES = {
  address:
    "An address with a password in it can't be written in this file: read it from a variable, " +
    '{ env: NAME }.',
  bare:
    "This reads as an address with a password (user:password@host), which can't be written in " +
    'this file: read it from a variable, { env: NAME }, as a name that only looks like one is too.'
} as const;

/**
 * Finds every value that holds an address with a password in it, wherever it is written: a
 * `postgres://user:password@host` URL, the same without its scheme (`user:password@host`), or a
 * password setting (`password=<value>`, `DB_PASSWORD=<value>`), pasted into `host`, a file's name
 * or anywhere else. The file is committed, so the password would be too. Each points at the value.
 *
 * A value shaped `user:password@host` is refused even where it may be a name, such as a role
 * `ops:team@corp`: the two can't be told apart, so its message says a name that only looks like
 * one is read from a variable too.
 *
 * @param file - The config, read as YAML.
 * @returns A problem for each such value, in the order of the file.
 */
export function addressesWithPasswords({ value, at }: YamlFile): Problem[] {
  return nodes(value).flatMap(({ path, node }) => {
    // A text holding a password, said by how it holds it
    const found = typeof node === 'string' ? passwordIn(node) : undefined;
    return found === undefined
      ? []
      : [{ ...at(path).value, path: keyPath(path), message: [PASSWORD_MESSAGES[found]] }];
  });
}

// How a text carries a password: `address`, as a setting or in a URL; `bare`, in an address
// without a scheme, which a name may only look like; none
function passwordIn(text: string): keyof typeof PASSWORD_MESSAGES | undefined {
  // 1. A setting, in libpq's keyword form or a variable's
  if (/password\s*=\s*\S/i.test(text)) {
    return 'address';
  }

  // 2. An address with no scheme
  if (/^[^\s:/@]+:[^\s/@]+@\S/.test(text)) {
    return 'bare';
  }

  // 3. A URL with a password in it, or not an address at all
  try {
    return new URL(text).password === '' ? undefined : 'address';
  } catch {
    return undefined;
  }
}
