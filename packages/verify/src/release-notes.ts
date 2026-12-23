// The text of a release's page, made from the changelog: the section of the release's version,
// found in the changelog's text, and the page it goes into, with a release candidate's line and
// the install footer. Both are pure, over text; release-notes-write.ts reads and writes the files

import type { ReleaseTag } from './release-tag.ts';

// The repository's address on GitHub, the one place it is written in this package (the CLI's
// manual links and install.sh hold it too, which this package can't import)
const REPOSITORY = 'https://github.com/bfloo-crew/bfloo';

// The date a changelog heading may carry after the version: ` - 2026-12-01`
const HEADING_DATE = / - \d{4}-\d{2}-\d{2}$/;

// A fence's opening or closing line in Markdown: three backticks or three tildes or more, then
// the rest of the line (an info string, which a closing fence has none of)
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

/**
 * Finds the section of a version in a changelog: the lines after its heading, `## <base>` or
 * `## <base> - <YYYY-MM-DD>`, up to the next `## ` heading or the end, without the blank lines at
 * either end. A heading inside a fenced code block is not a heading, and a version is found
 * whole: `0.1.0` is not `0.1`, nor the end of `10.1.0`.
 *
 * @param changelog - The changelog's text.
 * @param base - The version to find, `0.2.0`.
 * @returns The section, as `{ section }`; or `{ problem }`, a sentence of its own for no heading
 *   of the version, for two, and for a section with nothing in it but blank lines.
 */
export function changelogSection(
  changelog: string,
  base: string
): { section: string } | { problem: string } {
  // 1. Each line told apart: a `## ` heading (outside a fenced code block) or not
  const lines = changelog.split(/\r?\n/);
  const headings: { index: number; ours: boolean }[] = [];
  // The fence now open, as the characters that opened it, or `null` outside any
  let fence: string | null = null;
  for (const [index, line] of lines.entries()) {
    const found = FENCE.exec(line);
    if (found) {
      const [, marker = '', rest = ''] = found;
      // A fence opens at a marker (a backtick fence's info string holds no backtick); it closes
      // at a bare marker of the same character, as long or longer
      if (fence === null) {
        if (marker[0] !== '`' || !rest.includes('`')) fence = marker;
      } else if (marker[0] === fence[0] && marker.length >= fence.length && rest.trim() === '') {
        fence = null;
      }
      continue;
    }
    if (fence !== null || !line.startsWith('## ')) continue;
    // The heading is ours only when it is the version, exactly, with or without a date
    const title = line.slice(3);
    headings.push({
      index,
      ours:
        title === base || (title.startsWith(base) && HEADING_DATE.test(title.slice(base.length)))
    });
  }

  // 2. Exactly one heading of the version
  const [only, second] = headings.filter((heading) => heading.ours);
  if (!only) {
    return { problem: `the changelog has no '## ${base}' section, with or without a date` };
  }
  if (second) {
    return { problem: `the changelog has more than one '## ${base}' section` };
  }

  // 3. The lines up to the next heading of any version, or the end
  const start = only.index + 1;
  const next = headings.find((heading) => heading.index >= start);
  const body = lines.slice(start, next?.index ?? lines.length);

  // 4. Without the blank lines at either end, and something left
  const first = body.findIndex((line) => line.trim() !== '');
  if (first === -1) {
    return { problem: `the changelog's '## ${base}' section has nothing in it` };
  }
  const last = body.findLastIndex((line) => line.trim() !== '');
  return { section: body.slice(first, last + 1).join('\n') };
}

/**
 * Makes the Markdown of a release's page: for a release candidate a line saying so, then the
 * changelog's section (with LF line ends), then the install footer, whose two addresses, the
 * script's and the manual's, both carry the tag. A final release's section is as it is. A
 * candidate's has each address of this repository's files at the base version's tag
 * (`.../blob/v0.2.0/...` and `.../tree/v0.2.0/...`) moved to the candidate's own tag, as the
 * base version's tag does not exist while only a candidate is out (as of 2026-12-23); no other
 * text of it changes.
 *
 * @param tag - The release's tag, read.
 * @param section - The changelog's section of its version (`changelogSection`).
 * @returns The page, ending with one newline.
 */
export function releaseNotes(tag: ReleaseTag, section: string): string {
  // 1. A candidate says what it is, how it is installed and which tag its manual's `v<base>` is
  const parts: string[] = [];
  if (tag.candidate !== null) {
    parts.push(
      `This is release candidate ${tag.candidate} of ${tag.base}. ` +
        `It is installed only by naming it: \`--version ${tag.tag}\`. ` +
        `Where its manual names \`v${tag.base}\`, read \`${tag.tag}\`, ` +
        'because the commands on those pages name a release that is not out yet.'
    );
  }

  // 2. The changelog's words: as they are for a final release, and for a candidate with this
  // repository's addresses at the base tag moved to its own (the slash after the tag keeps
  // another candidate's `v0.2.0-rc.1/` from matching, and another repository's address is never one)
  let words = section;
  if (tag.candidate !== null) {
    for (const kind of ['blob', 'tree']) {
      words = words.replaceAll(
        `${REPOSITORY}/${kind}/v${tag.base}/`,
        `${REPOSITORY}/${kind}/${tag.tag}/`
      );
    }
  }
  parts.push(words);

  // 3. The footer: the command, what checks the download, and where the other ways are
  parts.push(
    [
      '## Install',
      '',
      '```sh',
      `curl -fsSL ${REPOSITORY}/releases/download/${tag.tag}/install.sh | sh -s -- --version ${tag.tag}`,
      '```',
      '',
      'The script checks the download against `SHA256SUMS`, a file of this release.',
      '',
      `For the other ways to install, and how to check a download by hand, read [the install page](${REPOSITORY}/blob/${tag.tag}/manual/cli/install.md) as this release holds it.`
    ].join('\n')
  );

  return `${parts.join('\n\n')}\n`;
}
