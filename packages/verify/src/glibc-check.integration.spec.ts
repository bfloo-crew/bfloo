// The glibc check as the release workflow runs it: `glibc-check.ts <binary> <platform>`, over a
// stand-in `objdump` first on the PATH that prints a captured output (so the spec needs neither
// binutils nor a Linux binary), its report and exit codes, and a wrong call refused

import { describe, expect, test } from 'bun:test';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { runProcess, tempFolder } from '@bfloo/test-harness';

import { OBJDUMP_LINUX_ARM64, OBJDUMP_LINUX_X64 } from './test/objdump.fixtures.ts';

// The entry point under test
const CHECK = join(import.meta.dirname, 'glibc-check.ts');

// The usage line a wrong call is answered with
const USAGE = 'x Usage: bun packages/verify/src/glibc-check.ts <binary> <platform>';

// A folder holding a stand-in `objdump` and a file for the binary, and the environment that puts
// the stand-in first on the PATH. The stand-in prints the text it is given, as `objdump -T` would,
// and fails as objdump does for a file that isn't there
function standIn(output: string) {
  // 1. The stand-in, which reads what to print from a file beside it
  const folder = tempFolder();
  mkdirSync(join(folder, 'bin'));
  writeFileSync(join(folder, 'output.txt'), output);
  writeFileSync(
    join(folder, 'bin', 'objdump'),
    [
      '#!/bin/sh',
      `[ -f "$2" ] || { echo "objdump: '$2': No such file" >&2; exit 1; }`,
      `cat '${join(folder, 'output.txt')}'`,
      ''
    ].join('\n')
  );
  chmodSync(join(folder, 'bin', 'objdump'), 0o755);

  // 2. A file for the binary, which the stand-in only looks for
  const binary = join(folder, 'bfloo');
  writeFileSync(binary, 'not a real binary');

  return { folder, binary, env: { PATH: `${join(folder, 'bin')}:/usr/bin:/bin` } };
}

// Runs the check with the given arguments in the stand-in's folder
function check(setup: ReturnType<typeof standIn>, ...args: string[]) {
  return runProcess([process.execPath, CHECK, ...args], { cwd: setup.folder, env: setup.env });
}

describe('glibc-check.ts', () => {
  test.each([
    { platform: 'linux-x64', output: OBJDUMP_LINUX_X64 },
    { platform: 'linux-arm64', output: OBJDUMP_LINUX_ARM64 }
  ])('passes the real $platform build, exit code 0', async ({ platform, output }) => {
    const setup = standIn(output);

    const run = await check(setup, setup.binary, platform);

    expect(run).toEqual({
      exitCode: 0,
      signal: null,
      stdout: `✓ ${setup.binary} needs glibc 2.17 at most, and no libstdc++\n`,
      stderr: ''
    });
  });

  test('prints each problem and ends with exit code 1', async () => {
    const setup = standIn(
      '0000000000000000      DF *UND*\t0000000000000000 (GLIBC_2.28) a\n' +
        '0000000000000000      DF *UND*\t0000000000000000 (GLIBCXX_3.4.30) b\n'
    );

    const run = await check(setup, setup.binary, 'linux-x64');

    expect(run).toEqual({
      exitCode: 1,
      signal: null,
      stdout:
        `x ${setup.binary} (linux-x64): the binary needs GLIBC_2.28, above the floor GLIBC_2.17\n` +
        `x ${setup.binary} (linux-x64): a GLIBCXX_ or CXXABI_ name appears: ` +
        'the binary needs the system libstdc++\n',
      stderr: ''
    });
  });

  test('ends with exit code 1 for an output with no GLIBC_ line', async () => {
    const setup = standIn('DYNAMIC SYMBOL TABLE:\n');

    const run = await check(setup, setup.binary, 'linux-arm64');

    expect(run).toMatchObject({ exitCode: 1, stderr: '' });
    expect(run.stdout).toBe(
      `x ${setup.binary} (linux-arm64): ` +
        'no GLIBC_ version appears in the output: this is not a glibc binary\n'
    );
  });

  test('ends with exit code 1 when objdump cannot read the binary', async () => {
    const setup = standIn(OBJDUMP_LINUX_X64);

    const run = await check(setup, join(setup.folder, 'missing'), 'linux-x64');

    expect(run).toEqual({
      exitCode: 1,
      signal: null,
      stdout:
        `x objdump could not read ${join(setup.folder, 'missing')}: ` +
        `objdump: '${join(setup.folder, 'missing')}': No such file\n`,
      stderr: ''
    });
  });

  // No objdump on the PATH at all: one line, as for any other failure, not a stack trace
  test('ends with exit code 1 and one line when objdump is not installed', async () => {
    const setup = standIn(OBJDUMP_LINUX_X64);

    const run = await runProcess([process.execPath, CHECK, setup.binary, 'linux-x64'], {
      cwd: setup.folder,
      // A folder with nothing in it: an empty PATH makes Bun fall back to its default one
      env: { PATH: join(setup.folder, 'nothing-here') }
    });

    expect(run).toMatchObject({ exitCode: 1, signal: null, stderr: '' });
    expect(run.stdout).toStartWith('x objdump could not be run: ');
    expect(run.stdout.trimEnd().split('\n')).toHaveLength(1);
  });

  test.each([
    { name: 'no argument', args: [] },
    { name: 'a binary and no platform', args: ['bfloo'] },
    { name: 'a third argument', args: ['bfloo', 'linux-x64', 'extra'] }
  ])('refuses $name, with exit code 2', async ({ args }) => {
    const run = await check(standIn(''), ...args);

    expect(run).toEqual({ exitCode: 2, signal: null, stdout: `${USAGE}\n`, stderr: '' });
  });

  test.each(['darwin-arm64', 'darwin-x64', 'windows-x64'])(
    "refuses the platform '%s', which has no glibc floor, with exit code 2",
    async (platform) => {
      const setup = standIn(OBJDUMP_LINUX_X64);

      const run = await check(setup, setup.binary, platform);

      expect(run).toEqual({
        exitCode: 2,
        signal: null,
        stdout: `x '${platform}' is no Linux platform of the release table (release-targets.ts)\n`,
        stderr: ''
      });
    }
  );

  // An empty platform is no platform at all: the call's usage answers it
  test('refuses an empty platform as a wrong call, with exit code 2', async () => {
    const setup = standIn(OBJDUMP_LINUX_X64);

    const run = await check(setup, setup.binary, '');

    expect(run).toEqual({ exitCode: 2, signal: null, stdout: `${USAGE}\n`, stderr: '' });
  });
});
