// Whether the target compares a unique key's values as the head's index does, asked once before any
// count of duplicates, in one read-only query of the catalog (as of 2026-12-11): each key place's
// operator class and collation found on the target by the names the head's snapshot gives them, the
// class's input type, whether its equality is the one of its input type's default class, and the
// collation's qualified name; and, for a key with an expression or a condition, whether each
// function, operator, type and collation its print refers to is on the target as the replay named
// it, a function or an operator with the same candidates; a check's print is asked the same way,
// with no key place (as of 2026-12-12), and so are the equality operators of a foreign key. The SQL
// is built apart from the run

import type { ReadLimits, WatchedSession } from '@bfloo/database/connection/watched';
import { asName, say, type Word, type Words } from '@bfloo/words';

import { escapedLiteral, quoteIdent } from '../lib/sql-names.ts';
import { functionSignature, operatorSignature } from '../snapshot/catalog.ts';
import type { NamedIdentity, PrintedReference } from '../snapshot/types.ts';
import type { Unanswered } from './not-counted.ts';
import type { GroupedKey, KeySource, ReferringQuestion } from './types.ts';

/**
 * What the target answered of one question about duplicates, about a check or about a foreign key:
 * how its key is grouped (none for a check or a foreign key, whose `grouped` is empty), or why the
 * count cannot follow the key, the check or the foreign key's operators. Three outcomes, told by
 * `found`.
 *
 * | `found`     | Means                                                                                                                 |
 * | ----------- | --------------------------------------------------------------------------------------------------------------------- |
 * | `'same'`    | Every key place's class and collation are on the target, the class's equality the default class's, and every object the prints refer to is as the replay named it, none a volatile function of PostgreSQL's or an extension's |
 * | `'differs'` | The target lacks a class, a collation or an object a print refers to, has other candidates for a function or operator name, or calls a volatile function of PostgreSQL's or an extension's (`not_same`); or a class's equality differs (`operator_class`) |
 * | `'failed'`  | The answer was not one row per key place and one per reference, as the query gives                                    |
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

// A key place as a person reads it: a column by its name, an expression by its print
function placeWords(source: KeySource): Words {
  return source.kind === 'column'
    ? say`${asName(source.column)}`
    : say`the expression ${asName(source.expression)}`;
}

// The argument types of a function's or an operator's signature, `(text)`, as the part after its
// quoted schema and name; empty for a type and a collation, whose signature is no more than its name
function argumentsOf(reference: PrintedReference): string {
  if (reference.catalog === 'type' || reference.catalog === 'collation') return '';
  const name = reference.catalog === 'function' ? quoteIdent(reference.name) : reference.name;
  const prefix = `${quoteIdent(reference.schema)}.${name}`;
  return reference.signature.startsWith(prefix) ? reference.signature.slice(prefix.length) : '';
}

// An object a print refers to as a person reads it: `public.normalize(text)`, `public.###(integer,
// integer)`, `public.email_t`, with its schema, its name and, for a function or an operator, its
// argument types
function referenceWords(reference: PrintedReference, named: 'signature' | 'name'): Words {
  const name = `${reference.schema}.${reference.name}`;
  return say`${asName(named === 'name' ? name : `${name}${argumentsOf(reference)}`)}`;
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

// The test that a function, given by its oid, its schema's name and its volatility, is volatile and
// PostgreSQL's own (`pg_catalog`) or a member of an extension (`pg_depend`, `deptype` `e`): a count
// would run it on every row, and its effect is not the team's (as of 2026-12-23). A team's own
// function is not tested: teams often write one with no volatility
function ownVolatile(oid: string, schema: string, volatility: string): string {
  return `${volatility} = 'v' AND (${schema} = 'pg_catalog' OR EXISTS (
          SELECT FROM pg_depend d
          WHERE d.classid = 'pg_proc'::regclass AND d.objid = ${oid}
            AND d.refclassid = 'pg_extension'::regclass AND d.deptype = 'e'))`;
}

// The parts of the read that ask about the objects the prints refer to: the list of what is asked,
// as one more table of values after `asked`, and the rows that answer for it, joined to the key
// rows by `UNION ALL`. Both are empty when no question refers to anything, so a read of plain keys
// is the one it always was
function referencesSql(questions: readonly ReferringQuestion[]): { with: string; select: string } {
  // 1. Each reference as a row of values: the finding, its place in the question's list, what it
  // is, its schema, name and signature, and the candidates the replay found (`NULL` for none)
  const rows = questions.flatMap(({ finding, references }) =>
    references.map((reference, place) => {
      const candidates =
        reference.candidates === null
          ? 'NULL::text[]'
          : `ARRAY[${reference.candidates.map((signature) => escapedLiteral(signature)).join(', ')}]::text[]`;
      const values = [
        finding,
        place,
        escapedLiteral(reference.catalog),
        escapedLiteral(reference.schema),
        escapedLiteral(reference.name),
        escapedLiteral(reference.signature),
        candidates
      ];
      return `(${values.join(', ')})`;
    })
  );
  if (rows.length === 0) return { with: '', select: '' };

  // 2. What the target holds under each schema and name: the signatures of the functions or the
  // operators there (computed as the snapshot computes them), whether it has the type or the
  // collation, and whether the candidates are the same set as the replay's
  return {
    with: `,
refs (finding, place, catalog, schema, name, signature, candidates) AS (
  VALUES ${rows.join(', ')}
)`,
    select: `
UNION ALL
SELECT
  'reference',
  refs.finding,
  refs.place,
  NULL::boolean,
  NULL::text,
  NULL::boolean,
  NULL::boolean,
  NULL::text,
  CASE refs.catalog
    WHEN 'type' THEN EXISTS (
      SELECT FROM pg_type t JOIN pg_namespace pn ON pn.oid = t.typnamespace
      WHERE pn.nspname = refs.schema AND t.typname = refs.name)
    WHEN 'collation' THEN EXISTS (
      SELECT FROM pg_collation c JOIN pg_namespace pn ON pn.oid = c.collnamespace
      WHERE pn.nspname = refs.schema AND c.collname = refs.name
        AND c.collencoding IN (-1, (SELECT encoding FROM pg_database WHERE datname = current_database())))
    ELSE coalesce(refs.signature = ANY(target.names), false)
  END,
  refs.candidates IS NULL OR (target.names @> refs.candidates AND target.names <@ refs.candidates),
  coalesce(refs.signature = ANY(target.volatile_names), false)
FROM refs
CROSS JOIN LATERAL (
  SELECT CASE refs.catalog
    WHEN 'function' THEN ARRAY(
      SELECT ${functionSignature('c')}
      FROM pg_proc c JOIN pg_namespace pn ON pn.oid = c.pronamespace
      WHERE pn.nspname = refs.schema AND c.proname = refs.name)
    WHEN 'operator' THEN ARRAY(
      SELECT ${operatorSignature('c')}
      FROM pg_operator c JOIN pg_namespace pn ON pn.oid = c.oprnamespace
      WHERE pn.nspname = refs.schema AND c.oprname = refs.name)
  END AS names,
  CASE refs.catalog
    WHEN 'function' THEN ARRAY(
      SELECT ${functionSignature('c')}
      FROM pg_proc c JOIN pg_namespace pn ON pn.oid = c.pronamespace
      WHERE pn.nspname = refs.schema AND c.proname = refs.name
        AND ${ownVolatile('c.oid', 'pn.nspname', 'c.provolatile')})
    WHEN 'operator' THEN ARRAY(
      SELECT ${operatorSignature('c')}
      FROM pg_operator c JOIN pg_namespace pn ON pn.oid = c.oprnamespace
      JOIN pg_proc f ON f.oid = c.oprcode JOIN pg_namespace fn ON fn.oid = f.pronamespace
      WHERE pn.nspname = refs.schema AND c.oprname = refs.name
        AND ${ownVolatile('f.oid', 'fn.nspname', 'f.provolatile')})
  END AS volatile_names
) target`
  };
}

/**
 * Writes the one read that asks the target how it compares the keys of the questions (as of
 * 2026-12-11): one query of the catalog, which runs under the search path every read of a server
 * runs under (`readOnly`), so a type outside `pg_catalog` is printed with its schema. The type is
 * printed with the length given as `-1` (none), as `format_type(oid, NULL)` writes `bpchar` as
 * `character` and `bit` as `bit`, which a cast reads as `char(1)` and `bit(1)` and cuts a longer
 * value to, where `-1` writes `bpchar` and `"bit"`, which cast to nothing. Each key place's operator
 * class is found by its owner (a schema, or the extension it is a member of), its name and the
 * method `btree`; its collation by its owner and name, of the database's encoding or of any. Each
 * name is an escape string literal (`escapedLiteral`), and no other value is in it. No table of the
 * target is read.
 *
 * **The references.** A question whose key has an expression or a condition lists what the prints
 * refer to (`DuplicateQuestion.references`), and so does a question about a check, which has no key
 * place (`CheckQuestion.references`, as of 2026-12-12), and one about a foreign key, whose
 * references are its equality operators (`ForeignKeyQuestion.references`, as of 2026-12-12); the
 * same query asks, for each, whether the target has it as the replay named it: a function or an
 * operator by its schema, name and `signature`, computed on the target by the snapshot's own SQL
 * (`functionSignature`, `operatorSignature`), and its `candidates` (every function or operator of
 * that schema and name, every kind) the same set as the target's; a type or a collation by its
 * schema and name. The target's lists are read by
 * name from `pg_proc`, `pg_operator`, `pg_type` and `pg_collation`, which every role may read, and
 * a schema or an object the target lacks gives no row to find, never an error.
 *
 * One row for each key place and one for each reference, ordered by the question's finding, the
 * kind (`key` before `reference`) and the place; the columns a kind has no answer for are `NULL`:
 *
 * | Column            | Holds                                                                                       |
 * | ----------------- | ------------------------------------------------------------------------------------------- |
 * | `kind`            | `key` for a key place, `reference` for an object a print refers to                          |
 * | `finding`         | The question's finding                                                                      |
 * | `place`           | The key place's, or the reference's, place in its list, from 0                              |
 * | `class_found`     | Whether the target has the operator class (key)                                             |
 * | `input_type`      | The class's input type (`format_type(opcintype, -1)`); `NULL` for none or a polymorphic one |
 * | `same_equality`   | Whether the class's equality (btree strategy 3) is the default class's own; false for none  |
 * | `collation_found` | Whether the target has the collation; true for a place with none                            |
 * | `collation`       | The collation as `quote_ident(schema).quote_ident(name)`; `NULL` for none                   |
 * | `object_found`    | Whether the target has the object by its schema, name and signature (reference)             |
 * | `same_candidates` | Whether the target's candidates are the replay's, as sets; true for a type and a collation  |
 * | `is_volatile`     | Whether the function (or the operator's function) is volatile and PostgreSQL's or an extension's (reference) |
 *
 * @param questions - The questions about duplicates, about a check or about a foreign key, at least
 * one, none `unasked`.
 * @returns The read: the one query, without a closing `;`.
 * @throws {Error} When there is no key place and no reference to ask about: a bug of the caller.
 */
