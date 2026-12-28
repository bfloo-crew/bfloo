// The testing guides as lint holds them for spec files: the Vitest plugin's rules that fit
// bun:test, and selectors for what it can't see

import vitest from '@vitest/eslint-plugin';
import type { Linter } from 'eslint';

// Explicit extension: this is resolved by Node, which does not guess extensions the way a
// bundler does.
import { SPEC_FILES } from './test-only.ts';

// One entry of `no-restricted-syntax`: what it refuses, and what it says
type Selector = { selector: string; message: string };

// The names a spec's tests are called by, which lint knows them by: a spec imports them from
// bun:test as they are, never renamed (a selector below). Bun's `xit`, `xtest` and `xdescribe` are
// skips, which `no-disabled-tests` reports (as of 2026-10-18)
const TEST_NAMES = 'test|it|xit|xtest';

// The names of a spec's suites, the same way; `describePostgres` is the test harness's suite for
// the specs that need PostgreSQL
const SUITE_NAMES = 'describe|xdescribe|describePostgres';

// Every name a test or a suite is called by
const ALL_NAMES = `${TEST_NAMES}|${SUITE_NAMES}`;

// Where a chain starts, as paths below its part at `from` (`callee.` of a call, `object.` of a
// member): `test`, `test.skip`, `test.each(rows)` and `test.skip.each(rows)`. A longer chain holds
// a modifier refused on its own
const chainStart = (from: string) => [
  `${from}name`,
  `${from}object.name`,
  `${from}callee.object.name`,
  `${from}callee.object.object.name`
];

// A call to one of `names`, directly, through modifiers (`test.skip(…)`) and as a table
// (`test.each(rows)(…)`, `test.skip.each(rows)(…)`)
const callTo = (names: string) =>
  `:matches(${chainStart('callee.')
    .map((path) => `CallExpression[${path}=/^(${names})$/]`)
    .join(', ')})`;

// A call that declares a test
const TEST_CALL = callTo(TEST_NAMES);

// A call that declares a test or a suite
const ANY_CALL = callTo(ALL_NAMES);

// A modifier among `names` on a test or a suite, by dot, by bracket or destructured, anywhere in
// the chain: Bun takes one after another (`test.skip.only`) and after a table
// (`test.each(rows).only`). Only on those, so `report.failing` in code under test stays its own
const modifier = (names: string, message: string): Selector[] => [
  ...chainStart('object.').flatMap((path) =>
    ['name', 'value'].map((key) => ({
      selector: `MemberExpression[${path}=/^(${ALL_NAMES})$/][property.${key}=/^(${names})$/]`,
      message
    }))
  ),
  {
    selector: `VariableDeclarator[init.name=/^(${ALL_NAMES})$/] > ObjectPattern > Property[key.name=/^(${names})$/]`,
    message
  }
];

// Every kind of loop, as a selector's list
const LOOPS = 'ForStatement, ForInStatement, ForOfStatement, WhileStatement, DoWhileStatement';

// `process.env`, `Bun.env` (the same object in Bun) and `import.meta.env`, by dot or bracket, as
// the node at `path`
const isEnv = (path: string) =>
  `:matches([${path}.object.name=/^(process|Bun)$/], [${path}.object.type='MetaProperty'])` +
  `:matches([${path}.property.name='env'], [${path}.property.value='env'])`;

// What a test or a suite that runs only under a condition is told
const SOMETIMES =
  'A test that runs only sometimes is a skip the rest of the time: skip it with its ' +
  'TODO(scope), or split it (unit.md).';

// What a test with a loop, a condition or a `try` in it is told
const NO_LOGIC =
  'No logic in a test: no loops, conditions or try (unit.md). Rows that follow one rule are a ' +
  '`test.each` table, and logic a test needs lives in a helper outside it.';

// What tests written by a loop are told
const LOOPED_TESTS =
  'Tests that follow one rule are one `test.each` table, not a loop that writes them (unit.md).';

// What a spec that imports another spec is told
const SPEC_IMPORT = 'A spec never imports another spec (unit.md).';

// What a test that sleeps is told
const SLEEP =
  "A test never sleeps: fake the timers, or wait for a state with the harness's `eventually(…)` " +
  '(unit.md, integration.md).';

// What a matcher that passes for wrong values is told
const WEAK_MATCHER = 'A weak matcher passes for wrong values: compare the whole value (unit.md).';

// What a spec that changes the process's environment or folder is told
const ENVIRONMENT =
  "A spec never changes the process's environment or working folder: the code takes them as " +
  'values, and the test builds those (unit.md).';

