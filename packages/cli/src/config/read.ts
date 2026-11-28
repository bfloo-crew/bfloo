// Reading `bfloo/config.yaml` from its text: YAML first (`readYaml`), then the schema
// (`Config_Schema`) and the rules across the file, every problem placed where a person will look
// for it

import type { z } from 'zod';

import type { Problem } from '../lib/problems.ts';
import { readYaml } from '../lib/yaml/read.ts';
import { CONFIG_RULES } from './rules/registry.ts';
import { Config_Schema } from './schema/file.ts';
import { inFileOrder, problemsOfIssues } from './schema/issues.ts';

/**
 * Reads a config from its text, and checks every rule of {@link Config_Schema} and those across
 * the file (`CONFIG_RULES`): `unlistedDatabases`, `listedSchemas`, `reservedKeys` and
 * `addressesWithPasswords`.
 *
 * Every problem comes at once, in the order of the text, each where a person looks for it:
 *
 * | Problem                                                          | Points at               |
 * | ---------------------------------------------------------------- | ----------------------- |
 * | An unknown key or name, a database not listed, a list left empty | The key                 |
 * | A key that must be written and isn't                             | The block it belongs in |
 * | A value of the wrong kind, an address with a password            | The value               |
 * | A schema name refused or listed twice                            | The item                |
 *
 * A key written with a typo is one problem, the unknown key with what it likely meant, never also
 * the key it was meant as reported missing; a value two rules refuse is one problem too. Never
 * throws, whatever the text: a YAML problem stops the reading there, since the schema has nothing
 * to check; otherwise the schema's and the rules' problems come together.
 *
 * @param text - The file's text.
 * @returns The config, or every problem in it.
 */
export function readConfig(
  text: string
): { config: z.infer<typeof Config_Schema> } | { problems: Problem[] } {
  // 1. The YAML; a problem there stops the reading, as the schema would have nothing to check
  const file = readYaml(text);
  if ('problems' in file) {
    return file;
  }

  // 2. The schema's issues as problems, less each missing key that an unknown one beside it was
  // meant as
  const parsed = Config_Schema.safeParse(file.value, { reportInput: true });
  const found = problemsOfIssues(parsed.success ? [] : parsed.error.issues, file);

  // 3. The rules across the file beside them, in the order of the text. A rule about a value says
  // nothing where the schema already spoke of that value: a URL written as `url` is one problem,
  // not two
  const spoken = new Set(found.map(({ path }) => path));
  const problems = [
    ...found,
    ...CONFIG_RULES.flatMap(({ check, yieldsToSchema }) =>
      yieldsToSchema ? check(file).filter(({ path }) => !spoken.has(path)) : check(file)
    )
  ].sort(inFileOrder);

  // 4. The config only when neither the schema nor a rule found a problem
  if (parsed.success && problems.length === 0) {
    return { config: parsed.data };
  }
  return { problems };
}
