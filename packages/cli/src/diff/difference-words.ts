// The words a person reads for each side of a difference between two databases: a function, an
// operator, a type, a collation, an operator class or a relation named by its identity (as of
// 2026-12-10), a column by its name, and which of the two sides of a difference says it as a call
// or as a use

import { isList, isRecord } from '../lib/node-tree/guards.ts';
import type { Normalized, NormalizedRecord } from '../lib/node-tree/types.ts';
import { quoteIdent } from '../lib/sql-names.ts';
import type { IdentityOwner } from '../snapshot/types.ts';
import type { DifferenceKind, Said } from './types.ts';

/**
 * The catalogs of an id whose two sides `sideWords` can say: the ones a difference names.
 *
 * | Option           | The id is of      | The item is           |
 * | ---------------- | ----------------- | --------------------- |
 * | `function`       | `pg_proc`         | `calls`, or `uses`    |
 * | `operator`       | `pg_operator`     | `operator`            |
 * | `type`           | `pg_type`         | `type`                |
 * | `collation`      | `pg_collation`    | `collation`           |
 * | `operator-class` | `pg_opclass`      | `operator_class`      |
 * | `relation`       | `pg_class`        | `relation`            |
 */
export type NamedCatalog =
  'function' | 'operator' | 'type' | 'collation' | 'operator-class' | 'relation';

// An object as the words are made from it: its name (a function's and an operator's with the
// types of its arguments), whose it is, and the access method of an operator class
interface Described {
  bare: string;
  owner: IdentityOwner;
  method: string | null;
}

// What PostgreSQL writes a type of `pg_catalog` as, where it is not the name the catalog keeps
const SQL_TYPE_NAMES = new Map<string, string>([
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
  ['timetz', 'time with time zone']
]);

// Whose an identity says an object is, or undefined for a value that says neither
function ownerOf(value: Normalized | undefined): IdentityOwner | undefined {
  if (!isRecord(value)) return undefined;
  if (typeof value['extension'] === 'string') return { extension: value['extension'] };
  return typeof value['schema'] === 'string' ? { schema: value['schema'] } : undefined;
}

// The name of a type as a person reads it: a type of `pg_catalog` by the name SQL writes it with, any
// other in its schema, an extension's by its name alone, and an array as its element with `[]`.
// `undefined` for anything that is no type's identity
function typeName(value: Normalized | undefined): string | undefined {
  if (!isRecord(value)) return undefined;
  if (value['kind'] === 'array') {
    const element = typeName(value['of']);
    return element === undefined ? undefined : `${element}[]`;
  }
  const owner = ownerOf(value['owner']);
  const name = value['name'];
  if (value['kind'] !== 'type' || owner === undefined || typeof name !== 'string') {
    return undefined;
  }
  if ('extension' in owner) return quoteIdent(name);
  if (owner.schema === 'pg_catalog') return SQL_TYPE_NAMES.get(name) ?? quoteIdent(name);
  return `${quoteIdent(owner.schema)}.${quoteIdent(name)}`;
}

// The owner of a type's identity: the element's for an array
function typeOwner(value: Normalized | undefined): IdentityOwner | undefined {
  if (!isRecord(value)) return undefined;
  return value['kind'] === 'array' ? typeOwner(value['of']) : ownerOf(value['owner']);
}

// A type's identity as it is described: its bare name, which for a type of a schema carries the
// schema (as `typeName` writes it)
function describeType(value: Normalized | undefined): Described | undefined {
  const bare = typeName(value);
  const owner = typeOwner(value);
  if (bare === undefined || owner === undefined) return undefined;
  // A type of a schema is written with it already: its owner is then said by the bare name
  return 'schema' in owner && owner.schema !== 'pg_catalog'
    ? { bare, owner: { schema: 'pg_catalog' }, method: null }
    : { bare, owner, method: null };
}

// The arguments of a function or an operator, as the types a person reads, none for a side an
// operator lacks (a prefix operator has no left one)
function argumentTypes(value: Normalized | undefined): string[] | undefined {
  if (!isList(value)) return undefined;
  const types: string[] = [];
  for (const argument of value) {
    if (argument === null) continue;
    const written = typeName(argument);
    if (written === undefined) return undefined;
    types.push(written);
  }
  return types;
}

