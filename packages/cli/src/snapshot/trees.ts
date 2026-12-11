// A stored expression (PostgreSQL's `pg_node_tree` text) read once, into the two things a
// snapshot keeps of it: the tree for a comparison across two databases, and the string `bfloo
// review` compares within one

import { nodeFieldsOf } from '../lib/node-tree/fields.ts';
import { normalizeTree } from '../lib/node-tree/normalize.ts';
import { parseNodeTree } from '../lib/node-tree/parse.ts';
import type { NodeFields, NodeValue, NormalizeKeys } from '../lib/node-tree/types.ts';
import type { TableRow } from './catalog.ts';
import type { PartitionStrategy, PartitionTrees, StoredTree } from './types.ts';

/**
 * What a stored expression is read with (as of 2026-12-10): the table of nodes of the server's
 * major, which is absent for a major the CLI has no table for.
 */
export interface TreeReader {
  /** The PostgreSQL major the trees were written by (`16`). */
  major: number;
  /** The table of nodes of that major (`nodeFieldsOf`); `undefined` when there is none. */
  fields: NodeFields | undefined;
}

/** The two things a snapshot keeps of one stored expression. */
export interface StoredExpression {
  /** The tree for a comparison across two databases, or why it cannot be read. */
  tree: StoredTree;
  /** The string `bfloo review` compares, as {@link readExpression} makes it. */
  review: string;
}

// The position a node's SQL began at, which differs for one expression written again
const LOCATION = /:location -?[0-9]+/g;

// The strategy each `partstrat` letter stands for
const STRATEGIES = new Map<string, PartitionStrategy>([
  ['l', 'list'],
  ['r', 'range'],
  ['h', 'hash']
]);

// What a walk within one database keeps of each thing: every id, attribute number, byte and
// argument of a row as the database stores it, as ids and numbers mean the same inside it. A stored
// row does not change when an attribute of its type is dropped (its places stay as stored), so the
// two snapshots `bfloo review` compares hold the same places, and every place is kept (as of
// 2026-12-11). A key never answers a problem, so the walk stops only where the table of nodes does
// not know a node or a field
const REVIEW_KEYS: NormalizeKeys = {
  id: (_catalog, oid) => ({ normalized: oid }),
  column: (attnum) => ({ normalized: attnum }),
  datum: (datum) => ({ normalized: datum.bytes }),
  fieldNumber: (compositeType, number) => ({ normalized: [compositeType, number] }),
  rowArguments: () => ({ all: true })
};

/**
 * Walks a parsed tree as `bfloo review` compares it, within one database, and writes the walk as
 * a string (as of 2026-12-10): every id, attribute number and constant byte kept as it is, and
 * what means nothing for equality left out (a position in the SQL, how a cast was written, an id a
 * server derives). The fields of a node come in its table's order, so the string is fixed.
 *
 * @param tree - The tree, as `parseNodeTree` read it.
 * @param fields - The table of nodes of the server's major.
 * @returns The string; or why the tree cannot be walked (a node or a field the table lacks).
 */
export function reviewFormOf(
  tree: NodeValue,
  fields: NodeFields
): { review: string } | { problem: string } {
  const walked = normalizeTree(tree, fields, REVIEW_KEYS);
  return 'problem' in walked ? walked : { review: JSON.stringify(walked.normalized) };
}

/**
 * Makes the table of nodes a reader of a major's trees uses.
 *
 * @param major - The server's PostgreSQL major (`readServer`'s `major`).
 * @returns The reader; its `fields` is `undefined` for a major without a table.
 */
export function treeReaderOf(major: number): TreeReader {
  return { major, fields: nodeFieldsOf(major) };
}

/**
 * Reads one stored expression's text, once, for both comparisons (as of 2026-12-10).
 *
 * **The tree** is `{ tree }` when the text parses and the major's table knows every node and
 * field in it (the walk that learns this keeps every id, number and byte, as `bfloo review` does),
 * and `{ problem }` naming the node and the field when it does not, when the text does not parse,
 * or when the major has no table.
 *
 * **The review form** is the string {@link reviewFormOf} makes of that walk. When the tree cannot
 * be read the form is the text with every `:location` removed, so a change in it is still seen.
 * Neither form can equal the other: a read tree's string starts with `{"` or `[` (an object, or a
 * list of them) and PostgreSQL's own text starts with `{` and a node's tag in capitals, or with
 * `(`.
 *
 * @param text - The expression as `pg_node_tree` writes it; `null` for none.
 * @param reader - The table of nodes of the server's major.
 * @returns Both forms; `null` for an expression that is none.
 */
export function readExpression(text: string | null, reader: TreeReader): StoredExpression | null {
  // 1. Nothing is stored for none
  if (text === null) {
    return null;
  }

  // 2. What a tree that cannot be read is compared as: the text, without its positions
  const unread = text.replace(LOCATION, '');

  // 3. A text that does not parse
  const parsed = parseNodeTree(text);
  if ('problem' in parsed) {
    return { tree: { problem: parsed.problem }, review: unread };
  }

  // 4. A major the CLI has no table of nodes for
  if (reader.fields === undefined) {
    return {
      tree: { problem: `there is no table of nodes for PostgreSQL ${reader.major}` },
      review: unread
    };
  }

  // 5. The tree walked with the table of the major, which gives the review form
  const walked = reviewFormOf(parsed.tree, reader.fields);
  if ('problem' in walked) {
    return { tree: { problem: walked.problem }, review: unread };
  }
  return { tree: { tree: parsed.tree }, review: walked.review };
}

/**
 * Reads what a table row stores of its partitioning (as of 2026-12-10): a partition's bound and a
 * partitioned table's key, each tree read once as {@link readExpression} does.
 *
 * @param row - A row of the tables query (`TABLES`).
 * @param reader - The table of nodes of the server's major.
 * @returns The bound, `null` for a table that is no partition; and the key, `null` for a table
 * that is not partitioned.
 * @throws {Error} When the row holds a strategy letter PostgreSQL does not write.
 */
export function partitionTreesOf(row: TableRow, reader: TreeReader): PartitionTrees {
  // 1. The bound of a partition
  const bound = readExpression(row.parent_bound_tree, reader);

  // 2. The key of a partitioned table, which the row says by its strategy
  if (row.partition_strategy === null) {
    return { bound: bound?.tree ?? null, key: null };
  }
  const strategy = STRATEGIES.get(row.partition_strategy);
  if (strategy === undefined) {
    throw new Error(`PostgreSQL gave an unknown partition strategy: ${row.partition_strategy}`);
  }
  return {
    bound: bound?.tree ?? null,
    key: {
      strategy,
      columns: (row.partition_columns ?? []).map(Number),
      operatorClasses: (row.partition_classes ?? []).map(Number),
      collations: (row.partition_collations ?? []).map(Number),
      expressions: readExpression(row.partition_expressions, reader)?.tree ?? null
    }
  };
}
