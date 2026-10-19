// The `bfloo` plugin, the registry of this repository's own lint rules: each rule in a file of its
// own beside this one, all under the one plugin object that the shared config registers once, as
// flat config refuses a second object under the same name

import type { ESLint } from 'eslint';

import { areaImports } from './area-imports.ts';
import { commentedDeclarations } from './commented-declarations.ts';
import { fileNames } from './file-names.ts';
import { fileOverview } from './file-overview.ts';
import { roleFiles } from './role-files.ts';

/**
 * The plugin `bfloo`, registered by the shared config, and its rules.
 *
 * | Rule                           | Holds                                                     |
 * | ------------------------------ | --------------------------------------------------------- |
 * | `bfloo/area-imports`           | Each file of `src/` to its area, each import to the table |
 * | `bfloo/role-files`             | `index.ts`, `registry.ts`, `types.ts`, `constants.ts`     |
 * | `bfloo/file-names`             | Kebab-case names, with `lib` and `utils` in their places  |
 * | `bfloo/file-overview`          | A `//` overview opening every file                        |
 * | `bfloo/commented-declarations` | A comment above every declaration not exported            |
 *
 * Each is told in full where it is declared: {@link areaImports}, {@link roleFiles},
 * {@link fileNames}, {@link fileOverview}, {@link commentedDeclarations}.
 */
export const bflooPlugin: ESLint.Plugin = {
  meta: { name: 'bfloo' },
  rules: {
    'area-imports': areaImports,
    'role-files': roleFiles,
    'file-names': fileNames,
    'file-overview': fileOverview,
    'commented-declarations': commentedDeclarations
  }
};
