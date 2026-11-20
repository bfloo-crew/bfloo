// A finding told in two parts for the terminal's tree: where it sits (the table, or the enum type,
// and the column, constraint, index or label under it) and what happens to it, without repeating
// the name and without Markdown. The full sentence the record and the comment hold is
// `finding-words.ts`'s

import type {
  EnumFinding,
  EnumFindingCode,
  Finding,
  TableFinding,
  TableFindingCode
} from '../findings/types.ts';
import { constraintPredicate } from './constraint-finding-parts.ts';
import { fact } from './finding-facts.ts';
import { PLAIN_MARKS } from './finding-marks.ts';
import { identityEffect, typeEffect } from './finding-words.ts';
import { indexPredicate } from './index-finding-parts.ts';
import { tableText } from './names.ts';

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
  /** What happens to it, without its name and without a code span or a closing stop. */
  predicate: string;
}

// A partition finding's parent table as a person writes it
function parentText(finding: TableFinding): string {
  return tableText({
    namespace: fact(finding, 'parentNamespace'),
    name: fact(finding, 'parentName')
  });
}

// What renaming says: the earlier name, and what breaks
function renamedFrom(before: string): string {
  return `renamed from ${before}: code that still uses the old name fails`;
}

// The predicates of the findings about a table or column, one function per code. A `Record` over
// every code, so a code added to the findings without words here is a type error, and a test holds
// each one's two parts
const TABLE_PREDICATES: Record<TableFindingCode, (finding: TableFinding) => string> = {
  'table-dropped': () => 'dropped: its data is lost',
  'column-dropped': () => 'dropped: its data is lost',
  'column-replaced': (finding) => {
    const before = fact(finding, 'before');
    const after = fact(finding, 'after');
    // The type's change, told only when the type differs
    const typed = before === after ? '' : `, its type changing from ${before} to ${after}`;
    return `dropped and added again${typed}: its data is lost`;
  },
  'not-null-added': () => 'gets NOT NULL: the migration fails if any row holds NULL',
  'type-changed': (finding) =>
    `type changes from ${fact(finding, 'before')} to ${fact(finding, 'after')}: ${typeEffect(finding)}`,
  'type-changed-unknown': (finding) =>
    `type changes from ${fact(finding, 'before')} to ${fact(finding, 'after')}: bfloo cannot tell whether this loses data or rewrites the table`,
  'table-renamed': (finding) => renamedFrom(fact(finding, 'before')),
  'table-moved': (finding) =>
    `moved from ${tableText({ namespace: fact(finding, 'beforeNamespace'), name: fact(finding, 'beforeName') })}: code that still uses the old name fails`,
  'column-renamed': (finding) => renamedFrom(fact(finding, 'before')),
  'identity-added': (finding) => {
    const { kind, effect } = identityEffect(finding);
    return `becomes an identity column, GENERATED ${kind}: ${effect}`;
  },
  'identity-removed': () => 'is no longer an identity column',
  'generated-added': (finding) =>
    `becomes a generated column, computed from ${fact(finding, 'expression')}: inserts and updates cannot set it`,
  'generated-removed': (finding) =>
    `is no longer generated from ${fact(finding, 'expression')}: it keeps its values but is not computed any more`,
  'default-removed': (finding) =>
    `loses its default ${fact(finding, 'before')}: an insert that leaves it out no longer gets that value`,
  'partition-detached': (finding) =>
    `detached from ${parentText(finding)}: its rows stay here and are no longer in ${parentText(finding)}`,
  'partition-attached': (finding) =>
    `attached to ${parentText(finding)} as a partition ${PLAIN_MARKS.definition(fact(finding, 'bound'))}: the migration fails if a row does not fit, and the table is locked while its rows are checked unless a check constraint already proves they fit`,
  'partition-bound-changed': (finding) =>
    `partition of ${parentText(finding)} changes its bounds from ${PLAIN_MARKS.definition(fact(finding, 'before'))} to ${PLAIN_MARKS.definition(fact(finding, 'after'))}: the migration fails if a row does not fit the new bounds`
};

// The predicates of the findings about an enum type, held as the table's are
const ENUM_PREDICATES: Record<EnumFindingCode, (finding: EnumFinding) => string> = {
  'enum-renamed': (finding) => renamedFrom(fact(finding, 'before')),
  'enum-moved': (finding) =>
    `moved from ${tableText({ namespace: fact(finding, 'beforeNamespace'), name: fact(finding, 'beforeName') })}: code that still uses the old name fails`,
  'enum-label-removed': () => 'label removed: the migration fails if any row still holds it',
  'enum-label-renamed': (finding) =>
    `label renamed from ${fact(finding, 'before')}: code that still writes the old label fails`,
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
 * Tells one finding in the two parts the terminal's tree shows: where it sits, and what happens to
 * it. The predicate says nothing the object's name already does, and carries no Markdown. The
 * record's `sentence`, which tells the same whole with every name in a code span, is
 * `findingSentence`'s.
 *
 * @param finding - The finding.
 * @returns Its group, its object and its predicate.
 */
export function findingParts(finding: Finding): FindingParts {
  // 1. An enum type's finding: under the type, about a label or the type itself
  if ('enumType' in finding) {
    return {
      group: { kind: 'type', name: tableText(finding.enumType) },
      object: labelOf(finding),
      predicate: ENUM_PREDICATES[finding.code](finding)
    };
  }
  const group: FindingGroup = { kind: 'table', name: tableText(finding.table) };

  // 2. A constraint's or an index's: under its table, named by its own name
  if ('constraint' in finding) {
    return { group, object: finding.constraint, predicate: constraintPredicate(finding) };
  }
  if ('index' in finding) {
    return { group, object: finding.index, predicate: indexPredicate(finding) };
  }

  // 3. A table's or a column's: about the column, or the table itself when it has none
  return { group, object: finding.column, predicate: TABLE_PREDICATES[finding.code](finding) };
}
