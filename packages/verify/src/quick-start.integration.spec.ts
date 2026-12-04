// The manual's quick-start pages held to what is true: every page on disk against the rules, with
// the CLI's own reading of a config and a call, the reference pages' examples and action.yml's
// inputs, and every tool the rules know has its page

import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { actionNamesOf } from './kept-surface.ts';
import { missingPageProblems, quickStartProblems, REFERENCE_PATHS } from './quick-start.ts';
import { ROOT } from './test/checks.ts';
import { cliCollaborators } from './test/quick-start.fixtures.ts';

// The text of a file of the repository, by its path from the root
function read(path: string) {
  return readFileSync(join(ROOT, path), 'utf8');
}

// The quick-start pages on disk, by path
const PAGES = new Map(
  readdirSync(join(ROOT, 'manual/cli'))
    .filter((name) => /^quick-start-.+\.md$/.test(name))
    .map((name) => [`manual/cli/${name}`, read(`manual/cli/${name}`)])
);

// The inputs of the Action, from its action.yml: a file that cannot be read fails the spec with its
// problem, never becomes no inputs
function actionInputs() {
  const names = actionNamesOf(read('action.yml'));
  if ('problem' in names) throw new Error(names.problem);
  return names.inputs;
}

// The texts the pages' examples are held to
function references() {
  return {
    githubAction: read(REFERENCE_PATHS.githubAction),
    gate: read(REFERENCE_PATHS.gate),
    migrateCommand: read(REFERENCE_PATHS.migrateCommand),
    actionInputs: actionInputs()
  };
}

describe('the quick-start pages of the manual', () => {
  test('have no problem against the rules, the reference pages and the CLI', () => {
    expect(quickStartProblems(PAGES, references(), cliCollaborators())).toEqual([]);
  });

  test('are there for every tool the rules know', () => {
    expect(missingPageProblems([...PAGES.keys()])).toEqual([]);
  });
});
