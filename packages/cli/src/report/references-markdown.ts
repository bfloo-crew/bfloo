// The references into schemas not compared, as the pull request comment lists them (as of
// 2026-11-28): a nested Markdown list, a schema in bold with its count, the parts of the target's
// name under it, each reference under the last part. Drawn from the same groups as the terminal's
// tree (`reference-groups.ts`); every name is in a code span, as the comment writes every name

import { inlineCode } from '../review/inline-code.ts';
import type { RecordReference } from '../review/types.ts';
import { kindOf, type ReferenceBranch, referenceGroups, referrerName } from './reference-groups.ts';

// How far each level of the list is moved in, in spaces
const LEVEL_INDENT = 2;

// A reference as a bullet: its referrer in a code span, a colon, how it refers and the name of the
// constraint or index in a code span when the kind has one
function leafLine(reference: RecordReference, depth: number): string {
  const { words, name } = kindOf(reference);
  const saying = name === null ? words : `${words} ${inlineCode(name)}`;
  return `${' '.repeat(depth * LEVEL_INDENT)}- ${inlineCode(referrerName(reference))}: ${saying}`;
}

// What hangs from a branch, a reference at a time: each item holds the reference's bullet, and
// above it the heading lines of the parts not yet written, so an item is the least a cut can keep
function branchItems(branch: ReferenceBranch, depth: number, pending: string[]): string[] {
  // 1. The branch's own references, the first of which writes the headings that wait
  const own = branch.references.map((reference) => {
    const item = [...pending, leafLine(reference, depth)].join('\n');
    pending.length = 0;
    return item;
  });

  // 2. The parts that go on from it, each with its own heading waiting until its first reference
  const deeper = branch.children.flatMap((child) => {
    pending.push(`${' '.repeat(depth * LEVEL_INDENT)}- ${inlineCode(child.name)}`);
    return branchItems(child, depth + 1, pending);
  });
  return [...own, ...deeper];
}

/**
 * The references as the items of a nested list, one for each reference, in the order the
 * terminal's tree draws them: a schema, in bold, with the count of its references
 * (``- **`auth`** (1)``), the parts of the target's name each a bullet nested in the one above
 * (`` - `users` ``, `` - `id` ``), and under the last part the reference
 * (``- `public.profiles.id`: foreign key `profiles_id_fkey` ``). An item holds the headings above
 * its reference that no earlier item wrote, so the items joined by a newline are the whole list
 * and any leading ones are a list that stands alone, which is what a cut keeps.
 *
 * @param references - The references to list: the ones the change adds.
 * @returns The items; none for no references.
 */
export function referenceItems(references: readonly RecordReference[]): string[] {
  return referenceGroups(references).flatMap((group) => {
    const heading = `- **${inlineCode(group.schema)}** (${group.count})`;
    return branchItems(group, 1, [heading]);
  });
}
