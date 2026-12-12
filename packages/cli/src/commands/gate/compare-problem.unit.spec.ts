// `compareProblem`, pure: how the gate says a definition it cannot read (which part, whose, which
// PostgreSQL version, why) and two servers that store numbers differently, each ending with the
// report-it next step, but a definition that holds a value of a type that holds ids, which says
// what the value is and ends with what to do instead (as of 2026-12-10)

import { describe, expect, test } from 'bun:test';

import { plain } from '@bfloo/words';

import type { AcrossProblem, Unreadable } from '../../diff/types.ts';
import type { Normalized } from '../../lib/node-tree/types.ts';
import { emptySnapshot } from '../../review/review.fixtures.ts';
import type { Snapshot } from '../../snapshot/types.ts';
import { compareProblem } from './compare-problem.ts';

// A snapshot of a server of the version given
function snapshotOf(version: string): Snapshot {
  return { ...emptySnapshot(), server: { major: 17, version, encoding: 'UTF8' } };
}

// The two snapshots of a comparison: the replay's on 17.2 and the target's on 17.12
const SNAPSHOTS = { replay: snapshotOf('17.2'), target: snapshotOf('17.12') };

// A part that cannot be read, of the column or partition given, on the side given
function unreadable(rest: Partial<Unreadable>): Unreadable {
  return {
    kind: 'unreadable',
    side: 'after',
    part: 'default',
    table: { namespace: 'public', name: 'users' },
    name: 'id',
    cause: "the node 'AGGREF' is not known",
    ...rest
  };
}

// The identity of a type of a schema, as a constant's type is read
function typeNamed(schema: string, name: string): Normalized {
  return { kind: 'type', owner: { schema }, name, typeKind: 'base', base: null };
}

// The identity of an array of the type given
function arrayOf(of: Normalized): Normalized {
  return { kind: 'array', of };
}

// The partitioned table a key that cannot be read belongs to
const EVENTS = { namespace: 'public', name: 'events' };

// What the error says, as plain text
function said(problem: AcrossProblem) {
  const made = compareProblem(problem, SNAPSHOTS, 'production');
  return { what: plain(made.what), next: plain(made.next) };
}

