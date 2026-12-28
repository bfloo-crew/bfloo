// The real WSL workflow (.github/workflows/wsl.yml) held to what it must be to prove the route of a
// Windows user: it runs only for what the route is made of and by hand, it reads the repository
// and nothing else (no secret, no write permission), its Windows job waits for the build and runs
// on windows-2025 inside a WSL 2 shell, the stamped version is one install.sh accepts and is
// compared exactly, and the Bun it builds on is checked before it opens. The safety rules every
// workflow passes (pinned actions, no value written into a script) are held by
// workflow-safety.integration.spec.ts. Nothing here runs the workflow: only GitHub does, and a run
// is the proof of what the specs cannot see (WSL 2 on the runner)

import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';

import { parseReleaseTag } from './release-tag.ts';
import { RELEASE_TARGETS } from './release-targets.ts';
import { ROOT } from './test/checks.ts';

// The workflow's text, which still holds the comments the parse drops
const TEXT = await Bun.file(join(ROOT, '.github', 'workflows', 'wsl.yml')).text();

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

// A job's step by its name: its mapping, which is empty when no step has the name
function stepNamed(jobId: string, name: string): Record<string, unknown> {
  return stepsOf(jobId).find((step) => step.name === name) ?? {};
}

// A job's step that uses an action whose name starts with `prefix`: its mapping, empty when none
function stepUsing(jobId: string, prefix: string): Record<string, unknown> {
  return (
    stepsOf(jobId).find((step) => typeof step.uses === 'string' && step.uses.startsWith(prefix)) ??
    {}
  );
}

// The text of a step's script, empty when it has none
function scriptOf(step: Record<string, unknown>): string {
  return typeof step.run === 'string' ? step.run : '';
}

// The workflow's top-level `env`, where the version and the tag are
const ENV = recordOf(recordOf(PARSED).env);

