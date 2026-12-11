// Whether the target compares a unique key's values as the head's index does, asked once before any
// count of duplicates, in one read-only query of the catalog (as of 2026-12-11): each key column's
// operator class and collation found on the target by the names the head's snapshot gives them, the
// class's input type, whether its equality is the one of its input type's default class, and the
// collation's qualified name. The SQL is built apart from the run

import type { ReadLimits, WatchedSession } from '@bfloo/database/connection/watched';
import { asName, say, type Words } from '@bfloo/words';

import { escapedLiteral } from '../lib/sql-names.ts';
import type { NamedIdentity } from '../snapshot/types.ts';
import type { Unanswered } from './not-counted.ts';
import type { DuplicateQuestion, GroupedKey } from './types.ts';

/**
 * What the target answered of one question about duplicates: how its key is grouped, or why the
 * count cannot follow the key. Three outcomes, told by `found`.
 *
 * | `found`     | Means                                                                                                  |
 * | ----------- | ------------------------------------------------------------------------------------------------------ |
 * | `'same'`    | Every key column's class and collation are on the target, the class's equality the default class's     |
 * | `'differs'` | The target lacks a class or a collation (`not_same`), or a class's equality differs (`operator_class`) |
 * | `'failed'`  | The answer was not one row per key column, as the query gives                                          |
 */
export type SameOnTarget =
  | {
      /** The count can be made. */
      found: 'same';
      /** The key's columns in key order, as the count groups them. */
      grouped: GroupedKey[];
    }
  | {
      /** The count must not be made. */
      found: 'differs';
      /** Why, as the record says it. */
      reason: 'not_same' | 'operator_class';
      /** What differs, in words for the text, after `not counted:`. */
      problem: Words;
    }
  | {
      /** The answer could not be read. */
      found: 'failed';
      /** What is wrong, in words for the text. */
      problem: Words;
    };

// An identity's owner as two literals, the schema's and the extension's, one of them `NULL`
function ownerLiterals(identity: NamedIdentity): [string, string] {
  return 'schema' in identity.owner
    ? [escapedLiteral(identity.owner.schema), 'NULL::text']
    : ['NULL::text', escapedLiteral(identity.owner.extension)];
}

// An identity as a person reads it: `public.ci_ops`, or `citext_ops of the extension citext`
function identityWords(identity: NamedIdentity): Words {
  return 'schema' in identity.owner
    ? say`${asName(`${identity.owner.schema}.${identity.name}`)}`
    : say`${asName(identity.name)} of the extension ${asName(identity.owner.extension)}`;
}

// The test that an object of a catalog belongs to the owner a row of `asked` gives: its schema by
// name, or the extension it is a member of (`pg_depend`, `deptype` `e`)
function ownedBy(catalog: string, object: string, schema: string, extension: string): string {
  return `(n.nspname = asked.${schema} OR EXISTS (
      SELECT FROM pg_depend d JOIN pg_extension e ON e.oid = d.refobjid
      WHERE d.classid = '${catalog}'::regclass AND d.objid = ${object}
        AND d.refclassid = 'pg_extension'::regclass AND d.deptype = 'e'
        AND e.extname = asked.${extension}))`;
}

/**
 * Writes the one read that asks the target how it compares the keys of the questions (as of
 * 2026-12-11): the search path set to `pg_catalog, pg_temp` for the read's own transaction
 * (`SET LOCAL`), so a type outside `pg_catalog` is printed with its schema, then one query of the
 * catalog. The type is printed with the length given as `-1` (none), as `format_type(oid, NULL)`
 * writes `bpchar` as `character` and `bit` as `bit`, which a cast reads as `char(1)` and `bit(1)`
 * and cuts a longer value to, where `-1` writes `bpchar` and `"bit"`, which cast to nothing. Each key column's operator class is found by its owner (a schema, or the extension it is
 * a member of), its name and the method `btree`; its collation by its owner and name, of the
 * database's encoding or of any. Each name is an escape string literal (`escapedLiteral`), and no
 * other value is in it. No table of the target is read.
 *
 * One row for each key column, ordered by the question's finding and the column's place:
 *
 * | Column            | Holds                                                                                       |
 * | ----------------- | ------------------------------------------------------------------------------------------- |
 * | `finding`         | The question's finding                                                                      |
 * | `place`           | The column's place in the key, from 0                                                       |
 * | `class_found`     | Whether the target has the operator class                                                   |
 * | `input_type`      | The class's input type (`format_type(opcintype, -1)`); `NULL` for none or a polymorphic one |
 * | `same_equality`   | Whether the class's equality (btree strategy 3) is the default class's own; false for none  |
 * | `collation_found` | Whether the target has the collation; true for a column with none                           |
 * | `collation`       | The collation as `quote_ident(schema).quote_ident(name)`; `NULL` for none                   |
 *
 * @param questions - The questions about duplicates, at least one, none `unasked`.
 * @returns The read: a `SET LOCAL` and the query, without a closing `;`.
 * @throws {Error} When there is no key column to ask about: a bug of the caller.
 */
