// The release table's rules: every platform named and asset named once and in the stated form,
// every zip pinned by a well-formed sha256, the Bun version the repository's own, no runner the
// release must not use, a glibc floor on the Linux rows alone and a signature rule on the macOS
// rows alone

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  bunZipUrl,
  RELEASE_BUN_VERSION,
  RELEASE_TARGETS,
  releaseTarget,
  releaseTargetLines
} from './release-targets.ts';

// The root package.json's `packageManager`, the Bun version the repository pins
const PACKAGE_MANAGER: unknown = JSON.parse(
  readFileSync(join(import.meta.dirname, '..', '..', '..', 'package.json'), 'utf8')
).packageManager;

describe('RELEASE_TARGETS', () => {
  test('lists the four platforms in order', () => {
    expect(RELEASE_TARGETS.map((target) => target.platform)).toEqual([
      'darwin-arm64',
      'darwin-x64',
      'linux-x64',
      'linux-arm64'
    ]);
  });

  test('names each platform once', () => {
    const names = RELEASE_TARGETS.map((target) => target.platform);

    expect(new Set(names).size).toBe(names.length);
  });

  test('names each asset once, bfloo-<platform>.tar.gz, with no version in it', () => {
    const assets = RELEASE_TARGETS.map((target) => target.asset);

    expect(new Set(assets).size).toBe(assets.length);
    expect(assets).toEqual(RELEASE_TARGETS.map((target) => `bfloo-${target.platform}.tar.gz`));
  });

  test.each(RELEASE_TARGETS)('pins the zip of $platform by 64 lowercase hex characters', (row) => {
    expect(row.bunZipSha256).toMatch(/^[0-9a-f]{64}$/);
  });

  test('pins each zip once', () => {
    const sums = RELEASE_TARGETS.map((target) => target.bunZipSha256);
    const zips = RELEASE_TARGETS.map((target) => target.bunZip);

    expect(new Set(sums).size).toBe(sums.length);
    expect(new Set(zips).size).toBe(zips.length);
  });

  // Bun writes aarch64 in a zip's name and arm64 in a target's
  test.each(RELEASE_TARGETS)('spells the zip and the target of $platform as Bun does', (row) => {
    const zipName = row.bunTarget.replace('arm64', 'aarch64');

    expect(row.bunZip).toBe(`${zipName}.zip`);
    expect(row.bunZipFolder).toBe(zipName);
  });

  test.each(RELEASE_TARGETS)('names the target of $platform after the platform', (row) => {
    expect(row.bunTarget).toBe(`bun-${row.platform}`);
  });

  test('never pins a -baseline zip', () => {
    expect(RELEASE_TARGETS.filter((row) => row.bunZip.includes('baseline'))).toEqual([]);
  });

  test('pins the Bun version the repository pins', () => {
    expect(PACKAGE_MANAGER).toBe(`bun@${RELEASE_BUN_VERSION}`);
  });

  // A larger runner is billed, and macos-13 and macos-14 are retired (as of 2026-11-30)
  test.each(RELEASE_TARGETS)('runs $platform on a runner the release may use', (row) => {
    expect(row.runner).not.toMatch(/-(?:x)?large$/);
    expect(row.runner).not.toMatch(/macos-1[34]/);
  });

  // The runner has the platform's own architecture, or the built binary would run under emulation
  // or not at all: the arm Linux runners end in -arm, macos-26 is Apple silicon and the Intel one
  // says so (as of 2026-11-30)
  test.each([
    { platform: 'darwin-arm64', runner: 'macos-26' },
    { platform: 'darwin-x64', runner: 'macos-15-intel' },
    { platform: 'linux-x64', runner: 'ubuntu-24.04' },
    { platform: 'linux-arm64', runner: 'ubuntu-24.04-arm' }
  ])('runs $platform on $runner', ({ platform, runner }) => {
    expect(releaseTarget(platform)?.runner).toBe(runner);
  });

  test.each([
    { platform: 'darwin-arm64', floor: undefined },
    { platform: 'darwin-x64', floor: undefined },
    { platform: 'linux-x64', floor: '2.17' },
    { platform: 'linux-arm64', floor: '2.17' }
  ])('gives $platform the glibc floor $floor', ({ platform, floor }) => {
    expect(releaseTarget(platform)?.glibcFloor).toBe(floor);
  });

  // Only the macOS rows carry a signature rule, and only the x64 one lets RUNTIME stay
  test.each([
    { platform: 'darwin-arm64', allowed: false },
    { platform: 'darwin-x64', allowed: true },
    { platform: 'linux-x64', allowed: undefined },
    { platform: 'linux-arm64', allowed: undefined }
  ])('gives $platform the signature rule $allowed on RUNTIME', ({ platform, allowed }) => {
    expect(releaseTarget(platform)?.signatureAllowsRuntime).toBe(allowed);
  });
});

describe('releaseTarget', () => {
  test('finds a platform by its name', () => {
    expect(releaseTarget('linux-arm64')?.bunTarget).toBe('bun-linux-arm64');
  });

  test('finds nothing for a platform the table lacks', () => {
    expect(releaseTarget('windows-x64')).toBeUndefined();
    expect(releaseTarget('')).toBeUndefined();
  });
});

describe('releaseTargetLines', () => {
  test('writes one line per row, in the table order', () => {
    const lines = releaseTargetLines(RELEASE_TARGETS);

    expect(lines.map((line) => line.split('\t')[0])).toEqual(
      RELEASE_TARGETS.map((row) => row.platform)
    );
  });

  test('writes the seven fields of a Linux row, tab separated', () => {
    const row = releaseTarget('linux-arm64');

    const fields = row && [
      row.platform,
      row.asset,
      bunZipUrl(row),
      row.bunZipSha256,
      row.bunZipFolder,
      row.bunTarget,
      row.glibcFloor ?? ''
    ];

    expect(row && releaseTargetLines([row])).toEqual(fields && [fields.join('\t')]);
  });

  test('writes a dash for the glibc floor of a macOS row', () => {
    const row = releaseTarget('darwin-x64');

    expect(row && releaseTargetLines([row])[0]?.split('\t').at(-1)).toBe('-');
  });

  test.each(RELEASE_TARGETS)('keeps every field of $platform free of a tab or a space', (row) => {
    const fields = releaseTargetLines([row])[0]?.split('\t') ?? [];

    expect(fields).toHaveLength(7);
    expect(fields.filter((field) => /\s/.test(field) || field === '')).toEqual([]);
  });

  test('writes no line for no rows', () => {
    expect(releaseTargetLines([])).toEqual([]);
  });
});

describe('bunZipUrl', () => {
  test("says where Bun publishes a platform's zip, for the pinned version", () => {
    const row = releaseTarget('linux-arm64');

    expect(row && bunZipUrl(row)).toBe(
      `https://github.com/oven-sh/bun/releases/download/bun-v${RELEASE_BUN_VERSION}/bun-linux-aarch64.zip`
    );
  });
});
