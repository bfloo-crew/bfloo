// The rules of the pull request's checks on small examples: a sound workflow passes, and each rule
// is broken once, by changing one job of the sound example, and refused in a sentence that names
// the job. The real file is held to the same rules by ci-workflow.integration.spec.ts

import { describe, expect, test } from 'bun:test';

import { ciWorkflowProblems } from './ci-workflow.ts';

// The draft rule every job of the checks carries
const SKIPS_DRAFT =
  "${{ github.event_name == 'workflow_dispatch' || !github.event.pull_request.draft }}";

// A workflow shaped like ci.yml with its jobs reduced to what the rules read. A test changes it
// with `edit` and says what the rules must say
const SOUND = `
on:
  pull_request:
    types: [opened, reopened, ready_for_review, synchronize, edited]
  workflow_dispatch:
jobs:
  code:
    name: Code
    if: ${SKIPS_DRAFT}
    steps:
      - run: bun run verify lockfile
  tests:
    name: Tests
    if: ${SKIPS_DRAFT}
    steps:
      - run: bun run verify tests
  checks:
    name: Checks
    needs: [code, tests]
    if: >-
      \${{ always() && (github.event_name == 'workflow_dispatch' ||
      !github.event.pull_request.draft) }}
    steps:
      - name: Every job passed
        env:
          RESULTS: \${{ join(needs.*.result, ' ') }}
        run: |
          for result in $RESULTS; do
            if [ "$result" != success ]; then
              exit 1
            fi
          done
`;

// The sound example with one change: the first `from` becomes `to`. It throws when the text isn't
// there, so a test can't pass by changing nothing
function edit(from: string, to: string): unknown {
  if (!SOUND.includes(from)) throw new Error(`no ${from}`);
  return Bun.YAML.parse(SOUND.replace(from, () => to));
}

describe('ciWorkflowProblems', () => {
  test('passes a sound workflow', () => {
    expect(ciWorkflowProblems(Bun.YAML.parse(SOUND))).toEqual([]);
  });

  test('refuses a workflow with no job named Checks', () => {
    expect(ciWorkflowProblems(edit('name: Checks', 'name: All'))).toEqual([
      'the workflow must have one job named Checks, and has 0'
    ]);
  });

  // The sentence for a workflow that does not run again when a pull request's base changes
  const NOT_ON_EDITED =
    'the workflow must run on the pull request event `edited`, which GitHub sends when the base changes, or a pull request pointed at another base would keep a result made against the old one';

  test.each([
    [
      'lists no types',
      'types: [opened, reopened, ready_for_review, synchronize, edited]',
      'branches: [main]'
    ],
    ['leaves edited out', 'synchronize, edited]', 'synchronize]'],
    [
      'is left out',
      '  pull_request:\n    types: [opened, reopened, ready_for_review, synchronize, edited]\n',
      ''
    ]
  ])(
    'refuses a pull request trigger that %s, which would keep a result for an old base',
    (_, from, to) => {
      expect(ciWorkflowProblems(edit(from, to))).toEqual([NOT_ON_EDITED]);
    }
  );

  test('refuses a job left out of what Checks needs', () => {
    expect(ciWorkflowProblems(edit('needs: [code, tests]', 'needs: [code]'))).toEqual([
      'job checks must need job tests, or tests failing would not stop a merge'
    ]);
  });

  test('refuses Checks without always(), which a failure before it would skip', () => {
    expect(ciWorkflowProblems(edit('${{ always() && (', '${{ ('))).toEqual([
      'job checks must run with always(), or a failure before it would skip it'
    ]);
  });

  test('refuses a job that a draft does not skip', () => {
    expect(ciWorkflowProblems(edit(`name: Tests\n    if: ${SKIPS_DRAFT}`, 'name: Tests'))).toEqual([
      'job tests must be skipped on a draft, as every job of the checks is'
    ]);
  });

  test('refuses Checks with no step that fails on a result but success', () => {
    expect(ciWorkflowProblems(edit('[ "$result" != success ]', '[ "$result" = failure ]'))).toEqual(
      ['job checks must have a step that fails when a job before it did not succeed']
    );
  });

  test('refuses a job that continues on error, whose failure would read as success', () => {
    expect(
      ciWorkflowProblems(
        edit('  tests:\n    name: Tests', '  tests:\n    continue-on-error: true\n    name: Tests')
      )
    ).toEqual(['job tests must not continue on error, or its failure would read as success']);
  });

  test('passes a job that says it does not continue on error', () => {
    expect(
      ciWorkflowProblems(
        edit('  tests:\n    name: Tests', '  tests:\n    continue-on-error: false\n    name: Tests')
      )
    ).toEqual([]);
  });

  test.each([
    [
      'runs only on a condition',
      '      - name: Every job passed',
      '      - name: Every job passed\n        if: false'
    ],
    [
      'continues on error',
      '      - name: Every job passed',
      '      - name: Every job passed\n        continue-on-error: true'
    ],
    ['does not exit non-zero', 'exit 1', 'echo failed']
  ])('refuses a judging step that %s', (_, from, to) => {
    expect(ciWorkflowProblems(edit(from, to))).toEqual([
      'job checks must have a step that fails when a job before it did not succeed'
    ]);
  });

  test('refuses a step that reads the results some other way', () => {
    expect(ciWorkflowProblems(edit("join(needs.*.result, ' ')", 'needs.code.result'))).toEqual([
      'job checks must have a step that fails when a job before it did not succeed'
    ]);
  });
});
