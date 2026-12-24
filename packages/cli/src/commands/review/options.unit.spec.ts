// `optionsOf`, read whole: the options a run needs, the time limit's every boundary and the text
// that is refused, the empty text read as left out, the milliseconds a limit comes to, the
// PostgreSQL major of `--engine-version` (15 to 18 taken, anything else refused and echoed as
// typed) and the two files that may not be one

import { describe, expect, test } from 'bun:test';

import { plain } from '@bfloo/words';

import { render } from '../../output/terminal.ts';
import { optionsOf, type ReviewOptions } from './options.ts';

// The folder the options are checked in
const CWD = '/work/repo';

// The least a call needs
const NEEDED = { base: 'main', migrate: 'bun run migrate' };

// What `--json` says of every problem of a call, or the options when it has none
function checked(values: Record<string, string | boolean>): ReviewOptions | string[] {
  const options = optionsOf(values, CWD);
  return 'problems' in options
    ? options.problems.flatMap(({ summary, messages }) => messages ?? [plain(summary)])
    : options;
}

// A problem as a person reads it: its summary, and its fields' labels and values as text
function shown(
  values: Record<string, string | boolean>
): { summary: string; fields: string[][] }[] {
  const options = optionsOf(values, CWD);
  if (!('problems' in options)) {
    throw new Error('Expected the call to have problems.');
  }
  return options.problems.map(({ summary, fields = [] }) => ({
    summary: plain(summary),
    fields: fields.map(({ label, value }) => [label, render([value], 0).trimEnd()])
  }));
}

// What `--json` says when `--base` is left out, as the help words it
const BASE_NEEDED = "--base is needed: the pull request's base, a branch or a commit.";
// What `--json` says when `--migrate` is left out, as the help words it
const MIGRATE_NEEDED = '--migrate is needed: the command that runs your migrations.';
// What `--json` says first of the options left out: how many, with a full stop
const TWO_NEEDED = 'bfloo review needs 2 more options.';
// The same, when only `--base` is left out
const ONE_NEEDED = 'bfloo review needs 1 more option.';

// The problem a time limit of this text is refused with, the text echoed as it was typed
function limitProblem(typed: string): string[] {
  return [`--time-limit must be a whole number of minutes from 1 to 35791, not '${typed}'`];
}

