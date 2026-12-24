// The workflow-example checks on pages that are right and pages that are wrong, so each rule is
// seen failing: another pin, a missing version, a placeholder, an action no workflow pins, the
// repository's own Action without a release's tag, two pins of one action in the workflows, a
// review workflow that does not run again when its pull request's base changes, a gate that can do
// more than read, and a deploy that takes a gate of an earlier attempt

import { describe, expect, test } from 'bun:test';

import { exampleActions, workflowExampleProblems } from './manual-workflows.ts';

// The commit the workflow below pins its checkout to
const COMMIT = '3d3c42e5aac5ba805825da76410c181273ba90b1';

// A commit that is no pin of the workflow
const OTHER_COMMIT = 'a'.repeat(40);

// A workflow that pins the checkout, below a commented-out line with an old pin
const WORKFLOW = `steps:\n  # - uses: actions/checkout@${OTHER_COMMIT} # v6.0.0\n  - uses: actions/checkout@${COMMIT} # v7.0.1\n`;

// Puts lines in a code block of a page
function block(lines: string, language = 'yaml', fence = '```') {
  return `${fence}${language}\n${lines}\n${fence}\n`;
}

// Checks one page against one workflow
function problemsOf(page: string, workflow = WORKFLOW) {
  return workflowExampleProblems(new Map([['page.md', page]]), new Map([['ci.yml', workflow]]));
}

