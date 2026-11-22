// `bun run verify` as a program, started as `bun src/main.ts` with only the checks that run in a
// moment (the Bun version, the lockfile), so no spec here runs the tests: how a call is read, what
// a run prints piped, what `--quiet` and `--verbose` say, and the exit codes

import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';

import { runProcess } from '@bfloo/test-harness';

// The program, by its path
const MAIN = join(import.meta.dirname, 'main.ts');

// Runs verify with arguments, in its package's folder, with the environment of a plain pipe: no
// `CI`, no `FORCE_COLOR`, so nothing of the developer's shell or of CI changes what it prints
function verify(...args: string[]) {
  return runProcess([process.execPath, MAIN, ...args], {
    cwd: join(import.meta.dirname, '..'),
    env: {},
    timeout: 60_000
  });
}

describe('verify', () => {
  test('prints one line and exits 0 for a quiet run that passed', async () => {
    const run = await verify('bun', '-q');

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toMatch(/^✓ verify passed: 1 of 6 checks in \S+\n$/);
    expect(run.stderr).toBe('');
  });

  test('runs the Bun version first whichever checks are named', async () => {
    const run = await verify('lockfile', '-q');

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toMatch(/^✓ verify passed: 2 of 6 checks in /);
  });

  test('prints a plain checklist when piped: no escape codes, no spinner', async () => {
    const run = await verify('bun');

    expect(run.exitCode).toBe(0);
    expect(run.stdout).not.toContain('\x1b');
    expect(run.stdout).not.toMatch(/[⠁-⣿]/);
    expect(run.stdout).toMatch(/✓ Bun version/);
    expect(run.stdout).toMatch(/1 of 6 checks passed in /);
  });

  test('says how many of the checks it ran when verbose with names', async () => {
    const run = await verify('bun', '-v');

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toMatch(/All 1 of 6 checks passed in /);
  });

  test('refuses a misspelt check name with the nearest, on stderr, exit code 2', async () => {
    const run = await verify('tset');

    expect(run.exitCode).toBe(2);
    expect(run.stdout).toBe('');
    expect(run.stderr).toContain('verify has no check tset. Did you mean tests?');
  });

  test('refuses -q and -v together with exit code 2', async () => {
    const run = await verify('-v', '-q');

    expect(run.exitCode).toBe(2);
    expect(run.stderr).toContain('exclude each other');
  });

  test('never echoes an escape code of a wrong argument to the terminal', async () => {
    const run = await verify('\x1b]0;x\x07');

    expect(run.exitCode).toBe(2);
    expect(run.stderr).not.toContain('\x1b');
  });

  test('shows the usage for --help', async () => {
    const run = await verify('--help');

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toContain('Usage: bun run verify [options] [check...]');
  });
});
