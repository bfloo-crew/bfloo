// `optionsOf`, read whole: the options a run needs, the time limit's every boundary and the text
// that is refused, the empty text read as left out, the milliseconds a limit comes to, and the two
// files that may not be one

import { describe, expect, test } from 'bun:test';

import { plain } from '@bfloo/words';

import { DEFAULT_POSTGRES_IMAGE } from '../../pipeline/constants.ts';
import { optionsOf, type ReviewOptions } from './options.ts';

// The folder the options are checked in
const CWD = '/work/repo';

// The least a call needs
const NEEDED = { base: 'main', migrate: 'bun run migrate' };

// The text of every problem of a call, or the options when it has none
function checked(values: Record<string, string | boolean>): ReviewOptions | string[] {
  const options = optionsOf(values, CWD);
  return 'problems' in options ? options.problems.map(plain) : options;
}

// The problem a time limit of this text is refused with
const LIMIT_PROBLEM = ['--time-limit is a whole number of minutes from 1 to 35791.'];

describe('optionsOf', () => {
  test('takes the least a call needs, with the head and the time limit at their defaults', () => {
    expect(checked(NEEDED)).toEqual({
      base: 'main',
      head: 'HEAD',
      migrate: 'bun run migrate',
      timeLimit: 600_000,
      postgresImage: DEFAULT_POSTGRES_IMAGE
    });
  });

  test('takes every option as given, the time limit in milliseconds', () => {
    expect(
      checked({
        ...NEEDED,
        head: 'topic',
        install: 'npm ci',
        'url-variable': 'APP_DB',
        'time-limit': '3',
        'postgres-image': 'postgis/postgis:16-3.4',
        comment: 'out/comment.md',
        record: 'out/record.json'
      })
    ).toEqual({
      base: 'main',
      head: 'topic',
      migrate: 'bun run migrate',
      install: 'npm ci',
      urlVariable: 'APP_DB',
      timeLimit: 180_000,
      postgresImage: 'postgis/postgis:16-3.4',
      comment: 'out/comment.md',
      record: 'out/record.json'
    });
  });

  test('says every option left out or bad at once, in the order of the call', () => {
    expect(checked({ 'time-limit': 'x' })).toEqual([
      "--base is needed: the pull request's base, a branch or a commit.",
      '--migrate is needed: the command that runs your migrations.',
      ...LIMIT_PROBLEM
    ]);
  });

  test('reads an empty text option as left out', () => {
    expect(checked({ base: '', migrate: '' })).toEqual([
      "--base is needed: the pull request's base, a branch or a commit.",
      '--migrate is needed: the command that runs your migrations.'
    ]);
    expect(checked({ ...NEEDED, head: '', install: '', 'postgres-image': '' })).toEqual({
      base: 'main',
      head: 'HEAD',
      migrate: 'bun run migrate',
      timeLimit: 600_000,
      postgresImage: DEFAULT_POSTGRES_IMAGE
    });
  });

  test('reads --postgres-image given as a switch with no text as left out', () => {
    expect(checked({ ...NEEDED, 'postgres-image': true })).toMatchObject({
      postgresImage: DEFAULT_POSTGRES_IMAGE
    });
  });

  test.each([
    ['1', 60_000],
    ['10', 600_000],
    ['35791', 2_147_460_000]
  ])('takes the time limit %p as %p milliseconds', (limit, milliseconds) => {
    expect(checked({ ...NEEDED, 'time-limit': limit })).toMatchObject({ timeLimit: milliseconds });
  });

  test.each([
    '35792',
    '1000000000',
    '99999999999999999999',
    '',
    '0',
    '-3',
    '01',
    '+5',
    ' 5',
    '5 ',
    '1.5',
    '1e3',
    'ten'
  ])('refuses the time limit %p', (limit) => {
    expect(checked({ ...NEEDED, 'time-limit': limit })).toEqual(LIMIT_PROBLEM);
  });

  test('refuses one file named for both the comment and the record, however it is written', () => {
    const problem = [
      '--comment and --record name the same file: the second would replace the first.'
    ];

    expect(checked({ ...NEEDED, comment: 'out.md', record: 'out.md' })).toEqual(problem);
    expect(checked({ ...NEEDED, comment: 'out.md', record: './sub/../out.md' })).toEqual(problem);
    expect(checked({ ...NEEDED, comment: '/work/repo/out.md', record: 'out.md' })).toEqual(problem);
  });

  test('takes two files that differ, and says the file problem beside the others', () => {
    expect(checked({ ...NEEDED, comment: 'a.md', record: 'b.md' })).toMatchObject({
      comment: 'a.md',
      record: 'b.md'
    });
    expect(checked({ migrate: 'm', comment: 'x', record: 'x' })).toEqual([
      "--base is needed: the pull request's base, a branch or a commit.",
      '--comment and --record name the same file: the second would replace the first.'
    ]);
  });
});
