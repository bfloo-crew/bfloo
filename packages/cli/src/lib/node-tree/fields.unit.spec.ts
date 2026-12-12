// A drift check: the tables of `fields.ts` against what PostgreSQL's own headers declare for each
// node (`header-fields.fixtures.ts`, read from `primnodes.h` and `parsenodes.h` by
// `scripts/node-fields-from-headers.ts`, at the commits it records): every node of the headers is
// in a table or in the list of nodes left out, each table node has the fields its struct writes,
// every field that holds an id or an attribute number is read as one, and the fields left out of
// equality are exactly the ones named here. A node, a field or a type a major adds, renames or
// retypes fails here, naming it, until the table says what it is

import { describe, expect, test } from 'bun:test';

import { leftOutOf, NODE_TREE_MAJORS, nodeFieldsOf } from './fields.ts';
import { HEADER_FIELDS, type HeaderField } from './header-fields.fixtures.ts';
import type { FieldKind, NodeSpec } from './types.ts';

// One node of a major's table with the fields its header declares
interface TableNode {
  tag: string;
  spec: NodeSpec;
  header: readonly HeaderField[];
}

// The majors the tables cover, each as a row for `test.each`
const MAJORS = NODE_TREE_MAJORS.map((major) => ({ major }));

// The C types whose fields mean nothing for equality: where a node was written in the SQL text,
// and how a cast was written
const IGNORED_TYPES: readonly string[] = ['ParseLoc', 'CoercionForm'];

// The fields left out of equality that no rule of their type or name covers, each deliberately:
// a variable's position in the query as first written, and the function ids the planner derives
// from an operator (0 until something looks them up)
const IGNORED_BY_NAME: readonly string[] = [
  'VAR.varnosyn',
  'VAR.varattnosyn',
  'OPEXPR.opfuncid',
  'DISTINCTEXPR.opfuncid',
  'NULLIFEXPR.opfuncid',
  'SCALARARRAYOPEXPR.opfuncid',
  'SCALARARRAYOPEXPR.hashfuncid',
  'SCALARARRAYOPEXPR.negfuncid'
];

// The nodes of a major's table with what its header declares for each, in the table's order
function nodesOf(major: number): TableNode[] {
  const header = HEADER_FIELDS[major] ?? {};
  return [...(nodeFieldsOf(major) ?? [])].map(([tag, spec]) => ({
    tag,
    spec,
    header: header[tag] ?? []
  }));
}

// The `TAG.field` of every field of a major's table whose header type is one of `types` and whose
// kind `holds` refuses
function offenders(
  major: number,
  types: readonly string[],
  holds: (kind: FieldKind, name: string) => boolean
): string[] {
  return nodesOf(major).flatMap(({ tag, spec, header }) =>
    header
      .filter(([, type]) => types.includes(type))
      .filter(([name]) => !holds(spec.fields.get(name) ?? 'plain', name))
      .map(([name]) => `${tag}.${name}`)
  );
}

// The catalog a kind reads an id of, or undefined for a kind that is not one id
function catalogOf(kind: FieldKind): string | undefined {
  return typeof kind === 'object' && 'id' in kind ? kind.id : undefined;
}

// The `TAG` of every node that names a result type which is not a type id of its own fields
function badResultTypes(major: number): string[] {
  return nodesOf(major)
    .filter(({ spec }) => spec.resultType !== undefined)
    .filter(({ spec }) => catalogOf(spec.fields.get(spec.resultType ?? '') ?? 'plain') !== 'type')
    .map(({ tag }) => tag);
}

// The catalog a field's name says its id is from: the functions and the operators by the names
// `funcid` and `opno`, a collation by `coll` in its name, any other id a type
function catalogByName(name: string): string {
  if (name === 'funcid') {
    return 'function';
  }
  if (name === 'opno') {
    return 'operator';
  }
  return /coll/i.test(name) ? 'collation' : 'type';
}

// The `TAG.field` of every field a major's table leaves out of equality
function ignoredFields(major: number): string[] {
  return nodesOf(major).flatMap(({ tag, spec }) =>
    [...spec.fields].filter(([, kind]) => kind === 'ignored').map(([name]) => `${tag}.${name}`)
  );
}

// The `TAG.field` of every field of a major's table that its header types as a location or a cast's
// form, or names `location`
function ignoredByHeader(major: number): string[] {
  return nodesOf(major).flatMap(({ tag, header }) =>
    header
      .filter(([name, type]) => IGNORED_TYPES.includes(type) || name === 'location')
      .map(([name]) => `${tag}.${name}`)
  );
}

