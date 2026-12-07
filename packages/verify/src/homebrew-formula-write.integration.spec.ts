// The formula writer as the tap workflow runs it: `homebrew-formula-write.ts <tag> <SHA256SUMS
// file> <LICENSE file> --mode final|rehearse`, over files in a temporary folder: the formula on
// standard output alone, a refusal with exit code 1, a file that is not there, each wrong call with
// exit code 2, and the repository's own LICENSE read as Apache-2.0

import { describe, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { runProcess, tempFolder } from '@bfloo/test-harness';

import { FORMULA, SUMS } from './test/homebrew-formula.fixtures.ts';

// The entry point under test
const WRITE = join(import.meta.dirname, 'homebrew-formula-write.ts');

// The repository's own licence file
const LICENSE_FILE = join(import.meta.dirname, '../../../LICENSE');

// The usage line a wrong call is answered with
const USAGE =
  'x Usage: bun packages/verify/src/homebrew-formula-write.ts <tag> <SHA256SUMS file> <LICENSE file> --mode final|rehearse';

// A folder holding a SHA256SUMS file with the text given
function setup(sums: string = SUMS) {
  const folder = tempFolder();
  const sumsFile = join(folder, 'SHA256SUMS');
  writeFileSync(sumsFile, sums);
  return { folder, sumsFile };
}

// Runs the writer with the given arguments
function write(folder: string, ...args: string[]) {
  return runProcess([process.execPath, WRITE, ...args], { cwd: folder });
}

describe('homebrew-formula-write.ts', () => {
  test('writes the formula on standard output alone and says so on standard error', async () => {
    const { folder, sumsFile } = setup();

    const run = await write(folder, 'v0.1.0', sumsFile, LICENSE_FILE, '--mode', 'final');

    expect(run).toEqual({
      exitCode: 0,
      signal: null,
      stdout: FORMULA,
      stderr: '✓ wrote the formula of v0.1.0 (final)\n'
    });
  });

  test("declares the licence of the repository's own LICENSE file as Apache-2.0", async () => {
    const { folder, sumsFile } = setup();

    const run = await write(folder, 'v0.1.0', sumsFile, LICENSE_FILE, '--mode', 'final');

    expect(readFileSync(LICENSE_FILE, 'utf8')).toContain('Apache License');
    expect(run.stdout).toContain('  license "Apache-2.0"\n');
  });

  test('refuses what the formula refuses, with exit code 1 and nothing on standard output', async () => {
    const { folder, sumsFile } = setup();

    const run = await write(folder, 'v0.1.0', sumsFile, LICENSE_FILE, '--mode', 'rehearse');

    expect(run).toEqual({
      exitCode: 1,
      signal: null,
      stdout: '',
      stderr: 'x v0.1.0 is a final release: its formula is written in final mode alone\n'
    });
  });

  test('refuses a SHA256SUMS file that is not there, with exit code 1', async () => {
    const { folder } = setup();
    const missing = join(folder, 'missing');

    const run = await write(folder, 'v0.1.0', missing, LICENSE_FILE, '--mode', 'final');

    expect(run).toMatchObject({ exitCode: 1, stdout: '' });
    expect(run.stderr).toStartWith(`x ${missing} could not be read: `);
  });

  test.each([
    { name: 'no argument', args: [] },
    { name: 'no mode', args: ['v0.1.0', 'SHA256SUMS', 'LICENSE'] },
    { name: 'a mode flag with no mode', args: ['v0.1.0', 'SHA256SUMS', 'LICENSE', '--mode'] },
    {
      name: 'a mode that is none',
      args: ['v0.1.0', 'SHA256SUMS', 'LICENSE', '--mode', 'other']
    },
    {
      name: 'an extra argument',
      args: ['v0.1.0', 'SHA256SUMS', 'LICENSE', '--mode', 'final', 'extra']
    }
  ])('refuses $name, with exit code 2', async ({ args }) => {
    const { folder } = setup();

    const run = await write(folder, ...args);

    expect(run).toEqual({ exitCode: 2, signal: null, stdout: '', stderr: `${USAGE}\n` });
  });
});
