// Packages
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PACKAGE_DIR = join(import.meta.dirname, '..');
// Bun is expected to add `.exe` on Windows (untested there as of 2026-10-16)
const BINARY = join(PACKAGE_DIR, 'dist', process.platform === 'win32' ? 'bfloo.exe' : 'bfloo');

// A folder set up the way a project could be: its bunfig.toml preloads a script that leaves a
// marker file, so a run that reads the folder's bunfig.toml shows it. Made in beforeAll, so a run
// whose filter matches no test leaves no folder behind
let trap = '';
let marker = '';

// The binary is what ships, so the spec builds it with the package's own build script
// (scripts/build.ts, flags included) and runs that
beforeAll(() => {
  trap = mkdtempSync(join(tmpdir(), 'bfloo-smoke-'));
  marker = join(trap, 'preloaded');
  writeFileSync(join(trap, 'preload.ts'), `await Bun.write(${JSON.stringify(marker)}, 'yes');\n`);
  writeFileSync(join(trap, 'bunfig.toml'), 'preload = ["./preload.ts"]\n');

  const build = Bun.spawnSync([process.execPath, 'run', 'build'], { cwd: PACKAGE_DIR });
  // With the build's own output, so a failure says why
  if (!build.success) {
    throw new Error(`The build failed:\n${build.stderr.toString()}`);
  }
}, 60_000);

afterAll(() => {
  if (trap) {
    rmSync(trap, { recursive: true, force: true });
  }
});

describe('the compiled bfloo binary', () => {
  test('prints the greeting', () => {
    const run = Bun.spawnSync([BINARY]);

    expect(run.exitCode).toBe(0);
    expect(run.stdout.toString()).toBe('Hello, world!\n');
  });

  // A binary built with Bun's defaults reads `.env` and `bunfig.toml` from the folder it runs in,
  // so a preload in a project's bunfig.toml would run inside bfloo. scripts/build.ts turns both
  // off; this holds the bunfig.toml half
  test('ignores a bunfig.toml in the folder it runs in', () => {
    // The trap works: Bun itself, run there, runs the preload
    Bun.spawnSync([process.execPath, '-e', '0'], { cwd: trap });
    expect(existsSync(marker)).toBe(true);
    rmSync(marker);

    const run = Bun.spawnSync([BINARY], { cwd: trap });

    expect(run.exitCode).toBe(0);
    expect(existsSync(marker)).toBe(false);
  });
});
