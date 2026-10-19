// The config that turns the comment standard's two lint rules on: an overview atop every file and a
// comment above every declaration not exported

import type { Linter } from 'eslint';

/**
 * The config holding `bfloo/file-overview` and `bfloo/commented-declarations` over every
 * TypeScript and JavaScript file, specs included. A package turns it on once its files meet the
 * standard; as of 2026-10-19, only the CLI does.
 */
export const commentConfig: Linter.Config = {
  files: ['**/*.{ts,js}'],
  rules: {
    'bfloo/file-overview': 'error',
    'bfloo/commented-declarations': 'error'
  }
};
