// `schemaNameProblem`: which schema names the config refuses, held to the constant the snapshot
// leaves schemas out by (`OWN_SCHEMAS`), so the config's refusal and the snapshot's exclusion are
// one rule

import { describe, expect, test } from 'bun:test';

import { plain } from '@bfloo/words';

import { OWN_SCHEMAS } from '../../snapshot/constants.ts';
import { schemaNameProblem } from './listed-schemas.ts';

// What the config says of a name the snapshot leaves out by name, by the name: a name added to
// `OWN_SCHEMAS` with no words here fails the spec below, so the two cannot drift
const NAMED_REASONS: Readonly<Record<string, string>> = {
  information_schema: "it is PostgreSQL's own, which bfloo never compares",
  bfloo: 'it is the schema bfloo keeps its own tables in, which it never compares'
};

// What the config says of a name that starts with the prefix the snapshot leaves out
const PREFIX_REASON =
  'bfloo never compares the schemas PostgreSQL keeps for itself, whose names start with pg_';

// What the config says of a name, as text
const reasonOf = (name: string) => plain(schemaNameProblem(name) ?? []);

describe('schemaNameProblem', () => {
  test.each(OWN_SCHEMAS.names)('refuses %s, a name the snapshot leaves out, saying why', (name) => {
    expect(reasonOf(name)).toBe(NAMED_REASONS[name]);
  });

  test.each([OWN_SCHEMAS.prefix, `${OWN_SCHEMAS.prefix}catalog`, `${OWN_SCHEMAS.prefix}temp_3`])(
    'refuses %s, a name that starts with the prefix the snapshot leaves out, saying why',
    (name) => {
      expect(reasonOf(name)).toBe(PREFIX_REASON);
    }
  );

  test('knows no other name than the snapshot leaves out', () => {
    expect(Object.keys(NAMED_REASONS)).toEqual([...OWN_SCHEMAS.names]);
  });

  test.each([
    'public',
    'App',
    'Billing',
    'a"b',
    'my.schema x',
    ' public',
    'pgbouncer',
    'a_pg_x',
    'bfloo_extra',
    'Bfloo',
    'INFORMATION_SCHEMA',
    'PG_catalog'
  ])('takes %s, a name exact as written', (name) => {
    expect(schemaNameProblem(name)).toBeUndefined();
  });
});