// Refused in every spec. Lint catches the forms a test is written in by mistake, not every way
// around a rule: a value passed through a variable first goes unseen
const SPEC_SYNTAX: Selector[] = [
  // A `.only` runs that test alone and drops the rest of its file without a word, passing; Bun
  // refuses one only where `CI` is set (Bun 1.4.3, as of 2026-10-18). The plugin's own rule misses
  // one behind Bun's modifiers and after `.each(rows)`, and its fix breaks `test['only']`
  ...modifier('only', 'A .only left in a spec skips the rest of its file (unit.md).'),
  // Bun's own modifiers, which the plugin doesn't know: a `.skip` or `.only` behind one goes unseen
  ...modifier('if|skipIf|todoIf', SOMETIMES),
  ...modifier(
    'failing|failingIf',
    'A known failure is skipped with its TODO(scope), not turned into a pass (unit.md).'
  ),
  ...modifier(
    'concurrent|concurrentIf|serial|serialIf',
    "Tests run one at a time: the harness's setup resets spies, timers and the clock around each " +
      'test, which tests running together would share. `test` is already serial (unit.md).'
  ),
  {
    // The plugin sees a skip written before `.each`, not after it
    selector: `:matches(${['object.callee.object.name', 'object.callee.object.object.name']
      .map((path) => `MemberExpression[${path}=/^(${ALL_NAMES})$/]`)
      .join(', ')})[object.callee.property.name='each'][property.name='skip']`,
    message:
      'Skip a table as `test.skip.each(rows)`, where lint sees the skip and asks for its reason ' +
      '(unit.md).'
  },
  {
    selector: `ImportDeclaration[source.value='bun:test'] > :matches(ImportNamespaceSpecifier, ImportDefaultSpecifier, ImportSpecifier[imported.name=/^(${ALL_NAMES})$/]:not([local.name=/^(${ALL_NAMES})$/]))`,
    message:
      'Import what a spec uses from bun:test by its own name: lint knows a test by that name ' +
      '(unit.md).'
  },
  // The `> :function` keeps a table's rows out, and takes in what the test's own function holds,
  // helpers it declares included
  {
    selector: `${TEST_CALL} > :function :matches(IfStatement, SwitchStatement, ConditionalExpression, TryStatement, ${LOOPS})`,
    message: NO_LOGIC
  },
  {
    selector: `${TEST_CALL} > :function CallExpression[callee.property.name='forEach']`,
    message: NO_LOGIC
  },
  // A test or a suite written inside a loop or a condition, at any depth and in any wrapper, the
  // harness's included
  { selector: `:matches(${LOOPS}) ${ANY_CALL}`, message: LOOPED_TESTS },
  {
    selector: `CallExpression[callee.property.name=/^(forEach|map|flatMap)$/] > :function ${ANY_CALL}`,
    message: LOOPED_TESTS
  },
  {
    selector: `:matches(IfStatement, SwitchStatement, ConditionalExpression, LogicalExpression) ${ANY_CALL}`,
    message: SOMETIMES
  },
  {
    // One form of table for every spec, and the one whose rows the type check reads: in a template
    // the columns are text, and a row's values reach the test untyped
    selector: "TaggedTemplateExpression[tag.property.name='each']",
    message:
      'Write a table as rows of objects, not a tagged template, whose rows the type check cannot ' +
      'read (unit.md).'
  },
  {
    selector: `${ANY_CALL} > ObjectExpression > :matches(Property[key.name='retry'], Property[key.value='retry'])`,
    message: 'A flaky test is a bug, fixed the day it is found, never retried (unit.md).'
  },
  // By the matcher's own name, so every chain is caught: `.not`, `.resolves` and `.rejects`.
  // `not.toBeDefined` is exact, and stays
  {
    selector: 'CallExpression[callee.property.name=/^(toBeTruthy|toBeFalsy)$/]',
    message: WEAK_MATCHER
  },
  {
    selector:
      "CallExpression[callee.property.name='toBeDefined']:not([callee.object.property.name='not'])",
    message: WEAK_MATCHER
  },
  {
    selector: "CallExpression[callee.object.name='expect'][callee.property.name='anything']",
    message: '`expect.anything()` passes for wrong values: assert the value itself (unit.md).'
  },
  {
    selector: "CallExpression[callee.object.name='Bun'][callee.property.name=/^sleep(Sync)?$/]",
    message: SLEEP
  },
  {
    selector: "NewExpression[callee.name='Promise'] CallExpression[callee.name='setTimeout']",
    message: SLEEP
  },
  {
    // `vi.mock` and `jest.mock` replace the module before the spec's imports run, `mock.module` when
    // it is called (Bun 1.5.0, as of 2026-12-29)
    selector:
      "CallExpression:matches([callee.object.name='mock'][callee.property.name='module'], [callee.object.name=/^(vi|jest)$/][callee.property.name='mock'])",
    message:
      'No module mocks: one stays in place for every later test in its file, and stands for a ' +
      'collaborator the code should be given. Pass it in instead (unit.md).'
  },
  // A variable set, replaced, counted up or deleted, and the environment changed by a call
  { selector: `AssignmentExpression${isEnv('left.object')}`, message: ENVIRONMENT },
  { selector: `AssignmentExpression${isEnv('left')}`, message: ENVIRONMENT },
  { selector: `UpdateExpression${isEnv('argument.object')}`, message: ENVIRONMENT },
  {
    selector: `UnaryExpression[operator='delete']${isEnv('argument.object')}`,
    message: ENVIRONMENT
  },
  {
    selector: `CallExpression[callee.object.name=/^(Object|Reflect)$/][callee.property.name=/^(assign|set|defineProperty|defineProperties|deleteProperty)$/]${isEnv('arguments.0')}`,
    message: ENVIRONMENT
  },
  {
    selector:
      "CallExpression[callee.object.name='process']:matches([callee.property.name='chdir'], [callee.property.value='chdir'])",
    message: ENVIRONMENT
  },
  {
    selector: 'ImportExpression[source.value=/\\.(spec|test)(\\.[cm]?[jt]sx?)?$/]',
    message: SPEC_IMPORT
  }
];

