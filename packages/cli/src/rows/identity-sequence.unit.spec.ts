// `sequenceSide`, `sequenceSetting`, `identitySequencesSql`, `identitySequencesOf`, `lastValueSql`,
// `lastValueOf` and `readSequences` (as of 2026-12-20): the range a sequence's last value is held
// against at both ends and past them, as a `BigInt`; the one query of the catalog, pinned to its
// own names and made of the questions' names alone; what each answer of it is read as (a sequence
// the role may and may not read, one the catalog does not find, a row that is not what the query
// gives); the read of the last value, never through `pg_sequence_last_value` or `pg_sequences`;
// and the reads of a scripted session: the sequences outside their type, the reasons of those
// that cannot be read, and no read after the time is spent. The sequences the target really has,
// held against the real `ALTER COLUMN ... TYPE`, are in `count.integration.spec.ts`

import { describe, expect, test } from 'bun:test';

import type { WatchedRead, WatchedSession } from '@bfloo/database/connection/watched';
import { plain, type Words } from '@bfloo/words';

import type { Narrowing } from '../findings/type-changes.ts';
import { PIN_SEARCH_PATH } from './constants.ts';
import {
  type AskedSequence,
  IDENTITY_SEQUENCE_NOT_UNDERSTOOD,
  type IdentitySequence,
  identitySequencesOf,
  identitySequencesSql,
  LAST_VALUE_NOT_UNDERSTOOD,
  lastValueOf,
  lastValueSql,
  readSequences,
  sequenceSetting,
  sequenceSide
} from './identity-sequence.ts';
import type { NotCounted } from './not-counted.ts';
import { notFitting, tableOf } from './rows.fixtures.ts';
import type { RowQuestion, SequenceRange } from './types.ts';

// The range of `integer`, which a sequence's last value has to be in for a column made one
const INTEGER: SequenceRange = { min: '-2147483648', max: '2147483647' };

// The pair of a bigint made an integer, whose range is `INTEGER`
const BIGINT_TO_INTEGER: Narrowing = { kind: 'range', type: 'integer', ...INTEGER, rounds: false };

// A question about the identity column `id` of `public.users`, whose sequence is to be read
function asking(finding = 0, table = 'users', column = 'id'): AskedSequence {
  const question = notFitting(
    finding,
    tableOf(table),
    column,
    BIGINT_TO_INTEGER,
    null,
    undefined,
    INTEGER
  );
  return { question, range: INTEGER };
}

// The words of the problem an answer of `identitySequencesOf` failed with; none for any other
function problemOf(answer: IdentitySequence | undefined): Words {
  return answer?.found === 'failed' ? answer.problem : [];
}

// A clock of what is left of the time that gives it for the first `reads` calls and none after
function timeSpentAfter(reads: number): () => number {
  let calls = 0;
  return () => (calls++ < reads ? 1000 : 0);
}

// A row of the query for the sequence `public.users_id_seq`, readable unless the parts say not
function sequenceRow(parts: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    finding: 0,
    sequence_namespace: 'public',
    sequence_name: 'users_id_seq',
    can_read: true,
    ...parts
  };
}

describe('sequenceSide', () => {
  const SIDES: [string, 'above' | 'below' | null][] = [
    ['2147483647', null],
    ['-2147483648', null],
    ['0', null],
    ['2147483648', 'above'],
    ['3000000000', 'above'],
    ['-2147483649', 'below'],
    ['9223372036854775807', 'above'],
    ['-9223372036854775808', 'below']
  ];

  test.each(SIDES)('says a last value of %s is %s of the range of integer', (value, side) => {
    expect(sequenceSide(value, INTEGER)).toBe(side);
  });

  test('holds a value that no number holds exactly against a range, as a BigInt', () => {
    const range = { min: '-9223372036854775808', max: '9223372036854775806' };

    expect(sequenceSide('9223372036854775806', range)).toBeNull();
    expect(sequenceSide('9223372036854775807', range)).toBe('above');
  });
});

describe('sequenceSetting', () => {
  test('says lower for a value above the type and higher for one below it', () => {
    expect(sequenceSetting('3000000000', BIGINT_TO_INTEGER)).toBe('lower');
    expect(sequenceSetting('-3000000000', BIGINT_TO_INTEGER)).toBe('higher');
  });

  test.each([
    ['a value that fits', '5', BIGINT_TO_INTEGER],
    ['a pair that is no integer range', '3000000000', { kind: 'text', type: 'integer' } as const],
    ['no pair at all', '3000000000', null]
  ])('throws, as a bug of what made the record, for %s', (_what, value, narrowing) => {
    expect(() => sequenceSetting(value, narrowing)).toThrow(/no integer range/);
  });
});

