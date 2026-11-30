// The references into schemas not compared, as the pull request comment lists them (rebuilt on
// 2026-11-30): grouped by what is referred to, each thing referred to written whole with its schema
// in bold code once, and under it a line for each thing that refers to it, in words that say what
// refers. The dropdown they stand in, closed, is drawn here too. Every name is in a code span, as
// the comment writes every name

import { inlineCode } from '../review/inline-code.ts';
import type { RecordReference } from '../review/types.ts';
import { byBytes } from '../snapshot/order.ts';
import { foldLines } from './comment-fold.ts';
import { moreLine } from './comment-more.ts';
import { wordFor } from './plural.ts';
import { compareReferences, referrerName } from './reference-groups.ts';

// What a reference's target is called, whole: its schema, then the parts of its name, a part that
// starts a column list (`(tenant_id, id)`) after a space and any other after a dot, so a foreign
// key's target reads `auth.users (tenant_id, id)` and a function's `auth.is_slug(text)`
function targetName({ target }: RecordReference): string {
  return target.name.reduce(
    (name, part) => (part.startsWith('(') ? `${name} ${part}` : `${name}.${part}`),
    target.schema
  );
}

/**
 * Says what refers and how, in words that are true for every shape of target (a foreign key's
 * target can be an operator): `foreign key `x` on column `public.orders.user_id``, `the default of
 * column `y``, `index `x` on table `y``, `table `y`, a partition of it`, and so on for each of the
 * eleven kinds (`REFERENCE_KINDS` lists them; the words are the comment's own).
 *
 * @param reference - The reference.
 * @returns The words, with each name in a code span.
 */
export function referrerWords(reference: RecordReference): string {
  // 1. What the words name: the column or columns, the table, and the constraint's or index's name
  const { from, kind } = reference;
  const where = inlineCode(referrerName(reference));
  const table = inlineCode(`${from.schema}.${from.table}`);
  const named = from.name === null ? '' : ` ${inlineCode(from.name)}`;

  // 2. The words of the kind; no `default` clause, so a kind added fails to compile until it is
  // worded here
  switch (kind) {
    case 'foreign_key':
      return `foreign key${named} on ${from.columns.length === 1 ? 'column' : 'columns'} ${where}`;
    case 'column_type':
      return `the type of column ${where}`;
    case 'default':
      return `the default of column ${where}`;
    case 'generated_expression':
      return `the generated expression of column ${where}`;
    case 'collation':
      return `the collation of column ${where}`;
    case 'check':
      return `check${named} on table ${table}`;
    case 'index':
      return `index${named} on table ${table}`;
    case 'partition':
      return `table ${table}, a partition of it`;
    case 'inherits':
      return `table ${table}, which inherits from it`;
    case 'table_type':
      return `table ${table}, a table of this type`;
    case 'depends_on':
      return `table ${table}, which depends on it`;
  }
}

/**
 * The references as the items of a list grouped by what they refer to, an item for each reference:
 * the thing referred to, whole, in bold code (``- **`auth.users.id`**``), the first time one of its
 * references is listed, and under it each reference as a nested bullet
 * (`` - foreign key `profiles_id_fkey` on column `public.profiles.id` ``). Things referred to are
 * in byte order of their whole name, and the references to one by their referrer. An item holds
 * the heading above its reference when no earlier item wrote it, so the items joined by a newline
 * are the whole list and any leading ones are a list that stands alone, which is what a cut keeps.
 *
 * @param references - The references to list: the ones the change adds.
 * @returns The items, each its lines joined by a newline; none for no references.
 */
export function referenceItems(references: readonly RecordReference[]): string[] {
  // 1. Each reference under the thing it refers to, the whole name as the key
  const byTarget = new Map<string, RecordReference[]>();
  for (const reference of references) {
    const name = targetName(reference);
    byTarget.set(name, [...(byTarget.get(name) ?? []), reference]);
  }

  // 2. The targets in byte order, each reference an item, the first with the target's heading
  return [...byTarget.entries()]
    .sort(([left], [right]) => byBytes(left, right))
    .flatMap(([name, group]) =>
      group
        .sort(compareReferences)
        .map((reference, index) =>
          [
            ...(index === 0 ? [`- **${inlineCode(name)}**`] : []),
            `  - ${referrerWords(reference)}`
          ].join('\n')
        )
    );
}

/**
 * Says what the references the change adds are, which the dropdown's closed line shows: `2 new
 * references into schemas not compared, 18 more unchanged`; with none unchanged, only `2 new
 * references into schemas not compared`. No count in it says how many items the list holds, so a
 * cut list stays true.
 *
 * @param added - How many references the change adds (at least one).
 * @param unchanged - How many references the base already had.
 * @returns The words, plain text with no stop.
 */
export function referencesSummary(added: number, unchanged: number): string {
  const first = `${added} new ${wordFor(added, 'reference')} into schemas not compared`;
  return unchanged === 0 ? first : `${first}, ${unchanged} more unchanged`;
}

/**
 * Draws the references the change adds as a closed dropdown: the closed line (`referencesSummary`)
 * and the list under it. A list cut to its first items ends with the line that counts the rest
 * (`moreLine`).
 *
 * @param items - The list's items (`referenceItems`).
 * @param unchanged - How many references the base already had.
 * @param shown - How many items to show.
 * @param runUrl - The run's address, which the closing line links to; left out: plain words.
 * @param inSummary - Whether the text is the job summary's, whose closing line only counts; left
 * out: the comment's.
 * @returns The lines of the dropdown; none for no item.
 */
export function referencesFold(
  items: readonly string[],
  unchanged: number,
  shown: number,
  runUrl?: string,
  inSummary: boolean = false
): string[] {
  // 1. No dropdown when the change adds none
  if (items.length === 0) return [];

  // 2. The items shown, and the count of the rest
  const count = Math.min(shown, items.length);
  const list = items.slice(0, count).flatMap((item) => item.split('\n'));
  const more = count < items.length ? [moreLine(items.length - count, runUrl, inSummary)] : [];

  // 3. The dropdown, a blank line before its end
  return foldLines(referencesSummary(items.length, unchanged), [...list, ...more, '']);
}