// An identity with an owner and a name, described: a function and an operator with their argument
// types, an operator class with its access method, a collation and a relation by their name
function describeNamed(value: NormalizedRecord, owner: IdentityOwner): Described | undefined {
  const name = value['name'];
  if (typeof name !== 'string') return undefined;
  switch (value['kind']) {
    case 'function': {
      const args = argumentTypes(value['arguments']);
      return args === undefined
        ? undefined
        : { bare: `${quoteIdent(name)}(${args.join(', ')})`, owner, method: null };
    }
    case 'operator': {
      const args = argumentTypes(value['arguments']);
      return args === undefined
        ? undefined
        : { bare: `${name}(${args.join(', ')})`, owner, method: null };
    }
    case 'operator-class': {
      const method = value['accessMethod'];
      return { bare: quoteIdent(name), owner, method: typeof method === 'string' ? method : null };
    }
    case 'collation':
    case 'relation':
      return { bare: quoteIdent(name), owner, method: null };
    default:
      return undefined;
  }
}

// An identity (`snapshot/types.ts`, `Identity`) as the words are made from it: its bare name (a
// function's with the types of its arguments), whose it is and its access method if it has one;
// `undefined` for a value that is no identity of a kind that has words (a schema, a role, an enum
// label)
function describe(value: Normalized | undefined): Described | undefined {
  if (!isRecord(value)) return undefined;
  if (value['kind'] === 'type' || value['kind'] === 'array') return describeType(value);
  const owner = ownerOf(value['owner']);
  return owner === undefined ? undefined : describeNamed(value, owner);
}

// An object said with whose it is: a schema's before it, an extension's after it, and its access
// method after its name; an object of `pg_catalog` bare
function whose(described: Described): string {
  const method = described.method === null ? '' : ` (${described.method})`;
  if ('extension' in described.owner) {
    return `${described.bare}${method} of ${described.owner.extension}`;
  }
  if (described.owner.schema === 'pg_catalog') return `${described.bare}${method}`;
  return `${quoteIdent(described.owner.schema)}.${described.bare}${method}`;
}

// The owner of a function a `uses` names it by, on both sides: an extension by its name, the
// built-in functions as PostgreSQL's and a schema as the team's own
function ownerAfter(owner: IdentityOwner): string {
  if ('extension' in owner) return owner.extension;
  return owner.schema === 'pg_catalog' ? 'PostgreSQL' : `your own (${owner.schema})`;
}

// Whether two owners are one
function sameOwner(a: IdentityOwner, b: IdentityOwner): boolean {
  if ('extension' in a || 'extension' in b) {
    return 'extension' in a && 'extension' in b && a.extension === b.extension;
  }
  return a.schema === b.schema;
}

// The two functions or operators said as a use when both print alike (one name, one list of
// argument types) and are two objects of two owners, one of them an extension's: PostgreSQL
// prints both calls the same under a `search_path` that holds both owners, so only the owners
// tell them apart
function usesOf(before: Described, after: Described): Said | undefined {
  const alike = before.bare === after.bare && !sameOwner(before.owner, after.owner);
  if (!alike || !('extension' in before.owner || 'extension' in after.owner)) return undefined;
  return {
    kind: 'uses',
    before: `${before.bare} of ${ownerAfter(before.owner)}`,
    after: `${after.bare} of ${ownerAfter(after.owner)}`
  };
}

// The two operator classes said without what they share: whose they are when both are one owner's,
// and their access method when both are of one method, so only what differs is said
function operatorClassSides(before: Described, after: Described): Said {
  const sameWhose = sameOwner(before.owner, after.owner);
  const sameMethod = before.method === after.method;
  const side = (described: Described): string =>
    whose({
      ...described,
      owner: sameWhose ? { schema: 'pg_catalog' } : described.owner,
      method: sameMethod ? null : described.method
    });
  return { kind: 'operator_class', before: side(before), after: side(after) };
}

// The kind an id of a catalog is told as, when it is said plainly
const KINDS = new Map<NamedCatalog, DifferenceKind>([
  ['function', 'calls'],
  ['operator', 'operator'],
  ['type', 'type'],
  ['collation', 'collation'],
  ['operator-class', 'operator_class'],
  ['relation', 'relation']
]);