export function sameOnTargetSql(questions: readonly DuplicateQuestion[]): string {
  // 1. Each key column as a list of values: the finding, its place, the class's owner and name,
  // the collation's owner and name (`NULL` for none)
  const asked = questions.flatMap(({ finding, columns }) =>
    columns.map(({ operatorClass, collation }, place) => {
      const classOwner = ownerLiterals(operatorClass);
      const collationOwner =
        collation === null ? ['NULL::text', 'NULL::text'] : ownerLiterals(collation);
      const collationName = collation === null ? 'NULL::text' : escapedLiteral(collation.name);
      return `(${[finding, place, ...classOwner, escapedLiteral(operatorClass.name), ...collationOwner, collationName].join(', ')})`;
    })
  );
  if (asked.length === 0) {
    throw new Error('sameOnTargetSql needs at least one key column to ask the catalog about.');
  }

  // 2. The path pinned for the read, then each class and collation found by its owner and name,
  // the class's equality beside that of the default class of its input type
  return `SET LOCAL search_path = pg_catalog, pg_temp;
WITH asked (finding, place, class_schema, class_extension, class_name, collation_schema, collation_extension, collation_name) AS (
  VALUES ${asked.join(', ')}
)
SELECT
  asked.finding,
  asked.place,
  cls.oid IS NOT NULL AS class_found,
  CASE WHEN cls.oid IS NULL OR intype.typtype = 'p' THEN NULL ELSE format_type(cls.opcintype, -1) END AS input_type,
  coalesce(eqop.opr = deflt.opr, false) AS same_equality,
  asked.collation_name IS NULL OR coll.oid IS NOT NULL AS collation_found,
  CASE WHEN coll.oid IS NULL THEN NULL ELSE quote_ident(coll.nspname) || '.' || quote_ident(coll.collname) END AS collation
FROM asked
LEFT JOIN LATERAL (
  SELECT opc.oid, opc.opcintype, opc.opcfamily, opc.opcmethod
  FROM pg_opclass opc
  JOIN pg_am am ON am.oid = opc.opcmethod AND am.amname = 'btree'
  JOIN pg_namespace n ON n.oid = opc.opcnamespace
  WHERE opc.opcname = asked.class_name
    AND ${ownedBy('pg_opclass', 'opc.oid', 'class_schema', 'class_extension')}
  ORDER BY opc.oid
  LIMIT 1
) cls ON true
LEFT JOIN pg_type intype ON intype.oid = cls.opcintype
LEFT JOIN LATERAL (
  SELECT o.amopopr AS opr
  FROM pg_amop o
  WHERE o.amopfamily = cls.opcfamily AND o.amopmethod = cls.opcmethod AND o.amopstrategy = 3
    AND o.amoplefttype = cls.opcintype AND o.amoprighttype = cls.opcintype
  LIMIT 1
) eqop ON true
LEFT JOIN LATERAL (
  SELECT o.amopopr AS opr
  FROM pg_opclass d
  JOIN pg_amop o
    ON o.amopfamily = d.opcfamily AND o.amopmethod = d.opcmethod AND o.amopstrategy = 3
    AND o.amoplefttype = d.opcintype AND o.amoprighttype = d.opcintype
  WHERE d.opcmethod = cls.opcmethod AND d.opcdefault AND d.opcintype = cls.opcintype
  LIMIT 1
) deflt ON true
LEFT JOIN LATERAL (
  SELECT c.oid, n.nspname, c.collname
  FROM pg_collation c
  JOIN pg_namespace n ON n.oid = c.collnamespace
  WHERE c.collname = asked.collation_name
    AND c.collencoding IN (-1, (SELECT encoding FROM pg_database WHERE datname = current_database()))
    AND ${ownedBy('pg_collation', 'c.oid', 'collation_schema', 'collation_extension')}
  ORDER BY c.oid
  LIMIT 1
) coll ON true
ORDER BY asked.finding, asked.place`;
}

// What one row of the query says, once it is read as the types it should have
interface KeyAnswer {
  classFound: boolean;
  inputType: string | null;
  sameEquality: boolean;
  collationFound: boolean;
  collation: string | null;
}