describe('compareProblem', () => {
  describe('a definition it cannot read', () => {
    test('names the target’s version, the part, its column and table, the environment and the cause', () => {
      expect(said(unreadable({}))).toEqual({
        what: "Bfloo cannot read how PostgreSQL 17.12 stores the default of the column id of public.users on production (the node 'AGGREF' is not known)",
        next: 'report it at https://github.com/bfloo-crew/bfloo/issues, with this message.'
      });
    });

    test('names the replay and its version when the replay holds it', () => {
      expect(said(unreadable({ side: 'before' })).what).toBe(
        "Bfloo cannot read how PostgreSQL 17.2 stores the default of the column id of public.users in the replay (the node 'AGGREF' is not known)"
      );
    });

    test.each([
      ['generated expression', 'the generated expression of the column id'],
      ['type', 'the type of the column id'],
      ['collation', 'the collation of the column id']
    ] as const)('says the %s of a column', (part, words) => {
      expect(said(unreadable({ part })).what).toContain(`stores ${words} of public.users on`);
    });

    test('says the bound of a partition, with no column', () => {
      expect(said(unreadable({ part: 'bound', name: null })).what).toContain(
        'stores the bound of the partition public.users on production'
      );
    });

    test('says the partition key of a table, the table last', () => {
      expect(said(unreadable({ part: 'partition key', name: null, table: EVENTS })).what).toBe(
        "Bfloo cannot read how PostgreSQL 17.12 stores the partition key of public.events on production (the node 'AGGREF' is not known)"
      );
    });

    test('says the part of the table alone when a column part has no name', () => {
      expect(said(unreadable({ part: 'default', name: null })).what).toContain(
        'stores the default of public.users on production'
      );
    });
  });

  describe('a definition that holds a value of a type that holds ids', () => {
    // What it says of a value of a type that holds ids in the default of a column: the type, and
    // what its numbers are
    const holdsOid = (valueType?: Normalized) =>
      unreadable({ refused: { type: 'oid', holds: 'object ids', byName: true, valueType } });
    const holdsXid = (valueType?: Normalized) =>
      unreadable({
        refused: { type: 'xid', holds: 'transaction ids', byName: false, valueType }
      });
    const holdsAclitem = (valueType?: Normalized) =>
      unreadable({
        refused: { type: 'aclitem', holds: 'the ids of roles', byName: false, valueType }
      });

    // The two next steps: for ids a name replaces, and for ids nothing replaces
    const WRITE_IT_WITHOUT =
      "write it without a value of the type oid: an object named through an OID alias type, such as regclass ('public.users'::regclass), is compared by its name.";
    const KEEP_IT_OUT = (type: string) =>
      `keep a value of the type ${type} out of the definition: no name tells what it stands for in another database.`;

    test('says an oid: what the default holds, what that is, and how to write it without', () => {
      expect(said(holdsOid())).toEqual({
        what: 'the default of the column id of public.users on production holds a value of the type oid, which holds object ids: they mean nothing in another database',
        next: WRITE_IT_WITHOUT
      });
    });

    test('says an xid: transaction ids, and that no other way of writing it is compared', () => {
      expect(said(holdsXid())).toEqual({
        what: 'the default of the column id of public.users on production holds a value of the type xid, which holds transaction ids: they mean nothing in another database',
        next: KEEP_IT_OUT('xid')
      });
    });

    test('says an aclitem: the ids of roles, and that no other way of writing it is compared', () => {
      expect(said(holdsAclitem())).toEqual({
        what: 'the default of the column id of public.users on production holds a value of the type aclitem, which holds the ids of roles: they mean nothing in another database',
        next: KEEP_IT_OUT('aclitem')
      });
    });

    test.each([
      ['an array', 'oid[]', arrayOf(typeNamed('pg_catalog', 'oid'))],
      ['a domain', 'public.oid_domain', typeNamed('public', 'oid_domain')],
      ['a composite', 'public.pair', typeNamed('public', 'pair')]
    ])('says the value’s own type and the one inside it, for %s', (_, written, valueType) => {
      const made = said(holdsOid(valueType));

      expect(made.what).toContain(
        `holds a value of the type ${written}, made of oid, which holds object ids: they mean`
      );
      expect(made.next).toBe(WRITE_IT_WITHOUT);
    });

    test('says an array of aclitem the same way, with the next step of its own kind', () => {
      const made = said(holdsAclitem(arrayOf(typeNamed('pg_catalog', 'aclitem'))));

      expect(made.what).toContain(
        'holds a value of the type aclitem[], made of aclitem, which holds the ids of roles: they mean'
      );
      expect(made.next).toBe(KEEP_IT_OUT('aclitem'));
    });

    test('says the type once when the value is of the type that holds the ids', () => {
      expect(said(holdsOid(typeNamed('pg_catalog', 'oid'))).what).toContain(
        'holds a value of the type oid, which holds object ids'
      );
    });

    test('says a value made of the type when the value’s own type has no words (a multirange)', () => {
      const multirange = { kind: 'multirange', of: typeNamed('public', 'r') };

      expect(said(holdsOid(multirange)).what).toContain(
        'holds a value made of the type oid, which holds object ids: they mean'
      );
    });

    test.each([
      ['check', 'items_score_check', 'the check items_score_check of public.users'],
      ['constraint', 'items_pkey', 'the constraint items_pkey of public.users'],
      ['index', 'items_name_idx', 'the index items_name_idx of public.users']
    ] as const)('says the %s that holds it, by its name', (part, name, words) => {
      expect(said({ ...holdsOid(), part, name }).what).toStartWith(
        `${words} on production holds a value of the type oid`
      );
    });

    test('says the bound of a partition that holds it', () => {
      expect(said({ ...holdsOid(), part: 'bound', name: null }).what).toStartWith(
        'the bound of the partition public.users on production holds a value of the type oid'
      );
    });

    test('says the replay when the replay holds it, as the migrations wrote it', () => {
      expect(said({ ...holdsOid(), side: 'before' }).what).toStartWith(
        'the default of the column id of public.users in the replay holds a value of the type oid'
      );
    });

    test('marks the types as names, and the example as a command', () => {
      const made = compareProblem(holdsOid(), SNAPSHOTS, 'production');
      const keep = compareProblem(holdsXid(), SNAPSHOTS, 'production');

      expect(made.what).toContainEqual({ text: 'oid', style: 'name' });
      expect(made.next).toContainEqual({ text: 'regclass', style: 'name' });
      expect(made.next).toContainEqual({ text: "'public.users'::regclass", style: 'command' });
      expect(keep.next).toContainEqual({ text: 'xid', style: 'name' });
    });

    test.each([holdsOid(), holdsXid(), holdsAclitem()])(
      'never lets it through: no way to accept it, no deployed commit to pass it by, no report',
      (problem) => {
        const made = said(problem);

        expect(`${made.what} ${made.next}`).not.toMatch(/--accept-danger|--deployed|report it/);
      }
    );

    test('keeps the report-it next step for a definition that is not known', () => {
      expect(said(unreadable({})).next).toBe(
        'report it at https://github.com/bfloo-crew/bfloo/issues, with this message.'
      );
    });
  });

  describe('two servers that write numbers differently', () => {
    test('says what kind of server each is', () => {
      expect(said({ kind: 'byte-order', before: 'little', after: 'big' })).toEqual({
        what: "Bfloo cannot compare the constants of production with the replay's (production is on a big-endian server, the replay on a little-endian server)",
        next: 'report it at https://github.com/bfloo-crew/bfloo/issues, with this message.'
      });
    });

    test('says an order it could not tell', () => {
      expect(said({ kind: 'byte-order', before: 'little', after: 'unknown' }).what).toContain(
        'production is on a server whose byte order Bfloo could not tell, the replay on a little-endian server'
      );
    });
  });

  describe('two servers of two majors', () => {
    test('says both majors', () => {
      expect(said({ kind: 'major', before: 16, after: 17 })).toEqual({
        what: 'Bfloo cannot compare production with the replay (production runs PostgreSQL 17, the replay PostgreSQL 16, and each major stores a definition its own way)',
        next: 'report it at https://github.com/bfloo-crew/bfloo/issues, with this message.'
      });
    });
  });
});
