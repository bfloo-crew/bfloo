// What a Linux binary needs of glibc, read from `objdump -T`: the versions compared as numbers, the
// highest one and a libstdc++ name found in real outputs of both release Linux builds and in
// made-up ones, and the problems against a floor

import { describe, expect, test } from 'bun:test';

import { compareVersions, glibcNeeds, glibcProblems } from './glibc.ts';
import { OBJDUMP_LINUX_ARM64, OBJDUMP_LINUX_X64 } from './test/objdump.fixtures.ts';

// A made-up `objdump -T` output with one line for each version given, in objdump's own form
function outputOf(...tags: string[]): string {
  const lines = tags.map(
    (tag, index) => `0000000000000000      DF *UND*\t0000000000000000 (${tag}) symbol_${index}`
  );
  return ['', '/w/bfloo:     file format elf64-little', '', 'DYNAMIC SYMBOL TABLE:', ...lines].join(
    '\n'
  );
}

describe('compareVersions', () => {
  test.each([
    { a: '2.9', b: '2.17', sign: -1 },
    { a: '2.17', b: '2.9', sign: 1 },
    { a: '2.17', b: '2.17', sign: 0 },
    { a: '2.17', b: '2.17.0', sign: 0 },
    { a: '2.17.1', b: '2.17', sign: 1 },
    { a: '2.2.5', b: '2.3', sign: -1 },
    { a: '3.0', b: '2.99', sign: 1 },
    { a: '2.10', b: '2.9', sign: 1 }
  ])('puts $a against $b with sign $sign', ({ a, b, sign }) => {
    expect(Math.sign(compareVersions(a, b))).toBe(sign);
  });
});

describe('glibcNeeds', () => {
  test('reads the highest version of the real x64 build, with no libstdc++ name', () => {
    expect(glibcNeeds(OBJDUMP_LINUX_X64)).toEqual({ highest: '2.17', libstdcxx: false });
  });

  test('reads the highest version of the real arm64 build, with no libstdc++ name', () => {
    expect(glibcNeeds(OBJDUMP_LINUX_ARM64)).toEqual({ highest: '2.17', libstdcxx: false });
  });

  test('takes the highest by number, not by text: 2.17 over 2.9, wherever it stands', () => {
    expect(glibcNeeds(outputOf('GLIBC_2.9', 'GLIBC_2.17', 'GLIBC_2.2.5'))).toEqual({
      highest: '2.17',
      libstdcxx: false
    });
    expect(glibcNeeds(outputOf('GLIBC_2.17', 'GLIBC_2.9'))).toMatchObject({ highest: '2.17' });
  });

  test('finds a GLIBCXX_ name', () => {
    expect(glibcNeeds(outputOf('GLIBC_2.17', 'GLIBCXX_3.4.30'))).toEqual({
      highest: '2.17',
      libstdcxx: true
    });
  });

  test('finds a CXXABI_ name that has no digit after the underscore', () => {
    expect(glibcNeeds(outputOf('GLIBC_2.17', 'CXXABI_TM_1'))).toMatchObject({ libstdcxx: true });
  });

  test('finds a CXXABI_ name', () => {
    expect(glibcNeeds(outputOf('GLIBC_2.17', 'CXXABI_1.3.9'))).toMatchObject({ libstdcxx: true });
  });

  test("doesn't take a GLIBCXX_ version for a glibc one", () => {
    expect(glibcNeeds(outputOf('GLIBCXX_3.4.30'))).toEqual({ highest: undefined, libstdcxx: true });
  });

  test('gives no version to an output with no GLIBC_ line', () => {
    expect(glibcNeeds(outputOf())).toEqual({ highest: undefined, libstdcxx: false });
    expect(glibcNeeds('')).toEqual({ highest: undefined, libstdcxx: false });
  });
});

describe('glibcProblems', () => {
  test.each([
    { name: 'x64', output: OBJDUMP_LINUX_X64 },
    { name: 'arm64', output: OBJDUMP_LINUX_ARM64 }
  ])('finds none in the real $name build, at the floor 2.17', ({ output }) => {
    expect(glibcProblems(output, '2.17')).toEqual([]);
  });

  test('finds a version above the floor', () => {
    expect(glibcProblems(outputOf('GLIBC_2.2.5', 'GLIBC_2.28'), '2.17')).toEqual([
      'the binary needs GLIBC_2.28, above the floor GLIBC_2.17'
    ]);
  });

  test('compares by number: 2.9 is within the floor 2.17, 2.18 is not', () => {
    expect(glibcProblems(outputOf('GLIBC_2.9'), '2.17')).toEqual([]);
    expect(glibcProblems(outputOf('GLIBC_2.18'), '2.17')).toEqual([
      'the binary needs GLIBC_2.18, above the floor GLIBC_2.17'
    ]);
  });

  test('finds the real x64 build above a lower floor', () => {
    expect(glibcProblems(OBJDUMP_LINUX_X64, '2.14')).toEqual([
      'the binary needs GLIBC_2.17, above the floor GLIBC_2.14'
    ]);
  });

  test('finds a GLIBCXX_ line', () => {
    expect(glibcProblems(outputOf('GLIBC_2.17', 'GLIBCXX_3.4.30'), '2.17')).toEqual([
      'a GLIBCXX_ or CXXABI_ name appears: the binary needs the system libstdc++'
    ]);
  });

  test('finds an output with no GLIBC_ line, as no glibc binary', () => {
    expect(glibcProblems(outputOf(), '2.17')).toEqual([
      'no GLIBC_ version appears in the output: this is not a glibc binary'
    ]);
  });

  test('says each problem, the version first', () => {
    expect(glibcProblems(outputOf('GLIBC_2.30', 'CXXABI_1.3'), '2.17')).toEqual([
      'the binary needs GLIBC_2.30, above the floor GLIBC_2.17',
      'a GLIBCXX_ or CXXABI_ name appears: the binary needs the system libstdc++'
    ]);
  });
});
