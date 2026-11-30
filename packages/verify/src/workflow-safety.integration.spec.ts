// The repository's own GitHub Actions files held to the safety rules: the Action (action.yml) and
// every workflow, so a new unpinned action or an input written into a script fails the tests. A
// workflow is found by its name in either spelling, `.yml` or `.yaml`, so none escapes the rules
// for its spelling, and a `.yaml` one is refused

import { describe, expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import { ROOT } from './test/checks.ts';
import { workflowFileNames, workflowNameProblems, workflowProblems } from './workflow-safety.ts';

// The workflows' folder
const WORKFLOWS = join(ROOT, '.github', 'workflows');

// The names in the workflows' folder
const NAMES = readdirSync(WORKFLOWS);

// The files to hold to the rules, as paths from the repository's root: the Action and each workflow
const FILES = [
  'action.yml',
  ...workflowFileNames(NAMES).map((name) => join('.github', 'workflows', name))
];

describe('the repository GitHub Actions files', () => {
  test('include the Action and the workflows', () => {
    expect(FILES.length).toBeGreaterThan(2);
  });

  test('include the release workflow', () => {
    expect(FILES).toContain(join('.github', 'workflows', 'release.yml'));
  });

  test('include the WSL workflow', () => {
    expect(FILES).toContain(join('.github', 'workflows', 'wsl.yml'));
  });

  test('spell every workflow .yml', () => {
    expect(workflowNameProblems(NAMES)).toEqual([]);
  });

  test.each(FILES)('%s passes the safety rules', async (file) => {
    const text = await Bun.file(join(ROOT, file)).text();

    expect(workflowProblems(Bun.YAML.parse(text), text)).toEqual([]);
  });
});
