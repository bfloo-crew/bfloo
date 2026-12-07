// The manual's checks on pages that are right and pages that are wrong, so each rule is seen
// failing: a link to a missing file, a missing or wrong anchor, a second H1, a dated note

import { describe, expect, test } from 'bun:test';

import { anchorsOf, manualProblems } from './manual.ts';

// Checks a set of pages, all of them the manual's own, with no file outside them
function problemsOf(pages: Record<string, string>, outside: Record<string, string> = {}) {
  return manualProblems(
    new Map(Object.entries(pages)),
    new Set(Object.keys(pages)),
    (path) => outside[path]
  );
}

describe('anchorsOf', () => {
  test('lowercases, drops code-span backticks and punctuation, and makes hyphens of spaces', () => {
    expect(
      anchorsOf('# `bfloo review`\n\n## Exit codes\n\n## What it reads (and writes)?\n')
    ).toEqual(['bfloo-review', 'exit-codes', 'what-it-reads-and-writes']);
  });

  test('keeps hyphens and underscores, and numbers a repeated heading', () => {
    expect(anchorsOf('# A\n\n## snake_case-x\n\n## Same\n\n## Same\n\n## Same\n')).toEqual([
      'a',
      'snake_case-x',
      'same',
      'same-1',
      'same-2'
    ]);
  });

  test('reads a link in a heading as its text, and ignores a # in a code block', () => {
    expect(anchorsOf('# [Install](install.md) it\n\n```bash\n# not a heading\n```\n')).toEqual([
      'install-it'
    ]);
  });
});

