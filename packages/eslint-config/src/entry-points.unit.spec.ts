// The exit code kept to entry points: every form of reaching it refused in a package's code, and
// allowed again for the files `entryPoints` names

import { describe, expect, test } from 'bun:test';

import { codeConfig } from './base.ts';
import { entryPoints } from './entry-points.ts';
import { lint } from './test/lint.ts';

// What code outside an entry point is told, written out
const EXIT =
  'Only an entry point ends the process or touches its exit code: return the code as a value ' +
  '(unit.md). Under the tests, process.exit(0) ends the whole run green.';

// A file that ends the process
const ENDS_THE_PROCESS = 'process.exit(1);\n';

describe('exitCodeBoundary', () => {
  test.each([
    { form: 'process.exit', code: 'process.exit(1);\n', property: 'process.exit' },
    { form: 'process.exitCode', code: 'process.exitCode = 1;\n', property: 'process.exitCode' },
    {
      form: 'process.exit destructured',
      code: 'const { exit } = process;\n\nexit(1);\n',
      property: 'process.exit'
    }
  ])("refuses $form in a package's code", ({ code, property }) => {
    expect(lint(code, 'packages/x/src/a.ts')).toEqual([
      {
        line: 1,
        rule: 'no-restricted-properties',
        message: `'${property}' is restricted from being used. ${EXIT}`
      }
    ]);
  });

  test.each([
    { place: 'a spec', path: 'packages/x/src/a.unit.spec.ts' },
    { place: 'test-only code', path: 'packages/x/src/test/a.ts' },
    { place: 'a fixtures file', path: 'packages/x/src/a.fixtures.ts' }
  ])('refuses process.exit in $place', ({ path }) => {
    expect(lint(ENDS_THE_PROCESS, path)).toEqual([
      {
        line: 1,
        rule: 'no-restricted-properties',
        message: `'process.exit' is restricted from being used. ${EXIT}`
      }
    ]);
  });

  test('leaves a script outside src/ alone', () => {
    expect(lint(ENDS_THE_PROCESS, 'packages/x/scripts/build.ts')).toEqual([]);
  });
});

describe('entryPoints', () => {
  // The shared config with one entry point named after it
  const config = [...codeConfig, entryPoints('packages/x/src/main.ts')];

  test('lets an entry point end the process', () => {
    expect(lint(ENDS_THE_PROCESS, 'packages/x/src/main.ts', config)).toEqual([]);
  });

  test('still refuses the file beside it', () => {
    expect(lint(ENDS_THE_PROCESS, 'packages/x/src/run.ts', config)).toEqual([
      {
        line: 1,
        rule: 'no-restricted-properties',
        message: `'process.exit' is restricted from being used. ${EXIT}`
      }
    ]);
  });
});
