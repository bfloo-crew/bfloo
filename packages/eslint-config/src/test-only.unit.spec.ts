// The test-only boundary: each test-only import refused in a package's own code, static and by
// `import()`, the tests left free, and the boundary lifted for test tooling

import { describe, expect, test } from 'bun:test';

import { codeConfig } from './base.ts';
import { testToolingConfig } from './test-only.ts';
import { lint } from './test/lint.ts';

// What a test-only import is told, written out
const TEST_ONLY = 'Test only: code outside the tests never imports it (AGENTS.md).';

describe('testOnlyBoundary', () => {
  test.each([
    { source: 'bun:test' },
    { source: 'bun:test/x' },
    { source: '@bfloo/test-harness' },
    { source: './test/x.ts' },
    { source: '../test' },
    { source: './x.fixtures.ts' },
    { source: './x.fixtures' }
  ])("refuses an import of $source in a package's code", ({ source }) => {
    expect(lint(`import '${source}';\n`, 'packages/x/src/a.ts')).toEqual([
      {
        line: 1,
        rule: 'no-restricted-imports',
        message: `'${source}' import is restricted from being used by a pattern. ${TEST_ONLY}`
      }
    ]);
  });

  test.each([
    { source: 'bun:test' },
    { source: 'bun:test/x' },
    { source: '@bfloo/test-harness' },
    { source: './test/x.ts' },
    { source: '../test' },
    { source: './x.fixtures.ts' },
    { source: './x.fixtures' }
  ])("refuses an import() of $source in a package's code", ({ source }) => {
    expect(lint(`void import('${source}');\n`, 'packages/x/src/a.ts')).toEqual([
      { line: 1, rule: 'no-restricted-syntax', message: TEST_ONLY }
    ]);
  });

  // The positive controls: names that only resemble a test-only one
  test.each([{ source: './testing.ts' }, { source: 'bun' }, { source: './x.fixture.ts' }])(
    'passes an import of $source',
    ({ source }) => {
      expect(lint(`import '${source}';\n`, 'packages/x/src/a.ts')).toEqual([]);
    }
  );

  test.each([{ source: './testing.ts' }, { source: 'bun' }, { source: './x.fixture.ts' }])(
    'passes an import() of $source',
    ({ source }) => {
      expect(lint(`void import('${source}');\n`, 'packages/x/src/a.ts')).toEqual([]);
    }
  );

  test.each([
    { place: 'test-only code', path: 'packages/x/src/test/a.ts' },
    { place: 'a fixtures file', path: 'packages/x/src/a.fixtures.ts' }
  ])('lets $place import the tests', ({ path }) => {
    const code = "import '@bfloo/test-harness';\n\nimport './test/x.ts';\n";

    expect(lint(code, path)).toEqual([]);
  });
});

describe('testToolingConfig', () => {
  // The shared config of a package that is test tooling throughout
  const config = [...codeConfig, testToolingConfig];

  test("lets a test-tooling package's code import bun:test", () => {
    expect(lint("import 'bun:test';\n", 'packages/x/src/a.ts', config)).toEqual([]);
  });

  test("lets a test-tooling package's code import() bun:test", () => {
    expect(lint("void import('bun:test');\n", 'packages/x/src/a.ts', config)).toEqual([]);
  });

  // The spec rules share their rule with the boundary, which this config switches off
  test("keeps the spec rules for a test-tooling package's specs", () => {
    const code =
      "import { expect, test } from 'bun:test';\n\ntest.only('adds', () => {\n  expect(1).toBe(1);\n});\n";

    expect(lint(code, 'packages/x/src/a.unit.spec.ts', config)).toEqual([
      {
        line: 3,
        rule: 'no-restricted-syntax',
        message: 'A .only left in a spec skips the rest of its file (unit.md).'
      }
    ]);
  });
});
