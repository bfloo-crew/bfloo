// The real tap workflow (.github/workflows/tap.yml) held to its safety rules, and the push job's
// template check run for real: the step's script is taken from the parsed file and run with bash
// on formulas made here, so what the rules cannot see (what the script accepts and refuses) is
// held as well. The script is written for bash 3.2, the Mac's, and bash 5, CI's. Also the formula
// job's check, for a candidate, of its final release's formula, and the push job's write of a
// final release's formula, run over stand-ins for `gh` and `base64`: never over the formula of a
// newer release. The rules' examples are in tap-workflow.unit.spec.ts

import { describe, expect, test } from 'bun:test';
import { chmodSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { runProcess, tempFolder } from '@bfloo/test-harness';

import { homebrewFormula } from './homebrew-formula.ts';
import { tapWorkflowProblems } from './tap-workflow.ts';
import { ROOT } from './test/checks.ts';
import { FORMULA, SUMS } from './test/homebrew-formula.fixtures.ts';
import { jobsOf, recordOf, stepsOf } from './workflow-parts.ts';

// Every workflow and action file of the repository but tap.yml, by its path from the root
const OTHER_WORKFLOWS = [
  ...readdirSync(join(ROOT, '.github', 'workflows'))
    .filter((name) => name !== 'tap.yml')
    .map((name) => join('.github', 'workflows', name)),
  'action.yml'
].map((path) => ({ path, text: readFileSync(join(ROOT, path), 'utf8') }));

// What the workflow parses to
const PARSED: unknown = Bun.YAML.parse(
  await Bun.file(join(ROOT, '.github', 'workflows', 'tap.yml')).text()
);

// The script of the push job's step that checks the formula against the template
const TEMPLATE_SCRIPT: string = (() => {
  const push = jobsOf(PARSED).find(([id]) => id === 'push')?.[1];
  const step = stepsOf(push ?? {}).find((candidate) => candidate.id === 'template');
  if (typeof step?.run !== 'string') throw new Error('tap.yml has no step `template` in `push`');
  return step.run;
})();

// What running the script on a formula gave
interface TemplateRun {
  exitCode: number | null;
  stdout: string;
}

// Runs the template check with bash on a formula, for a tag, a version and the input `prerelease`
// (by default what the tag says), in a folder of its own
async function check(
  formula: string,
  tag: string,
  version: string,
  prerelease = String(tag.includes('-rc.'))
): Promise<TemplateRun> {
  // 1. The script and the formula where the workflow has them: `$RUNNER_TEMP/formula/bfloo.rb`
  const folder = tempFolder();
  mkdirSync(join(folder, 'formula'));
  writeFileSync(join(folder, 'formula', 'bfloo.rb'), formula);
  const script = join(folder, 'template.sh');
  writeFileSync(script, TEMPLATE_SCRIPT);

  // 2. The run, with the four variables the step reads and nothing else of the shell's
  const run = await runProcess(['bash', script], {
    cwd: folder,
    env: { TAG: tag, VERSION: version, PRERELEASE: prerelease, RUNNER_TEMP: folder }
  });
  return { exitCode: run.exitCode, stdout: run.stdout };
}

// The formula of `v0.1.0`, with one change: the first `from` becomes `to`. It throws when the text
// isn't there, so a test can't pass by changing nothing
function changed(from: string, to: string): string {
  if (!FORMULA.includes(from)) throw new Error(`no ${from}`);
  return FORMULA.replace(from, () => to);
}

// The formula the generator writes for a release candidate's tag, in rehearse mode, over the
// repository's own LICENSE
async function candidateFormula(tag: string): Promise<string> {
  const made = homebrewFormula({
    tag,
    sums: SUMS,
    license: await Bun.file(join(ROOT, 'LICENSE')).text(),
    mode: 'rehearse'
  });
  if ('problem' in made) throw new Error(made.problem);
  return made.formula;
}

describe('.github/workflows/tap.yml', () => {
  test('follows the tap workflow rules', () => {
    expect(tapWorkflowProblems(PARSED)).toEqual([]);
  });

  test('has the four jobs, formula, gate, push and confirm, and is a call and nothing else', () => {
    expect(jobsOf(PARSED).map(([id]) => id)).toEqual(['formula', 'gate', 'push', 'confirm']);
    expect(Object.keys(recordOf(recordOf(PARSED).on))).toEqual(['workflow_call']);
  });

  test.each(OTHER_WORKFLOWS)(
    'is called by the release workflow alone, so not by $path',
    ({ path, text }) => {
      expect(text.includes('tap.yml')).toBe(path === join('.github', 'workflows', 'release.yml'));
    }
  );
});

// A job of the workflow by its id, as a mapping
function jobNamed(id: string): Record<string, unknown> {
  return jobsOf(PARSED).find(([jobId]) => jobId === id)?.[1] ?? {};
}

// A job's step by its name, as a mapping
function stepNamed(id: string, name: string): Record<string, unknown> {
  return stepsOf(jobNamed(id)).find((step) => step.name === name) ?? {};
}

describe('the jobs that install with Homebrew', () => {
  test('run gate on three systems and confirm on two', () => {
    expect(recordOf(recordOf(jobNamed('gate').strategy).matrix).runner).toEqual([
      'ubuntu-24.04',
      'macos-26',
      'macos-15-intel'
    ]);
    expect(recordOf(recordOf(jobNamed('confirm').strategy).matrix).runner).toEqual([
      'ubuntu-24.04',
      'macos-26'
    ]);
  });

  test.each(['formula', 'gate', 'confirm'])('set up Homebrew in %s with one script', (id) => {
    const script = stepNamed(id, 'Set up Homebrew').run;

    expect(typeof script).toBe('string');
    expect(script).toBe(stepNamed('formula', 'Set up Homebrew').run);
  });

  test.each(['gate', 'confirm'])('keep Homebrew from updating itself in %s', (id) => {
    expect(recordOf(jobNamed(id).env).HOMEBREW_NO_AUTO_UPDATE).toBe('1');
  });

  test("hold confirm's tap at the rehearsal branch for a candidate only", () => {
    const step = stepNamed(
      'confirm',
      'Hold the tap at the rehearsal branch, for a release candidate'
    );

    expect(step.if).toBe("${{ inputs.prerelease == 'true' }}");
    expect(String(step.run)).toContain('fetch --quiet origin rehearsal');
  });

  test('end confirm with the line that says what was proved', () => {
    const steps = stepsOf(jobNamed('confirm'));
    const last = steps[steps.length - 1] ?? {};

    expect(String(last.run)).toContain('echo "ok  brew install ($RUNNER, tap, $VERSION)"');
  });
});

describe("the push job's template check", () => {
  test('passes the formula of a final release', async () => {
    expect(await check(FORMULA, 'v0.1.0', '0.1.0')).toEqual({ exitCode: 0, stdout: '' });
  });

  test("passes a candidate's formula, made in rehearse mode, with its tag", async () => {
    const formula = await candidateFormula('v0.1.0-rc.2');

    expect(await check(formula, 'v0.1.0-rc.2', '0.1.0-rc.2')).toEqual({
      exitCode: 0,
      stdout: ''
    });
  });

  test('refuses a line added at the end', async () => {
    const run = await check(`${FORMULA}system "x"\n`, 'v0.1.0', '0.1.0');

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toBe('::error::The formula has 36 lines, and the template 35.\n');
  });

  test('refuses a line removed', async () => {
    const run = await check(changed('  license "Apache-2.0"\n', ''), 'v0.1.0', '0.1.0');

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toBe('::error::The formula has 34 lines, and the template 35.\n');
  });

  test('refuses a url on another host', async () => {
    const run = await check(
      changed(
        'https://github.com/bfloo-crew/bfloo/releases',
        'https://example.com/bfloo-crew/bfloo/releases'
      ),
      'v0.1.0',
      '0.1.0'
    );

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toBe("::error::Line 8 of the formula is not the template's.\n");
  });

  test('refuses a line inserted inside install in place of one', async () => {
    const run = await check(
      changed('    bin.install "bfloo"\n', '    system "x"\n'),
      'v0.1.0',
      '0.1.0'
    );

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toBe("::error::Line 29 of the formula is not the template's.\n");
  });

  test('refuses a line inserted inside install, which makes the formula longer', async () => {
    const run = await check(
      changed('    bin.install "bfloo"\n', '    bin.install "bfloo"\n    system "x"\n'),
      'v0.1.0',
      '0.1.0'
    );

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toBe('::error::The formula has 36 lines, and the template 35.\n');
  });

  test('refuses a checksum in capitals', async () => {
    const run = await check(
      changed('"' + 'a'.repeat(64) + '"', '"' + 'A'.repeat(64) + '"'),
      'v0.1.0',
      '0.1.0'
    );

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toBe("::error::Line 9 of the formula is not the template's.\n");
  });

  test('refuses a checksum of the wrong length', async () => {
    const run = await check(
      changed('"' + 'a'.repeat(64) + '"', '"' + 'a'.repeat(63) + '"'),
      'v0.1.0',
      '0.1.0'
    );

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toBe("::error::Line 9 of the formula is not the template's.\n");
  });

  test('refuses a version that is not the tag', async () => {
    const run = await check(FORMULA, 'v0.1.0', '0.1.1');

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toBe("::error::The tag or the version is not a release's.\n");
  });

  test('refuses a tag that holds shell', async () => {
    const run = await check(FORMULA, 'v0.1.0"; system "x', '0.1.0"; system "x');

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toBe("::error::The tag or the version is not a release's.\n");
  });

  test('refuses a tag that is not a release tag', async () => {
    const run = await check(FORMULA, 'main', 'main');

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toBe("::error::The tag or the version is not a release's.\n");
  });

  test("refuses a candidate's tag called as a final release, which would write main", async () => {
    const formula = await candidateFormula('v0.1.0-rc.2');

    const run = await check(formula, 'v0.1.0-rc.2', '0.1.0-rc.2', 'false');

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toBe('::error::The input prerelease is not what the tag says.\n');
  });

  test("refuses a final release's tag called as a candidate", async () => {
    const run = await check(FORMULA, 'v0.1.0', '0.1.0', 'true');

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toBe('::error::The input prerelease is not what the tag says.\n');
  });

  test('refuses an input prerelease that is neither true nor false', async () => {
    const run = await check(FORMULA, 'v0.1.0', '0.1.0', 'False');

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toBe('::error::The input prerelease is not what the tag says.\n');
  });

  test('refuses a NUL byte, which bash would drop from the line it reads', async () => {
    const run = await check(changed('end\n', 'end\0\n'), 'v0.1.0', '0.1.0');

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toBe(
      '::error::The formula holds a NUL byte or does not end with a newline.\n'
    );
  });

  test('refuses a formula with no newline at its end', async () => {
    const run = await check(FORMULA.slice(0, -1), 'v0.1.0', '0.1.0');

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toBe(
      '::error::The formula holds a NUL byte or does not end with a newline.\n'
    );
  });

  test("refuses the final release's formula checked with a candidate's tag", async () => {
    const run = await check(FORMULA, 'v0.1.0-rc.1', '0.1.0-rc.1');

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toBe('::error::The formula has 35 lines, and the template 36.\n');
  });

  test("refuses a final release's formula with a version line, which Homebrew's audit refuses", async () => {
    const run = await check(
      changed('  license "Apache-2.0"\n', '  version "0.1.0"\n  license "Apache-2.0"\n'),
      'v0.1.0',
      '0.1.0'
    );

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toBe('::error::The formula has 36 lines, and the template 35.\n');
  });

  test("refuses a candidate's formula without its version line", async () => {
    const formula = (await candidateFormula('v0.1.0-rc.2')).replace('  version "0.1.0-rc.2"\n', '');

    const run = await check(formula, 'v0.1.0-rc.2', '0.1.0-rc.2');

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toBe('::error::The formula has 35 lines, and the template 36.\n');
  });
});

describe("the formula job's check of a final release's formula", () => {
  // The step, by its name
  const step = stepNamed(
    'formula',
    "Check the final release's formula too, for a release candidate"
  );

  test('runs for a release candidate alone', () => {
    expect(step.if).toBe("${{ inputs.prerelease == 'true' }}");
  });

  test('writes the formula in final mode under the final tag, and audits it strictly offline', () => {
    const script = String(step.run);

    expect(script).toContain('final_tag="${TAG%-rc.*}"');
    expect(script).toContain('--mode final');
    expect(script).toContain('brew style bfloo-ci/final/bfloo');
    expect(script).toContain('brew audit --strict bfloo-ci/final/bfloo');
    expect(script).not.toContain('--online');
  });

  test('comes after the check of the formula the job keeps, and before it is kept', () => {
    const names = stepsOf(jobNamed('formula')).map((candidate) => candidate.name);
    const at = names.indexOf("Check the final release's formula too, for a release candidate");

    expect(at).toBe(names.indexOf('Check the formula with Homebrew') + 1);
    expect(names[at + 1]).toBe('Keep the formula for the push job');
  });
});

describe("the push job's write of a final release's formula", () => {
  // The step that writes the tap's main, by its name
  const step = stepNamed('push', "Write the formula to the tap's main, for a final release");

  // What one run of the step did: how it ended, what it said and the calls it made to `gh`
  interface WriteRun {
    exitCode: number | null;
    stdout: string;
    calls: string;
  }

  // The formula of `v0.1.0` for another release: its addresses name that release's tag
  function formulaOf(tag: string): string {
    return FORMULA.replaceAll('/v0.1.0/', `/${tag}/`);
  }

  // The hash git gives a file's content, which the tap's tree gives for the file it holds
  function blobOf(path: string): string {
    return Bun.spawnSync(['git', 'hash-object', path]).stdout.toString().trim();
  }

  // Runs the step for a version, with a stand-in for `gh` that answers as the tap would: `held` is
  // the formula now on the tap's main (none when the tap has none), and every call is logged. A
  // stand-in for `base64` stands in for GNU's `-w 0`, which the Mac's does not take
  async function write(version: string, held: string | undefined): Promise<WriteRun> {
    // 1. The folder: the formula to write, the formula held, and the stand-ins first on the PATH
    const folder = tempFolder();
    const bin = join(folder, 'bin');
    mkdirSync(join(folder, 'formula'), { recursive: true });
    mkdirSync(bin);
    writeFileSync(join(folder, 'formula', 'bfloo.rb'), formulaOf(`v${version}`));
    const heldFile = join(folder, 'held.rb');
    writeFileSync(heldFile, held ?? '');
    const calls = join(folder, 'calls');
    writeFileSync(calls, '');
    const gh = join(bin, 'gh');
    writeFileSync(
      gh,
      [
        '#!/bin/bash',
        'echo "gh $*" >> "$STUB_CALLS"',
        'case "$*" in',
        '  *git/trees/main*) if [ -n "$STUB_HELD_SHA" ]; then echo "$STUB_HELD_SHA"; fi ;;',
        '  *"contents/Formula/bfloo.rb?ref=main"*) cat "$STUB_HELD" ;;',
        '  *matching-refs*) echo 0 ;;',
        '  *"-X PUT"*) echo "https://github.com/bfloo-crew/homebrew-tap/commit/abc" ;;',
        'esac'
      ].join('\n')
    );
    const base64 = join(bin, 'base64');
    writeFileSync(base64, '#!/bin/bash\n/usr/bin/base64 | tr -d "\\n"\n');
    chmodSync(gh, 0o755);
    chmodSync(base64, 0o755);
    const script = join(folder, 'write.sh');
    writeFileSync(script, String(step.run));

    // 2. The run, with the variables the step reads
    const run = await runProcess(['bash', script], {
      cwd: folder,
      env: {
        PATH: `${bin}:${process.env.PATH ?? ''}`,
        VERSION: version,
        RUNNER_TEMP: folder,
        GH_TOKEN: 'token',
        STUB_CALLS: calls,
        STUB_HELD: heldFile,
        STUB_HELD_SHA: held === undefined ? '' : blobOf(heldFile)
      }
    });
    return { exitCode: run.exitCode, stdout: run.stdout, calls: readFileSync(calls, 'utf8') };
  }

  test('writes the formula when the tap has none', async () => {
    const run = await write('0.2.0', undefined);

    expect(run.exitCode).toBe(0);
    expect(run.calls).toContain('-X PUT repos/bfloo-crew/homebrew-tap/contents/Formula/bfloo.rb');
    expect(run.calls).not.toContain(' -f sha=');
  });

  test.each([
    ['an older release', '0.1.0', '0.2.0'],
    ['an older patch', '0.2.3', '0.2.10'],
    ['an older minor, by its number and not its text', '0.9.0', '0.10.0'],
    ['an older major', '9.9.9', '10.0.0']
  ])('writes over the formula of %s', async (_, held, version) => {
    const run = await write(version, formulaOf(`v${held}`));

    expect(run.exitCode).toBe(0);
    expect(run.calls).toContain('-X PUT');
  });

  test('writes over a formula of the same release that differs, as the re-run of a job may', async () => {
    const run = await write('0.2.0', formulaOf('v0.2.0').replace('aaaa', 'cccc'));

    expect(run.exitCode).toBe(0);
    expect(run.calls).toContain('-X PUT');
  });

  test('writes nothing when the tap holds this very formula already', async () => {
    const run = await write('0.2.0', formulaOf('v0.2.0'));

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toContain('already holds this formula');
    expect(run.calls).not.toContain('-X PUT');
  });

  test.each([
    ['a newer patch', '0.2.1', '0.2.0'],
    ['a newer minor, by its number and not its text', '0.10.0', '0.9.0'],
    ['a newer major', '1.0.0', '0.99.99']
  ])('stops, and writes nothing, over the formula of %s', async (_, held, version) => {
    const run = await write(version, formulaOf(`v${held}`));

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toBe(
      `::error::The tap's main holds the formula of v${held}, newer than v${version}: nothing was written. Re-run only the newest release's Homebrew tap job.\n`
    );
    expect(run.calls).not.toContain('-X PUT');
  });

  test.each([
    ['names no release', 'class Bfloo < Formula\nend\n'],
    ['names a candidate', formulaOf('v0.3.0-rc.1')],
    ['names two releases', `${formulaOf('v0.1.0')}${formulaOf('v0.1.1')}`]
  ])("stops, and writes nothing, when the tap's formula %s", async (_, held) => {
    const run = await write('0.2.0', held);

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toBe(
      "::error::The formula on the tap's main does not name one release, so it can't be compared with v0.2.0: nothing was written. Look at Formula/bfloo.rb in the tap, and put back the formula of the newest release.\n"
    );
    expect(run.calls).not.toContain('-X PUT');
  });

  test('is one job at a time, so two runs never compare and write over each other', () => {
    expect(recordOf(jobNamed('push').concurrency)).toEqual({
      group: 'tap-push',
      'cancel-in-progress': false
    });
  });
});
