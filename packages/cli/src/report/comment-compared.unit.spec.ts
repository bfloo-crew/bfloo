// `comparedMarkdown` and `REPOSITORY_URL`: the compared line names each side as the pull request
// does, as a link when the repository's address is known and a code span when it is not, and falls
// back to the commits as seven characters

import { describe, expect, test } from 'bun:test';

import { recordOf, revision } from '../review/review.fixtures.ts';
import { comparedMarkdown } from './comment-compared.ts';
import { REPOSITORY_URL } from './constants.ts';

// The two sides of a pull request: the head's commit and the merge base's
const RECORD = recordOf({
  base: revision('main', '3fddeb138b6f1ffa4714bd3f1cdcf6549d6f4719'),
  head: revision('step-2', 'f1e68391e4e1faeadc5401d6904163e463d49256')
});

// The compared icon a development build writes
const ICON =
  '<picture><img src="https://raw.githubusercontent.com/bfloo-crew/bfloo/main/assets/comment/compared.svg" width="14" height="16" align="absmiddle" alt=""></picture>';

// The repository the links are to
const REPOSITORY = 'https://github.com/bfloo-crew/bfloo';

describe('comparedMarkdown', () => {
  test('names the two branches as links to them on GitHub', () => {
    expect(
      comparedMarkdown(
        RECORD,
        { headBranch: 'step-2', baseBranch: 'main', repositoryUrl: REPOSITORY },
        '0.0.0-dev'
      )
    ).toBe(
      `${ICON} Compared [\`step-2\`](${REPOSITORY}/tree/step-2) with [\`main\`](${REPOSITORY}/tree/main)`
    );
  });

  test('encodes each part of a branch’s name and keeps its slashes', () => {
    const line = comparedMarkdown(
      RECORD,
      { headBranch: 'feat/a b#c', baseBranch: 'main', repositoryUrl: REPOSITORY },
      '0.0.0-dev'
    );

    expect(line).toContain(`[\`feat/a b#c\`](${REPOSITORY}/tree/feat/a%20b%23c)`);
  });

  test('writes the characters that can end a Markdown link as codes, so a branch can’t end it early', () => {
    const line = comparedMarkdown(
      RECORD,
      {
        headBranch: 'x)[evil](http://bad.com',
        baseBranch: "fix/a'(b)!*",
        repositoryUrl: REPOSITORY
      },
      '0.0.0-dev'
    );

    expect(line).toContain(
      `[\`x)[evil](http://bad.com\`](${REPOSITORY}/tree/x%29%5Bevil%5D%28http%3A//bad.com)`
    );
    expect(line).toContain(`](${REPOSITORY}/tree/fix/a%27%28b%29%21%2A)`);
  });

  test('names the two commits as seven characters, linked to the whole commit, when no branch is given', () => {
    expect(comparedMarkdown(RECORD, { repositoryUrl: REPOSITORY }, '0.0.0-dev')).toBe(
      `${ICON} Compared [\`f1e6839\`](${REPOSITORY}/commit/f1e68391e4e1faeadc5401d6904163e463d49256) with [\`3fddeb1\`](${REPOSITORY}/commit/3fddeb138b6f1ffa4714bd3f1cdcf6549d6f4719)`
    );
  });

  test('names a side by its branch and the other by its commit when only one is given', () => {
    const line = comparedMarkdown(
      RECORD,
      { headBranch: 'step-2', repositoryUrl: REPOSITORY },
      '0.0.0-dev'
    );

    expect(line).toContain(`[\`step-2\`](${REPOSITORY}/tree/step-2) with [\`3fddeb1\`]`);
  });

  test('names the sides in code spans with no link when the repository’s address is not given', () => {
    expect(
      comparedMarkdown(RECORD, { headBranch: 'step-2', baseBranch: 'main' }, '0.0.0-dev')
    ).toBe(`${ICON} Compared \`step-2\` with \`main\``);
    expect(comparedMarkdown(RECORD, {}, '0.0.0-dev')).toBe(
      `${ICON} Compared \`f1e6839\` with \`3fddeb1\``
    );
  });

  test('writes no link to an address that has the shape of none', () => {
    const line = comparedMarkdown(
      RECORD,
      { headBranch: 'step-2', baseBranch: 'main', repositoryUrl: 'https://x.test/a)b' },
      '0.0.0-dev'
    );

    expect(line).toBe(`${ICON} Compared \`step-2\` with \`main\``);
  });

  test('keeps a hostile branch name in one code span', () => {
    const line = comparedMarkdown(
      RECORD,
      { headBranch: 'a`b</details>\n# x', baseBranch: 'main' },
      '0.0.0-dev'
    );

    expect(line.split('\n')).toHaveLength(1);
    expect(line).toContain('``a`b</details>\\n# x``');
  });

  test('keeps a commit that is not a hash, from a record from elsewhere, in a code span', () => {
    const odd = recordOf({
      base: revision('main', 'not<a>hash'),
      head: revision('x', 'b'.repeat(40))
    });

    expect(comparedMarkdown(odd, {}, '0.0.0-dev')).toContain('with `not<a>hash`');
  });

  test('ends with the database and the folder the comment is about', () => {
    const line = comparedMarkdown(
      RECORD,
      { headBranch: 'step-2', baseBranch: 'main' },
      '0.0.0-dev',
      { database: 'billing', folder: 'apps/api' }
    );

    expect(line).toBe(
      `${ICON} Compared \`step-2\` with \`main\` for the database \`billing\` in \`apps/api\``
    );
  });

  test('reads the icon at the tag of a release', () => {
    expect(comparedMarkdown(RECORD, {}, '0.1.0')).toContain(
      'https://raw.githubusercontent.com/bfloo-crew/bfloo/v0.1.0/assets/comment/compared.svg'
    );
  });
});

describe('REPOSITORY_URL', () => {
  test.each([
    'https://github.com/bfloo-crew/bfloo',
    'http://localhost:3000/owner/repo',
    'https://ghe.example.com/git/owner/repo.name_2'
  ])('takes %p', (url) => {
    expect(REPOSITORY_URL.test(url)).toBe(true);
  });

  test.each([
    'github.com/owner/repo',
    'ftp://github.com/owner/repo',
    'https://github.com/owner/repo/',
    'https://github.com/owner/repo?x=1',
    'https://github.com/owner/repo#a',
    'https://user@github.com/owner/repo',
    'https://github.com/owner/(repo)',
    'https://github.com/owner/re po',
    'https://github.com/owner/repo>'
  ])('refuses %p', (url) => {
    expect(REPOSITORY_URL.test(url)).toBe(false);
  });
});