export function sameOnTargetSql(questions: readonly ReferringQuestion[]): string {
  // 1. Each key column as a list of values: the finding, its place, the class's owner and name,
  // the collation's owner and name (`NULL` for none); a check and a foreign key have none
  const asked = questions.flatMap((question) =>
    question.counted !== 'duplicate'
      ? []
      : question.columns.map(({ operatorClass, collation }, place) => {
          const classOwner = ownerLiterals(operatorClass);
          const collationOwner =
            collation === null ? ['NULL::text', 'NULL::text'] : ownerLiterals(collation);
          const collationName = collation === null ? 'NULL::text' : escapedLiteral(collation.name);
          const values = [
            question.finding,
            place,
            ...classOwner,
            escapedLiteral(operatorClass.name),
            ...collationOwner,
            collationName
          ];
          return `(${values.join(', ')})`;
        })
  );
  const references = referencesSql(questions);
  if (asked.length === 0 && references.with === '') {
    throw new Error(
      'sameOnTargetSql needs at least one key place or reference to ask the catalog about.'
    );
  }

  // 2. The key places as a table of values, none at all for checks and foreign keys alone (a table
  // of no row, whose columns have their types from the casts)
  const none =
    'SELECT NULL::int, NULL::int, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text WHERE false';
  const places = asked.length === 0 ? none : `VALUES ${asked.join(', ')}`;

  // 3. Each class and collation found by its owner and name, the class's equality beside that of
  // the default class of its input type, and each reference found by its schema and name
  return `WITH asked (finding, place, class_schema, class_extension, class_name, collation_schema, collation_extension, collation_name) AS (
  ${places}
)${references.with}
SELECT
  'key' AS kind,
  asked.finding,
  asked.place,
  cls.oid IS NOT NULL AS class_found,
  CASE WHEN cls.oid IS NULL OR intype.typtype = 'p' THEN NULL ELSE format_type(cls.opcintype, -1) END AS input_type,
  coalesce(eqop.opr = deflt.opr, false) AS same_equality,
  asked.collation_name IS NULL OR coll.oid IS NOT NULL AS collation_found,
  CASE WHEN coll.oid IS NULL THEN NULL ELSE quote_ident(coll.nspname) || '.' || quote_ident(coll.collname) END AS collation,
  NULL::boolean AS object_found,
  NULL::boolean AS same_candidates,
  NULL::boolean AS is_volatile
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
) coll ON true${references.select}
ORDER BY finding, kind, place`;
}

