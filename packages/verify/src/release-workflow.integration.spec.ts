// The real release workflow (.github/workflows/release.yml) held to its safety rules, and to the
// parts of its shape the rules do not say: the jobs it has, that it holds no copy of the release
// table, how publish makes the release (a draft first, made public last), the checks on the Bun and
// rcodesign it downloads, the pinned image of the old-glibc check, and the steps whose work the
// rules cannot see (the digest comparison, the final release's gates, each platform's own checks).
// The checks of the binary's licence texts and of its acting as Bun are run too, over stand-ins for a
// binary they must refuse; the CLI's main.binary.spec.ts holds both on the real one

import { describe, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { runProcess, tempFolder } from '@bfloo/test-harness';

import { RELEASE_TARGETS } from './release-targets.ts';
import { releaseWorkflowProblems } from './release-workflow.ts';
import { ROOT } from './test/checks.ts';

// The workflow's text, which still holds the comments the parse drops
const TEXT = await Bun.file(join(ROOT, '.github', 'workflows', 'release.yml')).text();

// What the workflow parses to
const PARSED: unknown = Bun.YAML.parse(TEXT);

// Whether a value is a plain object, a parsed YAML mapping
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// A value as a mapping: itself when it is one, otherwise empty
function recordOf(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

// A value as a list: itself when it is a list, otherwise empty
function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

// The workflow's jobs, by their ids
const JOBS = recordOf(recordOf(PARSED).jobs);

// A job's steps that are mappings, in order
function stepsOf(jobId: string): Record<string, unknown>[] {
  return listOf(recordOf(JOBS[jobId]).steps).filter(isRecord);
}

// The scripts of a job's steps, in order, as the text each `run:` holds
function scriptsOf(jobId: string): string[] {
  return stepsOf(jobId).flatMap((step) => (typeof step.run === 'string' ? [step.run] : []));
}

// The script of a job's step that calls for `text`, or an empty text when none does
function scriptCalling(jobId: string, text: string): string {
  return scriptsOf(jobId).find((script) => script.includes(text)) ?? '';
}

// Where, among a job's scripts, the first that holds `text` is; -1 when none does
function scriptIndex(jobId: string, text: string): number {
  return scriptsOf(jobId).findIndex((script) => script.includes(text));
}

// A job's step by its name: its mapping, which is empty when no step has the name
function stepNamed(jobId: string, name: string): Record<string, unknown> {
  return stepsOf(jobId).find((step) => step.name === name) ?? {};
}

// The names of the publish job's steps that hold a GH_TOKEN in their env
function namesOfStepsWithToken(): unknown[] {
  return stepsOf('publish')
    .filter((step) => 'GH_TOKEN' in recordOf(step.env))
    .map((step) => step.name);
}

// What the rcodesign step is given and runs: the tarball's address and sha256, and its script
function rcodesignStep() {
  const step = stepNamed('build', 'Install rcodesign');
  const env = recordOf(step.env);
  return {
    url: String(env.RCODESIGN_URL),
    sha256: String(env.RCODESIGN_SHA256),
    script: String(step.run)
  };
}

// Runs a step of the verify job with bash, over a stand-in for the installed `bfloo`, a shell script
// given by its lines
async function verifyWith(stepName: string, bfloo: string[]) {
  // 1. The stand-in, where the install step puts the real one
  const folder = tempFolder();
  mkdirSync(join(folder, 'bin'));
  const script = ['#!/bin/sh', ...bfloo].join('\n');
  writeFileSync(join(folder, 'bin', 'bfloo'), script, { mode: 0o755 });

  // 2. The run, with the one variable the step reads
  return runProcess(['bash', '-c', String(stepNamed('verify', stepName).run)], {
    cwd: folder,
    env: { RUNNER_TEMP: folder }
  });
}

// Runs the verify job's check of the licence texts over a stand-in that has the Bun 1.4.5 inside and
// answers `licenses --full` with the shell command given
function checkLicences(answer: string) {
  return verifyWith('The binary prints its licence texts, for the Bun inside it', [
    'case "$BUN_BE_BUN $*" in',
    '  "1 --version") echo 1.4.5 ;;',
    `  " licenses --full") ${answer} ;;`,
    'esac'
  ]);
}

describe('.github/workflows/release.yml', () => {
  test('follows the release workflow rules, with the release table as the table', () => {
    expect(releaseWorkflowProblems(PARSED, RELEASE_TARGETS)).toEqual([]);
  });

  test('has the six jobs, plan, build, verify, publish, verify-install and tap', () => {
    expect(Object.keys(JOBS)).toEqual([
      'plan',
      'build',
      'verify',
      'publish',
      'verify-install',
      'tap'
    ]);
  });

  test('runs for a tag that starts with v', () => {
    expect(recordOf(PARSED).on).toEqual({ push: { tags: ['v*'] } });
  });

  // The workflow reads the table through `release-targets-list.ts` and repeats none of it
  test.each(RELEASE_TARGETS)('holds no copy of the table row of $platform', (row) => {
    expect(TEXT).not.toContain(row.asset);
    expect(TEXT).not.toContain(row.bunZip);
    expect(TEXT).not.toContain(row.bunZipSha256);
    expect(TEXT).not.toContain(row.bunTarget);
  });

  test('reads the table with its lister, in the build job', () => {
    expect(scriptIndex('build', 'packages/verify/src/release-targets-list.ts')).toBeGreaterThan(-1);
  });

  test('holds each Bun zip to its sha256 before it opens it', () => {
    const script = String(stepNamed('build', 'Build each binary').run);

    expect(script.indexOf('sha256sum -c')).toBeGreaterThan(0);
    expect(script.indexOf('sha256sum -c')).toBeLessThan(script.indexOf('unzip'));
  });

  test('holds the rcodesign tarball to a pinned sha256 before it opens it', () => {
    const { url, sha256, script } = rcodesignStep();

    expect(sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(url).toContain('/apple-codesign/0.29.0/apple-codesign-0.29.0-');
    expect(script.indexOf('sha256sum -c')).toBeGreaterThan(0);
    expect(script.indexOf('sha256sum -c')).toBeLessThan(script.indexOf('tar -xzf'));
  });

  test('checks the Linux binaries, in the build job', () => {
    expect(scriptIndex('build', 'packages/verify/src/glibc-check.ts')).toBeGreaterThan(-1);
  });

  test('signs the macOS binaries as com.bfloo.cli and checks the signature, in the build job', () => {
    expect(
      scriptIndex('build', 'rcodesign sign --binary-identifier com.bfloo.cli')
    ).toBeGreaterThan(-1);
    expect(scriptIndex('build', 'packages/verify/src/signature-check.ts')).toBeGreaterThan(-1);
  });

  test('pins the old-glibc image by its digest', () => {
    expect(TEXT).toMatch(/IMAGE: almalinux:8@sha256:[0-9a-f]{64}$/m);
  });

  test('makes the draft, uploads to it and only then publishes it', () => {
    const create = scriptIndex('publish', 'gh release create');

    expect(create).toBeGreaterThanOrEqual(0);
    expect(create).toBeLessThan(scriptIndex('publish', 'gh release upload'));
    expect(scriptIndex('publish', 'gh release upload')).toBeLessThan(
      scriptIndex('publish', 'gh release edit')
    );
  });

  test('makes the draft with the tag verified and the notes file', () => {
    const script = scriptCalling('publish', 'gh release create');

    expect(script).toContain('--draft --verify-tag');
    expect(script).toContain('--notes-file');
  });

  test('ends the draft in the last step', () => {
    const last = String(stepsOf('publish').at(-1)?.run);

    expect(last).toContain('gh release edit');
    expect(last).toContain('--draft=false');
  });

  // The mark is said in the draft and again at the end, as GitHub may not apply "latest" to a draft
  test.each(['gh release create', 'gh release edit'])(
    'marks a candidate a pre-release and a final release the latest, in %s',
    (command) => {
      const script = scriptCalling('publish', command);

      expect(script).toContain(
        `if [ "$PRERELEASE" = 'true' ]; then flag='--prerelease'; else flag='--latest'; fi`
      );
      expect(script).toContain('"$flag"');
    }
  );

  test('takes the mark from the plan job, which read it from the tag', () => {
    expect(recordOf(recordOf(JOBS['publish']).env).PRERELEASE).toBe(
      '${{ needs.plan.outputs.prerelease }}'
    );
  });

  // The comparison itself, which the rules cannot see: a digest that differs stops the job
  test.each(['verify', 'publish'])('stops the %s job when the digest differs', (jobId) => {
    const script = String(stepNamed(jobId, 'The files are the ones the build made').run);

    expect(script).toContain('if [ "$actual" != "$EXPECTED_DIGEST" ]; then');
    expect(script).toContain('exit 1');
  });

  test('reads the changelog and writes the notes, in the plan job', () => {
    expect(scriptCalling('plan', 'release-notes-write.ts')).toContain(
      'release-notes-write.ts "$TAG" CHANGELOG.md notes.md >> "$GITHUB_OUTPUT"'
    );
  });

  // Only a final release needs the immutable-releases variable and the whole verify
  test.each([
    'Set up Node, for a final release',
    'Immutable releases are on, for a final release',
    'Install exactly what bun.lock says',
    'Verify the whole repository, for a final release'
  ])('runs "%s" for a final release only', (name) => {
    expect(stepNamed('plan', name).if).toBe("${{ steps.notes.outputs.prerelease == 'false' }}");
  });

  test('refuses a final release unless IMMUTABLE_ON is true, and verifies it', () => {
    expect(scriptCalling('plan', 'IMMUTABLE_ON')).toContain('if [ "$IMMUTABLE_ON" != \'true\' ]');
    expect(scriptIndex('plan', 'bun run verify')).toBeGreaterThan(-1);
  });

  test('holds each archive to the one file bfloo', () => {
    expect(scriptCalling('build', 'tar -tzf')).toContain(`!= 'bfloo' ]`);
  });

  test('refuses an archive of 50 MB or more, before its checksum is taken', () => {
    const script = scriptCalling('build', 'tar -tzf');

    expect(script).toContain('if [ "$megabytes" -ge 50 ]; then');
    expect(script.indexOf('-ge 50')).toBeLessThan(script.indexOf('sha256sum "$asset"'));
  });

  test.each([
    { binary: 'refuses a binary that runs as the Bun inside it', ends: 'exit 0', exitCode: 1 },
    { binary: 'takes one that ends with an error then', ends: 'exit 70', exitCode: 0 }
  ])('$binary', async ({ ends, exitCode }) => {
    const run = await verifyWith('The binary does not act as the Bun inside it', [
      `if [ "$BUN_BE_BUN" = 1 ]; then ${ends}; fi`
    ]);

    expect(run.exitCode).toBe(exitCode);
  });

  test('installs from the release files with the tag, and runs the binary', () => {
    expect(scriptCalling('verify', 'install.sh')).toContain('--version "$TAG"');
    expect(scriptCalling('verify', '--help')).toContain('--help');
    expect(scriptCalling('verify', 'init --yes')).toContain('bfloo" init --yes');
  });

  test.each([
    {
      binary: 'whose licence texts are for another Bun than the one inside',
      answer:
        'echo "Bun 1.4.4 · MIT · https://github.com/oven-sh/bun/tree/bun-v1.4.4"; echo "MIT License"',
      stdout: '::error::The licence texts are not for Bun 1.4.5, which is inside.\n'
    },
    { binary: 'that has no licence texts', answer: 'exit 1', stdout: '' }
  ])('refuses a binary $binary', async ({ answer, stdout }) => {
    const run = await checkLicences(answer);

    expect(run).toEqual({ exitCode: 1, signal: null, stdout, stderr: '' });
  });

  test('checks a macOS binary for quarantine and its signature', () => {
    const script = scriptCalling('verify', 'com.apple.quarantine');

    expect(script).toContain('codesign --verify --strict');
    expect(script).toContain('Identifier=com.bfloo.cli');
    expect(script).toContain('Signature=adhoc');
    expect(stepNamed('verify', 'The macOS binary is not quarantined, and is signed').if).toBe(
      "${{ runner.os == 'macOS' }}"
    );
  });

  // Nehalem and Haswell pass and Penryn fails: the control that the CPU model restricts the CPU
  test('runs the x64 binary as a Nehalem and a Haswell CPU, and not as a Penryn one', () => {
    const script = scriptCalling('verify', 'qemu-x86_64');

    expect(script).toContain('for cpu in Nehalem Haswell; do');
    expect(script).toContain('if qemu-x86_64 -cpu Penryn');
    expect(script).toContain('"$RUNNER_TEMP/bin/bfloo" --version');
  });

  test('uploads SHA256SUMS and the files it names', () => {
    const script = scriptCalling('publish', 'gh release upload');

    expect(script).toContain('SHA256SUMS');
    expect(script).toContain('mapfile');
  });

  test('gives the token to the three steps that call gh for the release, and to no other', () => {
    expect(namesOfStepsWithToken()).toEqual([
      'Make the draft release',
      'Upload the files',
      'Publish the release'
    ]);
  });

  test('installs in verify-install from the real address, for a public repository only', () => {
    const job = recordOf(JOBS['verify-install']);

    expect(job.if).toBe('${{ !github.event.repository.private }}');
    expect(job.needs).toEqual(['plan', 'publish']);
    expect(scriptCalling('verify-install', 'curl')).toContain(
      'https://github.com/bfloo-crew/bfloo/releases/download/$TAG/install.sh'
    );
  });

  test('calls the tap workflow in tap, after publish, with its three inputs and the key alone', () => {
    const job = recordOf(JOBS.tap);

    expect(job.uses).toBe('./.github/workflows/tap.yml');
    expect(job.needs).toEqual(['plan', 'build', 'publish']);
    expect(job.permissions).toEqual({ contents: 'read' });
    expect(job.with).toEqual({
      version: '${{ needs.plan.outputs.version }}',
      prerelease: '${{ needs.plan.outputs.prerelease }}',
      sums_digest: '${{ needs.build.outputs.sums_digest }}'
    });
    expect(job.if).toBe(recordOf(JOBS['verify-install']).if);
    expect(job.secrets).toEqual({ TAP_APP_PRIVATE_KEY: '${{ secrets.TAP_APP_PRIVATE_KEY }}' });
  });
});
