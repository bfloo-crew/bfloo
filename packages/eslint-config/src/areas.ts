// The config a package turns its area table on with: `bfloo/area-imports` over its own code, the
// specs and test tooling left out, as they import what they test from wherever it is

import type { Linter } from 'eslint';

import type { AreaOptions } from './rules/area-imports.ts';
import { TEST_FILES } from './test-only.ts';

/**
 * Builds the config that holds a package's `src/` to its area table: `bfloo/area-imports`, on its
 * TypeScript files outside the tests. It goes after the shared config, which registers the plugin.
 *
 * @param options - The package's `src/` folder, its areas and the modules each may import
 * ({@link AreaOptions}).
 * @returns A config for the package's own code.
 */
export function areas(options: AreaOptions): Linter.Config {
  return {
    files: ['src/**/*.ts'],
    ignores: TEST_FILES,
    rules: { 'bfloo/area-imports': ['error', options] }
  };
}
