// Packages
import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';

// Project
import { binaryPath, testCommand } from './test-script.ts';

const HARNESS = join(import.meta.dirname, '..');

describe('testCommand', () => {
  test('runs bun test isolated, without .env, with the harness, then the arguments given', () => {
    expect(testCommand('/bin/bun', ['src/a.unit.spec.ts', '--test-name-pattern', 'x'])).toEqual([
      '/bin/bun',
      'test',
      `--config=${HARNESS}/bunfig.toml`,
      '--isolate',
      '--no-env-file',
      '--preload',
      `${HARNESS}/src/setup.ts`,
      'src/a.unit.spec.ts',
      '--test-name-pattern',
      'x'
    ]);
  });
});

describe('binaryPath', () => {
  test.each([
    { platform: 'darwin', path: '/repo/packages/cli/dist/bfloo' },
    { platform: 'linux', path: '/repo/packages/cli/dist/bfloo' },
    { platform: 'win32', path: '/repo/packages/cli/dist/bfloo.exe' }
  ] as const)('finds the binary the build leaves on $platform', ({ platform, path }) => {
    expect(binaryPath('/repo/packages/cli', platform)).toBe(path);
  });
});
