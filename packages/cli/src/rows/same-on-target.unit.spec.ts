// `sameOnTargetSql`, `sameOnTargetOf` and `readSameOnTarget`: the one read that asks the target
// how it compares each key place (the path pinned for it, each class and collation by its owner,
// a schema or an extension, and its name, every name a literal) and whether it has each object a
// print refers to (a function or operator by its signature and its candidates as a set, a type or
// a collation by its name), the answer read as what each question comes to (grouped, a class,
// collation or object the target lacks, other candidates, an equality the count cannot follow, an
// answer not understood), and the read given the session's answers (as of 2026-12-11)

import { describe, expect, test } from 'bun:test';

import type { WatchedRead, WatchedSession } from '@bfloo/database/connection/watched';
import { plain } from '@bfloo/words';

import type { PrintedReference } from '../snapshot/types.ts';
import {
  duplicates,
  keyColumn,
  keyExpression,
  namedKeyPart,
  pointing,
  tableOf
} from './rows.fixtures.ts';
import {
  readSameOnTarget,
  type SameOnTarget,
  sameOnTargetOf,
  sameOnTargetSql
} from './same-on-target.ts';

// A row of the query for a key place the target compares as the head does: `text_ops` and the
// default collation; each field can be overridden by its column's name
function row(finding: number, parts: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    kind: 'key',
    finding,
    place: 0,
    class_found: true,
    input_type: 'text',
    same_equality: true,
    collation_found: true,
    collation: 'pg_catalog."default"',
    object_found: null,
    same_candidates: null,
    is_volatile: null,
    ...parts
  };
}

// A row of the query for an object a print refers to that the target has as the replay named it;
// each field can be overridden by its column's name
function referenceRow(
  finding: number,
  place: number,
  parts: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    kind: 'reference',
    finding,
    place,
    class_found: null,
    input_type: null,
    same_equality: null,
    collation_found: null,
    collation: null,
    object_found: true,
    same_candidates: true,
    is_volatile: false,
    ...parts
  };
}

// A function a print refers to, `public.normalize(text)`, with the candidates the replay found
const NORMALIZE: PrintedReference = {
  catalog: 'function',
  schema: 'public',
  name: 'normalize',
  signature: 'public."normalize"(text)',
  candidates: ['public."normalize"(text)']
};

// An operator a print refers to
const CONTAINS: PrintedReference = {
  catalog: 'operator',
  schema: 'public',
  name: '###',
  signature: 'public.###(integer,integer)',
  candidates: ['public.###(integer,integer)', 'public.###(text,text)']
};

// A type a print refers to
const EMAIL_TYPE: PrintedReference = {
  catalog: 'type',
  schema: 'public',
  name: 'email_t',
  signature: 'public.email_t',
  candidates: null
};

// A collation a print refers to
const CI_COLLATION: PrintedReference = {
  catalog: 'collation',
  schema: 'public',
  name: 'ci',
  signature: 'public.ci',
  candidates: null
};

// A key over `normalize(code)` that refers to the given objects, in order
function normalizing(...references: PrintedReference[]) {
  return duplicates(0, tableOf('users'), [keyExpression('public."normalize"(code)')], {
    references
  });
}

// What `sameOnTargetOf` says of one question, its words as a string
function shown(same: SameOnTarget | undefined): unknown {
  return same === undefined || same.found === 'same'
    ? same
    : { ...same, problem: plain(same.problem) };
}

// A key over `code` of a class of `public` and a collation of an extension
const CUSTOM = duplicates(0, tableOf('codes'), [
  keyColumn('code', {
    operatorClass: namedKeyPart('operator-class', 'ci_ops', { schema: 'public' }),
    collation: namedKeyPart('collation', 'ci', { extension: 'icu_ext' })
  })
]);

