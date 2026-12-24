// The manual's own workflow examples held to the repository's workflows: every action in a `yaml`
// block under manual/ and in the root README has the pin the workflows and `action.yml` give it, so
// an example cannot go stale or fail when pasted; and the step with which each example's deploy
// refuses a gate of an earlier attempt, run as written

import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { attemptChecks, exampleActions, workflowExampleProblems } from './manual-workflows.ts';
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

  // Runs a check as GitHub runs a step's script, in the second attempt of a run, after a gate of
  // the attempt given, which is empty where no gate ran
  const exitAfterGateOf = (script: string, attempt: string) =>
    Bun.spawnSync(['bash', '-e', '-c', script], {
      env: { PATH: process.env.PATH, GATE_ATTEMPT: attempt, GITHUB_RUN_ATTEMPT: '2' }
    }).exitCode;

  test.each([
    { name: 'gate', count: 3 },
    { name: 'quick-start-drizzle', count: 1 },
    { name: 'quick-start-prisma', count: 1 },
    { name: 'quick-start-dbmate', count: 1 }
  ])('deploy on the $name page after a gate of the same attempt alone', ({ name, count }) => {
    const checks = attemptChecks(PAGES.get(`manual/cli/${name}.md`) ?? '');

    expect(
      checks.map((script) => ['2', '1', ''].map((attempt) => exitAfterGateOf(script, attempt)))
    ).toEqual(Array(count).fill([0, 1, 1]));
  });
});
