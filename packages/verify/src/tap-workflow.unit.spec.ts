// The tap workflow's safety rules on small examples: a sound workflow passes, and each rule is
// broken once, by changing one job or step of the sound example, and refused in a sentence that
// names the job or the key. The real file is held to the same rules, and its template check is run,
// by tap-workflow.integration.spec.ts

import { describe, expect, test } from 'bun:test';

import { tapWorkflowProblems } from './tap-workflow.ts';

// A commit hash, as a pin has one
const HASH = '0c5077e51419868618aeaa5fe8019c62421857d6';

// A workflow shaped like tap.yml with its steps reduced to what the rules read. A test changes it
// with `edit` and says what the rules must say
const SOUND = `
on:
  workflow_call:
    inputs:
      version:
        type: string
    secrets:
      TAP_APP_PRIVATE_KEY:
        required: true
permissions: {}
jobs:
  formula:
    runs-on: ubuntu-24.04
    timeout-minutes: 20
    permissions:
      contents: read
    env:
      TAG: \${{ github.ref_name }}
    steps:
      - uses: actions/checkout@${HASH} # v7.0.1
        with:
          persist-credentials: false
      - uses: oven-sh/setup-bun@${HASH} # v2.2.0
        with:
          bun-version-file: package.json
          no-cache: true
      - name: Verify
        if: \${{ inputs.prerelease == 'false' }}
        env:
          GH_TOKEN: \${{ github.token }}
        run: gh release verify "$TAG" --repo "$GITHUB_REPOSITORY"
      - name: Write the formula
        run: bun write.ts "$TAG" > "$RUNNER_TEMP/formula/bfloo.rb"
  gate:
    needs: formula
    runs-on: ubuntu-24.04
    timeout-minutes: 20
    permissions: {}
    steps:
      - run: echo "$VERSION"
  push:
    needs: [formula, gate]
    runs-on: ubuntu-24.04
    timeout-minutes: 10
    environment: tap
    concurrency:
      group: tap-push
      cancel-in-progress: false
    permissions: {}
    steps:
      - uses: actions/download-artifact@${HASH} # v8.0.2
        with:
          name: formula
      - id: template
        run: echo "$TAG"
      - id: token
        uses: actions/create-github-app-token@${HASH} # v3.4.0
        with:
          client-id: \${{ vars.TAP_APP_CLIENT_ID }}
          private-key: \${{ secrets.TAP_APP_PRIVATE_KEY }}
          owner: bfloo-crew
          repositories: homebrew-tap
          permission-contents: write
      - if: \${{ inputs.prerelease == 'false' }}
        env:
          GH_TOKEN: \${{ steps.token.outputs.token }}
        run: gh api -X PUT repos/x -f branch=main
      - if: \${{ inputs.prerelease == 'true' }}
        env:
          GH_TOKEN: \${{ steps.token.outputs.token }}
        run: gh api -X PUT repos/x -f branch=rehearsal
  confirm:
    needs: push
    runs-on: ubuntu-24.04
    timeout-minutes: 15
    permissions: {}
    steps:
      - run: echo "$VERSION"
`;

// Judges a workflow given as YAML, parsed as the integration spec parses the real one
function problemsOf(text: string): string[] {
  return tapWorkflowProblems(Bun.YAML.parse(text));
}

// The sound workflow with one change anywhere: the first `from` becomes `to`. It throws when the
// text isn't there, so a test can't pass by changing nothing
function edit(from: string, to: string, text: string = SOUND): string {
  if (!text.includes(from)) throw new Error(`no ${from}`);
  return text.replace(from, () => to);
}

// The token step's lines in the sound workflow, so a test can change one input
const TOKEN_STEP = SOUND.slice(
  SOUND.indexOf('      - id: token'),
  SOUND.indexOf(
    "      - if: ${{ inputs.prerelease == 'false' }}\n        env:\n          GH_TOKEN: ${{ steps"
  )
);

// The call's declaration of the App's key in the sound workflow, so a test can change or remove it
const KEY_DECLARED = '    secrets:\n      TAP_APP_PRIVATE_KEY:\n        required: true\n';

