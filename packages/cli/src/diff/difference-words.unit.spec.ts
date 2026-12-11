// `sideWords`, `columnSides`, `objectWords`, `typeWords` and `builtinTypeName` on identities built
// by hand: every name quoted as SQL quotes it, a type as SQL writes it, an operator class without
// what both sides share, whose a function is when both print alike, and the id 0 as `none` (as of
// 2026-12-11)

import { describe, expect, test } from 'bun:test';

import type { Normalized } from '../lib/node-tree/types.ts';
import type { IdentityOwner } from '../snapshot/types.ts';
import {
  builtinTypeName,
  columnSides,
  type NamedCatalog,
  objectWords,
  sideWords,
  typeWords
} from './difference-words.ts';

// Whose an identity is: a schema's, or an extension's
type Owner = IdentityOwner;

// A type, in the schema `pg_catalog` unless an owner is given
function typeOf(name: string, owner: Owner = { schema: 'pg_catalog' }): Normalized {
  return { kind: 'type', owner, name, typeKind: 'base', base: null };
}

// A function or an operator over the argument types given, in the schema `public` unless an owner
// is given
function functionOf(
  name: string,
  owner: Owner = { schema: 'public' },
  args: Normalized[] = [typeOf('text')]
): Normalized {
  return { kind: 'function', owner, name, arguments: args, accessMethod: null };
}

// An operator class of the access method given, in the schema `public` unless an owner is given
function classOf(name: string, method: string, owner: Owner = { schema: 'public' }): Normalized {
  return { kind: 'operator-class', owner, name, arguments: null, accessMethod: method };
}

// An object of a catalog that is told by its name alone, a collation or a relation
function namedOf(
  kind: 'collation' | 'relation',
  name: string,
  owner: Owner = { schema: 'public' }
): Normalized {
  return { kind, owner, name, arguments: null, accessMethod: null };
}

// The words of the two sides of an id of the catalog given
function said(catalog: NamedCatalog, before: Normalized, after: Normalized) {
  return sideWords(catalog, before, after);
}

describe('columnSides', () => {
  test.each([
    ['Mixed', '"Mixed"'],
    ['order', '"order"'],
    ['full', '"full"'],
    ['a$b', '"a$b"'],
    ['plain', 'plain']
  ])('says the column %p as %p, as SQL quotes it', (name, words) => {
    expect(columnSides({ column: 'a' }, { column: name })).toEqual({
      kind: 'column',
      before: 'a',
      after: words
    });
  });

  test('has no words for a whole row or a system column', () => {
    expect(columnSides({ column: 'a' }, { wholeRow: true })).toBeUndefined();
    expect(columnSides({ systemColumn: -1 }, { column: 'a' })).toBeUndefined();
  });
});

