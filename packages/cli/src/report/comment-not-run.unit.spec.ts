// `notRunComment`: the pull request comment of a review that could not run, written exactly: the
// marker, the grey banner, the sentence naming what failed and the commit, the compared line, the
// fields as a list, the next step and the end of the output in a dropdown; what it makes safe, what
// it cuts, and what it leaves out when there is none (as of 2026-11-30)

import { describe, expect, test } from 'bun:test';

import { asCommand, asName, asPath, asVariable, say } from '@bfloo/words';

import { notRunComment, type NotRunProblem } from './comment-not-run.ts';
import { COMMENT_MARKER, COMMENT_MAX_CHARS } from './constants.ts';

// Where a development build's images are read from
const IMAGES = 'https://raw.githubusercontent.com/bfloo-crew/bfloo/main/assets/comment';

// The banner of a review that could not run, as the comment writes it
const BANNER = `<picture><source media="(max-width: 1219px)" srcset="${IMAGES}/banner-not-run-narrow.svg" width="280" height="48"><img src="${IMAGES}/banner-not-run.svg" width="720" height="48" alt="bfloo review could not run"></picture>`;

// The icon that starts the compared line
const COMPARED = `<picture><img src="${IMAGES}/compared.svg" width="14" height="16" align="absmiddle" alt=""></picture>`;

// The merge base the replay starts from, as a full hash
const BASE = 'a'.repeat(40);

// The head commit, as a full hash
const HEAD = 'f1e6839'.padEnd(40, '0');

// A migrate command that failed at the head, as the replay says it
const FAILED: NotRunProblem = {
  what: say`the migrate command failed at the head commit`,
  commit: HEAD,
  fields: [
    { label: 'command', value: [asCommand('make migrate')] },
    { label: 'commit', value: ['f1e6839 (step-2-foundation)'] },
    { label: 'ended', value: say`exit code ${'1'}` }
  ],
  output: {
    heading: 'The end of its output',
    lines: ['one', 'two', 'psql: ERROR: type "ref.side" does not exist'],
    keep: 2
  },
  next: say`run the command in a clean checkout of ${asName('step-2-foundation')} to see why.`
};

// The branches and the repository's address a run in the Action is given
const NAMES = {
  headBranch: 'step-2-foundation',
  baseBranch: 'main',
  repositoryUrl: 'https://github.com/acme/shop'
};

// The comment of a problem with the commits above, a development build and these names
function commentFor(problem: NotRunProblem, names: typeof NAMES | object = NAMES): string {
  return notRunComment(problem, { base: BASE, head: HEAD }, names, '0.0.0-dev');
}

describe('notRunComment, a migrate command that failed', () => {
  test('writes the marker, the grey banner, the sentence with the commit linked, the compared line, the fields, the next step and the end of the output', () => {
    expect(commentFor(FAILED)).toBe(
      [
        COMMENT_MARKER,
        BANNER,
        '',
        `**Could not review:** the migrate command failed at the head commit, [\`f1e6839\`](https://github.com/acme/shop/commit/${HEAD}).`,
        '',
        `${COMPARED} Compared [\`step-2-foundation\`](https://github.com/acme/shop/tree/step-2-foundation) with [\`main\`](https://github.com/acme/shop/tree/main)`,
        '',
        '- Command: `make migrate`',
        '- Ended: exit code 1',
        '',
        '**Next:** run the command in a clean checkout of `step-2-foundation` to see why.',
        '',
        '<details>',
        '<summary>The last 2 lines it printed</summary>',
        '',
        '```text',
        'two',
        'psql: ERROR: type "ref.side" does not exist',
        '```',
        '',
        '</details>',
        ''
      ].join('\n')
    );
  });

  test('names the commit without a link, and the compared line with the two commits, when the repository’s address is not given', () => {
    const comment = commentFor(FAILED, {});

    expect(comment).toContain(
      '**Could not review:** the migrate command failed at the head commit, `f1e6839`.\n'
    );
    expect(comment).toContain(` Compared \`f1e6839\` with \`aaaaaaa\`\n`);
    expect(comment).not.toContain('](');
  });

  test('leaves the field of the commit out, as the sentence says it', () => {
    expect(commentFor(FAILED)).not.toContain('- Commit:');
  });

  test('says one line as "The last line it printed"', () => {
    const comment = commentFor({ ...FAILED, output: { heading: 'x', lines: ['only'], keep: 20 } });

    expect(comment).toContain('<summary>The last line it printed</summary>');
  });

  test('keeps the fence whole when the output holds backticks', () => {
    const comment = commentFor({
      ...FAILED,
      output: { heading: 'x', lines: ['run `a` and ```b```'], keep: 20 }
    });

    expect(comment).toContain('````text\nrun `a` and ```b```\n````\n');
  });

  test('cuts each line to 500 characters', () => {
    const comment = commentFor({
      ...FAILED,
      output: { heading: 'x', lines: ['x'.repeat(600)], keep: 20 }
    });

    expect(comment).toContain(`\n${'x'.repeat(500)}\n`);
    expect(comment).not.toContain('x'.repeat(501));
  });

  test('takes the colours and the carriage returns out of the lines', () => {
    const comment = commentFor({
      ...FAILED,
      output: { heading: 'x', lines: ['\u001b[31mred\u001b[0m\r'], keep: 20 }
    });

    expect(comment).toContain('```text\nred\n```');
  });

  test('leaves the dropdown out when the command printed nothing', () => {
    const comment = commentFor({ ...FAILED, output: { heading: 'x', lines: [], keep: 20 } });

    expect(comment).not.toContain('<details>');
    expect(comment).toEndWith('to see why.\n');
  });
});

