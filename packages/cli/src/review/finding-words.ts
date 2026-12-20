// The words for each finding code: one plain sentence for a developer reviewing the pull request

import { typeWords } from '../diff/type-words.ts';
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
import { inlineCode } from './inline-code.ts';
import { columnCode, enumCode, tableCode } from './names.ts';
import { partitionNames, partitionsPhrase } from './partition-words.ts';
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

// What a type change of a virtual column does, measured on PostgreSQL 18.7
// (`snapshot/postgres-18.integration.spec.ts`): it stores no data, so the table is not rewritten
// and no value is lost
const VIRTUAL_TYPE_EFFECT = 'it stores no data, so nothing is rewritten or lost';

/**
 * What a column dropped does when it was virtual: the part after the colon of the sentence of
 * `column-dropped` and of its row in the tree, for a column that stored no data.
 */
export const DROPPED_VIRTUAL_EFFECT =
  'it stores no data, so none is lost, but code that still reads it fails';

/**
 * What a column replaced does when the column dropped was virtual: what follows `dropped and
 * added again` in the sentence of `column-replaced` and in its row in the tree, up to the stop.
 *
 * @param finding - A `column-replaced` finding of a column that was virtual.
 * @param show - How a type or an expression is shown: in a code span for the sentence, as the
 * report's marks show it for the tree.
 * @returns ` the same: it stores no data, so none is lost` for a virtual column of the same type
 * and expression, else the changes, each only when true (the type, then the expression, or that
 * the new column is stored or plain), and why a read of it gives something else.
 */
export function virtualReplacedTail(finding: TableFinding, show: (text: string) => string): string {
  // 1. The facts: the types, the expressions (empty for a column that is not generated)
  const before = fact(finding, 'before');
  const after = fact(finding, 'after');
  const beforeExpression = fact(finding, 'beforeExpression');
  const afterExpression = fact(finding, 'afterExpression');
  const afterVirtual = finding.facts.afterVirtual === true;

  // 2. The same column again: virtual, of the same type and expression
  if (afterVirtual && before === after && beforeExpression === afterExpression) {
    return ' the same: it stores no data, so none is lost';
  }

  // 3. Another: what changed, in the order the type, then what the column is now
  const changes: string[] = [];
  if (before !== after) changes.push(`, its type changing from ${show(before)} to ${show(after)}`);
  if (afterExpression === '') {
    changes.push(', now a plain column');
  } else if (!afterVirtual) {
    changes.push(', now a stored generated column');
  } else if (afterExpression !== beforeExpression) {
    changes.push(`, computed from ${show(afterExpression)} instead of ${show(beforeExpression)}`);
  }
  return `${changes.join('')}: it stored no data, so none is lost, but what a read of it gives changes`;
}

/**
 * Whether a finding is about a column the migration adds, as against one that already exists: the
 * finding's own changes tell, a `column-added` change for a new column and a `column-changed` one
 * for an existing one (`addedFindings` and `changedFindings` in `findings/rules.ts`). A finding
 * read with no changes is told as an existing column.
 *
 * @param finding - A table finding.
 * @returns `true` when one of its changes adds the column.
 */
export function isNewColumn(finding: TableFinding): boolean {
  return finding.changes.some((change) => change.type === 'column-added');
}

/**
 * The expression a column that gets NOT NULL is computed from: the part after `NOT NULL` of the
 * sentence of `not-null-added` (and `not-null-added-not-valid`) and of its row in the tree, up to
 * the colon.
 *
 * @param finding - A `not-null-added` or `not-null-added-not-valid` finding.
 * @param show - How an expression is shown, as in {@link virtualReplacedTail}.
 * @returns `, computed from (a + 1)` for a generated column, empty for any other.
 */
export function computedFrom(finding: TableFinding, show: (text: string) => string): string {
  const expression = fact(finding, 'expression');
  return expression === '' ? '' : `, computed from ${show(expression)}`;
}

/**
 * What a NOT NULL added to a column does: the part after the colon of the sentence of
 * `not-null-added`. A generated column fails on a row that computes NULL; a new column with no
 * default is empty in every row already there, unless the migration fills it first (the Bfloo CLI
 * sees only the structure before and after); an existing column fails on a row that holds NULL.
 *
 * @param finding - A `not-null-added` finding.
 * @param table - The finding's table as the report shows it.
 * @returns What fails, without its stop.
 */
export function notNullAddedEffect(finding: TableFinding, table: string): string {
  if (fact(finding, 'expression') !== '') return 'the migration fails if any row computes NULL';
  return isNewColumn(finding)
    ? `the migration fails if ${table} has any row, unless it fills the column itself`
    : 'the migration fails if any row holds NULL';
}

