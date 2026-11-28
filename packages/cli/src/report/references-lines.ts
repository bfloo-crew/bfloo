// The references into schemas not compared, as the terminal's footer shows them (as of
// 2026-11-28): a heading, dim, and under it a tree for each schema they point into, drawn once for
// `bfloo review` and `bfloo gate`, never cut

import { asName, plain } from '@bfloo/words';

import { indented } from '../output/layout.ts';
import { asDim } from '../output/spans.ts';
import { tree, type TreeNode } from '../output/tree.ts';
import type { Line } from '../output/types.ts';
import type { RecordReference } from '../review/types.ts';
import {
  kindOf,
  type ReferenceBranch,
  type ReferenceGroup,
  referenceGroups,
  referrerName
} from './reference-groups.ts';
import { gateReferencesWords, reviewReferencesWords } from './scope-words.ts';

// How far the trees are moved in under their heading, in spaces
const TREE_INDENT = 2;

// What a reference says after its referrer's name: how it refers, and the name of the constraint
// or index in bold when the kind has one
function sayingOf(reference: RecordReference): Line {
  const { words, name } = kindOf(reference);
  return name === null ? [words] : [`${words} `, asName(name)];
}

// What hangs from a branch, drawn: its own references first (a partition before the columns of its
// table), then the parts that go on from it
function nodesOf({ references, children }: ReferenceBranch): TreeNode[] {
  return [
    ...references.map((reference): TreeNode => ({
      name: referrerName(reference),
      text: sayingOf(reference)
    })),
    ...children.map((child): TreeNode => ({ name: child.name, children: nodesOf(child) }))
  ];
}

// A schema's group as a tree: its name with the count of references under it, then the parts
function groupNode(group: ReferenceGroup): TreeNode {
  return { name: group.schema, count: group.count, children: nodesOf(group) };
}

// The trees of every group, a blank line between two, moved in under the heading
function treeLines(references: readonly RecordReference[]): Line[] {
  return referenceGroups(references).flatMap((group, index): Line[] => [
    ...(index === 0 ? [] : [[]]),
    ...tree([groupNode(group)]).map((line) => indented(line, TREE_INDENT))
  ]);
}

/**
 * The references not checked of a gate: the heading with their total
 * (`References not checked (4), as their schemas are not compared:`, dim) and a tree for each
 * schema they point into, a blank line between two. The tree is outside the dim: its names bold,
 * its branches dim, its words plain. Every reference of the replayed head is listed, none cut.
 *
 * @param references - The record's references (`GateRecord.references`).
 * @returns The lines; none for no references.
 */
export function gateReferencesLines(references: readonly RecordReference[]): Line[] {
  if (references.length === 0) return [];
  return [[asDim(plain(gateReferencesWords(references.length)))], ...treeLines(references)];
}

/**
 * The references not checked of a review: the heading with the counts (`References not checked, as
 * their schemas are not compared: 2 this change adds, 18 more unchanged`, dim), then, when the
 * change adds any, a tree of the added ones as a gate draws its own. A part that is zero is
 * dropped (`20 unchanged` with no tree, `2 this change adds` alone); with no reference at all,
 * there is no line.
 *
 * @param references - The record's references (`ReviewRecord.references`), each with `added`.
 * @returns The lines; none for no references.
 */
export function reviewReferencesLines(references: readonly RecordReference[]): Line[] {
  // 1. Which the change adds, which it leaves as they were
  if (references.length === 0) return [];
  const added = references.filter((reference) => reference.added === true);
  const unchanged = references.length - added.length;

  // 2. The heading with the counts, and the tree of the added ones
  return [[asDim(plain(reviewReferencesWords(added.length, unchanged)))], ...treeLines(added)];
}