describe('notRunComment, a problem of no commit', () => {
  // A throwaway database that is not empty, its address as the error says it: the password blanked
  const NOT_EMPTY: NotRunProblem = {
    what: say`the throwaway database is not empty`,
    fields: [
      { label: 'database', value: [asName('postgres')] },
      { label: 'address', value: ['postgresql://postgres:***@127.0.0.1:5432/postgres'] },
      {
        label: 'holds',
        value: say`a table in the schemas compared: ${asName('public.someone_elses')}`
      }
    ],
    next: say`set ${asVariable('BFLOO_REPLAY_DATABASE_URL')} to an empty PostgreSQL database: the replay runs your migrations on it.`
  };

  test('ends the sentence without a commit, and keeps the address it is given, its password already blanked, in a code span (the blanking is the error’s, held by the command’s specs)', () => {
    const comment = commentFor(NOT_EMPTY);

    expect(comment).toContain('**Could not review:** the throwaway database is not empty.\n');
    expect(comment).toContain('- Address: `postgresql://postgres:***@127.0.0.1:5432/postgres`\n');
    expect(comment).toContain('- Holds: a table in the schemas compared: `public.someone_elses`\n');
    expect(comment).toContain(
      '**Next:** set `BFLOO_REPLAY_DATABASE_URL` to an empty PostgreSQL database: the replay runs your migrations on it.\n'
    );
  });

  test('has no dropdown, and ends with the next step', () => {
    expect(commentFor(NOT_EMPTY)).toEndWith('runs your migrations on it.\n');
  });

  test('says a migrate command that made no tables with both commits in its list', () => {
    const comment = commentFor({
      what: say`the migrate command made no tables`,
      fields: [
        { label: 'command', value: [asCommand('true')] },
        { label: 'commits', value: ['main (aaaaaaa) and feat/x (f1e6839)'] },
        { label: 'ended', value: say`exit code 0 at both` }
      ],
      next: say`check that the command runs your migrations on the database in ${asVariable('DATABASE_URL')}.`,
      see: { see: 'See what a migrate command must do:', url: 'https://example.test/migrate.md' }
    });

    expect(comment).toContain('**Could not review:** the migrate command made no tables.\n');
    expect(comment).toContain('- Commits: main (aaaaaaa) and feat/x (f1e6839)\n');
    expect(comment).toContain('- Ended: exit code 0 at both\n');
    expect(comment).toContain(
      'in `DATABASE_URL`.\nSee what a migrate command must do: https://example.test/migrate.md\n'
    );
  });

  test('says a command that ran past its time limit', () => {
    const comment = commentFor({
      what: say`the migrate command failed at the base commit`,
      commit: BASE,
      fields: [
        { label: 'command', value: [asCommand('sleep 999')] },
        { label: 'ended', value: say`past its time limit of ${'10 minutes'}` }
      ],
      next: say`make it finish sooner, or raise ${asCommand('--time-limit')}.`
    });

    expect(comment).toContain(
      `failed at the base commit, [\`aaaaaaa\`](https://github.com/acme/shop/commit/${BASE}).\n`
    );
    expect(comment).toContain('- Ended: past its time limit of 10 minutes\n');
    expect(comment).toContain('**Next:** make it finish sooner, or raise `--time-limit`.\n');
  });

  test('says the accepted dangers’ file with a line for each of its problems', () => {
    const comment = commentFor({
      what: say`${asPath('bfloo/accepted-dangers.yaml')} has ${'2'} problems at the head commit`,
      commit: HEAD,
      fields: [
        { label: 'line 5', value: say`${asName('nikname')} names no column` },
        { label: 'line 9', value: ['the reason is empty'] }
      ],
      next: say`put them right in ${asPath('bfloo/accepted-dangers.yaml')}, then push again.`
    });

    expect(comment).toContain(
      `**Could not review:** \`bfloo/accepted-dangers.yaml\` has 2 problems at the head commit, [\`f1e6839\`](https://github.com/acme/shop/commit/${HEAD}).\n`
    );
    expect(comment).toContain(
      '- Line 5: `nikname` names no column\n- Line 9: the reason is empty\n'
    );
  });
});

