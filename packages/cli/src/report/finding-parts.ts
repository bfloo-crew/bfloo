// A finding told in two parts for a report's rows: where it sits (the table, or the enum type, and
// the column, constraint, index or label under it) and what happens to it, without repeating the
// name. The terminal's tree shows it as plain text, the pull request comment with every name in a
// code span (as of 2026-11-22). The full sentence the record holds is `review/finding-words.ts`'s

import type {
  EnumFinding,
  EnumFindingCode,
  Finding,
  FindingFacts,
  TableFinding,
  TableFindingCode
} from '../findings/types.ts';
import { fact } from '../review/finding-facts.ts';
import type { Marks } from '../review/finding-marks.ts';
import {
  DROPPED_VIRTUAL_EFFECT,
  generatedChangedEffect,
  generatedRemovedEffect,
  identityEffect,
  notNullAddedWords,
  typeEffect,
  typeFactWords,
  virtualReplacedTail
} from '../review/finding-words.ts';
import { tableText } from '../review/names.ts';
import { partitionsPhrase } from '../review/partition-words.ts';
import { constraintPredicate } from './constraint-finding-parts.ts';
import { indexPredicate } from './index-finding-parts.ts';
import { PLAIN_MARKS } from './plain-marks.ts';

/** What a finding is about, which the tree draws as one root. */
export interface FindingGroup {
  /** `table`: a table; `type`: an enum type. */
  kind: 'table' | 'type';
  /** The table as a person writes it (`users`, `audit.events`), or the enum type's name. */
  name: string;
}

/** A finding in the two parts the tree shows. */
export interface FindingParts {
  /** The table or enum type it belongs to. */
  group: FindingGroup;
  /**
   * What it is about under the group: a column, a constraint, an index or a label; `null` when it
   * is about the group itself (a table dropped or renamed, an enum type renamed).
   */
  object: string | null;
  /** What happens to it, without its name and without a closing stop. */
  predicate: string;
}

// A partition finding's parent table, shown as the marks show a table
function parentText(finding: TableFinding, marks: Marks): string {
  return marks.table({
    namespace: fact(finding, 'parentNamespace'),
    name: fact(finding, 'parentName')
  });
}

// The table a moved table or enum type came from, shown as the marks show a table
function movedFrom(finding: { facts: FindingFacts }, marks: Marks): string {
  return marks.table({
    namespace: fact(finding, 'beforeNamespace'),
    name: fact(finding, 'beforeName')
  });
}

// What renaming says: the earlier name, and what breaks
function renamedFrom(finding: { facts: FindingFacts }, marks: Marks): string {
  return `renamed from ${marks.text(fact(finding, 'before'))}: code that still uses the old name fails`;
}

// What a NOT NULL added says: a new column is added as NOT NULL, an existing one gets it
function notNullAddedPredicate(finding: TableFinding, marks: Marks): string {
  return notNullAddedWords(finding, marks.printed, marks.table(finding.table)).words;
}

