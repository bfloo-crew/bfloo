// The test harness's lint: the shared config, its own code free to import bun:test, the test
// script, the playground script and bfloo-dev's launcher as its entry points, and the line between
// the specs' helpers and the scripts' machinery

import { baseConfig } from '@bfloo/eslint-config/base';
import { entryPoints } from '@bfloo/eslint-config/entry-points';
import { TEST_FILES, testToolingConfig } from '@bfloo/eslint-config/test-only';

// What a file is told when it reaches into the scripts' machinery from the specs' side
const APART =
  'The helpers the specs import and the scripts share only harness-env.ts: ' +
  'runner/ is run.ts and playground.ts alone.';

// What a file of the machinery is told when it reaches out into the rest of the harness
const CONTAINED =
  'runner/ reads only harness-env.ts of the rest of the harness: what the scripts tell the specs.';

// The selector of an `import()` whose path matches a pattern, each `/` in it written as its
// six-character Unicode escape, because a `/` would end the selector's regex (as
// `testOnlyBoundary` does)
const importOf = (pattern) =>
  `ImportExpression[source.value=/${pattern.replace(/\//g, '\\u002F')}/]`;

// Everything in this package runs only under the tests or in development, so its own code may
// import bun:test. The test script, `bfloo-test`, ends with the tests' exit code, the playground
// script with its own, and bfloo-dev's launcher (dev-cli.ts) with 125 when it can't run the CLI
export default [
  ...baseConfig,
  testToolingConfig,
  entryPoints('src/run.ts', 'src/playground.ts', 'src/dev-cli.ts'),
  // What the specs import never reaches into the scripts' machinery, statically or by `import()`,
  // which `no-restricted-imports` doesn't look at
  {
    files: ['src/**'],
    ignores: [...TEST_FILES, 'src/run.ts', 'src/playground.ts', 'src/runner/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['**/runner', '**/runner/*'], message: APART }] }
      ],
      'no-restricted-syntax': ['error', { selector: importOf('(^|/)runner(/|$)'), message: APART }]
    }
  },
  // The machinery reads, of the rest, only what the scripts tell the spec files
  {
    files: ['src/runner/**'],
    ignores: TEST_FILES,
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['../*', '!../harness-env.ts'], message: CONTAINED }] }
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: `${importOf(String.raw`^\.\./`)}[source.value!='../harness-env.ts']`,
          message: CONTAINED
        }
      ]
    }
  }
];
