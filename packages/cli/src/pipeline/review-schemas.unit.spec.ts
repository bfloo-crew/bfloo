// `databaseSchemasOf`, `chooseReviewSchemas` and `needsConfig`: the schemas a review compares, the
// lists compared as sets, the wrong call naming each database and its list, and the wrong call of
// a review with no config

import { describe, expect, test } from 'bun:test';

import { plain } from '@bfloo/words';

import { CONFIG_PROBLEM_DOCS } from '../config/constants.ts';
import { render } from '../output/terminal.ts';
import { chooseReviewSchemas, databaseSchemasOf, needsConfig } from './review-schemas.ts';

// The databases a config lists, each with its schemas
const DATABASES = {
  main: { schemas: ['public', 'app'] },
  analytics: { schemas: ['app', 'public'] },
  billing: { schemas: ['billing'] }
};

// The wrong call a choice of the three databases above is; the test fails when it was no refusal
function refusedOf(databases: ReturnType<typeof databaseSchemasOf>) {
  const chosen = chooseReviewSchemas(databases);
  if (!('problem' in chosen)) throw new Error('The lists were taken, not refused.');
  return chosen;
}

describe('databaseSchemasOf', () => {
  test('gives every database in the config’s order, each with its list as written', () => {
    expect(databaseSchemasOf(DATABASES)).toEqual([
      { name: 'main', schemas: ['public', 'app'] },
      { name: 'analytics', schemas: ['app', 'public'] },
      { name: 'billing', schemas: ['billing'] }
    ]);
  });

  test('gives only the database `--db` names', () => {
    expect(databaseSchemasOf(DATABASES, 'billing')).toEqual([
      { name: 'billing', schemas: ['billing'] }
    ]);
  });

  test('leaves out a name the config lacks', () => {
    expect(databaseSchemasOf(DATABASES, 'nowhere')).toEqual([]);
  });
});

describe('chooseReviewSchemas', () => {
  test('takes the one list of a config with one database, as written', () => {
    const chosen = chooseReviewSchemas(databaseSchemasOf({ main: { schemas: ['b', 'a'] } }));

    expect(chosen).toEqual({ schemas: ['b', 'a'] });
  });

  test('takes the first database’s list when the others name the same schemas in another order', () => {
    const chosen = chooseReviewSchemas(
      databaseSchemasOf({ main: DATABASES.main, analytics: DATABASES.analytics })
    );

    expect(chosen).toEqual({ schemas: ['public', 'app'] });
  });

  test('is a wrong call when the lists name different schemas, naming each database and its list', () => {
    const chosen = refusedOf(databaseSchemasOf(DATABASES));

    expect(plain(chosen.problem.summary)).toBe(
      'bfloo/config.yaml lists different schemas for the databases a review replays on one throwaway database'
    );
    expect(
      chosen.problem.fields?.map(({ label, value }) => [label, render([value], 0).trimEnd()])
    ).toEqual([
      ['main', 'public, app'],
      ['analytics', 'app, public'],
      ['billing', 'billing']
    ]);
    expect(plain(chosen.next)).toBe('replay one database with --db <name>.');
    expect(chosen.problem.see).toEqual(CONFIG_PROBLEM_DOCS);
  });

  test('says every database and its list in the one sentence a script reads', () => {
    const chosen = refusedOf(databaseSchemasOf(DATABASES));

    expect(chosen.problem.messages).toEqual([
      'bfloo/config.yaml lists different schemas for the databases a review replays on one throwaway database (main: public, app; analytics: app, public; billing: billing). Next: replay one database with --db <name>.'
    ]);
  });

  test('is no wrong call when `--db` names one database, whatever the others list', () => {
    const chosen = chooseReviewSchemas(databaseSchemasOf(DATABASES, 'billing'));

    expect(chosen).toEqual({ schemas: ['billing'] });
  });

  test('compares a longer list with a shorter one as different sets', () => {
    const chosen = chooseReviewSchemas([
      { name: 'a', schemas: ['public'] },
      { name: 'b', schemas: ['public', 'app'] }
    ]);

    expect('problem' in chosen).toBe(true);
  });

  test('throws for no database, which is a bug and no list to compare', () => {
    expect(() => chooseReviewSchemas([])).toThrow('no database');
  });
});

describe('needsConfig', () => {
  test('says a review needs the config, which says which schemas to compare, with its next step', () => {
    const needed = needsConfig();

    expect(plain(needed.problem.summary)).toBe(
      'bfloo review needs bfloo/config.yaml: it says which schemas to compare'
    );
    expect(plain(needed.next)).toBe('bfloo init writes one.');
    expect(needed.problem.see).toEqual(CONFIG_PROBLEM_DOCS);
  });
});
