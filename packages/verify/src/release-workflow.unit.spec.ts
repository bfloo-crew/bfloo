// The release workflow's safety rules on small examples: a sound workflow passes, and each rule is
// broken once, by changing one job of the sound example, and refused in a sentence that names the
// job or the key. The real file is held to the same rules by release-workflow.integration.spec.ts

import { describe, expect, test } from 'bun:test';

import { releaseWorkflowProblems, type WorkflowTarget } from './release-workflow.ts';

// A commit hash, as a pin has one
const HASH = '0c5077e51419868618aeaa5fe8019c62421857d6';

// The release table of the examples: two platforms, a Linux and a macOS one
const TARGETS: readonly WorkflowTarget[] = [
  { platform: 'linux-x64', runner: 'ubuntu-24.04' },
  { platform: 'darwin-arm64', runner: 'macos-26' }
];

// A workflow that follows every rule. A test changes one job of it with `editJob` and says what the
// rules must say. The jobs begin at two spaces of indentation, which `editJob` relies on
const SOUND = `
name: Release
on:
  push:
    tags: ['v*']
permissions: {}
jobs:
  plan:
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@${HASH} # v7.0.1
        with:
          persist-credentials: false
      - uses: oven-sh/setup-bun@${HASH} # v2.2.0
        with:
          no-cache: true
      - run: echo "$TAG"
        env:
          TAG: \${{ github.ref_name }}
  build:
    needs: plan
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    permissions:
      contents: read
    outputs:
      sums_digest: \${{ steps.digest.outputs.sums_digest }}
    steps:
      - id: digest
        run: echo ok
  verify:
    needs: [plan, build]
    runs-on: \${{ matrix.runner }}
    timeout-minutes: 5
    permissions:
      contents: read
    strategy:
      matrix:
        include:
          - platform: linux-x64
            runner: ubuntu-24.04
          - platform: darwin-arm64
            runner: macos-26
    steps:
      - uses: actions/download-artifact@${HASH} # v8.0.2
      - env:
          VERIFY_DIGEST: \${{ needs.build.outputs.sums_digest }}
        run: echo "$VERIFY_DIGEST"
  publish:
    needs: [plan, build, verify]
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    environment: release
    permissions:
      contents: write
    steps:
      - uses: actions/download-artifact@${HASH} # v8.0.2
      - env:
          PUBLISH_DIGEST: \${{ needs.build.outputs.sums_digest }}
        run: echo "$PUBLISH_DIGEST"
      - env:
          GH_TOKEN: \${{ github.token }}
        run: gh release create "$TAG"
  verify-install:
    if: \${{ !github.event.repository.private }}
    needs: publish
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    permissions: {}
    steps:
      - run: echo hi
  tap:
    if: \${{ !github.event.repository.private }}
    needs: [plan, build, publish]
    permissions:
      contents: read
    uses: ./.github/workflows/tap.yml
    with:
      version: \${{ needs.plan.outputs.version }}
      sums_digest: \${{ needs.build.outputs.sums_digest }}
    secrets:
      TAP_APP_PRIVATE_KEY: \${{ secrets.TAP_APP_PRIVATE_KEY }}
`;

// Judges a workflow given as YAML, parsed as the integration spec parses the real one
function problemsOf(text: string): string[] {
  return releaseWorkflowProblems(Bun.YAML.parse(text), TARGETS);
}

// The sound workflow with one change inside one job: the first `from` in the job's lines becomes
// `to`. It throws when the job or the text isn't there, so a test can't pass by changing nothing
function editJob(id: string, from: string, to: string, text: string = SOUND): string {
  // 1. The job's lines: from its header to the next job's, which is at two spaces as well
  const start = text.indexOf(`\n  ${id}:\n`);
  if (start < 0) throw new Error(`no job ${id}`);
  const next = text.slice(start + 1).search(/\n {2}[a-z-]+:\n/);
  const end = next < 0 ? text.length : start + 1 + next;
  const block = text.slice(start, end);
  if (!block.includes(from)) throw new Error(`no ${from} in job ${id}`);

  // 2. The change, by a function so that a `$` in the new text means itself
  return text.slice(0, start) + block.replace(from, () => to) + text.slice(end);
}

