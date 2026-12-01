// What counts as a release tag: the accepted shapes and what they are read as, and the texts
// refused (a second line, a leading `-`, a command after the tag, leading zeros, other
// pre-release words, build metadata), each with the one sentence that echoes it

import { describe, expect, test } from 'bun:test';

import { parseReleaseTag } from './release-tag.ts';

describe('parseReleaseTag', () => {
  test.each([
    { text: 'v0.2.0', version: '0.2.0', base: '0.2.0', candidate: null },
    { text: 'v0.0.0', version: '0.0.0', base: '0.0.0', candidate: null },
    { text: 'v10.20.30', version: '10.20.30', base: '10.20.30', candidate: null },
    { text: 'v0.2.0-rc.1', version: '0.2.0-rc.1', base: '0.2.0', candidate: 1 },
    { text: 'v1.0.0-rc.12', version: '1.0.0-rc.12', base: '1.0.0', candidate: 12 }
  ])('reads $text', ({ text, version, base, candidate }) => {
    expect(parseReleaseTag(text)).toEqual({ tag: { tag: text, version, base, candidate } });
  });

  test.each([
    '',
    'v1.2.3\n',
    'v1.2.3\nv1.2.4',
    '\nv1.2.3',
    ' v1.2.3',
    'v1.2.3 ',
    '-v1.2.3',
    '--version',
    'v1.2.3; rm -rf x',
    'v1.2.3 && echo hi',
    '$(v1.2.3)',
    '1.2.3',
    'V1.2.3',
    'v1.2',
    'v1.2.3.4',
    'v01.2.3',
    'v1.02.3',
    'v1.2.03',
    'v1.2.3-rc.0',
    'v1.2.3-rc.01',
    'v1.2.3-rc.',
    'v1.2.3-rc',
    'v1.2.3-rc.1.2',
    'v1.2.3-beta.1',
    'v1.2.3-RC.1',
    'v1.2.3-',
    'v1.2.3+build',
    'v1.2.3-rc.1+build',
    'v1.0.0-rc.99999999999999999999',
    'v١.٢.٣',
    'refs/tags/v1.2.3'
  ])('refuses %j with one sentence that echoes it', (text) => {
    const result = parseReleaseTag(text);

    expect(result).toEqual({
      problem: expect.stringContaining(`'${JSON.stringify(text).slice(1, -1)}' is no release tag`)
    });
  });

  test('says in one sentence what was given and what a tag looks like', () => {
    expect(parseReleaseTag('v1.2.3-beta.1')).toEqual({
      problem:
        "'v1.2.3-beta.1' is no release tag: a tag is v<MAJOR>.<MINOR>.<PATCH>, " +
        'or v<MAJOR>.<MINOR>.<PATCH>-rc.<N> for a release candidate, as in v0.2.0 or v0.2.0-rc.1'
    });
  });

  test('keeps the problem on one line for a text of two', () => {
    const result = parseReleaseTag('v1.2.3\nv1.2.4');

    expect(result).toHaveProperty('problem');
    expect(JSON.stringify(result)).toContain("'v1.2.3\\\\nv1.2.4' is no release tag");
    expect('problem' in result && result.problem.includes('\n')).toBe(false);
  });
});
