// Reading `bfloo/config.yaml` from its text: YAML first (`readYaml`), then the schema
// (`Config_Schema`) and the rules across the file, every problem placed where a person will look
// for it

import type { z } from 'zod';

import { keyPath, type Problem } from '../lib/problems.ts';
import { nearest } from '../lib/utils/nearest.ts';
import { readYaml, type YamlFile } from '../lib/yaml/read.ts';
import { addressesWithPasswords, reservedKeys, unlistedDatabases } from './rules.ts';
import { issueOf } from './schema/connection.ts';
import { Config_Schema } from './schema/file.ts';
import { fixFor, wordsFor } from './schema/said.ts';

// The issues that are about a key: the problem points at the key, not at its value
const ABOUT_THE_KEY = new Set(['unrecognized_keys', 'invalid_key', 'custom']);

/**
 * Reads a config from its text, and checks every rule of {@link Config_Schema} and those across
 * the file: {@link unlistedDatabases}, {@link reservedKeys} and {@link addressesWithPasswords}.
 *
 * Every problem comes at once, in the order of the text, each where a person looks for it:
 *
 * | Problem                                                          | Points at               |
 * | ---------------------------------------------------------------- | ----------------------- |
 * | An unknown key or name, a database not listed, a list left empty | The key                 |
 * | A key that must be written and isn't                             | The block it belongs in |
 * | A value of the wrong kind, an address with a password            | The value               |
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
  const issues = parsed.success ? [] : parsed.error.issues;
  const found = issues
    .filter((issue) => !mistyped(issue, issues))
    .map((issue) => fromIssue(issue, file));

  // 3. The rules across the file beside them, in the order of the text. A rule about a value says
  // nothing where the schema already spoke of that value: a URL written as `url` is one problem,
  // not two
  const spoken = new Set(found.map(({ path }) => path));
  const problems = [
    ...found,
    ...unlistedDatabases(file),
    ...[...reservedKeys(file), ...addressesWithPasswords(file)].filter(
      ({ path }) => !spoken.has(path)
    )
  ].sort((a, b) => a.line - b.line || a.column - b.column || byPath(a, b));

  // 4. The config only when neither the schema nor a rule found a problem
  if (parsed.success && problems.length === 0) {
    return { config: parsed.data };
  }
  return { problems };
}

// Problems at one place in the order of their paths, so one about a block comes before those about
// what it holds: a connection to a database not listed, then the parts it lacks
function byPath(a: Problem, b: Problem): number {
  const [first, second] = [a.path ?? '', b.path ?? ''];
  return first < second ? -1 : first > second ? 1 : 0;
}

// Whether a missing key is one an unknown key beside it was most likely meant as: `conections`
// written for `connections` is one problem, the unknown key's "did you mean", not two
function mistyped(issue: z.core.$ZodIssue, issues: readonly z.core.$ZodIssue[]): boolean {
  // Only a key not written at all can be one a typo was meant as
  const key = issue.path.at(-1);
  if (issue.input !== undefined || typeof key !== 'string') {
    return false;
  }

  // The typo: an unknown key in the same block close enough to this one to have been meant as it
  const block = keyPath(issue.path.slice(0, -1));
  return issues.some((other) => {
    const { code, keys } = issueOf(other);
    return (
      code === 'unrecognized_keys' &&
      keyPath(other.path) === block &&
      keys.some((written) => nearest(written, [key]) === key)
    );
  });
}

// One of the schema's issues as a problem: placed at its key or its value, with the words and the
// fix its message has
function fromIssue(issue: z.core.$ZodIssue, { at }: YamlFile): Problem {
  // 1. The path it is about; for unknown keys, the first of them, where it points
  const { code, keys } = issueOf(issue);
  const path = code === 'unrecognized_keys' ? [...issue.path, ...keys.slice(0, 1)] : issue.path;

  // 2. A value not written at all, whatever the rule it breaks: a missing choice comes as a wrong
  // choice, so the issue's code can't say
  const missing = issue.input === undefined;

  // 3. At the key for an issue about the key or a value not written, at the value otherwise
  const place = at(path);
  const fix = fixFor(issue.message, issue.input);
  return {
    ...(ABOUT_THE_KEY.has(code) || missing ? place.key : place.value),
    ...(path.length > 0 ? { path: keyPath(path) } : {}),
    message: wordsFor(issue.message),
    ...(fix === undefined ? {} : { fix })
  };
}
