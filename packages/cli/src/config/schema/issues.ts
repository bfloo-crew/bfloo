// A schema's issues as problems, for every file read with a zod schema in our words (the config,
// the accepted dangers): each placed where a person will look for it, with the words and the fix its
// message has

import type { z } from 'zod';

import { keyPath, type Problem } from '../../lib/problems.ts';
import { nearest } from '../../lib/utils/nearest.ts';
import type { YamlFile } from '../../lib/yaml/read.ts';
import { issueOf } from './connection.ts';
import { fixFor, wordsFor } from './said.ts';

// The issues that are about a key: the problem points at the key, not at its value
const ABOUT_THE_KEY = new Set(['unrecognized_keys', 'invalid_key', 'custom']);

/**
 * Turns a schema's issues into problems, in the order the schema gave them, less each missing key
 * that an unknown one beside it was most likely meant as: `conections` written for `connections`
 * is one problem, the unknown key's "did you mean", not two.
 *
 * @param issues - The issues of a parse made with `reportInput`, so each holds the value it is
 * about.
 * @param file - The file read as YAML, which says where each key and value is written.
 * @returns A problem for each issue that remains.
 */
export function problemsOfIssues(issues: readonly z.core.$ZodIssue[], file: YamlFile): Problem[] {
  return issues.filter((issue) => !mistyped(issue, issues)).map((issue) => fromIssue(issue, file));
}

/**
 * Orders problems as the file is read: by line, then column, and at one place by their paths, so
 * a problem about a block comes before those about what it holds (a connection to a database not
 * listed, then the parts it lacks).
 *
 * @param a - One problem.
 * @param b - Another.
 * @returns Negative when `a` comes first, positive when `b` does, as `Array.sort` wants.
 */
export function inFileOrder(a: Problem, b: Problem): number {
  const [first, second] = [a.path ?? '', b.path ?? ''];
  return a.line - b.line || a.column - b.column || (first < second ? -1 : first > second ? 1 : 0);
}

// Whether a missing key is one an unknown key beside it was most likely meant as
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
