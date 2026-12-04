// How the review was run, as the last part of the pull request comment's "What was checked" says it
// (as of 2026-11-30): which PostgreSQL and where its major came from, the image the throwaway was
// started from or the database given, the schemas compared, the two commits and the Bfloo CLI's
// version, one fact a line, each name in a code span and the config's file a link when the
// repository's address is known

import { CONFIG_FILE } from '../project/constants.ts';
import { inlineCode } from '../review/inline-code.ts';
import type { MajorFrom, RecordImage, ReviewRecord } from '../review/types.ts';
import { commitMarkdown, type ComparedNames, fileMarkdown } from './comment-compared.ts';
import type { CommentPlace } from './comment-place.ts';
import type { FooterNotes } from './footer.ts';
import { markdownText } from './markdown-words.ts';

// How many characters of an image's digest after `sha256:` the line shows
const DIGEST_SHOWN_CHARS = 12;

/** What the lines are told beyond the record. */
export interface RunWords {
  /** The names of the pull request's branches and the repository's address. */
  names: ComparedNames;
  /** What the command adds: the variable that gave the database and the image not used. */
  notes: FooterNotes;
  /** What the comment is about; its folder is the one the links to the config point into. */
  place: CommentPlace;
}

// The config's file as the lines name it, by its path from the repository's root: a link to the
// file at the head commit when the repository's address is known, else only the path in a code span
function configMarkdown(record: ReviewRecord, words: RunWords): string {
  const { folder } = words.place;
  const path = folder === '' ? CONFIG_FILE : `${folder}/${CONFIG_FILE}`;
  return fileMarkdown(path, record.head.commit, words.names.repositoryUrl);
}

// The database that was given, named by its variable when the command says it
function givenWords(variable: string | undefined): string {
  return variable === undefined
    ? 'the database given'
    : `the database given in ${inlineCode(variable)}`;
}

// Where the major came from, said after the version: the config's key, the option, the database
// given, or the Bfloo CLI's own default
function majorSource(from: MajorFrom, record: ReviewRecord, words: RunWords): string {
  switch (from) {
    case 'config':
      return `from ${inlineCode('version')} in ${configMarkdown(record, words)}`;
    case 'option':
      return `from ${inlineCode('--engine-version')}`;
    case 'database':
      return `the version of ${givenWords(words.notes.variable)}`;
    case 'default':
      return "the Bfloo CLI's default";
  }
}

// An image's digest as the line shows it: `sha256:` and the first characters, then an ellipsis; none
// when Docker did not say, and none when the image's name already holds the whole digest
// (`postgres:16@sha256:…`), which the line would say twice
function digestWords(digest: string | null, name: string): string {
  if (digest === null || name.includes(`@${digest}`)) return '';
  const [algorithm, hash] = digest.split(':');
  const shown = hash === undefined ? digest : `${algorithm}:${hash.slice(0, DIGEST_SHOWN_CHARS)}`;
  return ` (${inlineCode(`${shown}…`)})`;
}

// Who chose the image, said after it: the config's key, the option, or the Bfloo CLI's pin
function imageSource(image: RecordImage, record: ReviewRecord, words: RunWords): string {
  switch (image.from) {
    case 'config':
      return `from ${inlineCode('image')} in ${configMarkdown(record, words)}`;
    case 'option':
      return `from ${inlineCode('--engine-image')}`;
    case 'pinned':
      return 'the image the Bfloo CLI pins';
  }
}

// The names of the databases that name an image, as a sentence lists them: `a`, `a and b`
function databasesWords(names: readonly string[]): string {
  const codes = names.map((name) => inlineCode(name));
  const last = codes.at(-1);
  if (last === undefined || codes.length === 1) return last ?? '';
  return `${codes.slice(0, -1).join(', ')} and ${last}`;
}

// The line about the database: the image the throwaway started from, or the database given and,
// when the config names an image for it that was not used, a second line that says so
function databaseLines(record: ReviewRecord, words: RunWords): string[] {
  // 1. An image started
  const { image } = record.run;
  if (image !== null) {
    return [
      `Image ${inlineCode(image.name)}${digestWords(image.digest, image.name)}, ${imageSource(image, record, words)}`
    ];
  }

  // 2. A database given, and the image the config names that was not used
  const unused = words.notes.imageNotUsed;
  return [
    `On ${givenWords(words.notes.variable)}`,
    ...(unused === undefined
      ? []
      : [
          `Image ${inlineCode(unused.image)} not used: ${inlineCode('image')} in ${configMarkdown(record, words)} names it for ${databasesWords(unused.databases)}, but a database was given`
        ])
  ];
}

// The commits line: the head's, the tip of its branch, and the base's, where the head branched off
// its branch, each branch named when the run was given it; the two hashes alone when it was not
function commitsLine(record: ReviewRecord, words: RunWords): string {
  const { headBranch, baseBranch, repositoryUrl } = words.names;
  const head = commitMarkdown(record.head.commit, repositoryUrl);
  const base = commitMarkdown(record.base.commit, repositoryUrl);
  const tip = headBranch === undefined ? '' : `, the tip of ${inlineCode(headBranch)}`;
  const off = baseBranch === undefined ? '' : `, where it branched off ${inlineCode(baseBranch)}`;
  return `Commits ${head}${tip}${tip === '' ? ' and' : ', and'} ${base}${off}`;
}

/**
 * Writes the facts of how the review was run, a bullet each, in this order: the PostgreSQL version
 * and where its major came from (`from `version` in `bfloo/config.yaml``, `from `--engine-version``,
 * `the version of the database given in `BFLOO_REPLAY_DATABASE_URL``, or `the Bfloo CLI's
 * default`); the image the throwaway started from, with its digest and who chose it, or the
 * database given, and an image the config names that a given database made unused; where the
 * schemas compared come from; the two commits, with the branches' names when the run was given
 * them; and the Bfloo CLI's version.
 *
 * @param record - The review record, whose `run` says how it was made.
 * @param words - What the lines are told beyond the record ({@link RunWords}).
 * @returns The bullets, none left out.
 */
export function runLines(record: ReviewRecord, words: RunWords): string[] {
  return [
    `PostgreSQL ${markdownText(record.engineVersion)}, ${majorSource(record.run.majorFrom, record, words)}`,
    ...databaseLines(record, words),
    `Schemas compared, from ${inlineCode('schemas')} in ${configMarkdown(record, words)}`,
    commitsLine(record, words),
    `Bfloo CLI ${markdownText(record.bflooVersion)}`
  ].map((line) => `- ${line}`);
}