describe('sameOnTargetSql', () => {
  test('is one query that sets no path of its own, so a type outside pg_catalog is printed with its schema', () => {
    const sql = sameOnTargetSql([duplicates(0, tableOf('orders'), ['number'])]);

    expect(sql).not.toContain('SET LOCAL');
    expect(sql.startsWith('WITH asked')).toBe(true);
    expect(sql).toContain('format_type(cls.opcintype, -1) END AS input_type');
  });

  test('prints the input type with no length given, so char and bit are never cast to a length of 1', () => {
    // `format_type(oid, NULL)` writes `character` and `bit`, which a cast reads as `char(1)` and
    // `bit(1)` and cuts a longer value to; `-1` writes `bpchar` and `"bit"`, which a cast leaves be
    // (the integration spec of the count runs both against a server)
    const sql = sameOnTargetSql([duplicates(0, tableOf('orders'), ['number'])]);

    expect(sql).not.toContain('format_type(cls.opcintype, NULL)');
  });

  test('asks one row for each key column: its class and collation by owner and name', () => {
    const sql = sameOnTargetSql([
      duplicates(0, tableOf('orders'), ['number', keyColumn('n', { collation: null })]),
      CUSTOM
    ]);

    expect(sql).toContain(
      "VALUES (0, 0, E'pg_catalog', NULL::text, E'text_ops', E'pg_catalog', NULL::text, E'default'), (0, 1, E'pg_catalog', NULL::text, E'text_ops', NULL::text, NULL::text, NULL::text), (0, 0, E'public', NULL::text, E'ci_ops', NULL::text, E'icu_ext', E'ci')"
    );
    expect(sql).toMatch(/ORDER BY finding, kind, place$/);
  });

  test('asks nothing of references for a key that refers to none, and so stays the read it was', () => {
    const sql = sameOnTargetSql([duplicates(0, tableOf('orders'), ['number'])]);

    expect(sql).not.toContain('refs');
    expect(sql).not.toContain('UNION ALL');
  });

  test('asks for each reference its place in its question: what it is, its schema, name, signature and candidates', () => {
    const sql = sameOnTargetSql([normalizing(NORMALIZE, CONTAINS, EMAIL_TYPE)]);

    expect(sql).toContain(
      `VALUES (0, 0, E'function', E'public', E'normalize', E'public."normalize"(text)', ARRAY[E'public."normalize"(text)']::text[]), (0, 1, E'operator', E'public', E'###', E'public.###(integer,integer)', ARRAY[E'public.###(integer,integer)', E'public.###(text,text)']::text[]), (0, 2, E'type', E'public', E'email_t', E'public.email_t', NULL::text[])`
    );
  });

  test('computes the target’s signatures with the SQL the snapshot computes them with', () => {
    const sql = sameOnTargetSql([normalizing(NORMALIZE, CONTAINS)]);

    // Both by `format_type` of each argument type, under the path pinned for the read
    expect(sql).toContain('FROM pg_proc c JOIN pg_namespace pn ON pn.oid = c.pronamespace');
    expect(sql).toContain('FROM pg_operator c JOIN pg_namespace pn ON pn.oid = c.oprnamespace');
    expect(sql).toContain('pg_catalog.format_type(a.type, NULL)');
    expect(sql).toContain("THEN 'NONE'");
  });

  test('finds the target’s candidates by schema and name, and compares them with the replay’s as sets', () => {
    const sql = sameOnTargetSql([normalizing(NORMALIZE)]);

    expect(sql).toContain('WHERE pn.nspname = refs.schema AND c.proname = refs.name');
    expect(sql).toContain('target.names @> refs.candidates AND target.names <@ refs.candidates');
  });

  test('finds a type and a collation by schema and name, a collation of the database’s encoding or of any', () => {
    const sql = sameOnTargetSql([normalizing(EMAIL_TYPE, CI_COLLATION)]);

    expect(sql).toContain('WHERE pn.nspname = refs.schema AND t.typname = refs.name');
    expect(sql).toContain('WHERE pn.nspname = refs.schema AND c.collname = refs.name');
    expect(sql).toContain('c.collencoding IN (-1, (SELECT encoding FROM pg_database');
  });

  test('is one statement, with every name a literal', () => {
    const odd: PrintedReference = {
      ...NORMALIZE,
      name: "x'; DROP TABLE t; --",
      signature: 'public."x\'; DROP TABLE t; --"(text)',
      candidates: ['public."x\'; DROP TABLE t; --"(text)']
    };

    const sql = sameOnTargetSql([normalizing(odd)]);

    expect(sql.split(';\n')).toHaveLength(1);
    expect(sql).toContain(String.raw`E'x''; DROP TABLE t; --'`);
  });

  test('asks nothing of a schema or an object the target lacks that could fail the read: it only reads names from the catalog', () => {
    const sql = sameOnTargetSql([normalizing(NORMALIZE)]);

    expect(sql).not.toContain('::regproc');
    expect(sql).not.toContain('::regtype');
    expect(sql).not.toContain('to_regclass');
  });

  test('finds a class of btree, by its schema or by the extension it is a member of', () => {
    const sql = sameOnTargetSql([CUSTOM]);

    expect(sql).toContain("am.amname = 'btree'");
    expect(sql).toContain("d.classid = 'pg_opclass'::regclass");
    expect(sql).toContain("d.classid = 'pg_collation'::regclass");
    expect(sql).toContain("d.deptype = 'e'");
  });

  test('compares the class’s equality with that of the default btree class of its input type', () => {
    const sql = sameOnTargetSql([CUSTOM]);

    expect(sql).toContain('o.amopstrategy = 3');
    expect(sql).toContain('d.opcdefault AND d.opcintype = cls.opcintype');
    // A class whose input type has no default class has no operator to compare with: that is an
    // equality the count cannot follow (`false`), never an answer that is not a boolean (`NULL`)
    expect(sql).toContain('coalesce(eqop.opr = deflt.opr, false) AS same_equality');
  });

  test('writes the collation as quote_ident writes its schema and name', () => {
    expect(sameOnTargetSql([CUSTOM])).toContain(
      "quote_ident(coll.nspname) || '.' || quote_ident(coll.collname)"
    );
  });

  test('writes every name as an escape string literal', () => {
    const odd = duplicates(0, tableOf('t'), [
      keyColumn('c', {
        operatorClass: namedKeyPart('operator-class', "x'); DROP TABLE t; --", { schema: 'a\\b' })
      })
    ]);

    expect(sameOnTargetSql([odd])).toContain(
      String.raw`(0, 0, E'a\\b', NULL::text, E'x''); DROP TABLE t; --'`
    );
  });

  test('refuses no key place, which a caller never asks of the catalog', () => {
    expect(() => sameOnTargetSql([])).toThrow('at least one key place');
  });
});