// What one row of the query says, once it is read as the types it should have
interface KeyAnswer {
  classFound: boolean;
  inputType: string | null;
  sameEquality: boolean;
  collationFound: boolean;
  collation: string | null;
}

// What one row of a reference says: whether the target has the object, whether its candidates
// are the replay's, and whether it is a volatile function (or an operator of one) of PostgreSQL or
// of an extension
interface ReferenceAnswer {
  found: boolean;
  sameCandidates: boolean;
  volatile: boolean;
}

// What a question's rows came to, each kind in the order of its places
interface Answers {
  keys: KeyAnswer[];
  references: ReferenceAnswer[];
}

// A row of the query read as its types, a key's or a reference's by its `kind`, or undefined when it
// is not one
function answerOf(
  row: Record<string, unknown>
):
  | { finding: number; kind: 'key'; answer: KeyAnswer }
  | { finding: number; kind: 'reference'; answer: ReferenceAnswer }
  | undefined {
  // 1. The finding, which the query always gives as a number, and the kind of the row
  const { finding, kind } = row;
  if (typeof finding !== 'number') return undefined;

  // 2. A reference: whether the object is there and its candidates the same
  if (kind === 'reference') {
    const { object_found: found, same_candidates: sameCandidates, is_volatile: isVolatile } = row;
    if (typeof found !== 'boolean' || typeof sameCandidates !== 'boolean') return undefined;
    if (typeof isVolatile !== 'boolean') return undefined;
    return { finding, kind, answer: { found, sameCandidates, volatile: isVolatile } };
  }

  // 3. A key place: the flags, which the query always gives as booleans
  const {
    class_found: classFound,
    same_equality: sameEquality,
    collation_found: collationFound
  } = row;
  if (kind !== 'key' || typeof classFound !== 'boolean') return undefined;
  if (typeof sameEquality !== 'boolean' || typeof collationFound !== 'boolean') return undefined;

  // 4. The two names, text or none
  const { input_type: inputType, collation } = row;
  if (inputType !== null && typeof inputType !== 'string') return undefined;
  if (collation !== null && typeof collation !== 'string') return undefined;
  return {
    finding,
    kind,
    answer: { classFound, inputType, sameEquality, collationFound, collation }
  };
}