// Flat config replaces a rule's options rather than merging them, so each block that sets this
// rule for specs builds its whole list here, its own entries added to the shared ones. The other
// configs that set it, testOnlyBoundary and testToolingConfig, leave specs out
const restrictedSyntax = (...extra: Selector[]): Linter.RuleEntry => [
  'error',
  ...SPEC_SYNTAX,
  ...extra
];

// A title that starts with "should", and what it is told
const SHOULD_TITLE: [string, string] = [
  '^[Ss]hould\\b',
  'Name the behaviour, not a wish: the title completes a sentence with its describe (unit.md).'
];

/**
 * The rules for spec files, from the testing guides (`docs/testing/`), in two blocks.
 *
 * The first holds every spec to the guides: the Vitest plugin's rules that hold for bun:test,
 * picked one by one (skips, titles, unawaited and unchecked assertions, the blank lines around
 * them), and selectors for what the plugin can't see: `.only`, Bun's own modifiers, logic in a
 * test, tests written by a loop or a condition, the tagged-template table, retries, weak
 * matchers, sleeps, module mocks, changes to the environment or the working folder, imports of
 * bun:test under other names and imports of other specs.
 *
 * The second refuses a spec not named `x.unit.spec.ts`, `x.integration.spec.ts`,
 * `x.docker.spec.ts` or `x.binary.spec.ts`, or not under `src/`.
 */
export const specConfig: Linter.Config[] = [
  {
    files: SPEC_FILES,
    plugins: { vitest },
    // Without this, the plugin takes nothing imported from bun:test for a test, and reports
    // nothing at all
    settings: { vitest: { vitestImports: ['bun:test'] } },
    // Not its recommended set, which holds rules for Vitest alone:
    // `prefer-called-exactly-once-with` asks for a matcher Bun lacks and `no-import-node-test`
    // rewrites imports to Vitest (as of 2026-10-18). `.only` is a selector's job, and the file's
    // name the second block's
    rules: {
      'vitest/consistent-test-it': ['error', { fn: 'test', withinDescribe: 'test' }],
      // The assertion stays in the test, where it can be seen (unit.md, "Before you push"): a
      // helper that asserts hides it
      'vitest/expect-expect': 'error',
      'vitest/no-commented-out-tests': 'error',
      'vitest/no-conditional-expect': 'error',
      // An error, because a warning never fails `bun run verify`. A skip the guides allow carries
      // its reason in the comment that allows it: `-- TODO(scope): why` (unit.md)
      'vitest/no-disabled-tests': 'error',
      'vitest/no-identical-title': 'error',
      'vitest/no-interpolation-in-snapshots': 'error',
      'vitest/no-standalone-expect': 'error',
      // The blank lines between act and assert (unit.md, "One behaviour, in three parts")
      'vitest/padding-around-expect-groups': 'error',
      // A bare `toThrow()` passes for any error (unit.md)
      'vitest/require-to-throw-message': 'error',
      'vitest/valid-describe-callback': 'error',
      // An async assertion nobody awaits checks nothing (unit.md, "Await everything")
      'vitest/valid-expect': ['error', { alwaysAwait: true }],
      'vitest/valid-expect-in-promise': 'error',
      'vitest/valid-title': [
        'error',
        { mustNotMatch: { test: SHOULD_TITLE, describe: SHOULD_TITLE } }
      ],
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'node:timers/promises', message: SLEEP },
            { name: 'timers/promises', message: SLEEP }
          ],
          patterns: [{ group: ['*.spec', '*.spec.*', '*.test', '*.test.*'], message: SPEC_IMPORT }]
        }
      ],
      'no-restricted-syntax': restrictedSyntax()
    }
  },
  // A spec named by its kind, under src/: Bun would run any spec it finds, anywhere
  {
    files: SPEC_FILES,
    ignores: ['**/src/**/*.{unit,integration,docker,binary}.spec.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntax({
        selector: 'Program',
        message:
          'A spec is x.unit.spec.ts, x.integration.spec.ts, x.docker.spec.ts or ' +
          'x.binary.spec.ts, under src/ beside the code it tests (docs/testing/README.md).'
      })
    }
  }
];