// A row of the query read as its types, or undefined when it is not one
function keyAnswerOf(
  row: Record<string, unknown>
): { finding: number; answer: KeyAnswer } | undefined {
  // 1. The finding and the flags, which the query always gives as booleans
  const {
    finding,
    class_found: classFound,
    same_equality: sameEquality,
    collation_found: collationFound
  } = row;
  if (typeof finding !== 'number' || typeof classFound !== 'boolean') return undefined;
  if (typeof sameEquality !== 'boolean' || typeof collationFound !== 'boolean') return undefined;

  // 2. The two names, text or none
  const { input_type: inputType, collation } = row;
  if (inputType !== null && typeof inputType !== 'string') return undefined;
  if (collation !== null && typeof collation !== 'string') return undefined;
  return { finding, answer: { classFound, inputType, sameEquality, collationFound, collation } };
}

// What one question's answer comes to, from the rows of its key columns in key order: the first
// column whose class or collation the target lacks, or whose class's equality differs, says why;
// else every column as the count groups it
function sameOf(
  question: DuplicateQuestion,
  answers: readonly KeyAnswer[] | undefined,
  environment: string
): SameOnTarget {
  // 1. No answer, or not one row for each key column
  const notUnderstood: SameOnTarget = {
    found: 'failed',
    problem: [`the server's answer to how the key is compared was not understood`]
  };
  if (answers?.length !== question.columns.length) return notUnderstood;

  // 2. Each column in key order: what the target lacks, then an equality the count cannot follow
  const grouped: GroupedKey[] = [];
  const target = asName(environment);
  for (const [at, key] of question.columns.entries()) {
    const answer = answers[at];
    if (answer === undefined) return notUnderstood;
    if (!answer.classFound) {
      const problem = say`${target} has no ${identityWords(key.operatorClass)}`;
      return { found: 'differs', reason: 'not_same', problem };
    }
    if (!answer.collationFound && key.collation !== null) {
      const problem = say`${target} has no ${identityWords(key.collation)}`;
      return { found: 'differs', reason: 'not_same', problem };
    }
    if (!answer.sameEquality) {
      const uses = say`${asName(key.column)} uses ${identityWords(key.operatorClass)}`;
      const problem = say`${uses}, whose equality the count cannot follow`;
      return { found: 'differs', reason: 'operator_class', problem };
    }
    grouped.push({ column: key.column, inputType: answer.inputType, collation: answer.collation });
  }
  return { found: 'same', grouped };
}

/**
 * Reads what the target answered (`sameOnTargetSql`) as how each question's key is grouped, or why
 * it cannot be counted.
 *
 * **Order of the checks,** column by column in key order, the first that holds being the answer:
 * the target lacks the operator class (`not_same`: `production has no public.ci_ops`), it lacks the
 * collation (`not_same`), the class's equality is not that of the default btree class of its input
 * type (`operator_class`: `code uses public.ci_ops, whose equality the count cannot follow`); else
 * `same`, with each column's input type and collation. A question without one row for each key
 * column, or with a row that is not as the query gives, is `failed`.
 *
 * @param questions - What was asked.
 * @param rows - The rows the read gave, as `pg` parses them, in the query's order.
 * @param environment - The environment whose database is the target, which the words name.
 * @returns What each question comes to, by its finding.
 */
export function sameOnTargetOf(
  questions: readonly DuplicateQuestion[],
  rows: readonly Record<string, unknown>[],
  environment: string
): Map<number, SameOnTarget> {
  // 1. Each row read as its types, by its finding, in key order; a row that is not as the query
  // gives is dropped, which leaves its question short of one
  const answers = new Map<number, KeyAnswer[]>();
  for (const row of rows) {
    const read = keyAnswerOf(row);
    if (read !== undefined) {
      answers.set(read.finding, [...(answers.get(read.finding) ?? []), read.answer]);
    }
  }

  // 2. What each question comes to
  return new Map(
    questions.map((question) => [
      question.finding,
      sameOf(question, answers.get(question.finding), environment)
    ])
  );
}

/**
 * Asks the target how it compares the keys of the questions, in one watched read of the session's
 * reading connection ({@link WatchedSession.read}): a read of the catalog, which holds no lock on a
 * table.
 *
 * @param session - The session the counts run in.
 * @param questions - The questions about duplicates, at least one, none `unasked`.
 * @param limits - How long the read may take.
 * @param environment - The environment whose database is the target, which the words name.
 * @returns What each question comes to (`sameOnTargetOf`); or the read that gave no rows, which
 * the caller turns into the reason each of these questions has.
 */
export async function readSameOnTarget(
  session: WatchedSession,
  questions: readonly DuplicateQuestion[],
  limits: ReadLimits,
  environment: string
): Promise<{ same: Map<number, SameOnTarget> } | { unanswered: Unanswered }> {
  const answer = await session.read(sameOnTargetSql(questions), limits);
  return 'rows' in answer
    ? { same: sameOnTargetOf(questions, answer.rows, environment) }
    : { unanswered: answer };
}
