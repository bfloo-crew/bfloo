// The words for each finding code: one plain sentence for a developer reviewing the pull request

import { numericToIntegerLoss } from '../findings/type-changes.ts';
import type {
  EnumFinding,
  EnumFindingCode,
  Finding,
  TableFinding,
  TableFindingCode
} from '../findings/types.ts';
import { constraintFindingSentence } from './constraint-finding-words.ts';
import { fact, factCode } from './finding-facts.ts';
import { indexFindingSentence } from './index-finding-words.ts';
import { columnCode, enumCode, tableCode } from './names.ts';
import { shownDefinition } from './shown-definition.ts';

// The finding's column in a code span with its table; a finding about the table is the table
function subject(finding: TableFinding): string {
  return finding.column === null
    ? tableCode(finding.table)
    : columnCode(finding.table, finding.column);
}

// A partition finding's parent table in a code span
function parentCode(finding: TableFinding): string {
  return tableCode({
    namespace: fact(finding, 'parentNamespace'),
    name: fact(finding, 'parentName')
  });
}

// The digits of a `numeric(10,2)` type: the whole-number digits it holds (10 less 2) and its scale;
// nothing for any other type
function numericDigits(type: string): { whole: number; scale: number } | undefined {
  const match = /^numeric\((\d+),(\d+)\)$/.exec(type);
  const precision = match?.[1];
  const scale = match?.[2];
  if (precision === undefined || scale === undefined) return undefined;
  return { whole: Number(precision) - Number(scale), scale: Number(scale) };
}

// What a type change that can lose data does to a value. A numeric type that loses scale rounds its
// values, and one that holds fewer whole-number digits (or a type bfloo can't read digits from)
// fails the migration on a value that does not fit; a change that does neither says the latter. A
// numeric type made `smallint`, `integer` or `bigint` says each of the two only when it applies
// (`numericToIntegerLoss`)
function dataEffects(before: string, after: string): string[] {
  // 1. A numeric type made an integer type
  const loss = numericToIntegerLoss(before, after);
  if (loss !== null) {
    const effects: string[] = [];
    if (loss.rounds) effects.push('values are rounded');
    if (loss.overflows) effects.push('the migration fails if a value does not fit');
    return effects;
  }

  // 2. Any other change
  const was = numericDigits(before);
  const now = numericDigits(after);
  const effects: string[] = [];
  if (was !== undefined && now !== undefined && now.scale < was.scale) {
    effects.push('values are rounded');
  }
  if (was === undefined || now === undefined || now.whole < was.whole || effects.length === 0) {
    effects.push('the migration fails if a value does not fit');
  }
  return effects;
}

/**
 * What a type change does, from what PostgreSQL does with it: what a row can suffer, and the
 * rewrite and its lock. The effect of the sentence of `type-changed` and of its row in the tree.
 *
 * @param finding - A `type-changed` finding.
 * @returns The effect, without its stop: `values are rounded, and PostgreSQL rewrites the table
 * under a full lock`.
 */
export function typeEffect(finding: TableFinding): string {
  // 1. What a row can suffer
  const effects =
    finding.facts.canLoseData === true
      ? dataEffects(fact(finding, 'before'), fact(finding, 'after'))
      : [];

  // 2. What the table suffers
  if (finding.facts.rewrites === true) {
    effects.push('PostgreSQL rewrites the table under a full lock');
  }

  // 3. The effect: three parts read "A, B, and C", two "A, and B", one as it is
  return effects.length === 0
    ? 'PostgreSQL changes it without rewriting the table'
    : effects.length < 3
      ? effects.join(', and ')
      : `${effects.slice(0, -1).join(', ')}, and ${effects.slice(-1).join('')}`;
}

// The sentence of a type change, from its effect
function typeChanged(finding: TableFinding): string {
  return `${subject(finding)} changes from ${factCode(finding, 'before')} to ${factCode(finding, 'after')}: ${typeEffect(finding)}.`;
}

/**
 * What an identity column added does, by its kind: the part after the colon of the sentence of
 * `identity-added` and of its row in the tree.
 *
 * @param finding - An `identity-added` finding.
 * @returns The kind as PostgreSQL writes it (`ALWAYS`) and what an insert meets, without a stop.
 */
export function identityEffect(finding: TableFinding): { kind: string; effect: string } {
  // What an insert meets: an ALWAYS column refuses a value, a BY DEFAULT one fills a missing one
  const always = fact(finding, 'kind') === 'always';
  return {
    kind: always ? 'ALWAYS' : 'BY DEFAULT',
    effect: always
      ? 'inserts that give it a value are refused'
      : 'PostgreSQL fills it when an insert leaves it out'
  };
}

// The sentence of an identity column added, by its kind
function identityAdded(finding: TableFinding): string {
  const { kind, effect } = identityEffect(finding);
  return `${subject(finding)} becomes an identity column, GENERATED ${kind}: ${effect}.`;
}

/**
 * What a NOT NULL added NOT VALID does, as measured on PostgreSQL 18: the part after the colon of
 * the sentence of `not-null-added-not-valid` and of its row in the tree. No lock is named, as the
 * locks of NOT NULL were not measured.
 */
export const NOT_NULL_NOT_VALID_EFFECT =
  'new rows may not hold NULL, and an update of a row that still holds NULL fails until it holds a value; the rows already there are not checked until it is validated';