// The first object a print refers to that the target lacks, has other candidates for or has as a
// volatile function of PostgreSQL's or an extension's, in the references' order, as words;
// undefined when the target has every one as the replay named it and none is volatile
function referenceDifferenceOf(
  references: readonly PrintedReference[],
  answers: readonly ReferenceAnswer[],
  target: Word
): Words | undefined {
  for (const [at, reference] of references.entries()) {
    const answer = answers[at];
    if (answer === undefined) continue;
    if (!answer.found) return say`${target} has no ${referenceWords(reference, 'signature')}`;
    if (!answer.sameCandidates)
      return say`${target} has another ${referenceWords(reference, 'name')}`;
    if (answer.volatile)
      return say`${referenceWords(reference, 'signature')} is volatile, which a count would run on every row`;
  }
  return undefined;
}

// What one question's answer comes to, from the rows of its key places in key order and of its
// references: the first place whose class or collation the target lacks, or whose class's equality
// differs, says why; then the first reference the target lacks or has other candidates for; else
// every place as the count groups it
function sameOf(
  question: ReferringQuestion,
  answers: Answers | undefined,
  environment: string
): SameOnTarget {
  // 1. No answer, or not one row for each key place and each reference; a check and a foreign key
  // have no key place
  const notUnderstood: SameOnTarget = {
    found: 'failed',
    problem: [`the server's answer to how the key is compared was not understood`]
  };
  const columns = question.counted === 'duplicate' ? question.columns : [];
  if (
    answers?.keys.length !== columns.length ||
    answers.references.length !== question.references.length
  ) {
    return notUnderstood;
  }

  // 2. Each place in key order: what the target lacks, then an equality the count cannot follow
  const grouped: GroupedKey[] = [];
  const target = asName(environment);
  for (const [at, key] of columns.entries()) {
    const answer = answers.keys[at];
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
      const uses = say`${placeWords(key.source)} uses ${identityWords(key.operatorClass)}`;
      const problem = say`${uses}, whose equality the count cannot follow`;
      return { found: 'differs', reason: 'operator_class', problem };
    }
    grouped.push({
      source: key.source,
      inputType: answer.inputType,
      collation: answer.collation
    });
  }

  // 3. What the prints refer to, which the target must have as the replay named it
  const problem = referenceDifferenceOf(question.references, answers.references, target);
  if (problem !== undefined) return { found: 'differs', reason: 'not_same', problem };
  return { found: 'same', grouped };
}

