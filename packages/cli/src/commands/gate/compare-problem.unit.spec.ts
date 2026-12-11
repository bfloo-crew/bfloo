// `compareProblem`, pure: how the gate says a definition it cannot read (which part, whose, which
// PostgreSQL version, why) and two servers that store numbers differently, each ending with the
// report-it next step (as of 2026-12-10)

import { describe, expect, test } from 'bun:test';

import { plain } from '@bfloo/words';

import type { AcrossProblem, Unreadable } from '../../diff/types.ts';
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
