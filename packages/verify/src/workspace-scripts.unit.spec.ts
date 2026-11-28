// The rule about the packages' test scripts, over hand-made manifests: the harness's command alone
// or with arguments, what is more than that, the harness's own script, a missing name, and what
// the rule leaves out

import { describe, expect, test } from 'bun:test';

import { workspaceTests } from './workspace-scripts.ts';

// The manifests of a workspace: the root, and a package at each path
const workspace = (packages: Record<string, unknown>) =>
  new Map<string, unknown>([
    ['', { name: 'root', scripts: { test: 'bun run --workspaces --if-present test' } }],
    ...Object.entries(packages)
  ]);

// A package with a name and a test script
const withScript = (name: string, test: unknown) => ({ name, scripts: { test } });

// The harness's own manifest, with the script given
const harness = (test: unknown) => ({
  name: '@bfloo/test-harness',
  bin: { 'bfloo-test': './src/run.ts' },
  scripts: { test }
});

describe('workspaceTests', () => {
  test('refuses a name two packages with tests share, as their lines would be one', () => {
    const found = workspaceTests(
      workspace({
        'packages/a': withScript('@bfloo/a', 'bfloo-test'),
        'packages/b': withScript('@bfloo/a', 'bfloo-test')
      })
    );

    expect(found.problems).toEqual(['packages/b has the name "@bfloo/a" of another package']);
  });

  test('accepts a package whose script is bfloo-test, alone or with arguments', () => {
    const found = workspaceTests(
      workspace({
        'packages/a': withScript('@bfloo/a', 'bfloo-test'),
        'packages/b': withScript('@bfloo/b', 'bfloo-test --bail src/x.unit.spec.ts')
      })
    );

    expect(found).toEqual({ names: ['@bfloo/a', '@bfloo/b'], problems: [] });
  });

  test.each([
    ['&&', 'bfloo-test && echo done'],
    ['||', 'bfloo-test || true'],
    [';', 'bfloo-test; echo done'],
    ['|', 'bfloo-test | cat'],
    ['&', 'bfloo-test &'],
    ['a redirection', 'bfloo-test > out.txt'],
    ['a substitution', 'bfloo-test $(echo x)'],
    ['a backtick', 'bfloo-test `echo x`'],
    ['a variable', 'bfloo-test $HOME']
  ])('refuses a script with %s in it', (_, script) => {
    const found = workspaceTests(workspace({ 'packages/a': withScript('@bfloo/a', script) }));

    expect(found.problems).toEqual([`packages/a runs its tests with ${JSON.stringify(script)}`]);
  });

  test('refuses a bare bun test, naming the package and the script', () => {
    const found = workspaceTests(
      workspace({ 'packages/billing': withScript('billing', 'bun test') })
    );

    expect(found.problems).toEqual(['packages/billing runs its tests with "bun test"']);
  });

  test('refuses a command that only starts like the harness’s', () => {
    const found = workspaceTests(
      workspace({ 'packages/a': withScript('@bfloo/a', 'bfloo-testing') })
    );

    expect(found.problems).toEqual(['packages/a runs its tests with "bfloo-testing"']);
  });

  test('refuses a test script that is not text', () => {
    const found = workspaceTests(
      workspace({ 'packages/a': withScript('@bfloo/a', ['bfloo-test']) })
    );

    expect(found.problems).toEqual(['packages/a runs its tests with ["bfloo-test"]']);
  });

  test('accepts the harness’s own script, which runs the file its bin names', () => {
    const found = workspaceTests(
      workspace({ 'packages/test-harness': harness('bun --no-env-file src/run.ts') })
    );

    expect(found).toEqual({ names: ['@bfloo/test-harness'], problems: [] });
  });

  test.each(['bfloo-test', 'bun src/run.ts', 'bun --no-env-file src/other.ts'])(
    'refuses %p as the script of the package that provides bfloo-test',
    (script) => {
      const found = workspaceTests(workspace({ 'packages/test-harness': harness(script) }));

      expect(found.problems).toEqual([
        `packages/test-harness runs its tests with ${JSON.stringify(script)}, not "bun --no-env-file src/run.ts"`
      ]);
    }
  );

  test('reads a bin that is a string, named for the package without its scope', () => {
    const manifest = {
      name: '@bfloo/bfloo-test',
      bin: './run.ts',
      scripts: { test: 'bfloo-test' }
    };

    const found = workspaceTests(workspace({ 'packages/x': manifest }));

    expect(found.problems).toEqual([
      'packages/x runs its tests with "bfloo-test", not "bun --no-env-file run.ts"'
    ]);
  });

  test('refuses a package with a test script and no name', () => {
    const found = workspaceTests(workspace({ 'packages/x': { scripts: { test: 'bfloo-test' } } }));

    expect(found).toEqual({
      names: [],
      problems: ['packages/x has a test script but no name']
    });
  });

  test('says both when a package has no name and the wrong script', () => {
    const found = workspaceTests(workspace({ 'packages/x': { scripts: { test: 'bun test' } } }));

    expect(found.problems).toEqual([
      'packages/x has a test script but no name',
      'packages/x runs its tests with "bun test"'
    ]);
  });

  test('skips the root, whatever its test script', () => {
    const found = workspaceTests(new Map([['', withScript('bfloo-workspace', 'bun test')]]));

    expect(found).toEqual({ names: [], problems: [] });
  });

  test('leaves out a package with no test script, and its name', () => {
    const found = workspaceTests(
      workspace({
        'packages/config': { name: '@bfloo/config' },
        'packages/lint': { name: '@bfloo/lint', scripts: { check: 'tsc' } }
      })
    );

    expect(found).toEqual({ names: [], problems: [] });
  });
});