// The sound workflow with one change anywhere: the first `from` becomes `to`
function edit(from: string, to: string, text: string = SOUND): string {
  if (!text.includes(from)) throw new Error(`no ${from}`);
  return text.replace(from, () => to);
}

describe('releaseWorkflowProblems', () => {
  test('passes a workflow that follows every rule', () => {
    expect(problemsOf(SOUND)).toEqual([]);
  });

  describe('permissions', () => {
    test('refuses a workflow with no top-level permissions', () => {
      expect(problemsOf(edit('permissions: {}\njobs:', 'jobs:'))).toEqual([
        'the workflow must set `permissions: {}` at its top, so each job asks for what it needs'
      ]);
    });

    test('refuses top-level permissions that give something', () => {
      expect(
        problemsOf(edit('permissions: {}\njobs:', 'permissions:\n  contents: read\njobs:'))
      ).toEqual([
        'the workflow must set `permissions: {}` at its top, so each job asks for what it needs'
      ]);
    });

    test('refuses contents: write in a job that does not publish', () => {
      expect(problemsOf(editJob('build', 'contents: read', 'contents: write'))).toEqual([
        'job build has write permission (contents): only publish may'
      ]);
    });

    test('refuses another write in a job that does not publish', () => {
      expect(
        problemsOf(editJob('verify', 'contents: read', 'contents: read\n      id-token: write'))
      ).toEqual(['job verify has write permission (id-token): only publish may']);
    });

    test('refuses write-all in a job that does not publish', () => {
      const text = editJob('plan', 'permissions:\n      contents: read', 'permissions: write-all');

      expect(problemsOf(text)).toEqual(['job plan has write permission (all): only publish may']);
    });

    test('refuses a publish job that writes more than contents', () => {
      const text = editJob('publish', 'contents: write', 'contents: write\n      id-token: write');

      expect(problemsOf(text)).toEqual([
        'job publish must have exactly `contents: write` as its write permission'
      ]);
    });

    test('refuses a publish job that cannot write contents', () => {
      expect(problemsOf(editJob('publish', 'contents: write', 'contents: read'))).toEqual([
        'job publish must have exactly `contents: write` as its write permission'
      ]);
    });
  });

  describe('the publish job', () => {
    test('refuses a workflow with no publish job', () => {
      expect(problemsOf('permissions: {}\non:\n  push:\n    tags: [v*]\njobs: {}\n')).toContain(
        'the workflow has no job publish'
      );
    });

    test('refuses a checkout in it', () => {
      const text = editJob(
        'publish',
        'steps:\n',
        `steps:\n      - uses: actions/checkout@${HASH} # v7.0.1\n        with:\n          persist-credentials: false\n`
      );

      expect(problemsOf(text)).toEqual([
        `job publish uses actions/checkout@${HASH}: its only action is actions/download-artifact`
      ]);
    });

    test('refuses any other action in it', () => {
      const text = editJob(
        'publish',
        'steps:\n',
        `steps:\n      - uses: oven-sh/setup-bun@${HASH} # v2.2.0\n        with:\n          no-cache: true\n`
      );

      expect(problemsOf(text)).toEqual([
        `job publish uses oven-sh/setup-bun@${HASH}: its only action is actions/download-artifact`
      ]);
    });

    test('refuses a publish job that downloads nothing', () => {
      const text = editJob(
        'publish',
        `      - uses: actions/download-artifact@${HASH} # v8.0.2\n`,
        ''
      );

      expect(problemsOf(text)).toEqual([
        'job publish downloads no artifact with actions/download-artifact'
      ]);
    });

    test('refuses a publish job outside the release environment', () => {
      expect(
        problemsOf(editJob('publish', 'environment: release', 'environment: staging'))
      ).toEqual(['job publish must run in the environment release']);
    });

    test('refuses a publish job with no environment', () => {
      expect(problemsOf(editJob('publish', '    environment: release\n', ''))).toEqual([
        'job publish must run in the environment release'
      ]);
    });

    test('takes the environment given as a mapping with a name', () => {
      const text = editJob('publish', 'environment: release', 'environment:\n      name: release');

      expect(problemsOf(text)).toEqual([]);
    });

    test('refuses a publish job that calls a reusable workflow', () => {
      const text = editJob('publish', 'steps:\n', 'uses: ./.github/workflows/x.yml\n    steps:\n');

      expect(problemsOf(text)).toEqual([
        'job publish must hold its own steps and call no reusable workflow',
        'job publish calls ./.github/workflows/x.yml: only ./.github/workflows/tap.yml may be called',
        'job publish calls a workflow and must need the job publish',
        'job publish must pass the secret TAP_APP_PRIVATE_KEY by its name, and no other'
      ]);
    });
  });

  describe('caches', () => {
    test('refuses actions/cache in any job', () => {
      const text = editJob(
        'build',
        'steps:\n',
        `steps:\n      - uses: actions/cache@${HASH} # v4.0.0\n`
      );

      expect(problemsOf(text)).toEqual([
        `job build uses actions/cache@${HASH}: the release uses no cache`
      ]);
    });

    test('refuses actions/cache/restore too', () => {
      const text = editJob(
        'verify',
        'steps:\n',
        `steps:\n      - uses: actions/cache/restore@${HASH} # v4.0.0\n`
      );

      expect(problemsOf(text)).toEqual([
        `job verify uses actions/cache/restore@${HASH}: the release uses no cache`
      ]);
    });

    test('refuses a cache input of any action', () => {
      const text = edit('no-cache: true', 'no-cache: true\n          cache: npm');

      expect(problemsOf(text)).toEqual([
        'job plan gives an action a `cache` input: the release uses no cache'
      ]);
    });

    test('refuses a setup-bun that is not told to use no cache', () => {
      expect(problemsOf(edit('no-cache: true', 'no-cache: false'))).toEqual([
        'job plan has a setup-bun without `no-cache: true`'
      ]);
    });

    test('refuses a setup-bun with no with block at all', () => {
      const text = edit('        with:\n          no-cache: true\n', '');

      expect(problemsOf(text)).toEqual(['job plan has a setup-bun without `no-cache: true`']);
    });
  });

  describe('triggers', () => {
    test('refuses a hand-started run', () => {
      expect(problemsOf(edit("tags: ['v*']", "tags: ['v*']\n  workflow_dispatch:"))).toEqual([
        'the workflow must be triggered by `push` of `tags` and by nothing else'
      ]);
    });

    test('refuses a pull request', () => {
      expect(problemsOf(edit("tags: ['v*']", "tags: ['v*']\n  pull_request:"))).toEqual([
        'the workflow must be triggered by `push` of `tags` and by nothing else'
      ]);
    });

    test('refuses a push of branches as well as tags', () => {
      expect(problemsOf(edit("tags: ['v*']", "tags: ['v*']\n    branches: [main]"))).toEqual([
        'the workflow must be triggered by `push` of `tags` and by nothing else'
      ]);
    });

    test('refuses a push with no tags', () => {
      expect(problemsOf(edit("tags: ['v*']", 'branches: [main]'))).toEqual([
        'the workflow must be triggered by `push` of `tags` and by nothing else'
      ]);
    });

    test('refuses a push with an empty list of tags', () => {
      expect(problemsOf(edit("tags: ['v*']", 'tags: []'))).toEqual([
        'the workflow must be triggered by `push` of `tags` and by nothing else'
      ]);
    });

    test('refuses a trigger given as a bare word', () => {
      expect(problemsOf(edit("on:\n  push:\n    tags: ['v*']", 'on: push'))).toEqual([
        'the workflow must be triggered by `push` of `tags` and by nothing else'
      ]);
    });
  });

  describe('what publish waits for', () => {
    test('refuses a publish job that does not wait for a verify job', () => {
      expect(
        problemsOf(editJob('publish', 'needs: [plan, build, verify]', 'needs: [plan, build]'))
      ).toEqual(['job publish must need the job verify']);
    });

    test('refuses a publish job that does not wait for the build', () => {
      expect(
        problemsOf(editJob('publish', 'needs: [plan, build, verify]', 'needs: [plan, verify]'))
      ).toEqual(['job publish must need the job build']);
    });

    test('refuses a publish job that does not wait for the plan', () => {
      expect(
        problemsOf(editJob('publish', 'needs: [plan, build, verify]', 'needs: [build, verify]'))
      ).toEqual(['job publish must need the job plan']);
    });

    test('takes needs given as a single job', () => {
      expect(
        problemsOf(editJob('publish', 'needs: [plan, build, verify]', 'needs: verify'))
      ).toEqual(['job publish must need the job plan', 'job publish must need the job build']);
    });

    test('refuses a verify job that does not wait for the build', () => {
      expect(problemsOf(editJob('verify', 'needs: [plan, build]', 'needs: [plan]'))).toEqual([
        'job verify must need the job build'
      ]);
    });

    test('asks publish to wait for each job named verify-…, but not for the install check', () => {
      const text = edit(
        '  verify-install:',
        '  verify-extra:\n    needs: build\n    runs-on: ubuntu-24.04\n    timeout-minutes: 5\n    steps:\n      - run: echo hi\n  verify-install:'
      );

      expect(problemsOf(text)).toContain('job publish must need the job verify-extra');
      expect(problemsOf(text)).not.toContain('job publish must need the job verify-install');
    });
  });

  describe('the digest of SHA256SUMS', () => {
    test('refuses a build job that outputs none', () => {
      const text = editJob(
        'build',
        'sums_digest: ${{ steps.digest.outputs.sums_digest }}',
        'other: x'
      );

      expect(problemsOf(text)).toEqual(['job build must output sums_digest']);
    });

    test('refuses a verify job that does not compare it', () => {
      const text = editJob(
        'verify',
        'needs.build.outputs.sums_digest',
        'needs.build.outputs.other'
      );

      expect(problemsOf(text)).toEqual([
        'job verify must compare SHA256SUMS with needs.build.outputs.sums_digest'
      ]);
    });

    test('refuses a publish job that does not compare it', () => {
      const text = editJob(
        'publish',
        'needs.build.outputs.sums_digest',
        'needs.plan.outputs.version'
      );

      expect(problemsOf(text)).toEqual([
        'job publish must compare SHA256SUMS with needs.build.outputs.sums_digest'
      ]);
    });

    test('refuses a comparison that is in a script and not in a step env', () => {
      const text = editJob(
        'publish',
        '      - env:\n          PUBLISH_DIGEST: ${{ needs.build.outputs.sums_digest }}\n        run: echo "$PUBLISH_DIGEST"\n',
        '      - run: echo "needs.build.outputs.sums_digest"\n'
      );

      expect(problemsOf(text)).toEqual([
        'job publish must compare SHA256SUMS with needs.build.outputs.sums_digest'
      ]);
    });
  });

  describe('digest variable use', () => {
    test('refuses a step that takes the digest into env and never reads it', () => {
      const text = editJob('publish', 'run: echo "$PUBLISH_DIGEST"', 'run: echo hi');

      expect(problemsOf(text)).toEqual([
        'job publish must compare SHA256SUMS with needs.build.outputs.sums_digest'
      ]);
    });

    test('takes the variable read in braces', () => {
      expect(
        problemsOf(
          editJob('publish', 'run: echo "$PUBLISH_DIGEST"', 'run: echo "${PUBLISH_DIGEST}"')
        )
      ).toEqual([]);
    });
  });

  describe('what lets publish run after a failure', () => {
    test('refuses an `if` on the publish job', () => {
      const text = editJob(
        'publish',
        '    environment: release\n',
        '    environment: release\n    if: ${{ !cancelled() }}\n'
      );

      expect(problemsOf(text)).toEqual([
        'job publish has an `if`: only a job after publish may have one'
      ]);
    });

    test('refuses an `if` on a verify job', () => {
      const text = editJob(
        'verify',
        '    timeout-minutes: 5\n',
        '    timeout-minutes: 5\n    if: ${{ always() }}\n'
      );

      expect(problemsOf(text)).toEqual([
        'job verify has an `if`: only a job after publish may have one'
      ]);
    });

    test('refuses an `if` on the build job', () => {
      const text = editJob(
        'build',
        '    timeout-minutes: 5\n',
        '    timeout-minutes: 5\n    if: ${{ always() }}\n'
      );

      expect(problemsOf(text)).toEqual([
        'job build has an `if`: only a job after publish may have one'
      ]);
    });

    test('allows a job that needs publish to wait for a public repository', () => {
      expect(SOUND).toContain('  tap:\n    if: ${{ !github.event.repository.private }}');
      expect(problemsOf(SOUND)).toEqual([]);
    });

    test('refuses any other `if` on a job that needs publish, which could run it after a failure', () => {
      const text = editJob(
        'tap',
        'if: ${{ !github.event.repository.private }}',
        'if: ${{ always() && !github.event.repository.private }}'
      );

      expect(problemsOf(text)).toEqual([
        'job tap has another `if` than ${{ !github.event.repository.private }}'
      ]);
    });

    test('refuses `continue-on-error` on a job', () => {
      const text = editJob(
        'build',
        '    timeout-minutes: 5\n',
        '    timeout-minutes: 5\n    continue-on-error: true\n'
      );

      expect(problemsOf(text)).toEqual([
        'job build has `continue-on-error`: a failure must stop the release'
      ]);
    });

    test('refuses `continue-on-error` on a step', () => {
      const text = editJob(
        'verify',
        '      - uses: actions/download-artifact',
        '      - continue-on-error: true\n        run: echo hi\n      - uses: actions/download-artifact'
      );

      expect(problemsOf(text)).toEqual([
        'job verify has `continue-on-error`: a failure must stop the release'
      ]);
    });

    test('refuses a matrix that excludes a platform', () => {
      const text = editJob(
        'verify',
        '    steps:',
        '        exclude:\n          - platform: darwin-arm64\n    steps:'
      );

      expect(problemsOf(text)).toEqual([
        'job verify has a matrix `exclude`: every platform must run'
      ]);
    });

    test('refuses a step of publish with an `if`', () => {
      const text = editJob(
        'publish',
        '      - env:\n          PUBLISH_DIGEST',
        '      - if: ${{ false }}\n        env:\n          PUBLISH_DIGEST'
      );

      expect(problemsOf(text)).toEqual([
        'job publish has a step with an `if`: every step must run'
      ]);
    });
  });

  describe('time limits', () => {
    test('refuses a job with no timeout-minutes', () => {
      expect(problemsOf(editJob('build', '    timeout-minutes: 5\n', ''))).toEqual([
        'job build has no timeout-minutes'
      ]);
    });

    test('refuses a time limit of zero', () => {
      expect(
        problemsOf(editJob('verify-install', 'timeout-minutes: 5', 'timeout-minutes: 0'))
      ).toEqual(['job verify-install has no timeout-minutes']);
    });

    test('refuses a time limit that is not a number', () => {
      expect(problemsOf(editJob('plan', 'timeout-minutes: 5', 'timeout-minutes: soon'))).toEqual([
        'job plan has no timeout-minutes'
      ]);
    });
  });

  describe('called workflows', () => {
    test('passes a job after publish that calls the tap workflow, with no timeout-minutes', () => {
      expect(SOUND).toContain('uses: ./.github/workflows/tap.yml');
      expect(SOUND).not.toMatch(/\n {2}tap:[\s\S]*timeout-minutes/);
      expect(problemsOf(SOUND)).toEqual([]);
    });

    test('refuses a call to any other workflow', () => {
      const text = editJob('tap', './.github/workflows/tap.yml', './.github/workflows/other.yml');

      expect(problemsOf(text)).toEqual([
        'job tap calls ./.github/workflows/other.yml: only ./.github/workflows/tap.yml may be called'
      ]);
    });

    test('refuses a call to a workflow of another repository', () => {
      const text = editJob(
        'tap',
        './.github/workflows/tap.yml',
        'acme/x/.github/workflows/tap.yml@main'
      );

      expect(problemsOf(text)).toEqual([
        'job tap calls acme/x/.github/workflows/tap.yml@main: only ./.github/workflows/tap.yml may be called'
      ]);
    });

    test('refuses a call from a job that does not need publish', () => {
      const text = editJob('tap', 'needs: [plan, build, publish]', 'needs: [plan, build]');

      expect(problemsOf(text)).toEqual([
        'job tap has an `if`: only a job after publish may have one',
        'job tap calls a workflow and must need the job publish'
      ]);
    });

    test('asks a call without an `if` for the need alone', () => {
      const text = editJob('tap', '    if: ${{ !github.event.repository.private }}\n', '');
      const without = editJob('tap', 'needs: [plan, build, publish]', 'needs: build', text);

      expect(problemsOf(text)).toEqual([]);
      expect(problemsOf(without)).toEqual([
        'job tap calls a workflow and must need the job publish'
      ]);
    });

    test('refuses a call that passes no secret, as the key would reach the tap empty', () => {
      const text = editJob(
        'tap',
        '    secrets:\n      TAP_APP_PRIVATE_KEY: ${{ secrets.TAP_APP_PRIVATE_KEY }}\n',
        ''
      );

      expect(problemsOf(text)).toEqual([
        'job tap must pass the secret TAP_APP_PRIVATE_KEY by its name, and no other'
      ]);
    });

    test('refuses a call that passes every secret', () => {
      const text = editJob(
        'tap',
        'secrets:\n      TAP_APP_PRIVATE_KEY: ${{ secrets.TAP_APP_PRIVATE_KEY }}',
        'secrets: inherit'
      );

      expect(problemsOf(text)).toEqual([
        'job tap must pass the secret TAP_APP_PRIVATE_KEY by its name, and no other'
      ]);
    });

    test('refuses the key passed from another secret', () => {
      const text = editJob(
        'tap',
        'TAP_APP_PRIVATE_KEY: ${{ secrets.TAP_APP_PRIVATE_KEY }}',
        'TAP_APP_PRIVATE_KEY: ${{ secrets.OTHER_KEY }}'
      );

      expect(problemsOf(text)).toEqual([
        'job tap must pass the secret TAP_APP_PRIVATE_KEY by its name, and no other',
        'job tap gives a token outside a step of the publish job'
      ]);
    });

    test('still asks a job with no `uses` for its timeout-minutes', () => {
      const text = editJob('tap', 'uses: ./.github/workflows/tap.yml', 'runs-on: ubuntu-24.04');
      const stepsOnly = editJob(
        'tap',
        '    secrets:\n      TAP_APP_PRIVATE_KEY: ${{ secrets.TAP_APP_PRIVATE_KEY }}\n',
        '',
        text
      );

      expect(problemsOf(stepsOnly)).toEqual(['job tap has no timeout-minutes']);
    });

    test('refuses the key in a job that calls no workflow', () => {
      const text = editJob('tap', 'uses: ./.github/workflows/tap.yml', 'runs-on: ubuntu-24.04');

      expect(problemsOf(text)).toEqual([
        'job tap has no timeout-minutes',
        'job tap gives a token outside a step of the publish job'
      ]);
    });
  });

  describe('checkouts', () => {
    test('refuses a checkout that keeps the credentials', () => {
      const text = edit('persist-credentials: false', 'persist-credentials: true');

      expect(problemsOf(text)).toEqual([
        'job plan has a checkout without `persist-credentials: false`'
      ]);
    });

    test('refuses a checkout with no with block', () => {
      const text = edit('        with:\n          persist-credentials: false\n', '');

      expect(problemsOf(text)).toEqual([
        'job plan has a checkout without `persist-credentials: false`'
      ]);
    });

    test('takes persist-credentials given as the text false', () => {
      expect(
        problemsOf(edit('persist-credentials: false', "persist-credentials: 'false'"))
      ).toEqual([]);
    });
  });

  describe('runners', () => {
    test("refuses a matrix whose runner is not the table's", () => {
      expect(problemsOf(editJob('verify', 'runner: macos-26', 'runner: macos-15'))).toEqual([
        'the verify matrix runs darwin-arm64 on macos-15, and the release table says macos-26'
      ]);
    });

    test('refuses a matrix that lacks a platform of the table', () => {
      const text = editJob(
        'verify',
        '          - platform: darwin-arm64\n            runner: macos-26\n',
        ''
      );

      expect(problemsOf(text)).toEqual([
        'the verify matrix has no darwin-arm64, which the release table has'
      ]);
    });

    test('refuses a matrix that has a platform the table lacks', () => {
      const text = editJob(
        'verify',
        'runner: macos-26\n',
        'runner: macos-26\n          - platform: windows-x64\n            runner: windows-2025\n'
      );

      expect(problemsOf(text)).toEqual([
        'the verify matrix has windows-x64, which the table lacks'
      ]);
    });

    test('refuses a verify job that does not run on the matrix runner', () => {
      expect(
        problemsOf(editJob('verify', 'runs-on: ${{ matrix.runner }}', 'runs-on: ubuntu-24.04'))
      ).toEqual(["job verify must run on ${{ matrix.runner }}, the table's runner"]);
    });

    test('refuses a workflow with no verify job', () => {
      const text = edit('  verify:\n', '  checking:\n');

      expect(problemsOf(text)).toContain('the workflow has no job verify');
    });

    test.each([
      'ubuntu-24.04-large',
      'ubuntu-latest-xlarge',
      'macos-15-large',
      'macos-latest-xlarge',
      'macos-13',
      'macos-14',
      'macos-14-large',
      'ubuntu-22.04-arm-large'
    ])('refuses the runner %s', (label) => {
      const text = editJob('verify-install', 'runs-on: ubuntu-24.04', `runs-on: ${label}`);

      expect(problemsOf(text)).toEqual([
        `job verify-install uses the runner ${label}, which is larger or retired`
      ]);
    });

    test('refuses a larger runner in a matrix', () => {
      const text = editJob(
        'verify-install',
        'runs-on: ubuntu-24.04',
        'runs-on: ${{ matrix.runner }}\n    strategy:\n      matrix:\n        runner: [ubuntu-24.04, macos-14]'
      );

      expect(problemsOf(text)).toEqual([
        'job verify-install uses the runner macos-14, which is larger or retired'
      ]);
    });

    test.each(['ubuntu-24.04', 'ubuntu-24.04-arm', 'macos-26', 'macos-15-intel', 'macos-15'])(
      'allows the runner %s',
      (label) => {
        expect(
          problemsOf(editJob('verify-install', 'runs-on: ubuntu-24.04', `runs-on: ${label}`))
        ).toEqual([]);
      }
    );
  });

  describe('scripts', () => {
    test('refuses the tag written into a script', () => {
      const text = editJob('plan', 'run: echo "$TAG"', 'run: echo "${{ github.ref_name }}"');

      expect(problemsOf(text)).toEqual([
        'job plan: the script starting "echo "${{ github.ref_name }}"" has an expression written into it; use env'
      ]);
    });

    test('refuses an output of another job written into a script', () => {
      const text = editJob(
        'verify',
        'run: echo "$VERIFY_DIGEST"',
        'run: echo "$VERIFY_DIGEST" ${{ needs.plan.outputs.version }}'
      );

      expect(problemsOf(text)).toEqual([
        'job verify: the script starting "echo "$VERIFY_DIGEST" ${{ needs.plan.outputs.version }}" has an expression written into it; use env'
      ]);
    });

    test('names the first line with text as the start of a script', () => {
      const text = editJob(
        'build',
        'run: echo ok',
        'run: |\n          \n          set -e\n          echo ${{ runner.temp }}'
      );

      expect(problemsOf(text)).toEqual([
        'job build: the script starting "set -e" has an expression written into it; use env'
      ]);
    });

    test('lets an expression through when it is a step env', () => {
      const text = editJob(
        'build',
        'run: echo ok',
        'run: echo "$X"\n        env:\n          X: ${{ github.ref_name }}'
      );

      expect(problemsOf(text)).toEqual([]);
    });
  });

  describe('the token', () => {
    test('refuses the workflow token in a step of a job that is not publish', () => {
      const text = editJob(
        'verify',
        'VERIFY_DIGEST: ${{ needs.build.outputs.sums_digest }}',
        'VERIFY_DIGEST: ${{ needs.build.outputs.sums_digest }}\n          GH_TOKEN: ${{ github.token }}'
      );

      expect(problemsOf(text)).toEqual([
        'job verify gives a token outside a step of the publish job'
      ]);
    });

    test('refuses another secret passed to a called workflow, beside the key', () => {
      const text = editJob(
        'tap',
        'TAP_APP_PRIVATE_KEY: ${{ secrets.TAP_APP_PRIVATE_KEY }}',
        'TAP_APP_PRIVATE_KEY: ${{ secrets.TAP_APP_PRIVATE_KEY }}\n      K: ${{ secrets.X }}'
      );

      expect(problemsOf(text)).toEqual([
        'job tap must pass the secret TAP_APP_PRIVATE_KEY by its name, and no other',
        'job tap gives a token outside a step of the publish job'
      ]);
    });

    test('refuses the token in the env of a job other than publish', () => {
      const text = editJob(
        'build',
        'steps:\n',
        'env:\n      GH_TOKEN: ${{ github.token }}\n    steps:\n'
      );

      expect(problemsOf(text)).toEqual([
        'job build gives a token outside a step of the publish job'
      ]);
    });

    test('refuses a secret in a step of a job other than publish', () => {
      const text = editJob(
        'build',
        'run: echo ok',
        'run: echo ok\n        env:\n          X: ${{ secrets.TAP_KEY }}'
      );

      expect(problemsOf(text)).toEqual([
        'job build gives a token outside a step of the publish job'
      ]);
    });

    test('refuses a secret read with brackets in a job other than publish', () => {
      const text = editJob(
        'build',
        'run: echo ok',
        "run: echo ok\n        env:\n          X: ${{ secrets['TAP_KEY'] }}"
      );

      expect(problemsOf(text)).toEqual([
        'job build gives a token outside a step of the publish job'
      ]);
    });

    test('refuses every secret read whole in a job other than publish', () => {
      const text = editJob(
        'build',
        'run: echo ok',
        'run: echo ok\n        env:\n          X: ${{ toJSON(secrets) }}'
      );

      expect(problemsOf(text)).toEqual([
        'job build gives a token outside a step of the publish job'
      ]);
    });

    test('refuses the token in the env of the publish job itself', () => {
      const text = editJob(
        'publish',
        'steps:\n',
        'env:\n      GH_TOKEN: ${{ github.token }}\n    steps:\n'
      );

      expect(problemsOf(text)).toEqual([
        'job publish gives a token outside a step of the publish job'
      ]);
    });

    test('refuses the token in the env of the workflow', () => {
      const text = edit(
        'permissions: {}\njobs:',
        'permissions: {}\nenv:\n  GH_TOKEN: ${{ github.token }}\njobs:'
      );

      expect(problemsOf(text)).toEqual([
        'the workflow gives a token outside a step of the publish job'
      ]);
    });

    test('lets a step of the publish job hold it', () => {
      const text = editJob(
        'publish',
        'run: gh release create "$TAG"',
        'run: gh release edit "$TAG"'
      );

      expect(problemsOf(text)).toEqual([]);
    });
  });

  test('tells every problem of a workflow, in the rules order', () => {
    const text = editJob(
      'build',
      'contents: read',
      'contents: write',
      edit("tags: ['v*']", "tags: ['v*']\n  workflow_dispatch:")
    );

    expect(problemsOf(text)).toEqual([
      'job build has write permission (contents): only publish may',
      'the workflow must be triggered by `push` of `tags` and by nothing else'
    ]);
  });

  test('judges a file that is not a workflow without throwing', () => {
    expect(problemsOf('just text')).toContain('the workflow has no job publish');
    expect(releaseWorkflowProblems(null, TARGETS)).toContain('the workflow has no job publish');
  });
});