describe('manualProblems', () => {
  test('passes pages whose links, anchors and headings are right', () => {
    expect(
      problemsOf({
        'manual/cli/a.md': '# A\n\nSee [the B page](b.md#exit-codes) and [here](#a).\n',
        'manual/cli/b.md': '# B\n\n## Exit codes\n'
      })
    ).toEqual([]);
  });

  test('refuses a link to a file that does not exist, naming page and line', () => {
    expect(problemsOf({ 'manual/cli/a.md': '# A\n\n[x](missing.md)\n' })).toEqual([
      'manual/cli/a.md:3 links to missing.md, and there is no such file'
    ]);
  });

  test('refuses a link whose text is its file name, and passes a title or a code span', () => {
    expect(
      problemsOf({
        'manual/cli/a.md':
          '# A\n\n[b](b.md) [b](b.md#top) [B](b.md) [`b`](b.md) [The B page](b.md#top)\n',
        'manual/cli/b.md': '# B\n\n## Top\n'
      })
    ).toEqual([
      'manual/cli/a.md:3 has a link whose text "b" is the bare file name of b.md: write the title of the page it leads to, or the command in a code span',
      'manual/cli/a.md:3 has a link whose text "b" is the bare file name of b.md#top: write the title of the page it leads to, or the command in a code span'
    ]);
  });

  test('refuses an anchor the page does not have, on the page and on another', () => {
    expect(
      problemsOf({
        'manual/cli/a.md': '# A\n\n[x](#nope) [y](b.md#nowhere)\n',
        'manual/cli/b.md': '# B\n'
      })
    ).toEqual([
      'manual/cli/a.md:3 links to #nope, and manual/cli/a.md has no heading with the anchor #nope',
      'manual/cli/a.md:3 links to b.md#nowhere, and manual/cli/b.md has no heading with the anchor #nowhere'
    ]);
  });

  test('follows a link to a file outside the pages, and refuses one that climbs out', () => {
    expect(
      problemsOf(
        { 'manual/cli/a.md': '# A\n\n[x](../../CONTRIBUTING.md#sign-off) [y](../../../x.md)\n' },
        { 'CONTRIBUTING.md': '# C\n\n## Sign-off\n' }
      )
    ).toEqual(['manual/cli/a.md:3 links to ../../../x.md, and there is no such file']);
  });

  test('leaves web addresses, code spans and code blocks alone', () => {
    expect(
      problemsOf({
        'manual/cli/a.md':
          '# A\n\n[web](https://example.com/x.md) `[no](nothing.md)`\n\n```text\n[no](nothing.md)\n```\n'
      })
    ).toEqual([]);
  });

  test('refuses a page with no H1 and a page with two', () => {
    expect(problemsOf({ 'manual/cli/a.md': 'text\n', 'manual/cli/b.md': '# B\n\n# C\n' })).toEqual([
      'manual/cli/a.md has 0 H1 headings, and must have exactly one',
      'manual/cli/b.md has 2 H1 headings, and must have exactly one'
    ]);
  });

  test('refuses a dated note in any case, naming the line, and leaves code alone', () => {
    expect(
      problemsOf({
        'manual/cli/a.md':
          '# A\n\nIt is so (as of 2026-11-19).\n\nAs of today.\n\n`as of` and\n\n```text\nas of\n```\n'
      })
    ).toEqual([
      'manual/cli/a.md:3 holds a dated note, "as of": the manual has none',
      'manual/cli/a.md:5 holds a dated note, "as of": the manual has none'
    ]);
  });

  test('refuses a code block with no language, and passes one with a language', () => {
    expect(problemsOf({ 'manual/cli/a.md': '# A\n\n```\nx\n```\n\n```bash\nx\n```\n' })).toEqual([
      'manual/cli/a.md:3 opens a code block with no language'
    ]);
  });

  test('refuses a "<" or a "{" outside code, naming the line', () => {
    expect(
      problemsOf({
        'manual/cli/a.md':
          '# A\n\nUse <name> and `<name>`.\n\n```text\n{ ok }\n```\n\nBraces { here.\n'
      })
    ).toEqual([
      'manual/cli/a.md:3 holds a "<" or "{" outside code: put it in a code span',
      'manual/cli/a.md:9 holds a "<" or "{" outside code: put it in a code span'
    ]);
  });

  test('holds a command page to its H1 and its sections, in order', () => {
    const sections = [
      'Usage',
      'Options',
      'What it reads and writes',
      'Environment variables',
      'Exit codes',
      'JSON output',
      'Examples',
      'See also'
    ];
    const page = (h1: string, names: string[]) =>
      [h1, ...names.map((name) => `\n## ${name}`)].join('\n');
    const swapped = [...sections.slice(1, 2), sections[0] ?? '', ...sections.slice(2)];

    expect([
      problemsOf({ 'manual/cli/init.md': page('# `bfloo init`', sections) }),
      problemsOf({ 'manual/cli/init.md': page('# bfloo init', sections) }),
      problemsOf({ 'manual/cli/ping.md': page('# `bfloo ping`', swapped) })
    ]).toEqual([
      [],
      ['manual/cli/init.md has the H1 "bfloo init", and must have "`bfloo init`"'],
      [
        `manual/cli/ping.md has the sections "${swapped.join(', ')}", and must have "${sections.join(', ')}", in that order`
      ]
    ]);
  });

  test('refuses the manual on main, in prose and in a code block, and passes the relative link', () => {
    const main = 'https://github.com/bfloo-crew/bfloo/blob/main/manual/cli/config.md';

    expect(
      problemsOf({
        'manual/cli/a.md': `# A\n\nSee ${main}.\n\n\`\`\`text\nOpen ${main}\n\`\`\`\n\n[B](b.md)\n`,
        'manual/cli/b.md': '# B\n'
      })
    ).toEqual([
      "manual/cli/a.md:3 links the manual on main: the manual's examples show a release's link (blob/v0.1.0/), and its pages link each other by relative links",
      "manual/cli/a.md:6 links the manual on main: the manual's examples show a release's link (blob/v0.1.0/), and its pages link each other by relative links"
    ]);
  });

  test('refuses the manual on main in its other forms: the folder, a tree and a raw address', () => {
    const onMain = (line: number): string =>
      `manual/cli/a.md:${line} links the manual on main: the manual's examples show a release's link (blob/v0.1.0/), and its pages link each other by relative links`;

    expect(
      problemsOf({
        'manual/cli/a.md':
          '# A\n\n```text\n' +
          'https://github.com/bfloo-crew/bfloo/blob/main/manual/cli\n' +
          'https://github.com/bfloo-crew/bfloo/tree/main/manual/cli/\n' +
          'https://raw.githubusercontent.com/bfloo-crew/bfloo/refs/heads/main/manual/cli/b.md\n' +
          'https://github.com/bfloo-crew/bfloo/blob/main/manual/client.md\n```\n',
        'manual/cli/b.md': '# B\n'
      })
    ).toEqual([onMain(4), onMain(5), onMain(6)]);
  });

  test('passes a release address whose anchor has a letter outside ASCII', () => {
    expect(
      problemsOf({
        'manual/cli/a.md':
          '# A\n\nhttps://github.com/bfloo-crew/bfloo/blob/v0.1.0/manual/cli/b.md#café-noir\n',
        'manual/cli/b.md': '# B\n\n## Café noir\n'
      })
    ).toEqual([]);
  });

  test('passes a release address of a page and an anchor that exist, a candidate and a changelog', () => {
    const tag = 'https://github.com/bfloo-crew/bfloo/blob';

    expect(
      problemsOf({
        'manual/cli/a.md':
          '# A\n\n```text\n' +
          `${tag}/v0.1.0/manual/cli/b.md\n${tag}/v0.1.0-rc.1/manual/cli/b.md#exit-codes\n` +
          `${tag}/main/CHANGELOG.md\n\`\`\`\n`,
        'manual/cli/b.md': '# B\n\n## Exit codes\n'
      })
    ).toEqual([]);
  });

  test('refuses a release address of a page or an anchor that does not exist', () => {
    const tag = 'https://github.com/bfloo-crew/bfloo/blob/v0.1.0/manual/cli';

    expect(
      problemsOf({
        'manual/cli/a.md': `# A\n\n\`\`\`text\n${tag}/missing.md\n${tag}/b.md#nowhere\n\`\`\`\n`,
        'manual/cli/b.md': '# B\n'
      })
    ).toEqual([
      `manual/cli/a.md:4 links to ${tag}/missing.md, and there is no such page`,
      `manual/cli/a.md:5 links to ${tag}/b.md#nowhere, and manual/cli/b.md has no heading with the anchor #nowhere`
    ]);
  });

  test('holds a page that is not the manual own to the link rules only', () => {
    expect(
      manualProblems(
        new Map([['README.md', 'no heading (as of now) [x](manual/cli/a.md)\n']]),
        new Set(),
        () => undefined
      )
    ).toEqual(['README.md:1 links to manual/cli/a.md, and there is no such file']);
  });
});