// The predicates of the findings about a table or column, one function per code, told with the
// given marks. A `Record` over every code, so a code added to the findings without words here is
// a type error, and a test holds each one's two parts
const TABLE_PREDICATES: Record<TableFindingCode, (finding: TableFinding, marks: Marks) => string> =
  {
    'table-dropped': (finding) =>
      finding.partitions.length === 0
        ? 'dropped: its data is lost'
        : `dropped with its ${partitionsPhrase(finding.partitions.length)}: its data is lost`,
    'column-dropped': (finding) =>
      finding.facts.virtual === true
        ? `dropped: ${DROPPED_VIRTUAL_EFFECT}`
        : 'dropped: its data is lost',
    'column-replaced': (finding, marks) => {
      // A column that was virtual stored no data
      if (finding.facts.virtual === true) {
        return `dropped and added again${virtualReplacedTail(finding, marks.printed)}`;
      }
      const before = fact(finding, 'before');
      const after = fact(finding, 'after');
      // The type's change, told only when the type differs
      const typed =
        before === after
          ? ''
          : `, its type changing from ${marks.text(before)} to ${marks.text(after)}`;
      return `dropped and added again${typed}: its data is lost`;
    },
    'not-null-added': notNullAddedPredicate,
    'not-null-added-not-valid': notNullAddedPredicate,
    'not-null-validated': () =>
      'has its NOT NULL validated: the migration fails if any row holds NULL',
    'type-changed': (finding, marks) =>
      `type changes from ${typeFactWords(finding, 'before', marks.text)} to ${typeFactWords(finding, 'after', marks.text)}: ${typeEffect(finding)}`,
    'type-changed-unknown': (finding, marks) =>
      `type changes from ${typeFactWords(finding, 'before', marks.text)} to ${typeFactWords(finding, 'after', marks.text)}: bfloo cannot tell whether this loses data or rewrites the table`,
    'table-renamed': renamedFrom,
    'table-moved': (finding, marks) =>
      `moved from ${movedFrom(finding, marks)}: code that still uses the old name fails`,
    'column-renamed': renamedFrom,
    'identity-added': (finding) => {
      const { kind, effect } = identityEffect(finding);
      return `becomes an identity column, GENERATED ${kind}: ${effect}`;
    },
    'identity-removed': () => 'is no longer an identity column',
    'generated-added': (finding, marks) =>
      `becomes a generated column, computed from ${marks.printed(fact(finding, 'expression'))}: inserts and updates cannot set it`,
    'generated-removed': (finding, marks) =>
      `is no longer generated from ${marks.printed(fact(finding, 'expression'))}: ${generatedRemovedEffect(finding)}`,
    'generated-changed': (finding, marks) =>
      `changes its expression from ${marks.printed(fact(finding, 'before'))} to ${marks.printed(fact(finding, 'after'))}: ${generatedChangedEffect(finding)}`,
    'default-removed': (finding, marks) =>
      `loses its default ${marks.printed(fact(finding, 'before'))}: an insert that leaves it out no longer gets that value`,
    'partition-detached': (finding, marks) =>
      `detached from ${parentText(finding, marks)}: its rows stay here and are no longer in ${parentText(finding, marks)}`,
    'partition-attached': (finding, marks) =>
      `attached to ${parentText(finding, marks)} as a partition ${marks.definition(fact(finding, 'bound'))}: the migration fails if a row does not fit, and the table is locked while its rows are checked unless a check constraint already proves they fit`,
    'partition-bound-changed': (finding, marks) =>
      `partition of ${parentText(finding, marks)} changes its bounds from ${marks.definition(fact(finding, 'before'))} to ${marks.definition(fact(finding, 'after'))}: the migration fails if a row does not fit the new bounds`
  };

// The predicates of the findings about an enum type, held as the table's are
const ENUM_PREDICATES: Record<EnumFindingCode, (finding: EnumFinding, marks: Marks) => string> = {
  'enum-renamed': renamedFrom,
  'enum-moved': (finding, marks) =>
    `moved from ${movedFrom(finding, marks)}: code that still uses the old name fails`,
  'enum-label-removed': () => 'label removed: the migration fails if any row still holds it',
  'enum-label-renamed': (finding, marks) =>
    `label renamed from ${marks.text(fact(finding, 'before'))}: code that still writes the old label fails`,
  'enum-labels-reordered': () =>
    'labels change order: comparisons and ORDER BY on it follow the new order'
};

// The label an enum finding is about, which is its object under the type; `null` for a finding
// about the type itself
function labelOf(finding: EnumFinding): string | null {
  switch (finding.code) {
    case 'enum-label-removed':
      return fact(finding, 'label');
    case 'enum-label-renamed':
      return fact(finding, 'after');
    default:
      return null;
  }
}

/**
 * Tells one finding in the two parts a report shows: where it sits, and what happens to it. The
 * predicate says nothing the object's name already does. The group and the object are always
 * plain names; the names inside the predicate are shown as `marks` show them, so the terminal's
 * tree has no Markdown and the comment has each in a code span. The record's `sentence`, which
 * tells the same whole in one sentence, is `findingSentence`'s.
 *
 * @param finding - The finding.
 * @param marks - How the names, types and definitions in the predicate are shown; left out: as
 * plain text, for the terminal.
 * @returns Its group, its object and its predicate.
 */
export function findingParts(finding: Finding, marks: Marks = PLAIN_MARKS): FindingParts {
  // 1. An enum type's finding: under the type, about a label or the type itself
  if ('enumType' in finding) {
    return {
      group: { kind: 'type', name: tableText(finding.enumType) },
      object: labelOf(finding),
      predicate: ENUM_PREDICATES[finding.code](finding, marks)
    };
  }
  const group: FindingGroup = { kind: 'table', name: tableText(finding.table) };

  // 2. A constraint's or an index's: under its table, named by its own name
  if ('constraint' in finding) {
    return { group, object: finding.constraint, predicate: constraintPredicate(finding, marks) };
  }
  if ('index' in finding) {
    return { group, object: finding.index, predicate: indexPredicate(finding, marks) };
  }

  // 3. A table's or a column's: about the column, or the table itself when it has none
  return {
    group,
    object: finding.column,
    predicate: TABLE_PREDICATES[finding.code](finding, marks)
  };
}
