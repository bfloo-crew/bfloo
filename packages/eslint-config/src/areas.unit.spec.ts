// The config `areas()` builds: the area table held over a package's own code, and its specs, its
// fixtures and its test tooling left free, as they import what they test from wherever it is

import { describe, expect, test } from 'bun:test';

import { areas } from './areas.ts';
import { baseConfig } from './base.ts';
import { problemsOf } from './test/lint.ts';

// A package at the linter's cwd, whose `src/main.ts` may import nothing, as its config would list
// it
const CONFIG = [
  ...baseConfig,
  areas({ root: '/repository/src', areas: { 'main.ts': [] }, modules: {} })
];

describe('areas', () => {
  test("holds the package's own code to the table", () => {
    expect(problemsOf('bfloo/area-imports', "import 'zod';\n", 'src/main.ts', CONFIG)).toEqual([
      {
        line: 1,
        message:
          "zod isn't in the table of modules: a new module is a decision (docs/architecture.md)."
      }
    ]);
  });

  test.each([
    { case: 'a spec', path: 'src/main.unit.spec.ts' },
    { case: 'a fixtures file', path: 'src/main.fixtures.ts' },
    { case: 'test tooling', path: 'src/test/project.ts' },
    { case: 'a file outside src/', path: 'scripts/build.ts' }
  ])('leaves $case free', ({ path }) => {
    expect(problemsOf('bfloo/area-imports', "import 'zod';\n", path, CONFIG)).toEqual([]);
  });
});