/**
 * Reads what the target answered (`sameOnTargetSql`) as how each question's key is grouped, or why
 * it cannot be counted.
 *
 * **Order of the checks,** place by place in key order, the first that holds being the answer:
 * the target lacks the operator class (`not_same`: `production has no public.ci_ops`), it lacks the
 * collation (`not_same`), the class's equality is not that of the default btree class of its input
 * type (`operator_class`: `code uses public.ci_ops, whose equality the count cannot follow`); then,
 * in the order of the question's references, an object the target lacks by its signature
 * (`not_same`: `production has no public.normalize(text)`) or a function or operator name whose
 * candidates are not the replay's (`not_same`: `production has another public.normalize`) or a
 * function (or an operator's function) that is volatile and PostgreSQL's own or an extension's
 * (`not_same`: `pg_catalog.random() is volatile, which a count would run on every row`; a team's
 * own function is never refused for this, as teams often write one with no volatility); else
 * `same`, with each place's input type and collation. A question without one row for each key
 * place and each reference, or with a row that is not as the query gives, is `failed`.
 *
 * @param questions - What was asked.
 * @param rows - The rows the read gave, as `pg` parses them, in the query's order.
 * @param environment - The environment whose database is the target, which the words name.
 * @returns What each question comes to, by its finding.
 */
export function sameOnTargetOf(
  questions: readonly ReferringQuestion[],
  rows: readonly Record<string, unknown>[],
  environment: string
): Map<number, SameOnTarget> {
  // 1. Each row read as its types, by its finding and its kind, in the order of its places; a row
  // that is not as the query gives is dropped, which leaves its question short of one
  const answers = new Map<number, Answers>();
  for (const row of rows) {
    const read = answerOf(row);
    if (read === undefined) continue;
    const held = answers.get(read.finding) ?? { keys: [], references: [] };
    if (read.kind === 'key') {
      held.keys.push(read.answer);
    } else {
      held.references.push(read.answer);
    }
    answers.set(read.finding, held);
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
 * @param questions - The questions about duplicates, about a check or about a foreign key, at least
 * one, none `unasked`.
 * @param limits - How long the read may take.
 * @param environment - The environment whose database is the target, which the words name.
 * @returns What each question comes to (`sameOnTargetOf`); or the read that gave no rows, which
 * the caller turns into the reason each of these questions has.
 */
export async function readSameOnTarget(
  session: WatchedSession,
  questions: readonly ReferringQuestion[],
  limits: ReadLimits,
  environment: string
): Promise<{ same: Map<number, SameOnTarget> } | { unanswered: Unanswered }> {
  const answer = await session.read(sameOnTargetSql(questions), limits);
  return 'rows' in answer
    ? { same: sameOnTargetOf(questions, answer.rows, environment) }
    : { unanswered: answer };
}
