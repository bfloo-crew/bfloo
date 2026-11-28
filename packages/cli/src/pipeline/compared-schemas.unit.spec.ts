// `commaWords` and `noneListedProblem`: a list of names said whole with commas, and the refusal of
// a run in which none of the schemas the config lists was found, its names quoted as typed

import { describe, expect, test } from 'bun:test';

import { asName, plain } from '@bfloo/words';

import { CONFIG_PROBLEM_DOCS } from '../config/constants.ts';
import { commaWords, noneListedProblem } from './compared-schemas.ts';

describe('commaWords', () => {
  test('lists the items with commas, never "and", and keeps each mark', () => {
    const words = commaWords([asName('a'), asName('b'), asName('c')]);

    expect(plain(words)).toBe('a, b, c');
    expect(words).toContainEqual({ text: 'b', style: 'name' });
  });

  test('says one item alone, and none as nothing', () => {
    expect(plain(commaWords(['a']))).toBe('a');
    expect(commaWords([])).toEqual([]);
  });
});

describe('noneListedProblem', () => {
  test('says none of the listed schemas is in the databases, each name quoted as typed', () => {
    const problem = noneListedProblem(['pubic', 'ap']);

    expect(plain(problem.summary)).toBe(
      "none of the schemas bfloo/config.yaml lists is in the databases: 'pubic', 'ap'"
    );
    expect(problem.summary).toContainEqual({ text: 'pubic', style: 'name' });
  });

  test('says the migrations ran, and to check the names, with the page of the config', () => {
    const problem = noneListedProblem(['pubic']);

    expect(problem.fields.map(({ label, value }) => [label, plain(value)])).toEqual([
      ['migrations', 'ran at both commits']
    ]);
    expect(plain(problem.next)).toBe(
      'check the names of the schemas in bfloo/config.yaml, then run it again.'
    );
    expect(problem.see).toEqual(CONFIG_PROBLEM_DOCS);
    expect(problem.message).toBe(
      "none of the schemas bfloo/config.yaml lists is in the databases: 'pubic'. migrations: ran at both commits. Next: check the names of the schemas in bfloo/config.yaml, then run it again."
    );
  });
});
