// The settings of the YAML reader: the limits it holds every text to, named here so none is a bare
// number inside a function

/**
 * The deepest a text's values may nest, in mappings and lists: a text past it is refused before
 * anything reads it level by level. Far past any file a person writes by hand.
 */
export const MAX_DEPTH = 64;
