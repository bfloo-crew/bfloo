// The rule `bfloo/area-imports`, run on snippets placed in a made-up package: which imports the
// area table accepts, what it says of each it refuses, and how it refuses a table written wrong

import { describe, expect, test } from 'bun:test';
import type { Linter } from 'eslint';

import { baseConfig } from '../base.ts';
import { lint, problemsOf } from '../test/lint.ts';
import type { AreaOptions } from './area-imports.ts';

// A small table in the shape of the CLI's: an entry file, a folder with a door, a separate area of
// command folders with an area of its own inside it, and two areas under lib/
const OPTIONS: AreaOptions = {
  root: '/repository/packages/x/src',
  areas: {
    'main.ts': ['program', 'commands'],
    commands: ['program', 'commands/shared'],
    'commands/shared': ['program'],
    program: ['lib/utils', 'lib/postgres.ts'],
    'lib/utils': [],
    'lib/postgres.ts': []
  },
  separate: ['commands'],
  modules: { 'node:fs': ['program'], pg: ['program'] }
};

// The shared config with the rule turned on over the whole made-up package, so a file outside its
// `src/` meets the rule too
const CONFIG: Linter.Config[] = [
  ...baseConfig,
  { files: ['packages/x/**/*.ts'], rules: { 'bfloo/area-imports': ['error', OPTIONS] } }
];

// What the rule alone says of a snippet at a path in the made-up package
function areaProblems(path: string, code: string) {
  return problemsOf('bfloo/area-imports', code, `packages/x/${path}`, CONFIG);
}

// Lints a snippet with the rule given other options, as a package whose table is written wrong
function withOptions(options: readonly unknown[]) {
  return lint("import 'zod';\n", 'packages/x/src/main.ts', [
    ...baseConfig,
    { files: ['packages/x/**/*.ts'], rules: { 'bfloo/area-imports': ['error', ...options] } }
  ]);
}