describe('.github/workflows/wsl.yml', () => {
  test('has the two jobs, build and wsl', () => {
    expect(Object.keys(JOBS)).toEqual(['build', 'wsl']);
  });

  test('runs for a pull request to main and by hand, and for nothing else', () => {
    const on = recordOf(recordOf(PARSED).on);

    expect(Object.keys(on)).toEqual(['pull_request', 'workflow_dispatch']);
    expect(recordOf(on.pull_request).branches).toEqual(['main']);
  });

  // What the route is made of: the script it runs, the table of the binary it installs, the
  // script that builds it with the licence texts it puts in, and the workflow itself
  test('runs for a pull request only when the install route or this file changes', () => {
    const paths = recordOf(recordOf(recordOf(PARSED).on).pull_request).paths;

    expect(paths).toEqual([
      'install.sh',
      'packages/verify/src/release-targets.ts',
      'packages/verify/src/release-targets-list.ts',
      'packages/cli/scripts/**',
      'packages/cli/licences/**',
      'packages/cli/src/licences/**',
      '.github/workflows/wsl.yml'
    ]);
  });

  test('gives nothing at the top and read access only to the build job', () => {
    expect(recordOf(PARSED).permissions).toEqual({});
    expect(recordOf(JOBS['build']).permissions).toEqual({ contents: 'read' });
    expect(recordOf(JOBS['wsl']).permissions).toEqual({});
  });

  // The parse and not the text: a comment may say the word, and no key may hold a token or a secret
  test('holds no secret and no token', () => {
    expect(JSON.stringify(PARSED)).not.toMatch(/secrets\.|github\.token|GH_TOKEN|GITHUB_TOKEN/);
  });

  test.each(['build', 'wsl'])('limits the %s job in time', (id) => {
    expect(recordOf(JOBS[id])['timeout-minutes']).toBeGreaterThan(0);
  });

  test('builds on Linux and installs on windows-2025, after the build', () => {
    expect(recordOf(JOBS['build'])['runs-on']).toBe('ubuntu-24.04');
    expect(recordOf(JOBS['wsl'])['runs-on']).toBe('windows-2025');
    expect(recordOf(JOBS['wsl']).needs).toBe('build');
  });

  test('leaves no credentials from the checkout', () => {
    expect(recordOf(stepUsing('build', 'actions/checkout@').with)['persist-credentials']).toBe(
      false
    );
  });

  test('restores no Bun from a cache', () => {
    expect(recordOf(stepUsing('build', 'oven-sh/setup-bun@').with)['no-cache']).toBe(true);
  });

  // The tag side only: install.sh accepts the tag. That the build script takes the version is
  // held by its own option specs
  test('stamps a version whose tag, with a v, is a release tag', () => {
    expect(ENV.TAG).toBe(`v${String(ENV.VERSION)}`);
    expect(parseReleaseTag(String(ENV.TAG))).toHaveProperty('tag');
  });

  // The Linux x64 binary is the one a Windows user installs; the other rows are not built
  test('builds the table platform linux-x64, from its row of the table', () => {
    const script = scriptOf(stepNamed('build', 'Build the binary'));

    expect(recordOf(recordOf(JOBS['build']).env).PLATFORM).toBe('linux-x64');
    expect(RELEASE_TARGETS.map((row) => row.platform)).toContain('linux-x64');
    expect(script).toContain('packages/verify/src/release-targets-list.ts');
    expect(script).toContain('$1 == platform');
  });

  // The workflow reads the table through `release-targets-list.ts` and repeats none of it
  test.each(RELEASE_TARGETS)('holds no copy of the table row of $platform', (row) => {
    expect(TEXT).not.toContain(row.asset);
    expect(TEXT).not.toContain(row.bunZip);
    expect(TEXT).not.toContain(row.bunZipSha256);
    expect(TEXT).not.toContain(row.bunTarget);
  });

  test('holds the Bun zip to its sha256 before it opens it', () => {
    const script = scriptOf(stepNamed('build', 'Build the binary'));

    expect(script.indexOf('sha256sum -c')).toBeGreaterThan(0);
    expect(script.indexOf('sha256sum -c')).toBeLessThan(script.indexOf('unzip'));
  });

  test('builds with the stamp, the table target and the pinned Bun', () => {
    const script = scriptOf(stepNamed('build', 'Build the binary'));

    expect(script).toContain(
      'packages/cli/scripts/build.ts --version "$VERSION" --target "$target"'
    );
    expect(script).toContain('--compile-executable-path');
  });

  test('lays out the folder as a release address is, with SHA256SUMS over the archive and install.sh', () => {
    const script = scriptOf(stepNamed('build', 'Build the binary'));

    expect(script).toContain('mkdir -p "feed/$TAG"');
    expect(script).toContain(`!= 'bfloo' ]`);
    expect(script).toContain('cp install.sh "feed/$TAG/install.sh"');
    expect(script).toContain('sha256sum "$asset" install.sh > SHA256SUMS');
  });

  test('hands the folder over by the artifact the Windows job downloads', () => {
    const upload = recordOf(stepUsing('build', 'actions/upload-artifact@').with);
    const download = recordOf(stepUsing('wsl', 'actions/download-artifact@').with);

    expect(upload.name).toBe('wsl-feed');
    expect(upload.path).toBe('feed/');
    expect(download.name).toBe(upload.name);
  });

  // Pinned by its commit, with its version beside it (the safety rules check the form of both)
  test('sets up WSL 2 with Ubuntu 24.04 by Vampire/setup-wsl v7.2.0', () => {
    const step = stepUsing('wsl', 'Vampire/setup-wsl@');

    expect(step.uses).toBe('Vampire/setup-wsl@4c48163d9f981914dd8caa0fc335fe19cca5bff4');
    expect(TEXT).toContain('Vampire/setup-wsl@4c48163d9f981914dd8caa0fc335fe19cca5bff4 # v7.2.0');
    expect(recordOf(step.with)['wsl-version']).toBe(2);
    expect(recordOf(step.with).distribution).toBe('Ubuntu-24.04');
    // install.sh downloads with curl, which the image may lack
    expect(recordOf(step.with)['additional-packages']).toBe('curl');
  });

  // The proof the job is in WSL 2 and not 1: the listing says 2 and the kernel is WSL 2's
  test('prints the listing and the kernel, and fails unless both say WSL 2', () => {
    const step = stepNamed('wsl', 'It is WSL 2');
    const script = scriptOf(step);

    expect(step.shell).toBe('pwsh');
    expect(script).toContain("$env:WSL_UTF8 = '1'");
    expect(script).toContain('wsl -l -v | ForEach-Object { $_ -replace "`0", \'\' }');
    expect(script).toContain('Write-Output $listing');
    expect(script).toContain('uname -r');
    expect(script).toContain(`if ($row -notmatch '\\s2\\s*$') { throw`);
    expect(script).toContain(`if ($kernel -notmatch 'microsoft-standard-WSL2') { throw`);
  });

  test('installs with install.sh from the folder, as a file:// address and the tag', () => {
    const step = stepNamed('wsl', 'Install with install.sh, as a Windows user does');
    const script = scriptOf(step);

    expect(step.shell).toBe('wsl-bash {0}');
    expect(script).toContain('BFLOO_INSTALL_BASE_URL="file://$FEED"');
    expect(script).toContain('sh "$FEED/$TAG/install.sh" --version "$TAG"');
  });

  // FEED is a Windows path that `/p` turns into the one WSL sees; the tag goes as is
  test('hands the folder to WSL as the path WSL sees, and refuses one that is not a drive', () => {
    const step = stepNamed('wsl', 'Install with install.sh, as a Windows user does');
    const env = recordOf(step.env);

    expect(env.FEED).toBe('${{ runner.temp }}\\feed');
    expect(env.WSLENV).toBe('FEED/p:TAG');
    expect(scriptOf(step)).toContain('/mnt/?/*) ;;');
    expect(scriptOf(step)).toContain('exit 1');
  });

  test('runs the installed binary in WSL, and its version must be exactly the stamp', () => {
    const step = stepNamed('wsl', 'The binary prints its version and its help');
    const script = scriptOf(step);

    expect(step.shell).toBe('wsl-bash {0}');
    expect(recordOf(step.env).WSLENV).toBe('VERSION');
    expect(script).toContain('if [ "$("$HOME/bfloo-bin/bfloo" --version)" != "$VERSION" ]; then');
    expect(script).toContain('exit 1');
    expect(script).toContain('"$HOME/bfloo-bin/bfloo" --help > /dev/null');
  });

  // Every step that needs Linux runs in WSL's shell, and the pwsh one only asks Windows about it
  test('runs the install steps in the WSL shell and the listing in pwsh', () => {
    const shells = stepsOf('wsl')
      .filter((step) => typeof step.run === 'string')
      .map((step) => step.shell);

    expect(shells).toEqual(['pwsh', 'wsl-bash {0}', 'wsl-bash {0}']);
  });

  test.each(['build', 'wsl'])('holds no expression in a script of the %s job', (id) => {
    expect(stepsOf(id).map(scriptOf).join('\n')).not.toContain('${{');
  });
});
