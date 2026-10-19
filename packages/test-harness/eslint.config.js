// The test harness's lint: the shared config, its own code free to import bun:test, the test
// script as its one entry point, and the line between the specs' helpers and the script's
// machinery

import { baseConfig } from '@bfloo/eslint-config/base';
import { entryPoints } from '@bfloo/eslint-config/entry-points';
import { TEST_FILES, testToolingConfig } from '@bfloo/eslint-config/test-only';

// What a file is told when it crosses the line between the specs' helpers and the test script
const APART =
  'The helpers the specs import and the test script share only harness-env.ts: the script reaches ' +
  'its machinery through runner/index.ts.';

// The selector of an `import()` whose path matches a pattern, each `/` in it written as its
// six-character Unicode escape, because a `/` would end the selector's regex (as
// `testOnlyBoundary` does)
const importOf = (pattern) =>
  `ImportExpression[source.value=/${pattern.replace(/\//g, '\\u002F')}/]`;

// Everything in this package runs only under the tests, so its own code may import bun:test. The
// test script, `bfloo-test`, ends with the tests' exit code
export default [
  ...baseConfig,
  testToolingConfig,
  entryPoints('src/run.ts'),
  // What the specs import never reaches into the test script's machinery, statically or by
  // `import()`, which `no-restricted-imports` doesn't look at
  {
    files: ['src/**'],
    ignores: [...TEST_FILES, 'src/run.ts', 'src/runner/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['**/runner', '**/runner/*'], message: APART }] }
      ],
      'no-restricted-syntax': ['error', { selector: importOf('(^|/)runner(/|$)'), message: APART }]
    }
  },
  // The machinery reads, of the rest, only what the script tells the spec files
  {
    files: ['src/runner/**'],
    ignores: TEST_FILES,
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['../*', '!../harness-env.ts'], message: APART }] }
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: `${importOf(String.raw`^\.\./`)}[source.value!='../harness-env.ts']`,
          message: APART
        }
      ]
    }
  },
  // The script reaches its machinery through the door
  {
    files: ['src/run.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['./runner/*', '!./runner/index.ts'], message: APART }] }
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: `${importOf(String.raw`^\./runner/`)}[source.value!='./runner/index.ts']`,
          message: APART
        }
      ]
    }
  }
];
