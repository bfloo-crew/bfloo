// The stored tree of a key's expressions or condition, or of a check, when a count can trust it:
// read whole, with every id in it named by the head's identities. The questions of a count read
// the trees through it (`questions.ts`), and so does the list of what a converted column makes
// PostgreSQL try again (`checked-again.ts`), as of 2026-12-20

import { asName, say, type Words } from '@bfloo/words';

import { nodeFieldsOf } from '../lib/node-tree/fields.ts';
import type { NodeValue } from '../lib/node-tree/types.ts';
import { IDENTITY_CATALOGS } from '../snapshot/constants.ts';
import { idsOfTrees } from '../snapshot/identities.ts';
import type { Snapshot, StoredTree } from '../snapshot/types.ts';

/**
 * What a key or a constraint keeps as a tree, and a column is read by: a key's expressions or its
 * condition, or a check's expression (as of 2026-12-12).
 */
export type TreeReading = 'expression' | 'condition' | 'check';

/**
 * Reads the stored tree of a key's expressions or condition, or of a check, when it can be trusted:
 * read whole, with every id in it named by the head's identities; else the words of why not. A tree
 * that is a problem, or one that holds an id the identities could not name, cannot be (the printed
 * references leave such an id out, so this check keeps the count honest).
 *
 * @param tree - The stored tree.
 * @param reading - What the tree is, which the words say.
 * @param name - The key's or the constraint's name, which the words say.
 * @param head - The head's snapshot, whose identities name the ids.
 * @returns The tree, or the words of why it cannot be trusted.
 */
export function trustedTreeOf(
  tree: StoredTree,
  reading: TreeReading,
  name: string,
  head: Snapshot
): { tree: NodeValue } | { problem: Words } {
  const unread = { problem: say`the ${reading} of ${asName(name)} could not be read` };
  if ('problem' in tree) return unread;
  const fields = nodeFieldsOf(head.server.major);
  if (fields === undefined) return unread;
  const ids = idsOfTrees([tree], fields, head.byteOrder, head.identities);
  for (const catalog of IDENTITY_CATALOGS) {
    for (const id of ids[catalog]) {
      const named = head.identities.names[catalog].get(id);
      if (named === undefined || !('identity' in named)) return unread;
    }
  }
  return tree;
}