describe('optionsOf', () => {
  test('takes the least a call needs, with the head and the time limit at their defaults', () => {
    expect(checked(NEEDED)).toEqual({
      start: 'main',
      startOption: 'base',
      head: 'HEAD',
      migrate: 'bun run migrate',
      timeLimit: 600_000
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
        'engine-image': 'postgis/postgis:16-3.4',
        comment: 'out/comment.md',
        record: 'out/record.json'
      })
    ).toEqual({
      start: 'main',
      startOption: 'base',
      head: 'topic',
      migrate: 'bun run migrate',
      install: 'npm ci',
      urlVariable: 'APP_DB',
      timeLimit: 180_000,
      engineImage: 'postgis/postgis:16-3.4',
      comment: 'out/comment.md',
      record: 'out/record.json'
    });
  });

  test('says every option left out or bad at once, in the order of the call, for a script', () => {
    expect(checked({ 'time-limit': 'x' })).toEqual([
      TWO_NEEDED,
      BASE_NEEDED,
      MIGRATE_NEEDED,
      ...limitProblem('x')
    ]);
  });

  test("says the options left out as one problem: their count, each with its help's value and words", () => {
    expect(shown({ 'time-limit': 'x' })[0]).toEqual({
      summary: 'bfloo review needs 2 more options',
      fields: [
        ['--base <ref>', "the pull request's base, a branch or a commit"],
        ['--migrate <command>', 'the command that runs your migrations']
      ]
    });
  });

  test('reads an empty text option as left out', () => {
    expect(checked({ base: '', migrate: '' })).toEqual([TWO_NEEDED, BASE_NEEDED, MIGRATE_NEEDED]);
    expect(checked({ ...NEEDED, head: '', install: '', 'engine-image': '' })).toEqual({
      start: 'main',
      startOption: 'base',
      head: 'HEAD',
      migrate: 'bun run migrate',
      timeLimit: 600_000
    });
  });

  test('reads --engine-image given as a switch with no text as left out', () => {
    expect(checked({ ...NEEDED, 'engine-image': true })).not.toHaveProperty('engineImage');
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
    expect(checked({ ...NEEDED, 'time-limit': limit })).toEqual(limitProblem(limit));
  });

  test.each(['main', 'analytics', 'my-db_2'])('takes the database %p as the name it is', (name) => {
    expect(checked({ ...NEEDED, db: name })).toMatchObject({ database: name });
  });

  test('leaves the database out when --db is not given, and reads it so when it is a switch', () => {
    expect(checked(NEEDED)).not.toHaveProperty('database');
    expect(checked({ ...NEEDED, db: true })).not.toHaveProperty('database');
  });

  test.each(['Main', '1db', 'my db', '-x', 'a.b', 'ü'])(
    'refuses the database %p, which the config’s rule for a name refuses, with the rule',
    (name) => {
      expect(shown({ ...NEEDED, db: name })).toEqual([
        {
          summary: `--db '${name}' isn't a name bfloo takes`,
          fields: [
            ['rule', "A name is lowercase letters, digits, '-' and '_', starting with a letter."]
          ]
        }
      ]);
    }
  );

  test('refuses an empty database as an option that needs a name, never as left out', () => {
    expect(shown({ ...NEEDED, db: '' })).toEqual([
      {
        summary: '--db needs a name',
        fields: [
          ['rule', "A name is lowercase letters, digits, '-' and '_', starting with a letter."]
        ]
      }
    ]);
    expect(checked({ ...NEEDED, db: '' })).toEqual(['--db needs a name']);
  });

  test('says a bad database beside the other problems of the call, in the order of the call', () => {
    expect(checked({ 'time-limit': 'x', db: 'Main' })).toEqual([
      TWO_NEEDED,
      BASE_NEEDED,
      MIGRATE_NEEDED,
      ...limitProblem('x'),
      "--db 'Main' isn't a name bfloo takes"
    ]);
  });

  test.each(['15', '16', '17', '18'])('takes --engine-version %p as the major it is', (major) => {
    expect(checked({ ...NEEDED, 'engine-version': major })).toMatchObject({
      engineVersion: Number(major)
    });
  });

  test('leaves the major out when --engine-version is not given', () => {
    expect(checked(NEEDED)).not.toHaveProperty('engineVersion');
  });

  test.each(['14', '19', '17.4', 'x', '', '0', '016', '+17', '-17', '1e1', '17 ', 'v17'])(
    'refuses --engine-version %p as no major from 15 to 18, echoing the value as typed',
    (value) => {
      expect(checked({ ...NEEDED, 'engine-version': value })).toEqual([
        `--engine-version must be a PostgreSQL major from 15 to 18, not '${value}'`
      ]);
    }
  );

  test('refuses --engine-version given as a switch with no text, echoing what was given', () => {
    expect(checked({ ...NEEDED, 'engine-version': true })).toEqual([
      "--engine-version must be a PostgreSQL major from 15 to 18, not 'true'"
    ]);
  });

  test('says a bad major as one sentence, with no fields beside it', () => {
    expect(shown({ ...NEEDED, 'engine-version': '19' })).toEqual([
      {
        summary: "--engine-version must be a PostgreSQL major from 15 to 18, not '19'",
        fields: []
      }
    ]);
  });

  test('says a bad major beside the other problems of the call, in the order of the call', () => {
    expect(checked({ ...NEEDED, 'time-limit': '0', 'engine-version': '19', db: 'Main' })).toEqual([
      ...limitProblem('0'),
      "--engine-version must be a PostgreSQL major from 15 to 18, not '19'",
      "--db 'Main' isn't a name bfloo takes"
    ]);
  });

  test('refuses one file named for both the comment and the record, however it is written', () => {
    const problem = [
      '--comment and --record name the same file: the second would replace the first'
    ];

    expect(checked({ ...NEEDED, comment: 'out.md', record: 'out.md' })).toEqual(problem);
    expect(checked({ ...NEEDED, comment: 'out.md', record: './sub/../out.md' })).toEqual(problem);
    expect(checked({ ...NEEDED, comment: '/work/repo/out.md', record: 'out.md' })).toEqual(problem);
  });

  test('takes the two branches’ names and the repository’s address as given (as of 2026-11-30)', () => {
    expect(
      checked({
        ...NEEDED,
        'head-branch': 'feat/orders',
        'base-branch': 'main',
        'repository-url': 'https://github.com/bfloo-crew/bfloo'
      })
    ).toMatchObject({
      headBranch: 'feat/orders',
      baseBranch: 'main',
      repositoryUrl: 'https://github.com/bfloo-crew/bfloo'
    });
  });

  test('leaves the branches and the address out when they are not given, empty or a switch', () => {
    const none = checked({
      ...NEEDED,
      'head-branch': '',
      'base-branch': true,
      'repository-url': ''
    });

    expect(none).not.toHaveProperty('headBranch');
    expect(none).not.toHaveProperty('baseBranch');
    expect(none).not.toHaveProperty('repositoryUrl');
  });

  test('drops one slash at the end of the repository’s address', () => {
    expect(checked({ ...NEEDED, 'repository-url': 'https://github.com/o/r/' })).toMatchObject({
      repositoryUrl: 'https://github.com/o/r'
    });
  });

  test.each([
    'github.com/o/r',
    'ftp://github.com/o/r',
    'https://github.com/o/r?x=1',
    'https://github.com/o/r#top',
    'https://user@github.com/o/r',
    'https://github.com/o/(r)',
    'https://github.com/o/r//',
    'https://github.com/o r'
  ])('refuses the repository’s address %p, echoing it as typed', (value) => {
    expect(checked({ ...NEEDED, 'repository-url': value })).toEqual([
      `--repository-url must be the repository's web address, such as https://github.com/owner/repo, not '${value}'`
    ]);
  });

  test('takes any branch name as given, which the comment writes in a code span', () => {
    expect(checked({ ...NEEDED, 'head-branch': 'a`b</details>' })).toMatchObject({
      headBranch: 'a`b</details>'
    });
  });

  test('takes two files that differ, and says the file problem beside the others', () => {
    expect(checked({ ...NEEDED, comment: 'a.md', record: 'b.md' })).toMatchObject({
      comment: 'a.md',
      record: 'b.md'
    });
    expect(checked({ migrate: 'm', comment: 'x', record: 'x' })).toEqual([
      ONE_NEEDED,
      BASE_NEEDED,
      '--comment and --record name the same file: the second would replace the first'
    ]);
  });

  test('takes the summary file as given, and leaves it out when it is empty or a switch (as of 2026-11-30)', () => {
    expect(checked({ ...NEEDED, summary: 'out/summary.md' })).toMatchObject({
      summary: 'out/summary.md'
    });
    expect(checked({ ...NEEDED, summary: '' })).not.toHaveProperty('summary');
    expect(checked({ ...NEEDED, summary: true })).not.toHaveProperty('summary');
  });

  test('refuses one file named for the summary and the comment, or the summary and the record', () => {
    expect(checked({ ...NEEDED, comment: 'out.md', summary: './out.md' })).toEqual([
      '--comment and --summary name the same file: the second would replace the first'
    ]);
    expect(checked({ ...NEEDED, summary: 'out.md', record: 'sub/../out.md' })).toEqual([
      '--summary and --record name the same file: the second would replace the first'
    ]);
  });

  test('says every pair that is one file when the three are', () => {
    expect(checked({ ...NEEDED, comment: 'x', summary: 'x', record: 'x' })).toEqual([
      '--comment and --summary name the same file: the second would replace the first',
      '--comment and --record name the same file: the second would replace the first',
      '--summary and --record name the same file: the second would replace the first'
    ]);
  });

  test('takes three files that differ', () => {
    expect(
      checked({ ...NEEDED, comment: 'a.md', summary: 'b.md', record: 'c.json' })
    ).toMatchObject({
      comment: 'a.md',
      summary: 'b.md',
      record: 'c.json'
    });
  });

  test('takes the run’s address as given, and drops one slash at its end', () => {
    expect(
      checked({ ...NEEDED, 'run-url': 'https://github.com/o/r/actions/runs/42' })
    ).toMatchObject({ runUrl: 'https://github.com/o/r/actions/runs/42' });
    expect(
      checked({ ...NEEDED, 'run-url': 'https://github.com/o/r/actions/runs/42/' })
    ).toMatchObject({ runUrl: 'https://github.com/o/r/actions/runs/42' });
  });

  test('leaves the run’s address out when it is empty or a switch', () => {
    expect(checked({ ...NEEDED, 'run-url': '' })).not.toHaveProperty('runUrl');
    expect(checked({ ...NEEDED, 'run-url': true })).not.toHaveProperty('runUrl');
  });

  test.each([
    'github.com/o/r/actions/runs/1',
    'javascript:alert(1)',
    'https://github.com/o/r/actions/runs/1?x=1',
    'https://github.com/o/r/actions/runs/1#top',
    'https://github.com/o/(r)/actions',
    'https://github.com/o r'
  ])('refuses the run’s address %p, echoing it as typed', (value) => {
    expect(checked({ ...NEEDED, 'run-url': value })).toEqual([
      `--run-url must be the run's web address, such as https://github.com/owner/repo/actions/runs/1, not '${value}'`
    ]);
  });
});
