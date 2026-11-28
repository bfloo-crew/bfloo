// The lines `config-notes.ts` draws for the terminal, as the pull request comment says them (as of
// 2026-11-28): the same words (`scope-words.ts`) told in Markdown, each name in a code span, the
// comment's marks, and the link to the config's page written as the comment writes links

import { CONFIG_DOCS } from '../config/constants.ts';
import { COMMENT_MARKS, COMMENT_WRAP_WIDTH } from './constants.ts';
import { markdownWords } from './markdown-words.ts';
import { wrappedMarkdown } from './markdown-wrap.ts';
import { type ImageNotUsedNote, imageNotUsedWords, schemaTypoWords } from './scope-words.ts';

// The link to the config's page, as the comment's other links are written
const CONFIG_LINK = `[Every config option](${CONFIG_DOCS})`;

/**
 * The comment's lines for the schemas the config lists that none of the databases has, to stand
 * under its Schemas lines: a warning line for each (`` ⚠️ 'pubic' is in `bfloo/config.yaml` but in
 * none of the databases: check its spelling. ``), a blank line between two, then the link to the
 * config's page once. They are the words of the terminal's lines (`schemaTypoLines`).
 *
 * @param inNoDatabase - The listed schemas that no database has (`RecordSchemas.inNoDatabase`).
 * @returns The lines of source, wrapped; none when every listed schema is in a database.
 */
export function schemaTypoMarkdown(inNoDatabase: readonly string[]): string[] {
  // 1. Nothing to say when every listed schema is somewhere
  if (inNoDatabase.length === 0) return [];

  // 2. A warning for each, then the link, each a paragraph of its own
  const paragraphs = [
    ...inNoDatabase.map((name) => `${COMMENT_MARKS.warn} ${markdownWords(schemaTypoWords(name))}`),
    CONFIG_LINK
  ];
  return paragraphs.flatMap((text, index) => [
    ...(index === 0 ? [] : ['']),
    ...wrappedMarkdown(text, COMMENT_WRAP_WIDTH, '')
  ]);
}

/**
 * The comment's line for an image the config names that a given database made unused, to stand
 * after its scope line: the comment's note mark, the terminal's words (`imageNotUsedLine`) and the
 * link to the config's page, which goes on a line of its own so no wrap breaks its text.
 *
 * @param note - The image and the databases that name it ({@link ImageNotUsedNote}).
 * @returns The lines of source, one paragraph: the words wrapped, then the link.
 */
export function imageNotUsedMarkdown(note: ImageNotUsedNote): string[] {
  const text = `${COMMENT_MARKS.note} ${markdownWords(imageNotUsedWords(note))}`;
  return [...wrappedMarkdown(text, COMMENT_WRAP_WIDTH, ''), CONFIG_LINK];
}