describe('bfloo/area-imports', () => {
  test.each([
    {
      case: 'an area on the row, through its door',
      path: 'src/main.ts',
      code: "import './program/index.ts';"
    },
    {
      case: 'a file area, which is its own door',
      path: 'src/program/run.ts',
      code: "import '../lib/postgres.ts';"
    },
    {
      case: 'a file area named without its extension',
      path: 'src/program/run.ts',
      code: "import '../lib/postgres';"
    },
    {
      case: 'a neighbour in the same area',
      path: 'src/program/run.ts',
      code: "import './help.ts';"
    },
    {
      case: 'folders of an area that is not separate',
      path: 'src/program/parse/run.ts',
      code: "import '../help/text.ts';"
    },
    {
      case: 'a neighbour in the same command folder',
      path: 'src/commands/env/command.ts',
      code: "import './report.ts';"
    },
    {
      case: "the registry's command folders",
      path: 'src/commands/index.ts',
      code: "import './env/command.ts';"
    },
    {
      case: 'an area inside a separate one, through its door',
      path: 'src/commands/env/command.ts',
      code: "import '../shared/index.ts';"
    },
    {
      case: 'a re-export of everything, from an area on the row',
      path: 'src/program/run.ts',
      code: "export * from '../lib/utils/index.ts';"
    },
    { case: 'a module on the row', path: 'src/program/run.ts', code: "import 'node:fs';" },
    {
      case: "a module's subpath, as the module",
      path: 'src/program/run.ts',
      code: "import 'node:fs/promises';"
    },
    {
      case: 'only the types of a module',
      path: 'src/main.ts',
      code: "import type { Client } from 'pg';"
    },
    {
      case: 'a module whose names are each a type',
      path: 'src/main.ts',
      code: "import { type Client } from 'pg';"
    },
    {
      case: "a module's type, written as import()",
      path: 'src/main.ts',
      code: "type C = import('pg').Client;"
    },
    {
      case: 'an import() of a path worked out at runtime',
      path: 'src/program/run.ts',
      code: "const at = '../commands/index.ts';\nvoid import(at);"
    },
    { case: 'any import in a file outside src/', path: 'scripts/build.ts', code: "import 'zod';" }
  ])('accepts $case', ({ path, code }) => {
    expect(areaProblems(path, `${code}\n`)).toEqual([]);
  });

  test.each([
    {
      case: 'a file in no area',
      path: 'src/other/a.ts',
      code: 'export {};',
      message:
        'other/a.ts belongs to no area: add one to the table, as a new area is a decision (docs/architecture.md).'
    },
    {
      case: 'an area not on the row',
      path: 'src/program/run.ts',
      code: "import '../commands/index.ts';",
      message:
        "program may not import commands: its row in the table doesn't list it (docs/architecture.md)."
    },
    {
      case: 'types from an area not on the row',
      path: 'src/program/run.ts',
      code: "import type { Command } from '../commands/index.ts';",
      message:
        "program may not import commands: its row in the table doesn't list it (docs/architecture.md)."
    },
    {
      case: 'a type written as import() of an area not on the row',
      path: 'src/program/run.ts',
      code: "type C = import('../commands/index.ts').Command;",
      message:
        "program may not import commands: its row in the table doesn't list it (docs/architecture.md)."
    },
    {
      case: 'a re-export from an area not on the row',
      path: 'src/program/run.ts',
      code: "export { COMMANDS } from '../commands/index.ts';",
      message:
        "program may not import commands: its row in the table doesn't list it (docs/architecture.md)."
    },
    {
      case: 'a re-export of everything from an area not on the row',
      path: 'src/program/run.ts',
      code: "export * from '../commands/index.ts';",
      message:
        "program may not import commands: its row in the table doesn't list it (docs/architecture.md)."
    },
    {
      case: 'an import() of an area not on the row',
      path: 'src/program/run.ts',
      code: "void import('../commands/index.ts');",
      message:
        "program may not import commands: its row in the table doesn't list it (docs/architecture.md)."
    },
    {
      case: 'an import() of a template with nothing worked out in it',
      path: 'src/program/run.ts',
      code: 'void import(`../commands/index.ts`);',
      message:
        "program may not import commands: its row in the table doesn't list it (docs/architecture.md)."
    },
    {
      // The most specific area holds the file: commands/shared, not commands
      case: 'an area inside another, not on the row',
      path: 'src/main.ts',
      code: "import './commands/shared/index.ts';",
      message:
        "main.ts may not import commands/shared: its row in the table doesn't list it (docs/architecture.md)."
    },
    {
      case: 'a file past its door',
      path: 'src/main.ts',
      code: "import './program/run.ts';",
      message: 'Import program through its door, program/index.ts (docs/architecture.md).'
    },
    {
      case: "a file's own door",
      path: 'src/program/run.ts',
      code: "import './index.ts';",
      message:
        'A file of program imports its neighbours directly, never its own door (docs/architecture.md).'
    },
    {
      case: "a file's own door, named without its extension",
      path: 'src/program/run.ts',
      code: "import './index';",
      message:
        'A file of program imports its neighbours directly, never its own door (docs/architecture.md).'
    },
    {
      case: 'one command folder importing another',
      path: 'src/commands/env/command.ts',
      code: "import '../check/command.ts';",
      message:
        'commands/env and commands/check are separate: they share code through an area, never each other (docs/architecture.md).'
    },
    {
      case: 'a module not in the table',
      path: 'src/program/run.ts',
      code: "import 'yaml';",
      message:
        "yaml isn't in the table of modules: a new module is a decision (docs/architecture.md)."
    },
    {
      // Read from a plain object, `constructor` would be its prototype's, and the rule would crash
      case: "a module named as an object's own property",
      path: 'src/program/run.ts',
      code: "import 'constructor';",
      message:
        "constructor isn't in the table of modules: a new module is a decision (docs/architecture.md)."
    },
    {
      case: 'a module not on the row',
      path: 'src/main.ts',
      code: "import 'node:fs';",
      message:
        'main.ts may not import node:fs at runtime; `import type` may (docs/architecture.md).'
    },
    {
      case: "TypeScript's require of a module not on the row",
      path: 'src/main.ts',
      code: "import pg = require('pg');",
      message: 'main.ts may not import pg at runtime; `import type` may (docs/architecture.md).'
    },
    {
      case: 'a relative import that leaves src/',
      path: 'src/program/run.ts',
      code: "import '../../scripts/build.ts';",
      message: '../../scripts/build.ts leaves src/ (docs/architecture.md).'
    },
    {
      case: 'an absolute import that leaves src/',
      path: 'src/program/run.ts',
      code: "import '/etc/x.ts';",
      message: '/etc/x.ts leaves src/ (docs/architecture.md).'
    }
  ])('refuses $case', ({ path, code, message }) => {
    expect(areaProblems(path, `${code}\n`)).toEqual([{ line: 1, message }]);
  });

  // A mistake in the table would otherwise switch the checking off with no word said
  test.each([
    {
      case: 'no table at all',
      options: [],
      said: 'bfloo/area-imports needs its table: an absolute `root`, the `areas` and the `modules` (areas() builds it).'
    },
    {
      case: 'a relative root',
      options: [{ ...OPTIONS, root: 'packages/x/src' }],
      said: 'bfloo/area-imports needs its table: an absolute `root`, the `areas` and the `modules` (areas() builds it).'
    },
    {
      case: 'a key with a trailing /',
      options: [{ ...OPTIONS, areas: { ...OPTIONS.areas, 'lib/yaml/': [] } }],
      said: "bfloo/area-imports: the area 'lib/yaml/' is no plain path from root."
    },
    {
      case: 'a row naming an area the table lacks',
      options: [{ ...OPTIONS, areas: { ...OPTIONS.areas, program: ['config'] } }],
      said: "bfloo/area-imports: 'config' is mentioned in the table but isn't one of its areas."
    }
  ])('refuses a table with $case', ({ options, said }) => {
    expect(() => withOptions(options)).toThrow(said);
  });
});
