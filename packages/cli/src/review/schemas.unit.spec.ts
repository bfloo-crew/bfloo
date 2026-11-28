// `schemasOf`: the schemas a run compared and did not, from the config's list and the schemas the
// databases the run read have, as the record's `schemas` holds them

import { describe, expect, test } from 'bun:test';

import { schemasOf } from './schemas.ts';

describe('schemasOf', () => {
  test('says the listed schemas compared, in the config’s order, and none of the others', () => {
    const schemas = schemasOf(
      ['public', 'app'],
      [
        ['app', 'public'],
        ['app', 'public']
      ]
    );

    expect(schemas).toEqual({ compared: ['public', 'app'], notCompared: [], inNoDatabase: [] });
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

  test('says a listed schema that no database has is in no database, in the config’s order', () => {
    const schemas = schemasOf(['public', 'pubic', 'ap'], [['public'], ['public', 'auth']]);

    expect(schemas.inNoDatabase).toEqual(['pubic', 'ap']);
    expect(schemas.notCompared).toEqual(['auth']);
  });

  test('takes a schema the head makes, though the base lacks it, as in a database', () => {
    expect(schemasOf(['public', 'app'], [['public'], ['app', 'public']]).inNoDatabase).toEqual([]);
  });

  test('keeps a schema the target has and the replay never makes in a database', () => {
    const schemas = schemasOf(['public', 'app'], [['public'], ['public'], ['app', 'public']]);

    expect(schemas.inNoDatabase).toEqual([]);
  });

  test('says every listed schema is in no database when none exists', () => {
    const schemas = schemasOf(
      ['pubic', 'ap'],
      [
        ['auth', 'public'],
        ['auth', 'public']
      ]
    );

    expect(schemas).toEqual({
      compared: ['pubic', 'ap'],
      notCompared: ['auth', 'public'],
      inNoDatabase: ['pubic', 'ap']
    });
  });

  test('matches a name exactly, as PostgreSQL keeps it', () => {
    const schemas = schemasOf(['Public'], [['public']]);

    expect(schemas.inNoDatabase).toEqual(['Public']);
    expect(schemas.notCompared).toEqual(['public']);
  });
});