describe('identitySequencesSql', () => {
  test('pins the search path first and asks for the column by its schema, table and name', () => {
    const sql = identitySequencesSql([asking().question]);

    expect(sql.startsWith(PIN_SEARCH_PATH)).toBe(true);
    expect(sql).toContain("(0, E'public', E'users', E'id')");
  });

  test('asks every question in one statement, each by its finding', () => {
    const sql = identitySequencesSql([asking(3).question, asking(7, 'orders', 'number').question]);

    expect(sql).toContain("(3, E'public', E'users', E'id'), (7, E'public', E'orders', E'number')");
  });

  test('writes a name that needs escaping as an escape string, never as part of the statement', () => {
    const question = asking(0, "o'brien\\", 'user id').question;

    const sql = identitySequencesSql([question]);

    expect(sql).toContain(String.raw`E'o''brien\\'`);
    expect(sql).toContain("E'user id'");
  });

  test('finds the sequence the column owns as an identity, and what the role may do with it', () => {
    const sql = identitySequencesSql([asking().question]);

    expect(sql).toContain("d.deptype = 'i'");
    expect(sql).toContain("sc.relkind = 'S'");
    expect(sql).toContain("pg_catalog.has_schema_privilege(s.relnamespace, 'USAGE')");
    expect(sql).toContain("pg_catalog.has_sequence_privilege(s.oid, 'SELECT')");
    expect(sql).toContain("d.classid = 'pg_catalog.pg_class'::pg_catalog.regclass");
    expect(sql).toContain("d.refclassid = 'pg_catalog.pg_class'::pg_catalog.regclass");
  });

  test('writes every catalog it reads with its schema', () => {
    const sql = identitySequencesSql([asking().question]);

    expect(sql.match(/\b(?:FROM|JOIN) (?!\(|pg_catalog\.)\w+/g)).toBeNull();
  });

  test('reads no table and no sequence, only the catalog', () => {
    const sql = identitySequencesSql([asking().question]);

    expect(sql).not.toMatch(/FROM (?:ONLY )?public\./);
    expect(sql).not.toContain('last_value');
  });

  test('throws when there is no question, a bug of the caller', () => {
    expect(() => identitySequencesSql([])).toThrow('at least one question');
  });
});

describe('identitySequencesOf', () => {
  test('reads the sequence a question has, and that the role may read it', () => {
    const answer = identitySequencesOf([asking().question], [sequenceRow()]);

    expect(answer.get(0)).toEqual({
      found: 'sequence',
      sequence: { namespace: 'public', name: 'users_id_seq' },
      readable: true
    });
  });

  test('says when the role may not read it', () => {
    const answer = identitySequencesOf([asking().question], [sequenceRow({ can_read: false })]);

    expect(answer.get(0)).toMatchObject({ found: 'sequence', readable: false });
  });

  test('gives each question its own sequence by its finding', () => {
    const rows = [
      sequenceRow({ finding: 4, sequence_name: 'orders_number_seq' }),
      sequenceRow({ finding: 2 })
    ];

    const answer = identitySequencesOf([asking(2).question, asking(4, 'orders').question], rows);

    expect(answer.get(2)).toMatchObject({ sequence: { name: 'users_id_seq' } });
    expect(answer.get(4)).toMatchObject({ sequence: { name: 'orders_number_seq' } });
  });

  test.each([
    ['a row with no sequence', [sequenceRow({ sequence_namespace: null, sequence_name: null })]],
    ['no row at all', []]
  ])('fails, naming the column, for %s', (_what, rows) => {
    const answer = identitySequencesOf([asking().question], rows);

    expect(answer.get(0)).toMatchObject({ found: 'failed' });
    expect(plain(problemOf(answer.get(0)))).toBe(
      'public.users.id has no identity sequence on the target'
    );
  });

  test.each([
    ['a finding that is no number', { finding: '0' }],
    ['a name that is no text', { sequence_name: 7 }],
    ['a right that is no boolean', { can_read: 'yes' }]
  ])('fails every question when a row holds %s', (_what, parts) => {
    const answer = identitySequencesOf(
      [asking(0).question, asking(1, 'orders').question],
      [sequenceRow(parts), sequenceRow({ finding: 1 })]
    );

    const failed = { found: 'failed' as const, problem: IDENTITY_SEQUENCE_NOT_UNDERSTOOD };

    expect([...answer]).toEqual([
      [0, failed],
      [1, failed]
    ]);
  });
});

describe('lastValueSql', () => {
  test('reads the last value of the sequence itself, as text', () => {
    const sql = lastValueSql({ namespace: 'public', name: 'users_id_seq' });

    expect(sql).toBe('SELECT last_value::pg_catalog.text AS last_value FROM public.users_id_seq');
  });

  test('quotes a name that needs it', () => {
    const sql = lastValueSql({ namespace: 'My Schema', name: 'Users_id_seq' });

    expect(sql).toEndWith('FROM "My Schema"."Users_id_seq"');
  });

  test('never uses the functions that give NULL for a value never handed out', () => {
    const sql = lastValueSql({ namespace: 'public', name: 'users_id_seq' });

    expect(sql).not.toContain('pg_sequence_last_value');
    expect(sql).not.toContain('pg_sequences');
  });
});

describe('lastValueOf', () => {
  test.each([['3000000000'], ['-3000000000'], ['0'], ['9223372036854775807']])(
    'reads one row of %s as the value',
    (value) => {
      expect(lastValueOf([{ last_value: value }])).toBe(value);
    }
  );

  test.each([
    ['no row', []],
    ['two rows', [{ last_value: '1' }, { last_value: '2' }]],
    ['a value that is no text', [{ last_value: 3 }]],
    ['a NULL', [{ last_value: null }]],
    ['a value that is no whole number', [{ last_value: '1.5' }]],
    ['no last_value', [{ other: '1' }]]
  ])('reads %s as not understood', (_what, rows) => {
    expect(lastValueOf(rows)).toBeUndefined();
  });
});

// What a scripted session did: each statement it was asked and the limits of each
interface Reads {
  statements: string[];
}

// A session that answers the catalog's query with `catalog` and a sequence's read with what
// `values` gives for its name (a read that gave no rows for a name it lacks); never connects
function sessionOf(
  catalog: WatchedRead,
  values: Record<string, WatchedRead>
): { session: WatchedSession; reads: Reads } {
  const reads: Reads = { statements: [] };
  const session: WatchedSession = {
    read: async (sql) => {
      reads.statements.push(sql);
      if (sql.includes('has_sequence_privilege')) return catalog;
      const name = /FROM \w+\.(\w+)$/.exec(sql)?.[1] ?? '';
      return values[name] ?? { rows: [{ last_value: '1' }] };
    },
    close: async () => {}
  };
  return { session, reads };
}

// What `readSequences` did for a script: the values outside their type, and the reason each
// question that was not counted was given, by finding
async function readBy(
  asked: AskedSequence[],
  script: { catalog: WatchedRead; values?: Record<string, WatchedRead>; left?: () => number }
) {
  const { session, reads } = sessionOf(script.catalog, script.values ?? {});
  const given = new Map<number, NotCounted>();
  const notCounted = (read: unknown): NotCounted =>
    typeof read === 'object' && read !== null && 'gaveWay' in read
      ? { reason: 'gave_way', over: false }
      : { reason: 'failed', problem: ['the connection failed'], over: true };
  const outside = await readSequences(session, asked, {
    left: script.left ?? (() => 1000),
    limits: () => ({ statementMillis: 1000, lockMillis: 1000 }),
    notCounted,
    give: (question: RowQuestion, why) => given.set(question.finding, why)
  });
  return { outside, given, reads };
}

describe('readSequences', () => {
  test('gives the last value of a sequence outside its type, as text', async () => {
    const { outside, given } = await readBy([asking()], {
      catalog: { rows: [sequenceRow()] },
      values: { users_id_seq: { rows: [{ last_value: '3000000000' }] } }
    });

    expect(outside).toEqual(new Map([[0, '3000000000']]));
    expect(given.size).toBe(0);
  });

  test('gives a value below the type too', async () => {
    const { outside } = await readBy([asking()], {
      catalog: { rows: [sequenceRow()] },
      values: { users_id_seq: { rows: [{ last_value: '-2147483649' }] } }
    });

    expect(outside).toEqual(new Map([[0, '-2147483649']]));
  });

  test.each([['2147483647'], ['-2147483648'], ['1']])(
    'gives nothing for a sequence at %s, which fits',
    async (value) => {
      const { outside, given } = await readBy([asking()], {
        catalog: { rows: [sequenceRow()] },
        values: { users_id_seq: { rows: [{ last_value: value }] } }
      });

      expect(outside.size).toBe(0);
      expect(given.size).toBe(0);
    }
  );

  test('reads nothing when there is nothing asked', async () => {
    const { outside, reads } = await readBy([], { catalog: { rows: [] } });

    expect(outside.size).toBe(0);
    expect(reads.statements).toEqual([]);
  });

  test('reads the catalog once for all, then each sequence by a read of its own', async () => {
    const asked = [asking(0), asking(1, 'orders', 'number')];
    const rows = [sequenceRow(), sequenceRow({ finding: 1, sequence_name: 'orders_number_seq' })];

    const { reads } = await readBy(asked, { catalog: { rows } });

    expect(reads.statements).toHaveLength(3);
    expect(reads.statements[1]).toBe(
      'SELECT last_value::pg_catalog.text AS last_value FROM public.users_id_seq'
    );
    expect(reads.statements[2]).toEndWith('FROM public.orders_number_seq');
  });

  test('says no_read_right, naming the sequence, and reads none of its value', async () => {
    const { outside, given, reads } = await readBy([asking()], {
      catalog: { rows: [sequenceRow({ can_read: false })] }
    });

    expect(outside.size).toBe(0);
    expect(given.get(0)).toMatchObject({ reason: 'no_read_right', over: false });
    expect(plain(given.get(0)?.problem ?? [])).toBe(
      "the gate's role may not read the sequence public.users_id_seq"
    );
    expect(reads.statements).toHaveLength(1);
  });

  test('counts the other questions when one sequence may not be read', async () => {
    const rows = [sequenceRow({ can_read: false }), sequenceRow({ finding: 1 })];

    const { outside, given } = await readBy([asking(0), asking(1, 'orders')], {
      catalog: { rows },
      values: { users_id_seq: { rows: [{ last_value: '3000000000' }] } }
    });

    expect(given.has(0)).toBe(true);
    expect(given.has(1)).toBe(false);
    expect(outside).toEqual(new Map([[1, '3000000000']]));
  });

  test('says failed, with words, for a sequence the catalog does not find', async () => {
    const { given } = await readBy([asking()], {
      catalog: { rows: [sequenceRow({ sequence_namespace: null })] }
    });

    expect(given.get(0)).toMatchObject({ reason: 'failed', over: false });
    expect(plain(given.get(0)?.problem ?? [])).toBe(
      'public.users.id has no identity sequence on the target'
    );
  });

  test('says failed for a last value that is not understood', async () => {
    const { outside, given } = await readBy([asking()], {
      catalog: { rows: [sequenceRow()] },
      values: { users_id_seq: { rows: [] } }
    });

    expect(outside.size).toBe(0);
    expect(given.get(0)).toEqual({
      reason: 'failed',
      problem: LAST_VALUE_NOT_UNDERSTOOD,
      over: false
    });
  });

  test('gives every question the reason of a catalog read that gave no rows', async () => {
    const { given, reads } = await readBy([asking(0), asking(1, 'orders')], {
      catalog: { gaveWay: true }
    });

    expect([...given]).toEqual([
      [0, { reason: 'gave_way', over: false }],
      [1, { reason: 'gave_way', over: false }]
    ]);
    expect(reads.statements).toHaveLength(1);
  });

  test('gives the reason of a read of a value that gave no rows, and no value', async () => {
    const { outside, given } = await readBy([asking()], {
      catalog: { rows: [sequenceRow()] },
      values: { users_id_seq: { gaveWay: true } }
    });

    expect(outside.size).toBe(0);
    expect(given.get(0)).toEqual({ reason: 'gave_way', over: false });
  });

  test('gives the reason of a session that can be read no more to every question after it', async () => {
    const rows = [sequenceRow(), sequenceRow({ finding: 1, sequence_name: 'orders_seq' })];
    const lost: WatchedRead = { problem: { what: ['connection lost'] }, code: undefined };

    const { given, reads } = await readBy([asking(0), asking(1, 'orders')], {
      catalog: { rows },
      values: { users_id_seq: lost }
    });

    expect(given.get(0)).toMatchObject({ reason: 'failed', over: true });
    expect(given.get(1)).toMatchObject({ reason: 'failed', over: true });
    expect(reads.statements).toHaveLength(2);
  });

  test('says time_limit and reads nothing when no time is left', async () => {
    const { outside, given, reads } = await readBy([asking(0), asking(1, 'orders')], {
      catalog: { rows: [] },
      left: () => 0
    });

    expect(outside.size).toBe(0);
    expect([...given.values()]).toEqual([
      { reason: 'time_limit', over: false },
      { reason: 'time_limit', over: false }
    ]);
    expect(reads.statements).toEqual([]);
  });

  test('says time_limit for the sequences left when the time is spent after the catalog', async () => {
    const { given, reads } = await readBy([asking()], {
      catalog: { rows: [sequenceRow()] },
      left: timeSpentAfter(1)
    });

    expect(given.get(0)).toEqual({ reason: 'time_limit', over: false });
    expect(reads.statements).toHaveLength(1);
  });
});