describe('sameOnTargetOf', () => {
  test('gives each key column as the target groups it: its input type and its collation', () => {
    const question = duplicates(0, tableOf('codes'), ['code', 'n']);

    const same = sameOnTargetOf(
      [question],
      [
        row(0, { input_type: 'public.citext', collation: 'public.ci' }),
        row(0, { place: 1, input_type: null, collation: null })
      ],
      'production'
    );

    expect(same.get(0)).toEqual({
      found: 'same',
      grouped: [
        {
          source: { kind: 'column', column: 'code' },
          inputType: 'public.citext',
          collation: 'public.ci'
        },
        { source: { kind: 'column', column: 'n' }, inputType: null, collation: null }
      ]
    });
  });

  test('gives an expression as the print the question holds, grouped as its class says', () => {
    const question = normalizing(NORMALIZE);

    const same = sameOnTargetOf([question], [row(0), referenceRow(0, 0)], 'production');

    expect(same.get(0)).toEqual({
      found: 'same',
      grouped: [
        {
          source: { kind: 'expression', expression: 'public."normalize"(code)' },
          inputType: 'text',
          collation: 'pg_catalog."default"'
        }
      ]
    });
  });

  test('names an expression, not a column, when its class’s equality differs', () => {
    const same = sameOnTargetOf([normalizing()], [row(0, { same_equality: false })], 'production');

    expect(shown(same.get(0))).toEqual({
      found: 'differs',
      reason: 'operator_class',
      problem:
        'the expression public."normalize"(code) uses pg_catalog.text_ops, whose equality the count cannot follow'
    });
  });

  test('says not_same, naming the function by its signature, for one the target lacks', () => {
    const same = sameOnTargetOf(
      [normalizing(NORMALIZE)],
      [row(0), referenceRow(0, 0, { object_found: false })],
      'production'
    );

    expect(shown(same.get(0))).toEqual({
      found: 'differs',
      reason: 'not_same',
      problem: 'production has no public.normalize(text)'
    });
  });

  test('says not_same, naming the function, for one whose candidates are not the replay’s', () => {
    const same = sameOnTargetOf(
      [normalizing(NORMALIZE)],
      [row(0), referenceRow(0, 0, { same_candidates: false })],
      'production'
    );

    expect(shown(same.get(0))).toEqual({
      found: 'differs',
      reason: 'not_same',
      problem: 'production has another public.normalize'
    });
  });

  test('names an operator with its argument types when the target lacks it, and by name alone when it has others', () => {
    const lacking = sameOnTargetOf(
      [normalizing(CONTAINS)],
      [row(0), referenceRow(0, 0, { object_found: false })],
      'production'
    );
    const other = sameOnTargetOf(
      [normalizing(CONTAINS)],
      [row(0), referenceRow(0, 0, { same_candidates: false })],
      'production'
    );

    expect([lacking, other].map((same) => shown(same.get(0)))).toMatchObject([
      { problem: 'production has no public.###(integer,integer)' },
      { problem: 'production has another public.###' }
    ]);
  });

  test('names a type and a collation by schema and name when the target lacks them', () => {
    const lacking = { object_found: false };

    const type = sameOnTargetOf(
      [normalizing(EMAIL_TYPE)],
      [row(0), referenceRow(0, 0, lacking)],
      'production'
    );
    const collation = sameOnTargetOf(
      [normalizing(CI_COLLATION)],
      [row(0), referenceRow(0, 0, lacking)],
      'staging'
    );

    expect([type, collation].map((same) => shown(same.get(0)))).toMatchObject([
      { problem: 'production has no public.email_t' },
      { problem: 'staging has no public.ci' }
    ]);
  });

  test('names the first object in the references’ order that differs', () => {
    const same = sameOnTargetOf(
      [normalizing(NORMALIZE, CONTAINS, EMAIL_TYPE)],
      [
        row(0),
        referenceRow(0, 0),
        referenceRow(0, 1, { same_candidates: false }),
        referenceRow(0, 2, { object_found: false })
      ],
      'production'
    );

    expect(shown(same.get(0))).toMatchObject({ problem: 'production has another public.###' });
  });

  test('says not_same, naming the function, for one that is volatile and PostgreSQL’s or an extension’s', () => {
    const same = sameOnTargetOf(
      [normalizing(NORMALIZE)],
      [row(0), referenceRow(0, 0, { is_volatile: true })],
      'production'
    );

    expect(shown(same.get(0))).toEqual({
      found: 'differs',
      reason: 'not_same',
      problem: 'public.normalize(text) is volatile, which a count would run on every row'
    });
  });

  test('says a missing or another function before it says a volatile one, for one object', () => {
    const same = sameOnTargetOf(
      [normalizing(NORMALIZE)],
      [row(0), referenceRow(0, 0, { same_candidates: false, is_volatile: true })],
      'production'
    );

    expect(shown(same.get(0))).toMatchObject({
      problem: 'production has another public.normalize'
    });
  });

  test('says a missing function before it says another, for one object', () => {
    const same = sameOnTargetOf(
      [normalizing(NORMALIZE)],
      [row(0), referenceRow(0, 0, { object_found: false, same_candidates: false })],
      'production'
    );

    expect(shown(same.get(0))).toMatchObject({
      problem: 'production has no public.normalize(text)'
    });
  });

  test('says a class the target lacks before an object it lacks', () => {
    const same = sameOnTargetOf(
      [normalizing(NORMALIZE)],
      [row(0, { class_found: false }), referenceRow(0, 0, { object_found: false })],
      'production'
    );

    expect(shown(same.get(0))).toMatchObject({ problem: 'production has no pg_catalog.text_ops' });
  });

  test('says failed for a key whose references have fewer rows than the question lists', () => {
    const same = sameOnTargetOf(
      [normalizing(NORMALIZE, EMAIL_TYPE)],
      [row(0), referenceRow(0, 0)],
      'p'
    );

    expect(shown(same.get(0))).toMatchObject({ found: 'failed' });
  });

  test('drops a row that is no key and no reference, which leaves its question short of one', () => {
    const same = sameOnTargetOf(
      [normalizing(NORMALIZE)],
      [row(0), { ...referenceRow(0, 0), kind: 'other' }],
      'p'
    );

    expect(shown(same.get(0))).toMatchObject({ found: 'failed' });
  });

  test.each([
    ['same_candidates', { same_candidates: null }],
    ['is_volatile', { is_volatile: null }]
  ])('drops a reference row whose %s is not a boolean', (_, flags) => {
    const same = sameOnTargetOf([normalizing(NORMALIZE)], [row(0), referenceRow(0, 0, flags)], 'p');

    expect(shown(same.get(0))).toMatchObject({ found: 'failed' });
  });

  test('says not_same, naming the class and the environment, for a class the target lacks', () => {
    const same = sameOnTargetOf([CUSTOM], [row(0, { class_found: false })], 'production');

    expect(shown(same.get(0))).toEqual({
      found: 'differs',
      reason: 'not_same',
      problem: 'production has no public.ci_ops'
    });
  });

  test('says not_same, naming the collation, for a collation the target lacks', () => {
    const lacking = { collation_found: false, collation: null };

    expect(shown(sameOnTargetOf([CUSTOM], [row(0, lacking)], 'staging').get(0))).toEqual({
      found: 'differs',
      reason: 'not_same',
      problem: 'staging has no ci of the extension icu_ext'
    });
  });

  test('says operator_class, naming the column and the class, for an equality that differs', () => {
    const same = sameOnTargetOf([CUSTOM], [row(0, { same_equality: false })], 'production');

    expect(shown(same.get(0))).toEqual({
      found: 'differs',
      reason: 'operator_class',
      problem: 'code uses public.ci_ops, whose equality the count cannot follow'
    });
  });

  test('says the first column’s reason, column by column in key order', () => {
    const question = duplicates(0, tableOf('t'), ['a', 'b']);

    const same = sameOnTargetOf(
      [question],
      [row(0, { same_equality: false }), row(0, { place: 1, class_found: false })],
      'production'
    );

    expect(same.get(0)).toMatchObject({ found: 'differs', reason: 'operator_class' });
  });

  test('says a class the target lacks before an equality, in one column', () => {
    const lacking = { class_found: false, same_equality: false, collation_found: false };

    // The class is named, not the collation, which is lacking too
    expect(shown(sameOnTargetOf([CUSTOM], [row(0, lacking)], 'production').get(0))).toEqual({
      found: 'differs',
      reason: 'not_same',
      problem: 'production has no public.ci_ops'
    });
  });

  test('says failed for a key whose rows are fewer than its columns, or not what the query gives', () => {
    const two = duplicates(0, tableOf('t'), ['a', 'b']);
    const one = duplicates(1, tableOf('u'), ['a']);

    const same = sameOnTargetOf([two, one], [row(0), row(1, { same_equality: 'yes' })], 'prod');

    expect([0, 1].map((finding) => shown(same.get(finding)))).toEqual([
      {
        found: 'failed',
        problem: "the server's answer to how the key is compared was not understood"
      },
      {
        found: 'failed',
        problem: "the server's answer to how the key is compared was not understood"
      }
    ]);
  });
});

