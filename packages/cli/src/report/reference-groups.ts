// The references into schemas not compared, grouped as the terminal shows them (as of 2026-11-28):
// a group for each schema they point into, the target's name split into parts as a tree, each part
// holding the references onto it. The terminal's tree (`references-lines.ts`) is drawn from these
// groups; the pull request comment groups by the whole name of what is referred to
// (`references-markdown.ts`, as of 2026-11-30) and orders the referrers as the tree does

import type { RecordReference } from '../review/types.ts';
import { REFERENCE_KINDS } from '../snapshot/constants.ts';
import { byBytes } from '../snapshot/order.ts';

/** One part of a target's name, the references onto it, and the parts that go on from it. */
export interface ReferenceBranch {
  /** The references whose target ends here, a table's own before its columns' in the drawing. */
  references: RecordReference[];
  /** The parts that go on from this one, sorted by name in byte order. */
  children: ReferenceNamed[];
}

/** A part of a target's name and what hangs from it. */
export interface ReferenceNamed extends ReferenceBranch {
  /** The part, as the snapshot names it: `users`, `id`, `(id, occurred_at)`, `is_slug(text)`. */
  name: string;
}

/** The references into one schema not compared. */
export interface ReferenceGroup extends ReferenceBranch {
  /** The schema the references point into. */
  schema: string;
  /** How many references there are under it, at every depth. */
  count: number;
}

/**
 * Names the object that refers, whole and qualified: `public.orders.user_id` for a column,
 * `public.event_notes (event_id, event_occurred_at)` for a key of several columns,
 * `public.posts` for a table.
 *
 * @param reference - The reference.
 * @returns The name, plain text.
 */
export function referrerName({ from }: RecordReference): string {
  const table = `${from.schema}.${from.table}`;
  if (from.columns.length === 0) return table;
  return from.columns.length === 1
    ? `${table}.${from.columns[0]}`
    : `${table} (${from.columns.join(', ')})`;
}

/**
 * Says how a reference refers, from `REFERENCE_KINDS`: the kind's words, and the name of the
 * constraint or index after them when the kind is a named one.
 *
 * @param reference - The reference.
 * @returns The words and, for a named kind, the name to put after them (`null` for none).
 * @throws {Error} When `REFERENCE_KINDS` has no row for the kind: a bug, as the snapshot refuses a
 * kind it does not know when it is read (`snapshot/references.ts`).
 */
export function kindOf({ kind, from }: RecordReference): { words: string; name: string | null } {
  // 1. The kind's row; a record's kinds come from a snapshot, which has refused any other
  const row = REFERENCE_KINDS.find((candidate) => candidate.kind === kind);
  if (row === undefined) throw new Error(`No reference kind '${kind}' in REFERENCE_KINDS`);

  // 2. Its words, and its name when the kind has one
  return { words: row.words, name: row.named ? from.name : null };
}

/**
 * Orders two references by what is drawn for them: the referrer's name, then the kind's words,
 * then the name that follows them, each in byte order, so the same references are drawn the same
 * way (the terminal's tree and the comment's dropdown both sort with it).
 *
 * @param left - One reference.
 * @param right - The other.
 * @returns A negative number when `left` is drawn first, a positive when `right` is, else zero.
 */
export function compareReferences(left: RecordReference, right: RecordReference): number {
  const one = kindOf(left);
  const other = kindOf(right);
  return (
    byBytes(referrerName(left), referrerName(right)) ||
    byBytes(one.words, other.words) ||
    byBytes(one.name ?? '', other.name ?? '')
  );
}

// An empty branch
function emptyBranch(): ReferenceBranch {
  return { references: [], children: [] };
}

// The part of a branch with the name given, made there when the branch has none yet
function childOf(branch: ReferenceBranch, name: string): ReferenceNamed {
  const found = branch.children.find((child) => child.name === name);
  if (found !== undefined) return found;
  const made: ReferenceNamed = { name, ...emptyBranch() };
  branch.children.push(made);
  return made;
}

// A branch and every part under it sorted: the references by their drawing, the parts by name
function sorted(branch: ReferenceBranch): void {
  branch.references.sort(compareReferences);
  branch.children.sort((left, right) => byBytes(left.name, right.name));
  branch.children.forEach(sorted);
}

/**
 * Groups references by the schema they point into, and each group by the parts of the target's
 * name (`auth` → `users` → `id`), the references under the last part. Sorted by name in byte
 * order at every level, the schemas, the parts and the references alike.
 *
 * @param references - The references to show: every reference of a gate, the added ones of a
 * review.
 * @returns A group for each schema, none for no references.
 */
export function referenceGroups(references: readonly RecordReference[]): ReferenceGroup[] {
  // 1. Each reference in its schema's group, down the parts of its target's name
  const groups = new Map<string, ReferenceGroup>();
  for (const reference of references) {
    const { schema, name } = reference.target;
    const group = groups.get(schema) ?? { schema, count: 0, ...emptyBranch() };
    groups.set(schema, group);
    group.count += 1;
    const end = name.reduce<ReferenceBranch>((branch, part) => childOf(branch, part), group);
    end.references.push(reference);
  }

  // 2. Every level in byte order, the schemas too
  const made = [...groups.values()].sort((left, right) => byBytes(left.schema, right.schema));
  made.forEach(sorted);
  return made;
}
