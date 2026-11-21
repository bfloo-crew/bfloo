// The rule `bfloo/file-names`, as the shared config turns it on: which names under `src/` it
// accepts, and what it says of each it refuses

import { describe, expect, test } from 'bun:test';

import { problemsOf } from '../test/lint.ts';

// What the rule alone says of an empty file at a path, its messages only
function nameProblems(path: string) {
  return problemsOf('bfloo/file-names', '', path).map(({ message }) => message);
}

describe('bfloo/file-names', () => {
  test.each([
    { case: 'kebab-case folders and files', path: 'packages/x/src/connection/client-config.ts' },
    { case: 'a word that ends in a digit', path: 'packages/x/src/lib/utf-8.ts' },
    { case: 'utils under lib', path: 'packages/x/src/lib/utils/nearest.ts' },
    { case: "a unit spec's stem", path: 'packages/x/src/lib/yaml/read.unit.spec.ts' },
    { case: "an integration spec's stem", path: 'packages/x/src/project/find.integration.spec.ts' },
    { case: "a docker spec's stem", path: 'packages/x/src/lib/docker.docker.spec.ts' },
    { case: "a binary spec's stem", path: 'packages/x/src/main.binary.spec.ts' },
    { case: "a fixtures file's stem", path: 'packages/x/src/project.fixtures.ts' },
    { case: "a declaration file's stem", path: 'packages/x/src/env.d.ts' },
    { case: "a JavaScript file's stem", path: 'packages/x/src/legacy-loader.mjs' },
    { case: 'the test tooling folder', path: 'packages/x/src/test/project.fixtures.ts' },
    { case: 'a file outside src/, whatever its name', path: 'packages/x/scripts/Build_Thing.ts' },
    // The spec-name rule reports these; this rule leaves them, so each has that one problem only
    { case: 'a spec named another way, as a.spec.ts', path: 'packages/x/src/a.spec.ts' },
    { case: 'a spec named another way, as a_spec.ts', path: 'packages/x/src/a_spec.ts' },
    { case: 'a spec named another way, as a.unit.test.ts', path: 'packages/x/src/a.unit.test.ts' }
  ])('accepts $case', ({ path }) => {
    expect(nameProblems(path)).toEqual([]);
  });

  test.each([
    {
      case: 'a camelCase file',
      path: 'packages/x/src/clientConfig.ts',
      message:
        "clientConfig isn't kebab-case: lowercase letters and digits, starting with a letter, words joined by `-` (AGENTS.md, Conventions)."
    },
    {
      case: "a camelCase spec's stem",
      path: 'packages/x/src/clientConfig.unit.spec.ts',
      message:
        "clientConfig isn't kebab-case: lowercase letters and digits, starting with a letter, words joined by `-` (AGENTS.md, Conventions)."
    },
    {
      case: 'a folder with capitals and _',
      path: 'packages/x/src/My_Folder/a.ts',
      message:
        "My_Folder isn't kebab-case: lowercase letters and digits, starting with a letter, words joined by `-` (AGENTS.md, Conventions)."
    },
    {
      case: "a camelCase docker spec's stem",
      path: 'packages/x/src/clientConfig.docker.spec.ts',
      message:
        "clientConfig isn't kebab-case: lowercase letters and digits, starting with a letter, words joined by `-` (AGENTS.md, Conventions)."
    },
    {
      case: "a docker spec's stem that says nothing",
      path: 'packages/x/src/helpers.docker.spec.ts',
      message:
        'helpers says nothing of what it holds: name it for its one topic (AGENTS.md, Conventions).'
    },
    {
      case: 'a name starting with a digit',
      path: 'packages/x/src/1st.ts',
      message:
        "1st isn't kebab-case: lowercase letters and digits, starting with a letter, words joined by `-` (AGENTS.md, Conventions)."
    },
    {
      case: 'a doubled -',
      path: 'packages/x/src/a--b.ts',
      message:
        "a--b isn't kebab-case: lowercase letters and digits, starting with a letter, words joined by `-` (AGENTS.md, Conventions)."
    },
    {
      case: 'a helpers folder',
      path: 'packages/x/src/helpers/a.ts',
      message:
        'helpers says nothing of what it holds: name it for its one topic (AGENTS.md, Conventions).'
    },
    {
      case: 'a shared file',
      path: 'packages/x/src/shared.ts',
      message:
        'shared says nothing of what it holds: name it for its one topic (AGENTS.md, Conventions).'
    },
    {
      case: 'lib below src/',
      path: 'packages/x/src/program/lib/a.ts',
      message:
        'Only src/lib is named lib: the code that knows nothing of the product (AGENTS.md, Conventions).'
    },
    {
      case: 'a file named lib',
      path: 'packages/x/src/lib.ts',
      message:
        'Only src/lib is named lib: the code that knows nothing of the product (AGENTS.md, Conventions).'
    },
    {
      case: 'utils right under src/',
      path: 'packages/x/src/utils/a.ts',
      message: 'Only src/lib/utils is named utils: the small helpers (AGENTS.md, Conventions).'
    },
    {
      case: 'a file named utils inside lib/',
      path: 'packages/x/src/lib/yaml/utils.ts',
      message: 'Only src/lib/utils is named utils: the small helpers (AGENTS.md, Conventions).'
    }
  ])('refuses $case', ({ path, message }) => {
    expect(nameProblems(path)).toEqual([message]);
  });
});
