// The safety rules for GitHub Actions files on small examples: a sound file, an action not pinned
// by a hash, one without its version comment, and a script with an input or an event written in it,
// and the finding of the workflow files by their names, and the refusal of a `.yaml` one

import { describe, expect, test } from 'bun:test';

import { workflowFileNames, workflowNameProblems, workflowProblems } from './workflow-safety.ts';

// A commit hash, as a pin has one
const HASH = '0c5077e51419868618aeaa5fe8019c62421857d6';

// Judges a workflow given as YAML, parsed the way the integration spec parses the real ones
function problemsOf(text: string): string[] {
  return workflowProblems(Bun.YAML.parse(text), text);
}

describe('workflowProblems', () => {
  test('passes a pinned action with its version and a script that reads env', () => {
    const text = `
steps:
  - uses: oven-sh/setup-bun@${HASH} # v2.2.0
  - uses: ./
  - run: echo "$TITLE"
    env:
      TITLE: \${{ github.event.pull_request.title }}
`;

    expect(problemsOf(text)).toEqual([]);
  });

  test('refuses an action pinned by a tag', () => {
    const text = 'steps:\n  - uses: actions/checkout@v4\n';

    expect(problemsOf(text)).toEqual([
      'actions/checkout@v4 is not pinned by a full 40-character commit hash'
    ]);
  });

  test('refuses an action pinned by a short hash', () => {
    const text = 'steps:\n  - uses: actions/checkout@3d3c42e # v7.0.1\n';

    expect(problemsOf(text)).toEqual([
      'actions/checkout@3d3c42e is not pinned by a full 40-character commit hash'
    ]);
  });

  test('refuses a pinned action with no version comment', () => {
    const text = `steps:\n  - uses: oven-sh/setup-bun@${HASH}\n`;

    expect(problemsOf(text)).toEqual([
      `oven-sh/setup-bun@${HASH} has no version comment such as "# v1.2.3"`
    ]);
  });

  test('refuses an input written into a script', () => {
    const text = "steps:\n  - run: |\n      echo '${{ inputs.migrate }}'\n";

    expect(problemsOf(text)).toEqual([
      'the script starting "echo \'${{ inputs.migrate }}\'" has an untrusted expression written into it'
    ]);
  });

  test('refuses an event value written into a script', () => {
    const text = 'steps:\n  - run: git checkout ${{ github.event.pull_request.head.ref }}\n';

    expect(problemsOf(text)).toEqual([
      'the script starting "git checkout ${{ github.event.pull_request.head.ref }}" has an untrusted expression written into it'
    ]);
  });

  test.each([
    ['the head ref', 'echo ${{ github.head_ref }}'],
    ['a step output', 'echo ${{ steps.a.outputs.b }}'],
    ['an input without spaces', 'echo ${{inputs.x}}'],
    ['the ref name', 'echo ${{ github.ref_name }}'],
    ['the ref', 'echo ${{ github.ref }}']
  ])('refuses %s written into a script', (_name, script) => {
    const text = `steps:\n  - run: ${script}\n`;

    expect(problemsOf(text)).toEqual([
      `the script starting "${script}" has an untrusted expression written into it`
    ]);
  });

  test('names the first line with text as the start of a script', () => {
    const text = 'steps:\n  - run: |\n\n      echo one\n      echo ${{ github.head_ref }}\n';

    expect(problemsOf(text)).toEqual([
      'the script starting "echo one" has an untrusted expression written into it'
    ]);
  });

  test('lets the same expression through under env', () => {
    const text = 'steps:\n  - run: echo "$REF"\n    env:\n      REF: ${{ github.head_ref }}\n';

    expect(problemsOf(text)).toEqual([]);
  });

  test('judges a quoted pinned action like an unquoted one', () => {
    const bare = `steps:\n  - uses: 'a/b@${HASH}'\n`;
    const commented = `steps:\n  - uses: "a/b@${HASH}" # v1.0.0\n`;

    expect(problemsOf(bare)).toEqual([`a/b@${HASH} has no version comment such as "# v1.2.3"`]);
    expect(problemsOf(commented)).toEqual([]);
  });

  test('ignores a uses written in a comment or in a script', () => {
    const text = `# uses: a/b@${HASH}\nsteps:\n  - run: |\n      echo "uses: a/b@${HASH}"\n`;

    expect(problemsOf(text)).toEqual([]);
  });

  test('passes an action from a registry', () => {
    expect(problemsOf('steps:\n  - uses: docker://alpine:3\n')).toEqual([]);
  });

  test('refuses an unpinned reusable workflow at job level', () => {
    const text = 'jobs:\n  a:\n    uses: o/r/.github/workflows/w.yml@v1\n';

    expect(problemsOf(text)).toEqual([
      'o/r/.github/workflows/w.yml@v1 is not pinned by a full 40-character commit hash'
    ]);
  });

  test.each([
    ['39 characters', HASH.slice(1)],
    ['uppercase hexadecimal', HASH.toUpperCase()]
  ])('refuses a hash of %s', (_name, hash) => {
    const text = `steps:\n  - uses: a/b@${hash} # v1.0.0\n`;

    expect(problemsOf(text)).toEqual([
      `a/b@${hash} is not pinned by a full 40-character commit hash`
    ]);
  });

  test('wants a version in the comment, not any text', () => {
    const noVersion = `steps:\n  - uses: a/b@${HASH} # pinned\n`;
    const noSpace = `steps:\n  - uses: a/b@${HASH} #v1\n`;

    expect(problemsOf(noVersion)).toEqual([
      `a/b@${HASH} has no version comment such as "# v1.2.3"`
    ]);
    expect(problemsOf(noSpace)).toEqual([]);
  });

  test('tells every problem of a file, uses first, then comments, then scripts', () => {
    const text = [
      'steps:',
      '  - uses: a/b@v1',
      `  - uses: c/d@${HASH}`,
      '  - run: echo ${{ inputs.x }}',
      ''
    ].join('\n');

    expect(problemsOf(text)).toEqual([
      'a/b@v1 is not pinned by a full 40-character commit hash',
      `c/d@${HASH} has no version comment such as "# v1.2.3"`,
      'the script starting "echo ${{ inputs.x }}" has an untrusted expression written into it'
    ]);
  });
});

describe('workflowFileNames', () => {
  test('picks a name ending in .yml or .yaml', () => {
    expect(workflowFileNames(['ci.yml', 'release.yaml', 'README.md', 'ci.yml.bak'])).toEqual([
      'ci.yml',
      'release.yaml'
    ]);
  });

  test('picks nothing from no names, and keeps the order given', () => {
    expect(workflowFileNames([])).toEqual([]);
    expect(workflowFileNames(['b.yaml', 'a.yml'])).toEqual(['b.yaml', 'a.yml']);
  });

  test('leaves out a name that only contains the extension', () => {
    expect(workflowFileNames(['yml', 'a.yml.txt', 'notyaml'])).toEqual([]);
  });
});

describe('workflowNameProblems', () => {
  test('passes a folder whose workflows are all .yml', () => {
    expect(workflowNameProblems(['ci.yml', 'pr-policy.yml', 'notes.txt'])).toEqual([]);
  });

  test('refuses each workflow spelled .yaml, naming it', () => {
    expect(workflowNameProblems(['ci.yml', 'release.yaml', 'tap.yaml'])).toEqual([
      'release.yaml is spelled .yaml: this repository spells a workflow .yml',
      'tap.yaml is spelled .yaml: this repository spells a workflow .yml'
    ]);
  });

  test('passes no names at all', () => {
    expect(workflowNameProblems([])).toEqual([]);
  });
});
