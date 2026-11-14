// The repository's own GitHub Actions files held to the safety rules: the Action (action.yml) and
// every workflow, so a new unpinned action or an input written into a script fails the tests

import { describe, expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import { ROOT } from './test/checks.ts';
import { workflowProblems } from './workflow-safety.ts';

// The workflows' folder
const WORKFLOWS = join(ROOT, '.github', 'workflows');

// The files to hold to the rules, as paths from the repository's root: the Action and each workflow
const FILES = [
  'action.yml',
  ...readdirSync(WORKFLOWS)
    .filter((name) => name.endsWith('.yml'))
    .map((name) => join('.github', 'workflows', name))
];

describe('the repository GitHub Actions files', () => {
  test('include the Action and the workflows', () => {
    expect(FILES.length).toBeGreaterThan(2);
  });

  test.each(FILES)('%s passes the safety rules', async (file) => {
    const text = await Bun.file(join(ROOT, file)).text();

    expect(workflowProblems(Bun.YAML.parse(text), text)).toEqual([]);
  });
});