describe('notRunComment, what a person’s or a tool’s words can do', () => {
  test('makes plain words safe: nothing in them opens a tag, a link or a mention', () => {
    const comment = commentFor({
      what: say`it failed`,
      fields: [{ label: 'why', value: ['<img src=x> [a](b) @someone #12 *bold*'] }],
      next: say`retry.`
    });

    expect(comment).toContain('- Why: \\<img src=x\\> \\[a\\](b) `@someone` `#12` \\*bold\\*\n');
  });

  test('keeps the space between a plain piece and a marked one', () => {
    const comment = commentFor({
      what: say`it failed`,
      fields: [{ label: 'why', value: ['first ', asName('a'), ' then ', asName('b'), ' last'] }],
      next: say`retry.`
    });

    expect(comment).toContain('- Why: first `a` then `b` last\n');
  });

  test('cuts every field’s value to 500 characters when the whole would pass GitHub’s limit', () => {
    const tables = Array.from(
      { length: 3 },
      (_, index) => `public.${String(index)}${'t'.repeat(30000)}`
    );
    const comment = commentFor({
      what: say`the throwaway database is not empty`,
      fields: [{ label: 'holds', value: [tables.join(', ')] }],
      next: say`empty it.`
    });

    expect(comment.length).toBeLessThanOrEqual(COMMENT_MAX_CHARS);
    expect(comment).toContain('…\n');
    expect(comment).toContain('**Next:** empty it.\n');
  });

  test('keeps a value whole when the comment fits', () => {
    const value = 'v'.repeat(800);
    const comment = commentFor({
      what: say`it failed`,
      fields: [{ label: 'why', value: [value] }],
      next: say`retry.`
    });

    expect(comment).toContain(`- Why: ${value}\n`);
  });

  test('reads the images at the release’s tag for a released CLI', () => {
    const comment = notRunComment(FAILED, { base: BASE, head: HEAD }, NAMES, '0.1.0');

    expect(comment).toContain(
      'https://raw.githubusercontent.com/bfloo-crew/bfloo/v0.1.0/assets/comment/banner-not-run.svg'
    );
  });

  test('says the database and the folder the review was for, after what was compared', () => {
    const comment = notRunComment(
      FAILED,
      { base: BASE, head: HEAD },
      { headBranch: 'step-2', baseBranch: 'main' },
      '0.0.0-dev',
      { database: 'billing', folder: 'apps/api' }
    );

    expect(comment).toContain(
      `\n${COMPARED} Compared \`step-2\` with \`main\` for the database \`billing\` in \`apps/api\`\n`
    );
  });

  test('starts with the marker, so a later run edits it as it does any other comment', () => {
    expect(commentFor(FAILED)).toStartWith(`${COMMENT_MARKER}\n<picture>`);
  });
});