/**
 * What a virtual column's expression changed does: the part after the colon of the sentence of
 * `generated-changed` and of its row in the tree.
 *
 * @param finding - A `generated-changed` finding.
 * @returns That nothing is rewritten and every read gives the new value, and for a NOT NULL
 * column that the migration fails if a row computes NULL, without a stop.
 */
export function generatedChangedEffect(finding: TableFinding): string {
  const effect =
    'it stores no data, so nothing is rewritten, and every read gives the new value at once';
  return finding.facts.notNull === true
    ? `${effect}; as it is NOT NULL, the migration fails if a row computes NULL`
    : effect;
}

/**
 * What a column that stops being generated does: the part after the colon of the sentence of
 * `generated-removed` and of its row in the tree. A stored column keeps its values; a virtual one
 * had none to keep.
 *
 * @param finding - A `generated-removed` finding.
 * @returns The effect, without its stop.
 */
export function generatedRemovedEffect(finding: TableFinding): string {
  return finding.facts.virtual === true
    ? 'it was virtual and stored no values'
    : 'it keeps its values but is not computed any more';
}

/**
 * What a type change does, from what PostgreSQL does with it: what a row can suffer, and the
 * rewrite and its lock. The effect of the sentence of `type-changed` and of its row in the tree.
 *
 * @param finding - A `type-changed` finding.
 * @returns The effect, without its stop: `values are rounded, and PostgreSQL rewrites the table
 * under a full lock`; for a virtual column (the fact `virtual`), that it stores no data so nothing
 * is rewritten or lost, and when the fact `readsCanFail` is true, that a read of it fails where a
 * row computes a value the new type cannot hold, and when the fact `notNull` is true too, that an
 * insert or update of such a row fails as well.
 */
export function typeEffect(finding: TableFinding): string {
  // 1. A virtual column stores nothing, so nothing is rewritten or lost; a later read can fail, and
  // a write too when it is NOT NULL
  if (finding.facts.virtual === true) {
    if (finding.facts.readsCanFail !== true) return VIRTUAL_TYPE_EFFECT;
    const readFails = `${VIRTUAL_TYPE_EFFECT}, but a read of it fails where a row computes a value the new type cannot hold`;
    // A NOT NULL one computes the value on a write too, so the write of such a row fails
    return finding.facts.notNull === true
      ? `${readFails}; as it is NOT NULL, an insert or update of such a row fails too`
      : readFails;
  }

  // 2. What a row can suffer
  const effects =
    finding.facts.canLoseData === true
      ? dataEffects(fact(finding, 'before'), fact(finding, 'after'))
      : [];

  // 3. What the table suffers
  if (finding.facts.rewrites === true) {
    effects.push('PostgreSQL rewrites the table under a full lock');
  }

  // 4. The effect: three parts read "A, B, and C", two "A, and B", one as it is
  return effects.length === 0
    ? 'PostgreSQL changes it without rewriting the table'
    : effects.length < 3
      ? effects.join(', and ')
      : `${effects.slice(0, -1).join(', ')}, and ${effects.slice(-1).join('')}`;
}

/**
 * A type change's side in words: the type, with the types under its domain when the finding holds
 * them (`beforeOver`, `afterOver`), each name shown by `show`.
 *
 * @param finding - A `type-changed` or `type-changed-unknown` finding.
 * @param side - `before` or `after`.
 * @param show - How each type name is shown.
 * @returns `public.d (over integer)`, or the type alone for a finding with no base.
 */
export function typeFactWords(
  finding: TableFinding,
  side: 'before' | 'after',
  show: (name: string) => string
): string {
  // The base is a fact that is text, absent or null for a type with none (a record from elsewhere)
  const over = finding.facts[`${side}Over`];
  return typeWords(fact(finding, side), typeof over === 'string' ? over : null, show);
}

