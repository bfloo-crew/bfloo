// The signature check as the release workflow runs it: `signature-check.ts <binary> <platform>`,
// over a stand-in `rcodesign` first on the PATH that prints a captured output (so the spec needs
// neither rcodesign nor a macOS binary), its report and exit codes, rcodesign missing or failing,
// and a wrong call refused

import { describe, expect, test } from 'bun:test';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { runProcess, tempFolder } from '@bfloo/test-harness';

import {
  SIGNATURE_ARM64_AS_BUN_MADE,
  SIGNATURE_ARM64_SIGNED,
  SIGNATURE_UNSIGNED,
  SIGNATURE_X64_AS_BUN_MADE,
  SIGNATURE_X64_SIGNED
} from './test/signature-info.fixtures.ts';

// The entry point under test
const CHECK = join(import.meta.dirname, 'signature-check.ts');

// The usage line a wrong call is answered with
const USAGE = 'x Usage: bun packages/verify/src/signature-check.ts <binary> <platform>';

// A folder holding a stand-in `rcodesign` and a file for the binary, and the environment that puts
// the stand-in first on the PATH. The stand-in prints the text it is given, as `rcodesign
// print-signature-info` would, and fails as rcodesign does for a file that isn't there
function standIn(output: string) {
  // 1. The stand-in, which reads what to print from a file beside it, and answers only the
  // subcommand the check runs
  const folder = tempFolder();
  mkdirSync(join(folder, 'bin'));
  writeFileSync(join(folder, 'output.txt'), output);
  writeFileSync(
    join(folder, 'bin', 'rcodesign'),
    [
      '#!/bin/sh',
      `[ "$1" = print-signature-info ] || { echo "rcodesign: unexpected $1" >&2; exit 3; }`,
      `[ -f "$2" ] || { echo "Error: No such file: $2" >&2; exit 1; }`,
      `cat '${join(folder, 'output.txt')}'`,
      ''
    ].join('\n')
  );
  chmodSync(join(folder, 'bin', 'rcodesign'), 0o755);

  // 2. A file for the binary, which the stand-in only looks for
  const binary = join(folder, 'bfloo');
  writeFileSync(binary, 'not a real binary');

  return { folder, binary, env: { PATH: `${join(folder, 'bin')}:/usr/bin:/bin` } };
}

// Runs the check with the given arguments in the stand-in's folder
function check(setup: ReturnType<typeof standIn>, ...args: string[]) {
  return runProcess([process.execPath, CHECK, ...args], { cwd: setup.folder, env: setup.env });
}

