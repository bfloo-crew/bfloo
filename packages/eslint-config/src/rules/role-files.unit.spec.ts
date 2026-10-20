// The rule `bfloo/role-files`, run on snippets named index.ts, registry.ts, types.ts and
// constants.ts: what each role file may hold and where, and where the rule says it holds something
// else

import { describe, expect, test } from 'bun:test';
import type { Linter } from 'eslint';

import { baseConfig } from '../base.ts';
import { problemsOf } from '../test/lint.ts';

// The shared config with the rule turned on over a made-up package's code
const CONFIG: Linter.Config[] = [
  ...baseConfig,
  { files: ['packages/x/src/**/*.ts'], rules: { 'bfloo/role-files': 'error' } }
];

// What the rule alone says of a snippet at a path under the made-up package's `src/`
function roleProblems(path: string, code: string) {
  return problemsOf('bfloo/role-files', code, `packages/x/src/${path}`, CONFIG);
}

describe('bfloo/role-files', () => {
  test.each([
    {
      case: "a package's entry of named re-exports, directly in src/",
      path: 'index.ts',
      code: "export { a } from './a.ts';\nexport type { B } from './b.ts';\n"
    },
    {
      case: 'a registry: imports and one exported const',
      path: 'a/registry.ts',
      code: "import { a } from './a.ts';\n\nexport const ALL = [a];\n"
    },
    {
      case: 'a types.ts of types, and imports of types',
      path: 'a/types.ts',
      code: "import type { A } from './a.ts';\n\nexport type B = A;\ninterface C {\n  c: string;\n}\n"
    },
    {
      case: 'a constants.ts of consts, and imports',
      path: 'a/constants.ts',
      code: "import { x } from './x.ts';\n\nexport const A = 1;\nconst B = x;\n"
    },
    {
      case: 'any other file, whatever it holds',
      path: 'a/run.ts',
      code: "export * from './a.ts';\nexport let a = 1;\n"
    }
  ])('accepts $case', ({ path, code }) => {
    expect(roleProblems(path, code)).toEqual([]);
  });

  // Each row's problems are copied out of the table, which Bun hands back read-only
  test.each([
    {
      case: 'a barrel: an index.ts in a folder below src/',
      path: 'a/index.ts',
      code: "export { a } from './a.ts';\n",
      problems: [
        {
          line: 1,
          message:
            "No barrels: import from the file that declares what you need; an index.ts is only a package's entry, directly in src/ (docs/architecture.md)."
        }
      ]
    },
    {
      case: 'a barrel in a folder below src/ that is itself named src',
      path: 'a/src/index.ts',
      code: "export { a } from './a.ts';\n",
      problems: [
        {
          line: 1,
          message:
            "No barrels: import from the file that declares what you need; an index.ts is only a package's entry, directly in src/ (docs/architecture.md)."
        }
      ]
    },
    {
      case: "`export *` in a package's entry",
      path: 'index.ts',
      code: "export * from './a.ts';\n",
      problems: [
        {
          line: 1,
          message:
            'An entry names each thing it re-exports: `export *` hides its surface (docs/architecture.md).'
        }
      ]
    },
    {
      case: "`export * as` in a package's entry",
      path: 'index.ts',
      code: "export * as a from './a.ts';\n",
      problems: [
        {
          line: 1,
          message:
            'An entry names each thing it re-exports: `export *` hides its surface (docs/architecture.md).'
        }
      ]
    },
    {
      case: "`export type *` in a package's entry",
      path: 'index.ts',
      code: "export type * from './a.ts';\n",
      problems: [
        {
          line: 1,
          message:
            'An entry names each thing it re-exports: `export *` hides its surface (docs/architecture.md).'
        }
      ]
    },
    {
      case: "an import in a package's entry",
      path: 'index.ts',
      code: "import './a.ts';\nexport { b } from './b.ts';\n",
      problems: [
        {
          line: 1,
          message: "A package's entry holds named re-exports only (docs/architecture.md)."
        }
      ]
    },
    {
      case: "a declaration in a package's entry",
      path: 'index.ts',
      code: "export { a } from './a.ts';\n\nexport const b = 1;\n",
      problems: [
        {
          line: 3,
          message: "A package's entry holds named re-exports only (docs/architecture.md)."
        }
      ]
    },
    {
      case: "an export of its own names in a package's entry",
      path: 'index.ts',
      code: "export { a } from './a.ts';\n\nconst b = 1;\nexport { b };\n",
      problems: [
        {
          line: 3,
          message: "A package's entry holds named re-exports only (docs/architecture.md)."
        },
        {
          line: 4,
          message: "A package's entry holds named re-exports only (docs/architecture.md)."
        }
      ]
    },
    {
      case: 'a registry without its table',
      path: 'a/registry.ts',
      code: "import { a } from './a.ts';\n",
      problems: [
        {
          line: 1,
          message: 'A registry.ts declares its table: one exported const (docs/architecture.md).'
        }
      ]
    },
    {
      case: 'a second table in a registry',
      path: 'a/registry.ts',
      code: "import { a } from './a.ts';\n\nexport const A = [a];\nexport const B = [a];\n",
      problems: [
        {
          line: 4,
          message:
            'A registry declares one table: this one goes in a file of its own (docs/architecture.md).'
        }
      ]
    },
    {
      case: 'a function in a registry',
      path: 'a/registry.ts',
      code: "import { a } from './a.ts';\n\nexport const A = [a];\nexport function f() {}\n",
      problems: [
        {
          line: 4,
          message: 'A registry.ts holds imports and one exported const (docs/architecture.md).'
        }
      ]
    },
    {
      case: 'a value in a types.ts',
      path: 'a/types.ts',
      code: 'export type A = 1;\nexport const B = 1;\n',
      problems: [
        {
          line: 2,
          message:
            'A types.ts holds types alone: move this beside the code that uses it (docs/architecture.md).'
        }
      ]
    },
    {
      case: 'a runtime import in a types.ts',
      path: 'a/types.ts',
      code: "import { a } from './a.ts';\n\nexport type A = typeof a;\n",
      problems: [
        {
          line: 1,
          message: 'A types.ts imports types alone: write `import type` (docs/architecture.md).'
        }
      ]
    },
    {
      case: 'a let, a function and a type in a constants.ts',
      path: 'a/constants.ts',
      code: 'export let A = 1;\nexport function f() {}\nexport type T = 1;\n',
      problems: [1, 2, 3].map((line) => ({
        line,
        message:
          'A constants.ts holds const values alone: move this beside the code that uses it (docs/architecture.md).'
      }))
    }
  ])('refuses $case', ({ path, code, problems }) => {
    expect(roleProblems(path, code)).toEqual([...problems]);
  });
});