describe('sideWords', () => {
  describe('a function', () => {
    test('quotes a name that is a keyword, and a name with a capital letter', () => {
      expect(said('function', functionOf('position'), functionOf('Norm'))).toEqual({
        kind: 'calls',
        before: 'public."position"(text)',
        after: 'public."Norm"(text)'
      });
    });

    test('says one of pg_catalog bare, and an extension’s with the extension', () => {
      expect(
        said(
          'function',
          functionOf('lower', { schema: 'pg_catalog' }),
          functionOf('norm', { extension: 'citext' })
        )
      ).toEqual({ kind: 'calls', before: 'lower(text)', after: 'norm(text) of citext' });
    });
  });

  describe('a use, a function that prints alike under two owners', () => {
    test('says each side with its owner: an extension by its name, a person’s as their own', () => {
      expect(
        said(
          'function',
          functionOf('similarity', { extension: 'pg_trgm' }, [typeOf('text'), typeOf('text')]),
          functionOf('similarity', { schema: 'public' }, [typeOf('text'), typeOf('text')])
        )
      ).toEqual({
        kind: 'uses',
        before: 'similarity(text, text) of pg_trgm',
        after: 'similarity(text, text) of your own (public)'
      });
    });

    test('says PostgreSQL’s own function as PostgreSQL', () => {
      expect(
        said(
          'function',
          functionOf('lower', { schema: 'pg_catalog' }),
          functionOf('lower', { extension: 'citext' })
        )
      ).toEqual({
        kind: 'uses',
        before: 'lower(text) of PostgreSQL',
        after: 'lower(text) of citext'
      });
    });

    test('says two extensions’ functions by the extension of each', () => {
      expect(
        said(
          'function',
          functionOf('lower', { extension: 'citext' }),
          functionOf('lower', { extension: 'other' })
        )
      ).toEqual({ kind: 'uses', before: 'lower(text) of citext', after: 'lower(text) of other' });
    });

    test('says two functions of one owner as calls, never a use', () => {
      expect(
        said(
          'function',
          functionOf('lower', { extension: 'citext' }),
          functionOf('lower', { extension: 'citext' })
        )
      ).toEqual({ kind: 'calls', before: 'lower(text) of citext', after: 'lower(text) of citext' });
    });

    test('says two functions of two schemas as calls, no extension being one of them', () => {
      expect(
        said('function', functionOf('norm', { schema: 'a' }), functionOf('norm', { schema: 'b' }))
      ).toEqual({ kind: 'calls', before: 'a.norm(text)', after: 'b.norm(text)' });
    });
  });

  describe('a type', () => {
    test.each([
      ['int2', 'smallint'],
      ['int4', 'integer'],
      ['int8', 'bigint'],
      ['float4', 'real'],
      ['float8', 'double precision'],
      ['bool', 'boolean'],
      ['bpchar', 'character'],
      ['varchar', 'character varying'],
      ['timestamp', 'timestamp without time zone'],
      ['timestamptz', 'timestamp with time zone'],
      ['time', 'time without time zone'],
      ['timetz', 'time with time zone'],
      ['text', 'text']
    ])('says the type %p of pg_catalog as %p', (name, words) => {
      expect(said('type', typeOf(name), typeOf('mood', { schema: 'public' }))).toEqual({
        kind: 'type',
        before: words,
        after: 'public.mood'
      });
    });

    test('says an array as its element with brackets, and an extension’s type quoted', () => {
      const array: Normalized = { kind: 'array', of: typeOf('text') };

      expect(said('type', array, typeOf('Odd', { extension: 'odd' }))).toEqual({
        kind: 'type',
        before: 'text[]',
        after: '"Odd" of odd'
      });
    });
  });

  describe('an operator class', () => {
    test('leaves out the owner and the method both sides share', () => {
      expect(said('operator-class', classOf('a_ops', 'btree'), classOf('b_ops', 'btree'))).toEqual({
        kind: 'operator_class',
        before: 'a_ops',
        after: 'b_ops'
      });
    });

    test('keeps the method when the two differ, the owner they share left out', () => {
      expect(said('operator-class', classOf('a_ops', 'gin'), classOf('a_ops', 'gist'))).toEqual({
        kind: 'operator_class',
        before: 'a_ops (gin)',
        after: 'a_ops (gist)'
      });
    });

    test('keeps the owner when the two differ, the method they share left out', () => {
      expect(
        said(
          'operator-class',
          classOf('a_ops', 'gin'),
          classOf('a_ops', 'gin', { extension: 'pg_trgm' })
        )
      ).toEqual({ kind: 'operator_class', before: 'public.a_ops', after: 'a_ops of pg_trgm' });
    });

    test('keeps both when neither is shared', () => {
      expect(
        said('operator-class', classOf('a_ops', 'gin'), classOf('b_ops', 'gist', { schema: 'app' }))
      ).toEqual({
        kind: 'operator_class',
        before: 'public.a_ops (gin)',
        after: 'app.b_ops (gist)'
      });
    });
  });

  describe('a relation and a collation', () => {
    test('says a relation with its schema, each part quoted as SQL quotes it', () => {
      expect(
        said(
          'relation',
          namedOf('relation', 'owners'),
          namedOf('relation', 'Owners', { schema: 'app' })
        )
      ).toEqual({ kind: 'relation', before: 'public.owners', after: 'app."Owners"' });
    });

    test('says a collation named none quoted, and the id 0 as none, unquoted', () => {
      const none = namedOf('collation', 'none', { schema: 'pg_catalog' });

      expect(said('collation', none, null)).toEqual({
        kind: 'collation',
        before: '"none"',
        after: 'none'
      });
      expect(said('collation', null, none)).toEqual({
        kind: 'collation',
        before: 'none',
        after: '"none"'
      });
    });

    test('has no words for a side that is no identity of the catalog', () => {
      expect(said('collation', { kind: 'schema', name: 'x' }, null)).toBeUndefined();
    });
  });

  describe('an operator', () => {
    test('says the types of its sides, none for the side a prefix operator lacks', () => {
      const prefix: Normalized = {
        kind: 'operator',
        owner: { schema: 'public' },
        name: '-',
        arguments: [null, typeOf('int4')],
        accessMethod: null
      };

      expect(said('operator', prefix, { ...prefix, owner: { schema: 'pg_catalog' } })).toEqual({
        kind: 'operator',
        before: 'public.-(integer)',
        after: '-(integer)'
      });
    });
  });
});

describe('objectWords', () => {
  test('says the object a `regclass` constant names, as a relation', () => {
    expect(objectWords(namedOf('relation', 'owners'))).toEqual({
      kind: 'relation',
      words: 'public.owners'
    });
  });

  test('says a function and an operator as the kind they are', () => {
    expect(objectWords(functionOf('norm'))?.kind).toBe('calls');
  });

  test('has no words for a schema, a role or a value that names nothing', () => {
    expect(objectWords({ kind: 'schema', name: 'public' })).toBeUndefined();
    expect(objectWords('public')).toBeUndefined();
  });
});

describe('typeWords and builtinTypeName', () => {
  test('say a type with its schema, and a built-in one by the name the catalog keeps', () => {
    expect(typeWords(typeOf('status', { schema: 'public' }))).toBe('public.status');
    expect(builtinTypeName(typeOf('int4'))).toBe('int4');
  });

  test('name no built-in type for a type of another schema, an extension’s or an array', () => {
    expect(builtinTypeName(typeOf('status', { schema: 'public' }))).toBeUndefined();
    expect(builtinTypeName(typeOf('citext', { extension: 'citext' }))).toBeUndefined();
    expect(builtinTypeName({ kind: 'array', of: typeOf('int4') })).toBeUndefined();
    expect(typeWords(undefined)).toBeUndefined();
  });
});
