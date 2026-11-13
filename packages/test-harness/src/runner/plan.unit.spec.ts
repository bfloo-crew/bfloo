// What the test script decides from facts: its `bun test` command, where the binary is, the image
// pinned, whether it runs in CI, a run's name, the leftovers to sweep, and the skip report

import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';

import {
  binaryPath,
  imageFrom,
  inCi,
  leftovers,
  runName,
  skipReport,
  testCommand
} from './plan.ts';

// The harness package's folder, found from here, as the plan finds it from its own
const HARNESS = join(import.meta.dirname, '..', '..');

describe('testCommand', () => {
  test('runs bun test isolated, limited to 20 s a test, without .env, with the harness', () => {
    expect(testCommand('/bin/bun', ['src/a.unit.spec.ts', '--test-name-pattern', 'x'])).toEqual([
      '/bin/bun',
      'test',
      `--config=${HARNESS}/bunfig.toml`,
      '--isolate',
      '--timeout=20000',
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

describe('imageFrom', () => {
  test('reads the image from the FROM line, past the comments', () => {
    const dockerfile = '# The image\n# pinned\nFROM postgres:16-alpine@sha256:abc\n';

    expect(imageFrom(dockerfile)).toBe('postgres:16-alpine@sha256:abc');
  });

  test.each([
    { form: 'no FROM line', text: '# nothing\n', count: 0 },
    { form: 'two FROM lines', text: 'FROM a:1\nFROM b:2\n', count: 2 }
  ])('refuses a Dockerfile with $form', ({ text, count }) => {
    expect(() => imageFrom(text)).toThrow(
      new Error(`The Dockerfile names ${count} images on FROM lines, not one.`)
    );
  });
});

describe('inCi', () => {
  test.each([
    { value: 'true', ci: true },
    { value: '1', ci: true },
    { value: 'false', ci: false },
    { value: '0', ci: false },
    { value: '', ci: false }
  ])('reads CI=$value as $ci', ({ value, ci }) => {
    expect(inCi({ CI: value })).toBe(ci);
  });

  test('reads no CI variable as not in CI', () => {
    expect(inCi({})).toBe(false);
  });
});

describe('runName', () => {
  test('names a run by its machine and its process', () => {
    expect(runName('laptop.local', 4242)).toBe('laptop.local/4242');
  });
});

describe('leftovers', () => {
  // Process 100 runs; 200 doesn't
  const isRunning = (pid: number) => pid === 100;

  test("picks this machine's containers whose run is gone, and nothing else", () => {
    const containers = [
      { id: 'gone', run: 'laptop/200' },
      { id: 'live', run: 'laptop/100' },
      { id: 'elsewhere', run: 'server/200' },
      { id: 'no-process', run: 'laptop/x' },
      { id: 'no-machine', run: '200' }
    ];

    expect(leftovers(containers, 'laptop', isRunning)).toEqual(['gone']);
  });

  test("reads a machine name with a slash in it up to the run's last one", () => {
    expect(leftovers([{ id: 'gone', run: 'a/b/200' }], 'a/b', isRunning)).toEqual(['gone']);
  });
});

describe('skipReport', () => {
  test('lists one suite skipped for want of PostgreSQL, and notes it', () => {
    expect(
      skipReport(['src/a.integration.spec.ts > check'], "Docker isn't running", 'postgres')
    ).toEqual({
      list: "1 PostgreSQL suite skipped: Docker isn't running. They run when Docker does:\n  src/a.integration.spec.ts > check",
      note: "1 PostgreSQL suite skipped: Docker isn't running"
    });
  });

  test('lists one suite skipped for want of TLS, and notes it', () => {
    expect(
      skipReport(['src/a.integration.spec.ts > over TLS'], "openssl isn't installed", 'tls')
    ).toEqual({
      list: "1 TLS suite skipped: openssl isn't installed. They run when openssl does:\n  src/a.integration.spec.ts > over TLS",
      note: "1 TLS suite skipped: openssl isn't installed"
    });
  });

  test('counts several suites in the plural', () => {
    expect(skipReport(['a > x', 'b > y'], "Docker isn't installed", 'postgres').note).toBe(
      "2 PostgreSQL suites skipped: Docker isn't installed"
    );
  });
});
