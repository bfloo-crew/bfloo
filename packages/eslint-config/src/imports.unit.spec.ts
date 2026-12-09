// The order of imports, fixed as the commit hook fixes it: the three groups, the order in each,
// side-effect imports first, and the names inside an import

import { describe, expect, test } from 'bun:test';

import { fix, lint } from './test/lint.ts';

// Where each snippet sits
const FILE = 'packages/x/src/a.ts';

describe('importOrder', () => {
  test('puts the runtime and npm first, then @bfloo/*, then relative paths', () => {
    const fixed = fix(
      [
        "import { a } from './a.ts';",
        "import { tempFolder } from '@bfloo/test-harness';",
        "import { Client } from 'pg';",
        "import { up } from '../up.ts';",
        "import { join } from 'node:path';",
        "import { test } from 'bun:test';",
        ''
      ].join('\n'),
      FILE
    );

    expect(fixed).toBe(
      [
        "import { test } from 'bun:test';",
        "import { join } from 'node:path';",
        "import { Client } from 'pg';",
        '',
        "import { tempFolder } from '@bfloo/test-harness';",
        '',
        "import { up } from '../up.ts';",
        "import { a } from './a.ts';",
        ''
      ].join('\n')
    );
  });

  // `arg` sorts before `bun` and `node:fs` by name: only the runtime's modules counted as
  // builtins, in a group of their own, would keep it after them
  test("sorts the runtime's own and npm's packages as one group", () => {
    const fixed = fix(
      [
        "import { readFileSync } from 'node:fs';",
        "import { Glob } from 'bun';",
        "import arg from 'arg';",
        ''
      ].join('\n'),
      FILE
    );

    expect(fixed).toBe(
      [
        "import arg from 'arg';",
        "import { Glob } from 'bun';",
        "import { readFileSync } from 'node:fs';",
        ''
      ].join('\n')
    );
  });

  // `./a.ts` sorts before `./z.ts` by name, and `node:path` before both: only a group of their
  // own above the others keeps the side-effect imports first, in their written order
  test('puts side-effect imports first, in the order they are written', () => {
    const fixed = fix(
      [
        "import { z } from './z.ts';",
        "import './setup.ts';",
        "import { a } from './a.ts';",
        "import { join } from 'node:path';",
        "import 'a-polyfill';",
        ''
      ].join('\n'),
      FILE
    );

    expect(fixed).toBe(
      [
        "import './setup.ts';",
        "import 'a-polyfill';",
        '',
        "import { join } from 'node:path';",
        '',
        "import { a } from './a.ts';",
        "import { z } from './z.ts';",
        ''
      ].join('\n')
    );
  });

  test('sorts a type-only import by where it imports from, among the others', () => {
    const fixed = fix(
      [
        "import ts from 'typescript-eslint';",
        "import type { Linter } from 'eslint';",
        "import { Glob } from 'bun';",
        ''
      ].join('\n'),
      FILE
    );

    expect(fixed).toBe(
      [
        "import { Glob } from 'bun';",
        "import type { Linter } from 'eslint';",
        "import ts from 'typescript-eslint';",
        ''
      ].join('\n')
    );
  });

  test('sorts the names inside an import, whatever their case', () => {
    const fixed = fix(
      "import { type Text, render, Outcome, wantsColour } from './output.ts';\n",
      FILE
    );

    expect(fixed).toBe("import { Outcome, render, type Text, wantsColour } from './output.ts';\n");
  });

  test('reports an import out of its group', () => {
    const problems = lint(
      "import { a } from './a.ts';\nimport { join } from 'node:path';\n\njoin(a);\n",
      FILE
    );

    expect(problems).toEqual([
      {
        line: 2,
        rule: 'perfectionist/sort-imports',
        message: 'Expected "node:path" (builtin) to come before "./a.ts" (sibling).'
      }
    ]);
  });
});