// A foreign key over `customer_id` whose equality is an operator of `public`, `public.###`
function keyedBy(...references: PrintedReference[]) {
  return pointing(0, tableOf('orders'), ['customer_id'], tableOf('customers'), { references });
}

describe('sameOnTargetSql and sameOnTargetOf, a foreign key (as of 2026-12-12)', () => {
  test('asks for the equality operator the key refers to, and no key place', () => {
    const sql = sameOnTargetSql([keyedBy(CONTAINS)]);

    expect(sql).toContain(
      `VALUES (0, 0, E'operator', E'public', E'###', E'public.###(integer,integer)', ARRAY[E'public.###(integer,integer)', E'public.###(text,text)']::text[])`
    );
    expect(sql).not.toContain('keys AS');
  });

  test('says same, with no key grouped, when the target has the operator as the replay named it', () => {
    const same = sameOnTargetOf([keyedBy(CONTAINS)], [referenceRow(0, 0)], 'production');

    expect(same.get(0)).toEqual({ found: 'same', grouped: [] });
  });

  test('says not_same, naming the operator, for one the target lacks', () => {
    const same = sameOnTargetOf(
      [keyedBy(CONTAINS)],
      [referenceRow(0, 0, { object_found: false })],
      'production'
    );

    expect(shown(same.get(0))).toEqual({
      found: 'differs',
      reason: 'not_same',
      problem: 'production has no public.###(integer,integer)'
    });
  });

  test('says failed for a key whose operator the answer has no row for', () => {
    expect(shown(sameOnTargetOf([keyedBy(CONTAINS)], [], 'production').get(0))).toEqual({
      found: 'failed',
      problem: "the server's answer to how the key is compared was not understood"
    });
  });
});

