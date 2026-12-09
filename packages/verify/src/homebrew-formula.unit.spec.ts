// The Homebrew formula's text and what it refuses: the golden formula of a final release (no
// version line), a candidate in rehearse mode (with one), each tag, mode, checksum line and licence
// it will not write a formula from (with the one sentence each is answered with), the licence read
// from the repository's own file, the tap's name, and a block in the formula for every platform of
// the release table

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { homebrewFormula, licenseId, TAP_NAME } from './homebrew-formula.ts';
import { RELEASE_TARGETS } from './release-targets.ts';
import { FORMULA, SUMS } from './test/homebrew-formula.fixtures.ts';

// The repository's own licence text
const LICENSE = readFileSync(join(import.meta.dirname, '../../../LICENSE'), 'utf8');

// A checksum of one digit repeated
const HASH = 'f'.repeat(64);

// Writes the formula of `v0.1.0` in final mode from the given sums and licence
function final(sums: string, license: string = LICENSE) {
  return homebrewFormula({ tag: 'v0.1.0', sums, license, mode: 'final' });
}

// The sums with the first line replaced
function withFirstLine(line: string): string {
  return [line, ...SUMS.split('\n').slice(1)].join('\n');
}

// The formula of `v0.1.0` for the sums given, which the caller knows are accepted
function formulaOf(sums: string): string {
  const result = final(sums);
  if ('problem' in result) throw new Error(result.problem);
  return result.formula;
}

// The lines of a formula that hold an address
function urlLines(formula: string): string[] {
  return formula.split('\n').filter((line) => line.trim().startsWith('url '));
}

describe('homebrewFormula', () => {
  test('writes the formula of a final release, byte for byte', () => {
    expect(final(SUMS)).toEqual({ formula: FORMULA });
  });

  test('writes no version line for a final release, as Homebrew reads it from the addresses', () => {
    expect(formulaOf(SUMS)).not.toContain('version "');
  });

  test('writes a release candidate in rehearse mode with its version and tag in every address', () => {
    const result = homebrewFormula({
      tag: 'v0.1.0-rc.2',
      sums: SUMS,
      license: LICENSE,
      mode: 'rehearse'
    });

    expect(result).toEqual({
      formula: FORMULA.replaceAll('v0.1.0/', 'v0.1.0-rc.2/').replace(
        '  license "Apache-2.0"\n',
        '  version "0.1.0-rc.2"\n  license "Apache-2.0"\n'
      )
    });
  });

  test('refuses a candidate in final mode', () => {
    expect(
      homebrewFormula({ tag: 'v0.1.0-rc.2', sums: SUMS, license: LICENSE, mode: 'final' })
    ).toEqual({
      problem: 'v0.1.0-rc.2 is a release candidate: its formula is written in rehearse mode alone'
    });
  });

  test('refuses a final tag in rehearse mode', () => {
    expect(
      homebrewFormula({ tag: 'v0.1.0', sums: SUMS, license: LICENSE, mode: 'rehearse' })
    ).toEqual({ problem: 'v0.1.0 is a final release: its formula is written in final mode alone' });
  });

  test.each(['v0.1.0"', 'v0.1.0#{system("x")}', 'v0.1.0\nend', 'v0.1.0 '])(
    "refuses the hostile tag %j with the tag parser's sentence",
    (tag) => {
      const result = homebrewFormula({ tag, sums: SUMS, license: LICENSE, mode: 'final' });

      expect(result).toEqual({
        problem: expect.stringContaining(`'${JSON.stringify(tag).slice(1, -1)}' is no release tag`)
      });
    }
  );

  test('refuses a sums file with a line missing', () => {
    const lines = SUMS.split('\n');
    lines.splice(2, 1);

    expect(final(lines.join('\n'))).toEqual({
      problem: 'SHA256SUMS does not name bfloo-linux-x64.tar.gz'
    });
  });

  test('refuses a sums file without install.sh', () => {
    expect(final(SUMS.split('\n').slice(0, 4).join('\n') + '\n')).toEqual({
      problem: 'SHA256SUMS does not name install.sh'
    });
  });

  test('refuses a sums file with a file the release does not make', () => {
    expect(final(`${SUMS}${HASH}  extra.txt\n`)).toEqual({
      problem: 'SHA256SUMS names a file the release does not make: extra.txt'
    });
  });

  test('refuses a name that appears twice', () => {
    expect(final(`${SUMS}${HASH}  install.sh\n`)).toEqual({
      problem: 'SHA256SUMS names install.sh twice'
    });
  });

  test.each([
    { what: 'uppercase hexadecimal', hash: 'A'.repeat(64) },
    { what: '63 characters', hash: 'a'.repeat(63) },
    { what: '65 characters', hash: 'a'.repeat(65) }
  ])('refuses a checksum of $what', ({ hash }) => {
    expect(final(withFirstLine(`${hash}  bfloo-darwin-arm64.tar.gz`))).toEqual({
      problem:
        'the checksum of bfloo-darwin-arm64.tar.gz in SHA256SUMS is not 64 lowercase hexadecimal characters'
    });
  });

  test('refuses a line with one space between the checksum and the name', () => {
    expect(final(withFirstLine(`${HASH} bfloo-darwin-arm64.tar.gz`))).toEqual({
      problem: `SHA256SUMS has a line that is no checksum line: '${HASH} bfloo-darwin-arm64.tar.gz'`
    });
  });

  test('refuses a line with the binary marker before the name', () => {
    expect(final(withFirstLine(`${HASH} *bfloo-darwin-arm64.tar.gz`))).toEqual({
      problem: `SHA256SUMS has a line that is no checksum line: '${HASH} *bfloo-darwin-arm64.tar.gz'`
    });
  });

  test('refuses an empty sums file', () => {
    expect(final('')).toEqual({
      problem: "SHA256SUMS has a line that is no checksum line: ''"
    });
  });

  test('refuses a licence that is MIT', () => {
    expect(final(SUMS, 'MIT License\n\nCopyright (c) 2026\n')).toEqual({
      problem: 'the licence file is no licence the formula knows (Apache-2.0)'
    });
  });

  test.each(RELEASE_TARGETS.map((target) => ({ platform: target.platform, asset: target.asset })))(
    'holds a block for $platform, its archive once in a url line',
    ({ asset }) => {
      const urls = urlLines(formulaOf(SUMS));

      expect(urls.filter((line) => line.endsWith(`/${asset}"`))).toHaveLength(1);
    }
  );

  test('holds no url line besides those of the release table', () => {
    expect(urlLines(formulaOf(SUMS))).toHaveLength(RELEASE_TARGETS.length);
  });
});

describe('licenseId', () => {
  test("reads the repository's own LICENSE as Apache-2.0", () => {
    expect(licenseId(LICENSE)).toEqual({ license: 'Apache-2.0' });
  });
});

describe('TAP_NAME', () => {
  test('is the name a user types for the tap', () => {
    expect(TAP_NAME).toBe('bfloo-crew/tap');
  });
});