describe('workflowExampleProblems', () => {
  test("accepts the workflows' pin, a release of the own Action and a local action", () => {
    const page = block(
      `- uses: actions/checkout@${COMMIT} # v7.0.1\n- uses: bfloo-crew/bfloo@v0.1.0\n- uses: ./local`
    );

    expect(problemsOf(page)).toEqual([]);
  });

  test.each([
    { name: 'another commit', reference: `${OTHER_COMMIT} # v7.0.1` },
    { name: 'another version', reference: `${COMMIT} # v6.0.0` },
    { name: 'no version', reference: COMMIT },
    { name: 'a tag', reference: 'v7' },
    { name: 'a placeholder', reference: '<commit hash> # v7.0.1' }
  ])('names an action with $name, and what to write', ({ reference }) => {
    const page = `# Page\n\n${block(`- uses: actions/checkout@${reference}`)}`;

    expect(problemsOf(page)).toEqual([
      `page.md:4 has not the pin of the repository's workflows: write "uses: actions/checkout@${COMMIT} # v7.0.1"`
    ]);
  });

  test.each([
    { name: 'a yml block', page: block('- uses: actions/checkout@v7', 'yml') },
    {
      name: 'a block fenced with tildes',
      page: block('- uses: actions/checkout@v7', 'yaml', '~~~')
    },
    {
      name: 'a block in a list',
      page: '1. Do:\n\n    ```yaml\n    uses: actions/checkout@v7\n    ```\n'
    },
    { name: 'a block never closed', page: '```yaml\nuses: actions/checkout@v7\n' },
    { name: 'a block after another', page: block('a: 1') + block('uses: actions/checkout@v7') }
  ])('reads $name', ({ page }) => {
    expect(problemsOf(page)).toHaveLength(1);
  });

  test('leaves running text and a block of another language alone', () => {
    const text = 'Never `uses: actions/checkout@v7`.\nuses: actions/checkout@v7\n\n';

    expect(problemsOf(text + block('uses: actions/checkout@v7', 'text'))).toEqual([]);
  });

  test('names an action that no workflow pins', () => {
    expect(problemsOf(block(`- uses: actions/cache@${OTHER_COMMIT} # v5.0.0`))).toEqual([
      'page.md:2 uses actions/cache, which no workflow of the repository pins: nothing would keep the example up to date'
    ]);
  });

  test.each([{ reference: 'main' }, { reference: 'v0' }, { reference: '<tag>' }])(
    'names the own Action at $reference',
    ({ reference }) => {
      expect(problemsOf(block(`- uses: bfloo-crew/bfloo@${reference}`))).toEqual([
        `page.md:2 names bfloo-crew/bfloo by "${reference}": write a release's tag, such as v0.1.0`
      ]);
    }
  );

  test.each([
    { name: 'on: pull_request', trigger: 'on: pull_request' },
    { name: 'on: [pull_request]', trigger: 'on: [pull_request]' },
    { name: 'a pull_request with no types', trigger: 'on:\n  pull_request:' },
    {
      name: 'types that leave out edited',
      trigger: 'on:\n  pull_request:\n    types: [opened, synchronize, reopened]'
    }
  ])('names a review workflow triggered by $name, and what to write', ({ trigger }) => {
    const page = `# Page\n\n${block(`name: Bfloo\n\n${trigger}\n\njobs:\n  review:\n    steps:\n      - uses: bfloo-crew/bfloo@v0.1.0`)}`;

    expect(problemsOf(page)).toEqual([
      'page.md:6 triggers the review without `types: [opened, synchronize, reopened, edited]` under `pull_request:`: a pull request pointed at another base is checked again only on `edited`'
    ]);
  });

  test('accepts a review workflow that lists edited, and a block that is no review', () => {
    const review = block(
      `on:\n  pull_request:\n    types: [opened, synchronize, reopened, edited]\njobs:\n  review:\n    steps:\n      - uses: bfloo-crew/bfloo@v0.1.0`
    );
    const deploy = block(
      'on:\n  push:\n    branches: [main]\njobs:\n  deploy:\n    steps:\n      - run: x'
    );

    expect(problemsOf(review + deploy)).toEqual([]);
  });

  // A gate and a deploy after it, as the manual writes them, with the parts a case leaves out or
  // writes otherwise
  const gated = (parts: { permissions?: string; attempt?: string; first?: string } = {}) =>
    block(
      [
        'jobs:',
        '  gate:',
        `    permissions: ${parts.permissions ?? '{ contents: read }'}`,
        `    outputs: { attempt: "${parts.attempt ?? '${{ github.run_attempt }}'}" }`,
        '    steps:',
        '      - run: bfloo gate --env production',
        '  deploy:',
        '    needs: gate',
        '    steps:',
        parts.first ??
          '      - { run: test "$GATE_ATTEMPT" = "$GITHUB_RUN_ATTEMPT", env: { GATE_ATTEMPT: "${{ needs.gate.outputs.attempt }}" } }',
        '      - run: ./deploy.sh'
      ].join('\n')
    );

  test('accepts a gate that can only read, and a deploy that checks its attempt first', () => {
    expect(problemsOf(gated())).toEqual([]);
  });

  test.each(['write-all', '{}', '{ contents: write }', '{ contents: read, id-token: write }'])(
    'names a gate whose job has the permissions %s',
    (permissions) => {
      expect(problemsOf(gated({ permissions }))).toEqual([
        'page.md:3 runs the gate: write `permissions:` with `contents: read` alone on the job itself'
      ]);
    }
  );

  test.each([
    { name: 'no check first', parts: { first: '      - run: git fetch' } },
    {
      name: 'a check of something else than the gate',
      parts: {
        first:
          '      - { run: test "$GATE_ATTEMPT" = "$GITHUB_RUN_ATTEMPT", env: { GATE_ATTEMPT: "1" } }'
      }
    },
    { name: 'a gate that gives another attempt', parts: { attempt: '1' } }
  ])('names a deploy with $name', ({ parts }) => {
    expect(problemsOf(gated(parts))).toEqual([
      "page.md:8 deploys on the word of a gate that may be of an earlier attempt: give each gate's job the output `attempt: ${{ github.run_attempt }}`, and compare it with GITHUB_RUN_ATTEMPT in the first step"
    ]);
  });

  test('names a second pin of one action in the workflows', () => {
    const workflow = `${WORKFLOW}  - uses: actions/checkout@${OTHER_COMMIT} # v8.0.0\n`;

    expect(problemsOf('', workflow)).toEqual([
      `ci.yml:4 pins actions/checkout to "${OTHER_COMMIT} # v8.0.0", which is "${COMMIT} # v7.0.1" elsewhere in the workflows: use one pin`
    ]);
  });
});

describe('exampleActions', () => {
  test("lists the actions of a page's examples, without the own Action", () => {
    const page = block(
      `- uses: actions/checkout@${COMMIT} # v7.0.1\n- uses: bfloo-crew/bfloo@v0.1.0\n- uses: actions/cache@v5`
    );

    expect(exampleActions(page)).toEqual(['actions/checkout', 'actions/cache']);
  });
});