describe('readSameOnTarget', () => {
  // A session whose reads give what the test says, and that records the statements it was given
  function sessionGiving(answer: WatchedRead): { session: WatchedSession; asked: string[] } {
    const asked: string[] = [];
    return {
      asked,
      session: {
        read: async (sql) => {
          asked.push(sql);
          return answer;
        },
        close: async () => {}
      }
    };
  }

  test('asks the catalog once, and reads its rows as what each question comes to', async () => {
    const questions = [duplicates(0, tableOf('orders'), ['number'])];
    const { session, asked } = sessionGiving({ rows: [row(0)] });

    const answered = await readSameOnTarget(
      session,
      questions,
      { statementMillis: 1000, lockMillis: 1000 },
      'production'
    );

    expect(asked).toEqual([sameOnTargetSql(questions)]);
    expect(answered).toEqual({
      same: new Map([
        [
          0,
          {
            found: 'same',
            grouped: [
              {
                source: { kind: 'column', column: 'number' },
                inputType: 'text',
                collation: 'pg_catalog."default"'
              }
            ]
          }
        ]
      ])
    });
  });

  test('gives back a read that gave no rows, for the caller to turn into a reason', async () => {
    const { session } = sessionGiving({ gaveWay: true });

    const answered = await readSameOnTarget(
      session,
      [duplicates(0, tableOf('orders'), ['number'])],
      { statementMillis: 1000, lockMillis: 1000 },
      'production'
    );

    expect(answered).toEqual({ unanswered: { gaveWay: true } });
  });
});
