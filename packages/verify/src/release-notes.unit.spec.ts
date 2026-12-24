// The release's notes: the changelog's section of a version found among others (the last one, with
// and without a date, never a near miss, never a heading inside a code block), the three problems
// each in its own words, and the page of a final release and of a candidate, compared whole

import { describe, expect, test } from 'bun:test';

import { changelogSection, releaseNotes } from './release-notes.ts';
import { parseReleaseTag, type ReleaseTag } from './release-tag.ts';

// A tag read, for the notes' specs: the spec's own tags are valid, so a problem is a bug
function tagOf(text: string): ReleaseTag {
  const parsed = parseReleaseTag(text);
  if ('problem' in parsed) throw new Error(parsed.problem);
  return parsed.tag;
}

// A changelog with several versions, one with a date, one last
const CHANGELOG = [
  '# Changelog',
  '',
  'Notes before the first version.',
  '',
  '## 0.3.0',
  '',
  'Third.',
  '',
  '## 0.2.0 - 2026-12-01',
  '',
  '### Added',
  '',
  '- The second release.',
  '- Another thing.',
  '',
  '## 0.1.0',
  '',
  'First.',
  ''
].join('\n');

describe('changelogSection', () => {
  test('finds the section of a version among several, up to the next heading', () => {
    expect(changelogSection(CHANGELOG, '0.3.0')).toEqual({ section: 'Third.' });
  });

  test('finds a section that has a date, keeping its own headings of lower levels', () => {
    expect(changelogSection(CHANGELOG, '0.2.0')).toEqual({
      section: '### Added\n\n- The second release.\n- Another thing.'
    });
  });

  test('finds the last section of the file, to its end', () => {
    expect(changelogSection(CHANGELOG, '0.1.0')).toEqual({ section: 'First.' });
  });

  test('finds a last section with no newline at the end of the file', () => {
    expect(changelogSection('## 1.0.0\n\nOnly.', '1.0.0')).toEqual({ section: 'Only.' });
  });

  test('reads a changelog with Windows line ends', () => {
    expect(changelogSection('## 1.0.0\r\n\r\nOne.\r\nTwo.\r\n\r\n## 0.9.0\r\n', '1.0.0')).toEqual({
      section: 'One.\nTwo.'
    });
  });

  test('keeps blank lines inside the section and drops them at both ends', () => {
    expect(changelogSection('## 1.0.0\n\n\nOne.\n\nTwo.\n\n\n## 0.9.0\n', '1.0.0')).toEqual({
      section: 'One.\n\nTwo.'
    });
  });

  test('says when no heading is the version', () => {
    expect(changelogSection(CHANGELOG, '0.4.0')).toEqual({
      problem: "the changelog has no '## 0.4.0' section, with or without a date"
    });
  });

  test('says when two headings are the version, with a date or without', () => {
    expect(changelogSection('## 1.0.0\n\nA.\n\n## 1.0.0 - 2026-12-01\n\nB.\n', '1.0.0')).toEqual({
      problem: "the changelog has more than one '## 1.0.0' section"
    });
  });

  test.each(['## 1.0.0\n\n## 0.9.0\n\nx\n', '## 1.0.0\n   \n\t\n', '## 1.0.0\n'])(
    'says when the section has nothing in it but blank lines: %j',
    (changelog) => {
      expect(changelogSection(changelog, '1.0.0')).toEqual({
        problem: "the changelog's '## 1.0.0' section has nothing in it"
      });
    }
  );

  test('does not take a heading inside a fenced code block for a heading', () => {
    const changelog = [
      '## 1.0.0',
      '',
      'An example of a changelog:',
      '',
      '```md',
      '## 0.9.0',
      '',
      'Inside.',
      '```',
      '',
      'After the example.',
      '',
      '## 0.9.0',
      '',
      'Real.'
    ].join('\n');

    expect(changelogSection(changelog, '1.0.0')).toEqual({
      section: [
        'An example of a changelog:',
        '',
        '```md',
        '## 0.9.0',
        '',
        'Inside.',
        '```',
        '',
        'After the example.'
      ].join('\n')
    });
    expect(changelogSection(changelog, '0.9.0')).toEqual({ section: 'Real.' });
  });

  // The sentence for a version with no heading of its own
  const NO_0_5_0 = "the changelog has no '## 0.5.0' section, with or without a date";

  test('does not find a version inside a tilde fence', () => {
    expect(changelogSection('## 1.0.0\n\n~~~md\n## 0.5.0\n~~~\n', '0.5.0')).toEqual({
      problem: NO_0_5_0
    });
  });

  test('does not close a fence with a shorter marker', () => {
    expect(changelogSection('## 1.0.0\n\n````\n```\n## 0.5.0\n```\n````\n', '0.5.0')).toEqual({
      problem: NO_0_5_0
    });
  });

  test('does not close a backtick fence with a tilde line, nor the reverse', () => {
    expect(changelogSection('## 1.0.0\n\n```\n~~~\n## 0.5.0\n```\n', '0.5.0')).toEqual({
      problem: NO_0_5_0
    });
    expect(changelogSection('## 1.0.0\n\n~~~\n```\n## 0.5.0\n~~~\n', '0.5.0')).toEqual({
      problem: NO_0_5_0
    });
  });

  test('does not close a fence with a line that has an info string', () => {
    expect(changelogSection('## 1.0.0\n\n```\n```js\n## 0.5.0\n```\n', '0.5.0')).toEqual({
      problem: NO_0_5_0
    });
  });

  test('does not take a backtick line with a backtick in its info string for a fence', () => {
    const changelog = '## 1.0.0\n\nUse ```x``` here.\n\n## 0.5.0\n\nFive.\n';

    expect(changelogSection(changelog, '1.0.0')).toEqual({ section: 'Use ```x``` here.' });
    expect(changelogSection(changelog, '0.5.0')).toEqual({ section: 'Five.' });
  });

  test('keeps a CRLF changelog with a dated heading and a fence whole, with LF line ends', () => {
    const changelog = '## 1.0.0 - 2026-12-01\r\n\r\n```\r\n## 0.5.0\r\n```\r\n\r\n## 0.9.0\r\n';

    expect(changelogSection(changelog, '1.0.0')).toEqual({ section: '```\n## 0.5.0\n```' });
  });

  test('does not find 0.1.0 in the heading of 0.1.01', () => {
    expect(changelogSection('## 0.1.01\n\nA.\n', '0.1.0')).toHaveProperty('problem');
  });

  test.each([
    { name: 'a prefix of the version', search: '0.1' },
    { name: 'a version it is the end of', search: '1.0' },
    { name: 'the version with a suffix', search: '0.1.0.0' }
  ])('does not find $name: `$search`', ({ search }) => {
    const changelog = '## 0.1.0\n\nA.\n\n## 10.1.0\n\nB.\n';

    expect(changelogSection(changelog, search)).toHaveProperty('problem');
  });

  test('does not find 0.1.0 inside the heading of 10.1.0', () => {
    expect(changelogSection('## 10.1.0\n\nB.\n', '0.1.0')).toHaveProperty('problem');
  });

  test.each([
    '## 0.1.0 2026-12-01',
    '## 0.1.0 - tomorrow',
    '## 0.1.0 - 2026-1-1',
    '## 0.1.0 -',
    '## 0.1.0-rc.1',
    '##0.1.0',
    '### 0.1.0',
    '# 0.1.0',
    ' ## 0.1.0'
  ])('does not take %j for the heading of 0.1.0', (heading) => {
    expect(changelogSection(`${heading}\n\nText.\n`, '0.1.0')).toHaveProperty('problem');
  });
});

