// The config that turns the comment standard's two lint rules on: an overview atop every file and a
// comment above every declaration not exported

import type { Linter } from 'eslint';

/**
 * The config holding `bfloo/file-overview` and `bfloo/commented-declarations` over every
 * TypeScript and JavaScript file, specs included. Part of every package's lint through
 * `baseConfig`.
 */
export const commentConfig: Linter.Config = {
  files: ['**/*.{ts,js}'],
  rules: {
    'bfloo/file-overview': 'error',
    'bfloo/commented-declarations': 'error'
  }
};
