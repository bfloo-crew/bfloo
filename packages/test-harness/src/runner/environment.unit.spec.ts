// What the test script leaves out of the environment it hands on: every `GIT_` variable (the ones a
// git hook exports among them), libpq's `PG*` variables and GitHub's `GITHUB_ACTIONS`, and what it
// keeps and adds

import { describe, expect, test } from 'bun:test';

import { HARNESS_VARIABLE } from '../harness-env.ts';
import { testEnvironment, withoutGitVariables } from './environment.ts';

// The variables a git hook exports, which would point a spec's repository at the hook's or change
// what its commits say
const HOOK_VARIABLES = [
  'GIT_DIR',
  'GIT_INDEX_FILE',
  'GIT_WORK_TREE',
  'GIT_PREFIX',
  'GIT_AUTHOR_DATE',
  'GIT_CONFIG_PARAMETERS'
];

// Variables that only resemble the left-out ones: the rule is a prefix, so none of them goes
const LOOKALIKES = ['MY_GIT_DIR', 'GITX', 'GITHUB_TOKEN', 'PATH', 'HOME'];

describe('withoutGitVariables', () => {
  test.each(HOOK_VARIABLES)('leaves out %s', (name) => {
    expect(withoutGitVariables({ [name]: 'x', KEPT: 'y' })).toEqual({ KEPT: 'y' });
  });

  test.each(LOOKALIKES)('keeps %s, which only resembles one', (name) => {
    expect(withoutGitVariables({ [name]: 'x' })).toEqual({ [name]: 'x' });
  });

  test.each(['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM'])(
    "leaves out the developer's %s too, which bfloo-dev keeps",
    (name) => {
      expect(withoutGitVariables({ [name]: 'x' })).toEqual({});
    }
  );

  test('does not change the environment it is given', () => {
    const env = { GIT_DIR: '/hook', PATH: '/bin' };

    withoutGitVariables(env);

    expect(env).toEqual({ GIT_DIR: '/hook', PATH: '/bin' });
  });
});

describe('testEnvironment', () => {
  test.each([...HOOK_VARIABLES, 'PGSSLMODE', 'PGPASSWORD', 'GITHUB_ACTIONS'])(
    'leaves out %s',
    (name) => {
      expect(testEnvironment({ [name]: 'x' })).toEqual({ [HARNESS_VARIABLE]: '1' });
    }
  );

  test.each(LOOKALIKES)('keeps %s', (name) => {
    expect(testEnvironment({ [name]: 'x' })).toEqual({ [name]: 'x', [HARNESS_VARIABLE]: '1' });
  });

  test('sets the harness variable to 1, over any value it was given', () => {
    expect(testEnvironment({ [HARNESS_VARIABLE]: '0' })[HARNESS_VARIABLE]).toBe('1');
  });
});
