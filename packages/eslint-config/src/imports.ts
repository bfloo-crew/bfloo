// The order of every file's imports, in three groups, held and fixed by lint

import type { Linter } from 'eslint';
import perfectionist from 'eslint-plugin-perfectionist';

/**
 * The config that orders every file's imports, and fixes the order on `eslint --fix`, which the
 * commit hook runs, so nobody sorts them by hand.
 *
 * Three groups, a blank line between each, and each sorted by where it imports from:
 *
 * | Group                | Holds                                                           |
 * | -------------------- | --------------------------------------------------------------- |
 * | What we don't own    | The runtime's own (`node:*`, `bun`, `bun:*`) and npm's packages |
 * | The workspace's own  | `@bfloo/*`                                                      |
 * | This package's files | Relative paths                                                  |
 *
 * A type-only import sorts with the others from its place. The names inside one import are
 * sorted too. A side-effect import (`import './setup.ts'`) stays where it is, and the imports
 * above and below it are sorted apart, as it may have to run before them.
 */
export const importOrder: Linter.Config = {
  plugins: { perfectionist },
  rules: {
    'perfectionist/sort-imports': [
      'error',
      {
        type: 'natural',
        environment: 'bun',
        internalPattern: ['^@bfloo/'],
        groups: [['builtin', 'external'], 'internal', ['parent', 'sibling', 'index'], 'unknown'],
        newlinesBetween: 1
      }
    ],
    'perfectionist/sort-named-imports': ['error', { type: 'natural' }]
  }
};
