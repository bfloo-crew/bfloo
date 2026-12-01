// `schemasOf` and `listedOf`: the schemas a run compared and did not, from the config's list and
// the schemas the databases the run read have, as the record's `schemas` holds them

import { describe, expect, test } from 'bun:test';

import { listedOf, schemasOf } from './schemas.ts';

describe('schemasOf', () => {
  test('says the listed schemas compared, in the config’s order, and none of the others', () => {
    const schemas = schemasOf(
      ['public', 'app'],
      [
        ['app', 'public'],
        ['app', 'public']
      ]
    );

    expect(schemas).toEqual({ compared: ['public', 'app'], notCompared: [], notFound: [] });
  });

  test('lists every other schema any database has as not compared, once, in byte order', () => {
    const schemas = schemasOf(
      ['public'],
      [
        ['auth', 'public', 'vault'],
        ['Zed', 'auth', 'public'],
        ['extensions', 'public']
      ]
    );

    expect(schemas.notCompared).toEqual(['Zed', 'auth', 'extensions', 'vault']);
  });

  test('counts an empty schema, which the snapshot lists though it holds no table', () => {
    expect(schemasOf(['public'], [['public', 'empty']]).notCompared).toEqual(['empty']);
  });

  test('says a listed schema that no database has is not found, in the config’s order', () => {
    const schemas = schemasOf(['public', 'pubic', 'ap'], [['public'], ['public', 'auth']]);

    expect(schemas.notFound).toEqual(['pubic', 'ap']);
    expect(schemas.notCompared).toEqual(['auth']);
  });

  test('compares only the listed schemas some database has, leaving the others to not found', () => {
    const schemas = schemasOf(['public', 'pubic', 'app'], [['public'], ['app', 'public']]);

    expect(schemas.compared).toEqual(['public', 'app']);
    expect(schemas.notFound).toEqual(['pubic']);
  });

  test('takes a schema the head makes, though the base lacks it, as in a database', () => {
    expect(schemasOf(['public', 'app'], [['public'], ['app', 'public']]).notFound).toEqual([]);
  });

  test('keeps a schema the target has and the replay never makes in a database', () => {
    const schemas = schemasOf(['public', 'app'], [['public'], ['public'], ['app', 'public']]);

    expect(schemas.notFound).toEqual([]);
  });

  test('says every listed schema is not found, and none compared, when none exists', () => {
    const schemas = schemasOf(
      ['pubic', 'ap'],
      [
        ['auth', 'public'],
        ['auth', 'public']
      ]
    );

    expect(schemas).toEqual({
      compared: [],
      notCompared: ['auth', 'public'],
      notFound: ['pubic', 'ap']
    });
  });

  test('matches a name exactly, as PostgreSQL keeps it', () => {
    const schemas = schemasOf(['Public'], [['public']]);

    expect(schemas.notFound).toEqual(['Public']);
    expect(schemas.notCompared).toEqual(['public']);
  });
});

describe('listedOf', () => {
  test('lists the schemas a database has, then the ones none has, each in the config’s order', () => {
    const schemas = { compared: ['public', 'app'], notCompared: ['auth'], notFound: ['pubic'] };

    expect(listedOf(schemas)).toEqual(['public', 'app', 'pubic']);
  });
});