/**
 * Says the two sides of an id that differs: a function as a call, or as a use when both print alike
 * and an extension's is one of them; an operator, a type, a collation, an operator class (leaving
 * out what both sides share, which is their owner and their access method) and a relation as the
 * object each names. A side that is the id 0 (a collation of none) is `none`.
 *
 * The words: a function or an operator of a schema as `schema.name(argument types)`, one of an
 * extension as `name(argument types) of extension`, one of `pg_catalog` bare; a type of
 * `pg_catalog` as SQL writes it (`integer`), any other as `schema.name` or `name of extension`;
 * every name as SQL would quote it.
 *
 * @param catalog - The catalog the id is from.
 * @param before - The identity in the earlier database, or `null` for the id 0.
 * @param after - The identity in the later database, or `null`.
 * @returns What differs and its two sides; `undefined` when either side cannot be said.
 */
export function sideWords(
  catalog: NamedCatalog,
  before: Normalized,
  after: Normalized
): Said | undefined {
  // 1. The kind, and each side described; the id 0 stands for none
  const kind = KINDS.get(catalog);
  if (kind === undefined) return undefined;
  const was = before === null ? null : describe(before);
  const is = after === null ? null : describe(after);
  if (was === undefined || is === undefined) return undefined;
  if (was === null || is === null) {
    return {
      kind,
      before: was === null ? 'none' : whose(was),
      after: is === null ? 'none' : whose(is)
    };
  }

  // 2. A function that prints alike under two owners is a use; an operator class says only what
  // differs; anything else says each side whole
  if (catalog === 'function') {
    const used = usesOf(was, is);
    if (used !== undefined) return used;
  }
  if (catalog === 'operator-class') return operatorClassSides(was, is);
  return { kind, before: whose(was), after: whose(is) };
}

// The kind an identity of an object a constant can name (`regclass` and its kin) is told as
const OBJECT_KINDS = new Map<string, NamedCatalog>([
  ['relation', 'relation'],
  ['function', 'function'],
  ['type', 'type'],
  ['array', 'type'],
  ['operator', 'operator'],
  ['collation', 'collation']
]);

/**
 * Says one object a stored constant names (a `regclass`, `regproc`, `regtype`, `regoper` or
 * `regcollation` value), as `sideWords` says each side.
 *
 * @param value - The identity as a normalized tree holds it.
 * @returns What kind of thing it is and its words; `undefined` for an object of another kind (a
 * schema, a role, a text search configuration), which has no words.
 */
export function objectWords(
  value: Normalized
): { kind: DifferenceKind; words: string } | undefined {
  if (!isRecord(value) || typeof value['kind'] !== 'string') return undefined;
  const catalog = OBJECT_KINDS.get(value['kind']);
  const described = describe(value);
  const kind = catalog === undefined ? undefined : KINDS.get(catalog);
  if (kind === undefined || described === undefined) return undefined;
  return { kind, words: whose(described) };
}

/**
 * Names a type of `pg_catalog` as the catalog keeps it (`int4`), whatever SQL writes it as.
 *
 * @param value - A type's identity as a normalized tree holds it.
 * @returns The name; `undefined` for a type of any other schema or of an extension, an array and
 * anything that is no type's identity.
 */
export function builtinTypeName(value: Normalized | undefined): string | undefined {
  if (!isRecord(value) || value['kind'] !== 'type') return undefined;
  const owner = ownerOf(value['owner']);
  const name = value['name'];
  const builtin = owner !== undefined && 'schema' in owner && owner.schema === 'pg_catalog';
  return builtin && typeof name === 'string' ? name : undefined;
}

/**
 * Says an enum type as a person reads it, for the label of an enum constant.
 *
 * @param value - A type's identity as a normalized tree holds it.
 * @returns The type's words (`public.status`); `undefined` when the value is no type.
 */
export function typeWords(value: Normalized | undefined): string | undefined {
  const described = describeType(value);
  return described === undefined ? undefined : whose(described);
}

/**
 * Says the two sides of a column a stored expression refers to: the column's name on each side.
 *
 * @param before - The column as the earlier database's walk named it (`{ column }`).
 * @param after - The column as the later database's walk named it.
 * @returns The two sides; `undefined` for a whole row or a system column, which have no name.
 */
export function columnSides(before: Normalized, after: Normalized): Said | undefined {
  if (!isRecord(before) || !isRecord(after)) return undefined;
  const was = before['column'];
  const is = after['column'];
  if (typeof was !== 'string' || typeof is !== 'string') return undefined;
  return { kind: 'column', before: quoteIdent(was), after: quoteIdent(is) };
}
