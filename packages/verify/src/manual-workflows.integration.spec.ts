// The manual's own workflow examples held to the repository's workflows: every action in a `yaml`
// block under manual/ and in the root README has the pin the workflows and `action.yml` give it, so
// an example cannot go stale or fail when pasted

import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { exampleActions, workflowExampleProblems } from './manual-workflows.ts';
import { ROOT } from './test/checks.ts';

// The files under a folder whose name ends so, by path from the repository's root
function filesUnder(folder: string, ending: string) {
  return readdirSync(join(ROOT, folder), { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith(ending))
    .map((name) => `${folder}/${name}`);
}

// The text of each file, by its path
function readAll(paths: string[]) {
  return new Map(paths.map((path) => [path, readFileSync(join(ROOT, path), 'utf8')]));
}

// The manual's pages and the root README
const PAGES = readAll([...filesUnder('manual', '.md'), 'README.md']);

// The repository's workflows and its Action, whose pins the examples copy
const WORKFLOWS = readAll([...filesUnder('.github/workflows', '.yml'), 'action.yml']);

describe('the workflow examples of the manual', () => {
  test("have the pins of the repository's workflows", () => {
    expect(workflowExampleProblems(PAGES, WORKFLOWS)).toEqual([]);
  });

  test.each([{ name: 'gate' }, { name: 'github-action' }])(
    'are on the $name page, with a checkout',
    ({ name }) => {
      const page = PAGES.get(`manual/cli/${name}.md`) ?? '';

      expect(exampleActions(page)).toContain('actions/checkout');
    }
  );
});