// The sentences of the findings about a table or column, one function per code. A `Record` over
// every code, so a code added to the findings without words here is a type error, and a test holds
// each one's sentence
const TABLE_SENTENCES: Record<TableFindingCode, (finding: TableFinding) => string> = {
  'table-dropped': (finding) => `${subject(finding)} is dropped: its data is lost.`,
  'column-dropped': (finding) => `${subject(finding)} is dropped: its data is lost.`,
  'column-replaced': (finding) => {
    const before = fact(finding, 'before');
    const after = fact(finding, 'after');
    // The type's change, told only when the type differs
    const typed =
      before === after
        ? ''
        : `, its type changing from ${factCode(finding, 'before')} to ${factCode(finding, 'after')}`;
    return `${subject(finding)} is dropped and added again${typed}: its data is lost.`;
  },
  'not-null-added': (finding) =>
    `${subject(finding)} gets NOT NULL: the migration fails if any row holds NULL.`,
  'not-null-added-not-valid': (finding) =>
    `${subject(finding)} gets NOT NULL NOT VALID: ${NOT_NULL_NOT_VALID_EFFECT}.`,
  'not-null-validated': (finding) =>
    `${subject(finding)}'s NOT NULL is validated: the migration fails if any row holds NULL.`,
  'type-changed': typeChanged,
  'type-changed-unknown': (finding) =>
    `${subject(finding)} changes from ${factCode(finding, 'before')} to ${factCode(finding, 'after')}: bfloo cannot tell whether this loses data or rewrites the table.`,
  'table-renamed': (finding) => {
    const from = { namespace: finding.table.namespace, name: fact(finding, 'before') };
    return `${tableCode(from)} is renamed to ${subject(finding)}: code that still uses the old name fails.`;
  },
  'table-moved': (finding) => {
    const from = { namespace: fact(finding, 'beforeNamespace'), name: fact(finding, 'beforeName') };
    return `${tableCode(from)} moves to ${tableCode(finding.table)}: code that still uses the old name fails.`;
  },
  'column-renamed': (finding) =>
    `${columnCode(finding.table, fact(finding, 'before'))} is renamed to ${subject(finding)}: code that still uses the old name fails.`,
  'identity-added': identityAdded,
  'identity-removed': (finding) => `${subject(finding)} is no longer an identity column.`,
  'generated-added': (finding) =>
    `${subject(finding)} becomes a generated column, computed from ${factCode(finding, 'expression')}: inserts and updates cannot set it.`,
  'generated-removed': (finding) =>
    `${subject(finding)} is no longer generated from ${factCode(finding, 'expression')}: it keeps its values but is not computed any more.`,
  'default-removed': (finding) =>
    `${subject(finding)} loses its default ${factCode(finding, 'before')}: an insert that leaves it out no longer gets that value.`,
  'partition-detached': (finding) =>
    `${subject(finding)} is detached from ${parentCode(finding)}: its rows stay in ${subject(finding)} and are no longer in ${parentCode(finding)}.`,
  'partition-attached': (finding) =>
    `${subject(finding)} is attached to ${parentCode(finding)} as a partition ${shownDefinition(fact(finding, 'bound'))}: the migration fails if a row of ${subject(finding)} does not fit, and ${subject(finding)} is locked while its rows are checked unless a check constraint already proves they fit.`,
  'partition-bound-changed': (finding) =>
    `${subject(finding)}, a partition of ${parentCode(finding)}, changes its bounds from ${shownDefinition(fact(finding, 'before'))} to ${shownDefinition(fact(finding, 'after'))}: the migration fails if a row of ${subject(finding)} does not fit the new bounds.`
};

// The sentences of the findings about an enum type, one function per code, held as the table's are
const ENUM_SENTENCES: Record<EnumFindingCode, (finding: EnumFinding) => string> = {
  'enum-renamed': (finding) => {
    const from = { namespace: finding.enumType.namespace, name: fact(finding, 'before') };
    return `Enum type ${enumCode(from)} is renamed to ${enumCode(finding.enumType)}: code that still uses the old name fails.`;
  },
  'enum-moved': (finding) => {
    const from = { namespace: fact(finding, 'beforeNamespace'), name: fact(finding, 'beforeName') };
    return `Enum type ${enumCode(from)} moves to ${enumCode(finding.enumType)}: code that still uses the old name fails.`;
  },
  'enum-label-removed': (finding) =>
    `Label ${factCode(finding, 'label')} is removed from enum type ${enumCode(finding.enumType)}: the migration fails if any row still holds it.`,
  'enum-label-renamed': (finding) =>
    `Label ${factCode(finding, 'before')} of enum type ${enumCode(finding.enumType)} is renamed to ${factCode(finding, 'after')}: code that still writes the old label fails.`,
  'enum-labels-reordered': (finding) =>
    `The labels of enum type ${enumCode(finding.enumType)} change order: comparisons and ORDER BY on it follow the new order.`
};

/**
 * Tells one finding as a sentence, naming its table and column, or its enum type, and the facts
 * behind it, with every name and type a team wrote in a code span.
 *
 * @param finding - The finding.
 * @returns The sentence, ended with its stop, on one line.
 */
export function findingSentence(finding: Finding): string {
  // A finding about an enum type has an `enumType` where a table finding has a `table`, and one
  // about a constraint or an index has a `constraint` or an `index` beside its table
  if ('enumType' in finding) return ENUM_SENTENCES[finding.code](finding);
  if ('constraint' in finding) return constraintFindingSentence(finding);
  if ('index' in finding) return indexFindingSentence(finding);
  return TABLE_SENTENCES[finding.code](finding);
}
