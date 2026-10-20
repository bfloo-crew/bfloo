// What the YAML reader won't read, found from the parser's tokens before anything else: directives,
// anchors, aliases and tags, and a text nested past MAX_DEPTH

import type { Position, Problem } from '../problems.ts';
import { MAX_DEPTH } from './constants.ts';

// The YAML read here is plain: a value is what is written where it stands, with nothing borrowed,
// typed or redefined elsewhere. These are what the parser's tokens show of the rest, each with what
// to say; a comment holds no token, so none is found inside one
const REFUSED = new Map<string, (written: string) => string>([
  [
    'directive',
    (written) => `'${written}' is a YAML directive, which this file doesn't use: remove it.`
  ],
  [
    'anchor',
    (written) => `'${written}' marks a value for reuse, which this file doesn't allow: remove it.`
  ],
  [
    'alias',
    (written) =>
      `'${written}' reuses a value from elsewhere in the file, which this file doesn't allow: ` +
      'write the value out here instead.'
  ],
  [
    'tag',
    (written) => `'${written}' sets a value's type, which this file doesn't allow: remove it.`
  ]
]);

// The parser's tokens that open a level: a block mapping, a block list, a flow `{}` or `[]`
const COLLECTIONS = new Set(['block-map', 'block-seq', 'flow-collection']);

/**
 * Finds every directive, anchor, alias and tag a text writes, from the parser's tokens; or, for a
 * text nested deeper than {@link MAX_DEPTH}, that alone. A loop, not recursion: a text a thousand
 * levels deep would overflow the call stack of a walk that calls itself.
 *
 * @param tokens - The parser's tokens for the whole text.
 * @param place - Turns an offset in the text into its line and column.
 * @returns Each refusal, as a problem, and whether the text is too deep to read further.
 */
export function scanTokens(
  tokens: readonly unknown[],
  place: (offset: number) => Position
): { problems: Problem[]; tooDeep: boolean } {
  // Every token waits on a stack with the depth it sits at, the top-level ones at none
  const problems: Problem[] = [];
  const stack = tokens.map((token) => ({ token, depth: 0 }));
  for (let next = stack.pop(); next !== undefined; next = stack.pop()) {
    const { token, depth } = next;

    // 1. A list of tokens: each waits its turn at the same depth
    if (Array.isArray(token)) {
      stack.push(...token.map((item: unknown) => ({ token: item, depth })));
      continue;
    }

    // 2. Only an object is a token or holds one
    if (typeof token !== 'object' || token === null) {
      continue;
    }

    // 3. What the token holds sits at its depth, or one deeper when the token opens a level; past
    // the limit, the text is refused there, alone
    let inner = depth;
    if ('type' in token && typeof token.type === 'string') {
      const offset = 'offset' in token && typeof token.offset === 'number' ? token.offset : 0;
      if (COLLECTIONS.has(token.type)) {
        inner = depth + 1;
        if (inner > MAX_DEPTH) {
          const message = `Values nest more than ${MAX_DEPTH} levels deep here, far past what a file needs.`;
          return { problems: [{ ...place(offset), message: [message] }], tooDeep: true };
        }
      }

      // 4. A refused token, with what to say about it as written
      const refusal = REFUSED.get(token.type);
      if (refusal !== undefined && 'source' in token && typeof token.source === 'string') {
        problems.push({ ...place(offset), message: [refusal(token.source)] });
      }
    }

    // 5. Whatever the token holds waits its turn, at the depth inside it
    stack.push(...Object.values(token).map((item: unknown) => ({ token: item, depth: inner })));
  }
  return { problems, tooDeep: false };
}