describe('tapWorkflowProblems', () => {
  test('passes a workflow that follows every rule', () => {
    expect(problemsOf(SOUND)).toEqual([]);
  });

  describe('the trigger', () => {
    test('refuses another trigger beside the call', () => {
      expect(problemsOf(edit('on:\n', 'on:\n  push:\n    branches: [main]\n'))).toEqual([
        'the workflow must be triggered by `workflow_call` and by nothing else'
      ]);
    });

    test('refuses a workflow with no trigger', () => {
      expect(problemsOf(edit(SOUND.slice(0, SOUND.indexOf('permissions: {}')), '\n'))).toEqual([
        'the workflow must be triggered by `workflow_call` and by nothing else'
      ]);
    });

    test('refuses a call that takes no secret', () => {
      expect(problemsOf(edit(KEY_DECLARED, ''))).toEqual([
        'the call must take one secret, TAP_APP_PRIVATE_KEY, required'
      ]);
    });

    test('refuses the key when it is not required', () => {
      const text = edit(KEY_DECLARED, KEY_DECLARED.replace('required: true', 'required: false'));

      expect(problemsOf(text)).toEqual([
        'the call must take one secret, TAP_APP_PRIVATE_KEY, required'
      ]);
    });

    test('refuses a second secret beside the key', () => {
      const text = edit(KEY_DECLARED, `${KEY_DECLARED}      OTHER:\n        required: false\n`);

      expect(problemsOf(text)).toEqual([
        'the call must take one secret, TAP_APP_PRIVATE_KEY, required'
      ]);
    });

    test('refuses another secret in place of the key', () => {
      const text = edit(KEY_DECLARED, KEY_DECLARED.replace('TAP_APP_PRIVATE_KEY', 'TAP_KEY'));

      expect(problemsOf(text)).toEqual([
        'the call must take one secret, TAP_APP_PRIVATE_KEY, required'
      ]);
    });
  });

  describe('permissions and time limits', () => {
    test('refuses a workflow with no top-level permissions', () => {
      expect(problemsOf(edit('permissions: {}\njobs:', 'jobs:'))).toEqual([
        'the workflow must set `permissions: {}` at its top'
      ]);
    });

    test('refuses top-level permissions that give something', () => {
      expect(
        problemsOf(edit('permissions: {}\njobs:', 'permissions:\n  contents: read\njobs:'))
      ).toEqual(['the workflow must set `permissions: {}` at its top']);
    });

    test('refuses a job that states no permissions', () => {
      expect(
        problemsOf(
          edit(
            '    permissions: {}\n    steps:\n      - uses: actions/download',
            '    steps:\n      - uses: actions/download'
          )
        )
      ).toEqual(['job push must state its permissions']);
    });

    test('refuses a job with contents: write', () => {
      expect(problemsOf(edit('contents: read', 'contents: write'))).toEqual([
        "job formula has write permission: the tap is written with the App's token alone"
      ]);
    });

    test('refuses a job with write-all', () => {
      expect(
        problemsOf(edit('permissions:\n      contents: read', 'permissions: write-all'))
      ).toEqual([
        "job formula has write permission: the tap is written with the App's token alone"
      ]);
    });

    test('refuses a job with no timeout-minutes', () => {
      expect(problemsOf(edit('    timeout-minutes: 20\n', ''))).toEqual([
        'job formula has no timeout-minutes'
      ]);
    });

    test('refuses a time limit of zero', () => {
      expect(problemsOf(edit('timeout-minutes: 10', 'timeout-minutes: 0'))).toEqual([
        'job push has no timeout-minutes'
      ]);
    });
  });

  describe('the credential', () => {
    test('refuses a secret in the formula job', () => {
      const text = edit('TAG: ${{ github.ref_name }}', 'TAG: ${{ secrets.TAP_APP_PRIVATE_KEY }}');

      expect(problemsOf(text)).toEqual(['job formula names a credential: only push may']);
    });

    test('refuses the key read with brackets in the formula job', () => {
      const text = edit(
        'TAG: ${{ github.ref_name }}',
        "TAG: ${{ secrets['TAP_APP_PRIVATE_KEY'] }}"
      );

      expect(problemsOf(text)).toEqual(['job formula names a credential: only push may']);
    });

    test('refuses every secret read whole in the formula job', () => {
      const text = edit('TAG: ${{ github.ref_name }}', 'TAG: ${{ toJSON(secrets) }}');

      expect(problemsOf(text)).toEqual(['job formula names a credential: only push may']);
    });

    test('refuses every variable read whole in the formula job', () => {
      const text = edit('TAG: ${{ github.ref_name }}', 'TAG: ${{ toJSON(vars) }}');

      expect(problemsOf(text)).toEqual(['job formula names a credential: only push may']);
    });

    test('passes the word secrets outside an expression', () => {
      const text = edit(
        'TAG: ${{ github.ref_name }}',
        'TAG: ${{ github.ref_name }}\n      NOTE: no secrets here'
      );

      expect(problemsOf(text)).toEqual([]);
    });

    test('refuses a variable in the formula job', () => {
      const text = edit('TAG: ${{ github.ref_name }}', 'TAG: ${{ vars.TAP_APP_CLIENT_ID }}');

      expect(problemsOf(text)).toEqual(['job formula names a credential: only push may']);
    });

    test('refuses the App token action in the formula job', () => {
      const text = edit(
        '      - name: Write the formula',
        `      - uses: actions/create-github-app-token@${HASH} # v3.4.0\n      - name: Write the formula`
      );

      expect(problemsOf(text)).toEqual(['job formula names a credential: only push may']);
    });

    test('refuses a secret at the top of the workflow', () => {
      const text = edit(
        'permissions: {}\njobs:',
        'permissions: {}\nenv:\n  K: ${{ secrets.X }}\njobs:'
      );

      expect(problemsOf(text)).toEqual(['the workflow names a credential outside the job push']);
    });

    test('refuses an environment on the formula job', () => {
      expect(
        problemsOf(
          edit('    timeout-minutes: 20\n', '    timeout-minutes: 20\n    environment: tap\n')
        )
      ).toEqual(['job formula has an environment: only push may']);
    });

    test('refuses a push job in another environment', () => {
      expect(problemsOf(edit('environment: tap', 'environment: release'))).toEqual([
        'job push must run in the environment tap'
      ]);
    });

    test('refuses a push job with no environment', () => {
      expect(problemsOf(edit('    environment: tap\n', ''))).toEqual([
        'job push must run in the environment tap'
      ]);
    });

    test("refuses the run's token outside the verify step", () => {
      const text = edit(
        'run: bun write.ts "$TAG"',
        'env:\n          GH_TOKEN: ${{ github.token }}\n        run: bun write.ts "$TAG"'
      );

      expect(problemsOf(text)).toEqual([
        "job formula gives the run's token outside the step that verifies the release"
      ]);
    });

    test("refuses GITHUB_TOKEN named in the formula job's env", () => {
      const text = edit('TAG: ${{ github.ref_name }}', 'GITHUB_TOKEN: x');

      expect(problemsOf(text)).toEqual([
        "job formula gives the run's token outside the step that verifies the release"
      ]);
    });

    test("allows the run's token in the step that verifies the release", () => {
      expect(SOUND).toContain('GH_TOKEN: ${{ github.token }}');
      expect(problemsOf(SOUND)).toEqual([]);
    });
  });

  describe('the push job', () => {
    test('refuses a checkout in it', () => {
      const text = edit(
        '      - id: template',
        `      - uses: actions/checkout@${HASH} # v7.0.1\n        with:\n          persist-credentials: false\n      - id: template`
      );

      expect(problemsOf(text)).toEqual([
        `job push uses actions/checkout@${HASH}: only the artifact download and the App's token`
      ]);
    });

    test('refuses a third action in it', () => {
      const text = edit(
        '      - id: template',
        `      - uses: oven-sh/setup-bun@${HASH} # v2.2.0\n        with:\n          no-cache: true\n      - id: template`
      );

      expect(problemsOf(text)).toEqual([
        `job push uses oven-sh/setup-bun@${HASH}: only the artifact download and the App's token`
      ]);
    });

    test('refuses a push job with no template step', () => {
      const text = edit('      - id: template\n        run: echo "$TAG"\n', '');

      expect(problemsOf(text)).toEqual([
        'job push must check the formula against its template before the token'
      ]);
    });

    test('refuses a template step that comes after the token', () => {
      const template = '      - id: template\n        run: echo "$TAG"\n';
      const text = edit(TOKEN_STEP, TOKEN_STEP + template, edit(template, ''));

      expect(problemsOf(text)).toEqual([
        'job push must check the formula against its template before the token',
        "job push has a step after the token that is no final release's or candidate's write"
      ]);
    });

    test('refuses a template step with no script', () => {
      const text = edit(
        '      - id: template\n        run: echo "$TAG"\n',
        '      - id: template\n        name: check\n'
      );

      expect(problemsOf(text)).toEqual([
        'job push must check the formula against its template before the token'
      ]);
    });

    test('refuses two steps that get a token', () => {
      const text = edit(TOKEN_STEP, TOKEN_STEP + TOKEN_STEP);

      expect(problemsOf(text)).toEqual([
        'job push must have one step that gets the token',
        "job push has a step after the token that is no final release's or candidate's write"
      ]);
    });

    test('refuses a token for another repository', () => {
      const text = edit('repositories: homebrew-tap', 'repositories: bfloo');

      expect(problemsOf(text)).toEqual([
        "job push's token must be for the tap's contents alone, with the App's id and key"
      ]);
    });

    test('refuses a token input that is added', () => {
      const text = edit(
        'permission-contents: write',
        'permission-contents: write\n          skip-token-revoke: true'
      );

      expect(problemsOf(text)).toEqual([
        "job push's token must be for the tap's contents alone, with the App's id and key"
      ]);
    });

    test('refuses a token input that is left out', () => {
      const text = edit('          owner: bfloo-crew\n', '');

      expect(problemsOf(text)).toEqual([
        "job push's token must be for the tap's contents alone, with the App's id and key"
      ]);
    });

    test('refuses a token with more permissions than contents', () => {
      const text = edit(
        'permission-contents: write',
        'permission-contents: write\n          permission-workflows: write'
      );

      expect(problemsOf(text)).toEqual([
        "job push's token must be for the tap's contents alone, with the App's id and key"
      ]);
    });

    test('refuses a step after the token that has no condition', () => {
      const text = edit(
        "      - if: ${{ inputs.prerelease == 'false' }}\n        env:\n          GH_TOKEN: ${{ steps",
        "      - run: echo hi\n      - if: ${{ inputs.prerelease == 'false' }}\n        env:\n          GH_TOKEN: ${{ steps"
      );

      expect(problemsOf(text)).toEqual([
        "job push has a step after the token that is no final release's or candidate's write"
      ]);
    });

    test("refuses the candidate's step writing main", () => {
      const text = edit('-f branch=rehearsal', '-f branch=main');

      expect(problemsOf(text)).toEqual([
        "job push: the step under ${{ inputs.prerelease == 'true' }} must write rehearsal alone"
      ]);
    });

    test("refuses the final release's step writing the rehearsal branch", () => {
      const text = edit('-f branch=main', '-f branch=rehearsal');

      expect(problemsOf(text)).toEqual([
        "job push: the step under ${{ inputs.prerelease == 'false' }} must write main alone"
      ]);
    });

    test('refuses a write step that names both branches', () => {
      const text = edit('-f branch=main', '-f branch=main -f branch=rehearsal');

      expect(problemsOf(text)).toEqual([
        "job push: the step under ${{ inputs.prerelease == 'false' }} must write main alone"
      ]);
    });

    test('refuses a write step that names no branch', () => {
      const text = edit('-f branch=main', '-f ref=main');

      expect(problemsOf(text)).toEqual([
        "job push: the step under ${{ inputs.prerelease == 'false' }} must write main alone"
      ]);
    });

    test("allows the candidate's step to read main, to start its branch from it", () => {
      const text = edit(
        'run: gh api -X PUT repos/x -f branch=rehearsal',
        'run: |\n          base=$(gh api repos/x/git/ref/heads/main)\n          gh api -X PUT repos/x -f branch=rehearsal'
      );

      expect(problemsOf(text)).toEqual([]);
    });

    test("refuses the candidate's step changing main through its ref", () => {
      const text = edit(
        'run: gh api -X PUT repos/x -f branch=rehearsal',
        'run: |\n          gh api -X PATCH repos/x/git/refs/heads/main -f sha=x\n          gh api -X PUT repos/x -f branch=rehearsal'
      );

      expect(problemsOf(text)).toEqual([
        "job push: the step under ${{ inputs.prerelease == 'true' }} must not change main"
      ]);
    });

    test("refuses the candidate's step changing main with --method", () => {
      const text = edit(
        'run: gh api -X PUT repos/x -f branch=rehearsal',
        'run: |\n          gh api --method DELETE repos/x/git/refs/heads/main\n          gh api -X PUT repos/x -f branch=rehearsal'
      );

      expect(problemsOf(text)).toEqual([
        "job push: the step under ${{ inputs.prerelease == 'true' }} must not change main"
      ]);
    });

    test.each([
      [
        'has no concurrency group',
        '    concurrency:\n      group: tap-push\n      cancel-in-progress: false\n',
        ''
      ],
      ['cancels the run before it', 'cancel-in-progress: false', 'cancel-in-progress: true'],
      ['leaves cancel-in-progress out', '      cancel-in-progress: false\n', ''],
      ['names no group', '      group: tap-push\n', '']
    ])('refuses a push job that %s, so two writes could overlap or be lost', (_, from, to) => {
      expect(problemsOf(edit(from, to))).toEqual([
        'job push must run one at a time and never cancel a run: `concurrency` with a `group` and `cancel-in-progress: false`'
      ]);
    });

    test("refuses the run's own token in the push job", () => {
      const text = edit(
        'GH_TOKEN: ${{ steps.token.outputs.token }}\n        run: gh api -X PUT repos/x -f branch=main',
        'GH_TOKEN: ${{ github.token }}\n        run: gh api -X PUT repos/x -f branch=main'
      );

      expect(problemsOf(text)).toEqual(["job push gives the run's token"]);
    });
  });

  describe('what each job waits for', () => {
    test('refuses a workflow with no gate job', () => {
      const text = edit(
        '  gate:\n    needs: formula\n    runs-on: ubuntu-24.04\n    timeout-minutes: 20\n    permissions: {}\n    steps:\n      - run: echo "$VERSION"\n',
        ''
      );

      expect(problemsOf(text)).toEqual(['the workflow has no job gate']);
    });

    test('refuses a gate job that does not need the formula job', () => {
      expect(problemsOf(edit('  gate:\n    needs: formula\n', '  gate:\n'))).toEqual([
        'job gate must need the job formula'
      ]);
    });

    test('refuses a push job that does not need the formula job', () => {
      expect(problemsOf(edit('needs: [formula, gate]', 'needs: gate'))).toEqual([
        'job push must need the job formula'
      ]);
    });

    test('refuses a push job that does not need the gate job', () => {
      expect(problemsOf(edit('needs: [formula, gate]', 'needs: formula'))).toEqual([
        'job push must need the job gate'
      ]);
    });

    test('refuses a job after the push that does not need it', () => {
      expect(problemsOf(edit('needs: push', 'needs: gate'))).toEqual([
        'job confirm must need the job push'
      ]);
    });

    test('takes needs given as a list', () => {
      expect(problemsOf(edit('needs: push', 'needs: [push]'))).toEqual([]);
    });
  });

  describe('the jobs that hold no credential', () => {
    test('refuses a secret in the confirm job', () => {
      const text = edit(
        '    needs: push\n',
        '    needs: push\n    env:\n      K: ${{ secrets.TAP_APP_PRIVATE_KEY }}\n'
      );

      expect(problemsOf(text)).toEqual(['job confirm names a credential: only push may']);
    });

    test('refuses an environment on the gate job', () => {
      const text = edit(
        '  gate:\n    needs: formula\n',
        '  gate:\n    needs: formula\n    environment: tap\n'
      );

      expect(problemsOf(text)).toEqual(['job gate has an environment: only push may']);
    });
  });

  describe('what a run could be tricked into trusting', () => {
    test('refuses a checkout that keeps the credentials', () => {
      expect(problemsOf(edit('persist-credentials: false', 'persist-credentials: true'))).toEqual([
        'job formula has a checkout without `persist-credentials: false`'
      ]);
    });

    test('refuses a checkout with no with block', () => {
      expect(problemsOf(edit('        with:\n          persist-credentials: false\n', ''))).toEqual(
        ['job formula has a checkout without `persist-credentials: false`']
      );
    });

    test('refuses a setup-bun that is not told to use no cache', () => {
      expect(problemsOf(edit('no-cache: true', 'no-cache: false'))).toEqual([
        'job formula sets up Bun without `no-cache: true`'
      ]);
    });

    test('refuses actions/cache', () => {
      const text = edit(
        '      - name: Write the formula',
        `      - uses: actions/cache@${HASH} # v4.0.0\n      - name: Write the formula`
      );

      expect(problemsOf(text)).toEqual(['job formula uses a cache']);
    });

    test('refuses a cache input of an action', () => {
      expect(problemsOf(edit('no-cache: true', 'no-cache: true\n          cache: npm'))).toEqual([
        'job formula uses a cache'
      ]);
    });

    test('refuses an expression written into a script', () => {
      const text = edit('run: bun write.ts "$TAG"', 'run: bun write.ts "${{ github.ref_name }}"');

      expect(problemsOf(text)).toEqual([
        'job formula has an expression written into a script; use env'
      ]);
    });

    test('lets an expression through when it is an env', () => {
      expect(problemsOf(edit('TAG: ${{ github.ref_name }}', 'TAG: ${{ inputs.version }}'))).toEqual(
        []
      );
    });
  });

  test('judges a file that is not a workflow without throwing', () => {
    expect(problemsOf('just text')).toContain('the workflow has no job formula');
    expect(problemsOf('just text')).toContain('the workflow has no job gate');
    expect(tapWorkflowProblems(null)).toContain('the workflow has no job push');
  });
});
