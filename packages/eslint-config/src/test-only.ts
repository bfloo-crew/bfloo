// What counts as test-only code, and the line that keeps it out of a package's own: no import of
// it, static or by `import()`, outside the tests, lifted for a package that is test tooling
// throughout

import type { Linter } from 'eslint';

/**
 * The spec files' patterns.
 *
 * Every name `bun test` runs: `*.spec.*`, `*.test.*`, `*_spec.*` and `*_test.*`, in any of the
 * JavaScript and TypeScript extensions.
 */
export const SPEC_FILES = ['**/*{.,_}{spec,test}.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'];

// The patterns below start with `**/` because flat config resolves a pattern from the folder of the
// config file that holds it: a package without an eslint.config.js of its own is linted with the
// root's, where a bare `src/**` would only reach the root's own src

/**
 * The patterns of code only the tests run (AGENTS.md): specs, the builders they share and a
 * package's own test tooling.
 */
export const TEST_FILES = [...SPEC_FILES, '**/*.fixtures.ts', '**/src/test/**'];

// Modules only the tests use, each refused with its subpaths
const TEST_ONLY_PACKAGES = ['bun:test', '@bfloo/test-harness'];

// What code outside the tests is told when it imports test-only code
const TEST_ONLY_MESSAGE = 'Test only: code outside the tests never imports it (AGENTS.md).';

/**
 * What code outside the tests never imports, as `no-restricted-imports` patterns: `bun:test`, the
 * test harness, any `test/` directory and the shared builders.
 *
 * Flat config replaces a rule's options rather than merging them, so a package that restricts
 * imports of its own for some files restates these patterns in that block.
 */
export const TEST_ONLY_IMPORTS = [
  {
    group: [
      ...TEST_ONLY_PACKAGES.flatMap((name) => [name, `${name}/*`]),
      '**/test',
      '**/test/**',
      '*.fixtures',
      '*.fixtures.ts'
    ],
    message: TEST_ONLY_MESSAGE
  }
];

// A name as the selector's regex below reads it: `$` and `.` taken literally, and `/` written as
// its six-character Unicode escape (the second replace spells it), because a `/` would end the
// selector's regex
const literal = (name: string) => name.replace(/[$.]/g, '\\$&').replace(/\//g, '\\u002F');

// The same names in an `import()`, which `no-restricted-imports` doesn't look at and a bundler
// follows all the same. Built from the same list, so the two can't drift apart
const TEST_ONLY_IMPORT_EXPRESSION = {
  selector: `ImportExpression[source.value=/${[
    `^(${TEST_ONLY_PACKAGES.map(literal).join('|')})(\\u002F|$)`,
    '(^|\\u002F)test(\\u002F|$)',
    '\\.fixtures(\\.ts)?$'
  ].join('|')}/]`,
  message: TEST_ONLY_MESSAGE
};

/**
 * The config that refuses test-only imports, static and `import()`, in a package's own code:
 * `src/` but its tests.
 */
export const testOnlyBoundary: Linter.Config = {
  files: ['**/src/**'],
  ignores: TEST_FILES,
  // Imported in shipped code, a bundler would build test code into what ships, and nothing would
  // fail
  rules: {
    'no-restricted-imports': ['error', { patterns: TEST_ONLY_IMPORTS }],
    'no-restricted-syntax': ['error', TEST_ONLY_IMPORT_EXPRESSION]
  }
};

/**
 * The config that lifts {@link testOnlyBoundary} for a package that is test tooling throughout,
 * such as `@bfloo/test-harness`, whose own code runs only under the tests and so may import
 * `bun:test`. Its specs keep the spec rules: they are left out here.
 */
export const testToolingConfig: Linter.Config = {
  files: ['**/src/**'],
  ignores: TEST_FILES,
  rules: {
    'no-restricted-imports': 'off',
    'no-restricted-syntax': 'off'
  }
};