describe('nodeFieldsOf', () => {
  test.each([{ major: 14 }, { major: 19 }])('has no table for PostgreSQL $major', ({ major }) => {
    expect(nodeFieldsOf(major)).toBeUndefined();
  });

  test.each(MAJORS)('has a table and a header for PostgreSQL $major', ({ major }) => {
    expect(nodeFieldsOf(major) !== undefined).toBe(true);
    expect(major in HEADER_FIELDS).toBe(true);
  });

  test('covers the majors the headers were read for, and no other', () => {
    expect(NODE_TREE_MAJORS.toSorted()).toEqual(Object.keys(HEADER_FIELDS).map(Number).toSorted());
  });
});

describe('the tables against the headers', () => {
  test.each(MAJORS)(
    'hold every node the headers declare, in the table or in the nodes left out, on PostgreSQL $major',
    ({ major }) => {
      const table = [...(nodeFieldsOf(major)?.keys() ?? [])];
      const leftOut = [...(leftOutOf(major)?.keys() ?? [])];

      expect([...table, ...leftOut].toSorted()).toEqual(
        Object.keys(HEADER_FIELDS[major] ?? {}).toSorted()
      );
      expect(table.filter((tag) => leftOut.includes(tag))).toEqual([]);
    }
  );

  test.each(MAJORS)('give each node left out a reason, on PostgreSQL $major', ({ major }) => {
    const unexplained = [...(leftOutOf(major) ?? [])].filter(([, reason]) => reason === '');

    expect(unexplained).toEqual([]);
  });

  test.each(MAJORS)(
    'give each node exactly the fields its struct writes, on PostgreSQL $major',
    ({ major }) => {
      const differences = nodesOf(major).flatMap(({ tag, spec, header }) => {
        const declared = header.map(([name]) => name);
        const listed = [...spec.fields.keys()];
        return [
          ...declared
            .filter((name) => !listed.includes(name))
            .map((name) => `${tag} lacks ${name}`),
          ...listed.filter((name) => !declared.includes(name)).map((name) => `${tag} adds ${name}`)
        ];
      });

      expect(differences).toEqual([]);
    }
  );

  test.each(MAJORS)('read every id as an id or leave it out, on PostgreSQL $major', ({ major }) => {
    const notIds = offenders(
      major,
      ['Oid', 'RegProcedure'],
      (kind) => catalogOf(kind) !== undefined || kind === 'ignored'
    );

    expect(notIds).toEqual([]);
  });

  test.each(MAJORS)(
    'leave out of equality exactly the locations, the cast forms and the ones named here, on PostgreSQL $major',
    ({ major }) => {
      expect(ignoredFields(major).toSorted()).toEqual(
        [...ignoredByHeader(major), ...IGNORED_BY_NAME].toSorted()
      );
    }
  );

  test.each(MAJORS)(
    'say which catalog each id is from by its name, on PostgreSQL $major',
    ({ major }) => {
      const wrong = offenders(
        major,
        ['Oid', 'RegProcedure'],
        (kind, name) => kind === 'ignored' || catalogOf(kind) === catalogByName(name)
      );

      expect(wrong).toEqual([]);
    }
  );

  test.each(MAJORS)(
    'read every list of ids as a list of ids of its catalog, on PostgreSQL $major',
    ({ major }) => {
      const lists = nodesOf(major).flatMap(({ tag, spec, header }) =>
        header
          .filter(([name]) => ['opnos', 'opfamilies', 'inputcollids'].includes(name))
          .map(([name]) => ({ field: `${tag}.${name}`, kind: spec.fields.get(name) }))
      );

      expect(lists).toEqual([
        { field: 'ROWCOMPAREEXPR.opnos', kind: { ids: 'operator' } },
        { field: 'ROWCOMPAREEXPR.opfamilies', kind: { ids: 'operator-family' } },
        { field: 'ROWCOMPAREEXPR.inputcollids', kind: { ids: 'collation' } }
      ]);
    }
  );

  test.each(MAJORS)(
    'read every attribute number as a column, a field or leave it out, on PostgreSQL $major',
    ({ major }) => {
      const notNumbers = offenders(
        major,
        ['AttrNumber'],
        (kind) => kind === 'column' || kind === 'field-number' || kind === 'ignored'
      );

      expect(notNumbers).toEqual([]);
    }
  );

  test.each(MAJORS)(
    'read the arguments of a row with the row’s own type and its names as children, on PostgreSQL $major',
    ({ major }) => {
      const row = nodeFieldsOf(major)?.get('ROWEXPR');

      expect([row?.fields.get('args'), row?.fields.get('colnames'), row?.resultType]).toEqual([
        'row-arguments',
        'child',
        'row_typeid'
      ]);
    }
  );

  test.each(MAJORS)(
    'name a result type that is a type id of the node, on PostgreSQL $major',
    ({ major }) => {
      expect(badResultTypes(major)).toEqual([]);
    }
  );
});
