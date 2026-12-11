// The settings of the node-tree area: how deep a tree may nest

/**
 * How many levels of nodes a text may nest before the reader refuses it (2000).
 *
 * The reader and the walk call themselves once per level, so a hostile text must not decide how
 * deep that goes. The number is a choice and not PostgreSQL's own limit (which is its
 * `max_stack_depth`, in bytes of stack): it is far above what a real definition nests (a chain of
 * a thousand terms joined by `+` is a thousand levels, and a check that long is already a mistake)
 * and far below where the runtime's own stack gives out, which the specs hold by reading and
 * walking a chain of 1000 terms.
 */
export const MAX_TREE_DEPTH = 2000;

/**
 * How many lists may sit directly inside lists, with no node between, before the reader refuses
 * the text (100).
 *
 * Levels of nodes are counted by `MAX_TREE_DEPTH`; a stored tree holds a list only as a node's
 * field, so lists in lists are rare, and a text of nothing but brackets would nest without end
 * if they had no limit of their own.
 */
export const MAX_LIST_DEPTH = 100;