describe('signature-check.ts', () => {
  test.each([
    { platform: 'darwin-arm64', output: SIGNATURE_ARM64_SIGNED },
    { platform: 'darwin-x64', output: SIGNATURE_X64_SIGNED }
  ])('passes the real re-signed $platform build, exit code 0', async ({ platform, output }) => {
    const setup = standIn(output);

    const run = await check(setup, setup.binary, platform);

    expect(run).toEqual({
      exitCode: 0,
      signal: null,
      stdout: `✓ ${setup.binary} is signed ad hoc as com.bfloo.cli, with no team\n`,
      stderr: ''
    });
  });

  test('prints each problem of the arm64 binary as Bun made it and ends with exit code 1', async () => {
    const setup = standIn(SIGNATURE_ARM64_AS_BUN_MADE);

    const run = await check(setup, setup.binary, 'darwin-arm64');

    expect(run).toEqual({
      exitCode: 1,
      signal: null,
      stdout:
        `x ${setup.binary} (darwin-arm64): the identifier is 'a.out', not 'com.bfloo.cli'\n` +
        `x ${setup.binary} (darwin-arm64): ` +
        'the flags hold LINKER_SIGNED: a linker signed the binary\n',
      stderr: ''
    });
  });

  test('prints each problem of the x64 binary as Bun made it and ends with exit code 1', async () => {
    const setup = standIn(SIGNATURE_X64_AS_BUN_MADE);

    const run = await check(setup, setup.binary, 'darwin-x64');

    expect(run).toEqual({
      exitCode: 1,
      signal: null,
      stdout:
        `x ${setup.binary} (darwin-x64): the identifier is 'bun', not 'com.bfloo.cli'\n` +
        `x ${setup.binary} (darwin-x64): the flags are RUNTIME, without ADHOC\n` +
        `x ${setup.binary} (darwin-x64): the signature names the team '7FRXF46ZSN'\n`,
      stderr: ''
    });
  });

  // The platform's row decides: the x64 output passes darwin-x64 and fails darwin-arm64
  test("refuses the x64 build's RUNTIME flag for darwin-arm64, exit code 1", async () => {
    const setup = standIn(SIGNATURE_X64_SIGNED);

    const run = await check(setup, setup.binary, 'darwin-arm64');

    expect(run).toEqual({
      exitCode: 1,
      signal: null,
      stdout:
        `x ${setup.binary} (darwin-arm64): ` +
        "the flags hold RUNTIME, which this platform's signature does not have\n",
      stderr: ''
    });
  });

  test('refuses an unsigned binary, exit code 1', async () => {
    const setup = standIn(SIGNATURE_UNSIGNED);

    const run = await check(setup, setup.binary, 'darwin-arm64');

    expect(run).toEqual({
      exitCode: 1,
      signal: null,
      stdout: `x ${setup.binary} (darwin-arm64): the binary has no signature\n`,
      stderr: ''
    });
  });

  test('ends with exit code 1 when rcodesign cannot read the binary', async () => {
    const setup = standIn(SIGNATURE_ARM64_SIGNED);
    const missing = join(setup.folder, 'missing');

    const run = await check(setup, missing, 'darwin-arm64');

    expect(run).toEqual({
      exitCode: 1,
      signal: null,
      stdout: `x rcodesign could not read ${missing}: Error: No such file: ${missing}\n`,
      stderr: ''
    });
  });

  // A failure with nothing on stderr names the exit code instead
  test('names the exit code when rcodesign fails without a word', async () => {
    const setup = standIn(SIGNATURE_ARM64_SIGNED);
    writeFileSync(join(setup.folder, 'bin', 'rcodesign'), '#!/bin/sh\nexit 1\n');

    const run = await check(setup, setup.binary, 'darwin-arm64');

    expect(run).toEqual({
      exitCode: 1,
      signal: null,
      stdout: `x rcodesign could not read ${setup.binary}: exit code 1\n`,
      stderr: ''
    });
  });

  // No rcodesign on the PATH at all: one line, as for any other failure, not a stack trace
  test('ends with exit code 1 and one line when rcodesign is not installed', async () => {
    const setup = standIn(SIGNATURE_ARM64_SIGNED);

    const run = await runProcess([process.execPath, CHECK, setup.binary, 'darwin-arm64'], {
      cwd: setup.folder,
      // A folder with nothing in it: an empty PATH makes Bun fall back to its default one
      env: { PATH: join(setup.folder, 'nothing-here') }
    });

    expect(run).toMatchObject({ exitCode: 1, signal: null, stderr: '' });
    expect(run.stdout).toStartWith('x rcodesign could not be run: ');
    expect(run.stdout.trimEnd().split('\n')).toHaveLength(1);
  });

  test.each([
    { name: 'no argument', args: [] },
    { name: 'a binary and no platform', args: ['bfloo'] },
    { name: 'a third argument', args: ['bfloo', 'darwin-x64', 'extra'] }
  ])('refuses $name, with exit code 2', async ({ args }) => {
    const run = await check(standIn(''), ...args);

    expect(run).toEqual({ exitCode: 2, signal: null, stdout: `${USAGE}\n`, stderr: '' });
  });

  test.each(['linux-x64', 'linux-arm64', 'windows-x64'])(
    "refuses the platform '%s', which has no signature rule, with exit code 2",
    async (platform) => {
      const setup = standIn(SIGNATURE_ARM64_SIGNED);

      const run = await check(setup, setup.binary, platform);

      expect(run).toEqual({
        exitCode: 2,
        signal: null,
        stdout: `x '${platform}' is no macOS platform of the release table (release-targets.ts)\n`,
        stderr: ''
      });
    }
  );

  // An empty platform is no platform at all: the call's usage answers it
  test('refuses an empty platform as a wrong call, with exit code 2', async () => {
    const setup = standIn(SIGNATURE_ARM64_SIGNED);

    const run = await check(setup, setup.binary, '');

    expect(run).toEqual({ exitCode: 2, signal: null, stdout: `${USAGE}\n`, stderr: '' });
  });
});