describe('releaseNotes', () => {
  test('makes the page of a final release', () => {
    expect(releaseNotes(tagOf('v0.2.0'), '### Added\n\n- A thing.')).toBe(
      [
        '### Added',
        '',
        '- A thing.',
        '',
        '## Install',
        '',
        '```sh',
        'curl -fsSL https://github.com/bfloo-crew/bfloo/releases/download/v0.2.0/install.sh | sh -s -- --version v0.2.0',
        '```',
        '',
        'The script checks the download against `SHA256SUMS`, a file of this release.',
        '',
        'For the other ways to install, and how to check a download by hand, read [the install page](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/install.md) as this release holds it.',
        ''
      ].join('\n')
    );
  });

  test('makes the page of a release candidate, with its line first', () => {
    expect(releaseNotes(tagOf('v0.2.0-rc.3'), 'The notes.')).toBe(
      [
        'This is release candidate 3 of 0.2.0. It is installed only by naming it: `--version v0.2.0-rc.3`. ' +
          'Where its manual names `v0.2.0`, read `v0.2.0-rc.3`, because the commands on those pages name a release that is not out yet.',
        '',
        'The notes.',
        '',
        '## Install',
        '',
        '```sh',
        'curl -fsSL https://github.com/bfloo-crew/bfloo/releases/download/v0.2.0-rc.3/install.sh | sh -s -- --version v0.2.0-rc.3',
        '```',
        '',
        'The script checks the download against `SHA256SUMS`, a file of this release.',
        '',
        'For the other ways to install, and how to check a download by hand, read [the install page](https://github.com/bfloo-crew/bfloo/blob/v0.2.0-rc.3/manual/cli/install.md) as this release holds it.',
        ''
      ].join('\n')
    );
  });

  test.each(['v1.4.2', 'v1.4.2-rc.7'])('puts the tag in every address of %s', (text) => {
    const notes = releaseNotes(tagOf(text), 'x');

    expect(notes).toContain(`/releases/download/${text}/install.sh | sh -s -- --version ${text}`);
    expect(notes).toContain(`/blob/${text}/manual/cli/install.md)`);
  });

  // The changelog's links to this repository's files, at the base version's tag and at another's
  const LINKS = [
    '- [a page](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/gate.md#a-heading)',
    '- [a folder](https://github.com/bfloo-crew/bfloo/tree/v0.2.0/manual/cli)',
    '- [an older page](https://github.com/bfloo-crew/bfloo/blob/v0.1.0/manual/cli/versioning.md)',
    '- [the tag itself](https://github.com/bfloo-crew/bfloo/releases/tag/v0.2.0)',
    '- [another repository](https://github.com/bfloo-crew/other/blob/v0.2.0/README.md)',
    '- [a candidate](https://github.com/bfloo-crew/bfloo/blob/v0.2.0-rc.1/README.md)',
    'The text `blob/v0.2.0/` and v0.2.0 in words stay.'
  ].join('\n');

  test("moves this repository's addresses at the base tag to a candidate's own tag", () => {
    const notes = releaseNotes(tagOf('v0.2.0-rc.2'), LINKS);

    expect(notes).toContain(
      '- [a page](https://github.com/bfloo-crew/bfloo/blob/v0.2.0-rc.2/manual/cli/gate.md#a-heading)\n' +
        '- [a folder](https://github.com/bfloo-crew/bfloo/tree/v0.2.0-rc.2/manual/cli)\n'
    );
  });

  test('leaves every other address and text of the section as it is for a candidate', () => {
    const notes = releaseNotes(tagOf('v0.2.0-rc.2'), LINKS);

    expect(notes).toContain(
      '- [an older page](https://github.com/bfloo-crew/bfloo/blob/v0.1.0/manual/cli/versioning.md)\n' +
        '- [the tag itself](https://github.com/bfloo-crew/bfloo/releases/tag/v0.2.0)\n' +
        '- [another repository](https://github.com/bfloo-crew/other/blob/v0.2.0/README.md)\n' +
        '- [a candidate](https://github.com/bfloo-crew/bfloo/blob/v0.2.0-rc.1/README.md)\n' +
        'The text `blob/v0.2.0/` and v0.2.0 in words stay.\n'
    );
  });

  test('keeps the section of a final release byte for byte, its addresses too', () => {
    expect(releaseNotes(tagOf('v0.2.0'), LINKS)).toStartWith(`${LINKS}\n\n## Install\n`);
  });

  test('does not read the dots of the base version as any character', () => {
    const section = '[x](https://github.com/bfloo-crew/bfloo/blob/v0x2y0/README.md)';

    expect(releaseNotes(tagOf('v0.2.0-rc.1'), section)).toContain(`\n\n${section}\n\n## Install\n`);
  });

  test('says nothing of a candidate for a final release', () => {
    expect(releaseNotes(tagOf('v1.0.0'), 'x')).not.toContain('release candidate');
  });

  test('keeps the section as it is and ends with one newline', () => {
    const section = '- a *b* `c`\n\n  indented\n\n| t |\n| - |';

    const notes = releaseNotes(tagOf('v1.0.0'), section);

    expect(notes).toStartWith(`${section}\n\n## Install\n`);
    expect(notes).toEndWith('holds it.\n');
    expect(notes).not.toEndWith('\n\n');
  });
});