// The sentence of a type change, from its effect: a virtual column's names its type, as it stores
// no values to change
function typeChanged(finding: TableFinding): string {
  const verb = finding.facts.virtual === true ? "'s type changes" : ' changes';
  return `${subject(finding)}${verb} from ${typeFactWords(finding, 'before', inlineCode)} to ${typeFactWords(finding, 'after', inlineCode)}: ${typeEffect(finding)}.`;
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

/**
 * What a NOT NULL added says after the column's name, for the sentence of `not-null-added` and
 * `not-null-added-not-valid` and for their row in the tree: a new column is `added as NOT NULL`
 * (`without a default`, or `computed from` its expression), an existing one `gets NOT NULL`.
 *
 * @param finding - A `not-null-added` or `not-null-added-not-valid` finding.
 * @param show - How an expression is shown, as in {@link virtualReplacedTail}.
 * @param table - The finding's table as the report shows it.
 * @returns Whether the column is new, which the sentence's `is` goes before, and the words, without
 * a stop.
 */
export function notNullAddedWords(
  finding: TableFinding,
  show: (text: string) => string,
  table: string
): { added: boolean; words: string } {
  // 1. What the NOT NULL is, and what it does
  const notValid = finding.code === 'not-null-added-not-valid';
  const constraint = notValid ? 'NOT NULL NOT VALID' : 'NOT NULL';
  const effect = notValid ? NOT_NULL_NOT_VALID_EFFECT : notNullAddedEffect(finding, table);

  // 2. An existing column gets it
  const added = isNewColumn(finding);
  const computed = computedFrom(finding, show);
  if (!added) return { added, words: `gets ${constraint}${computed}: ${effect}` };

  // 3. A new column is added with it: computed from its expression, or with no default
  const how = computed === '' ? ' without a default' : computed;
  return { added, words: `added as ${constraint}${how}: ${effect}` };
}

// The sentence of a NOT NULL added, from its words: `is` goes before a column added
function notNullAdded(finding: TableFinding): string {
  const { added, words } = notNullAddedWords(finding, inlineCode, tableCode(finding.table));
  return `${subject(finding)} ${added ? 'is ' : ''}${words}.`;
}

// The sentences of the findings about a table or column, one function per code. A `Record` over
// every code, so a code added to the findings without words here is a type error, and a test holds
// each one's sentence
const TABLE_SENTENCES: Record<TableFindingCode, (finding: TableFinding) => string> = {
  'table-dropped': (finding) =>
    finding.partitions.length === 0
      ? `${subject(finding)} is dropped: its data is lost.`
      : `${subject(finding)} is dropped with its ${partitionsPhrase(finding.partitions.length)}: its data is lost.`,
  'column-dropped': (finding) =>
    finding.facts.virtual === true
      ? `${subject(finding)} is dropped: ${DROPPED_VIRTUAL_EFFECT}.`
      : `${subject(finding)} is dropped: its data is lost.`,
  'column-replaced': (finding) => {
    // A column that was virtual stored no data
    if (finding.facts.virtual === true) {
      return `${subject(finding)} is dropped and added again${virtualReplacedTail(finding, inlineCode)}.`;
    }
    const before = fact(finding, 'before');
    const after = fact(finding, 'after');
    // The type's change, told only when the type differs
    const typed =
      before === after
        ? ''
        : `, its type changing from ${factCode(finding, 'before')} to ${factCode(finding, 'after')}`;
    return `${subject(finding)} is dropped and added again${typed}: its data is lost.`;
  },
  'not-null-added': notNullAdded,
  'not-null-added-not-valid': notNullAdded,
  'not-null-validated': (finding) =>
    `${subject(finding)}'s NOT NULL is validated: the migration fails if any row holds NULL.`,
  'type-changed': typeChanged,
  'type-changed-unknown': (finding) =>
    `${subject(finding)} changes from ${typeFactWords(finding, 'before', inlineCode)} to ${typeFactWords(finding, 'after', inlineCode)}: bfloo cannot tell whether this loses data or rewrites the table.`,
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
    `${subject(finding)} is no longer generated from ${factCode(finding, 'expression')}: ${generatedRemovedEffect(finding)}.`,
  'generated-changed': (finding) =>
    `${subject(finding)} changes its expression from ${factCode(finding, 'before')} to ${factCode(finding, 'after')}: ${generatedChangedEffect(finding)}.`,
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
  // 1. A finding about an enum type has an `enumType` where a table finding has a `table`, and one
  // about a constraint or an index has a `constraint` or an `index` beside its table
  if ('enumType' in finding) return ENUM_SENTENCES[finding.code](finding);
  const sentence =
    'constraint' in finding
      ? constraintFindingSentence(finding)
      : 'index' in finding
        ? indexFindingSentence(finding)
        : TABLE_SENTENCES[finding.code](finding);

  // 2. The partitions it also holds for, but for a table dropped, whose sentence says them
  if (finding.partitions.length === 0 || finding.code === 'table-dropped') return sentence;
  return `${sentence} Also in its ${partitionsPhrase(finding.partitions.length)}: ${partitionNames(finding.partitions, tableCode)}.`;
}
