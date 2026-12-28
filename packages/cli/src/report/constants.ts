// The settings the texts of `bfloo review` and `bfloo gate` share: how many findings and left-out
// tables they list, the order severities are told in, and how the pull request comment is marked,
// sized and wrapped, and the images it shows

import type { FindingSeverity } from '../findings/types.ts';
import { PART_INDENT } from './assemble.ts';
import type {
  CommentCut,
  CommentGroup,
  CommentImage,
  CommentImageFile,
  CommentVerdict
} from './types.ts';

/**
 * The first line of the pull request comment, an HTML comment GitHub does not show. A later run
 * finds the comment by it and edits that one instead of adding another. The GitHub Action, which
 * posts the comment, adds the project's folder and the database to the line (`action.yml`, as of
 * 2026-12-04), so each has a comment of its own; what the CLI writes is always this line.
 */
export const COMMENT_MARKER = '<!-- bfloo:review -->';

/**
 * The most characters the comment's body may hold. GitHub refuses a comment body over 65,536
 * characters, so a comment longer than this is cut from its end (`cutToFit`, as of 2026-11-30),
 * each cut list saying how many more there are in the run's job summary; the rest of the room is
 * slack for what is counted by hand (as of 2026-11-12).
 */
export const COMMENT_MAX_CHARS = 60000;

/**
 * The most characters of one line of a tool's output the comment of a review that could not run
 * shows (as of 2026-11-30): a longer line is cut, as the Action cuts the lines of the output it
 * posts (`cut -c 1-500`), so one line of a minified file cannot fill the comment.
 */
export const NOT_RUN_LINE_MAX_CHARS = 500;

/**
 * The most characters of one field's value the comment of a review that could not run shows when
 * the whole comment would pass `COMMENT_MAX_CHARS` (as of 2026-11-30), as a database that holds a
 * thousand tables lists every one in its `holds` field.
 */
export const NOT_RUN_VALUE_MAX_CHARS = 500;

/**
 * The most bytes the job summary's text may hold (as of 2026-11-30). GitHub restricts what a step
 * adds to the job summary to 1 MiB, 1,048,576 bytes, and above it the step's upload fails with an
 * error annotation, the summary showing nothing of it
 * (https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands, "Adding a
 * job summary", "Step isolation and limits"). The text is cut to this (`cutToFit`, in the comment's
 * order), measured in UTF-8 bytes as the file the Action appends is; the rest of the room is slack.
 */
export const SUMMARY_MAX_BYTES = 1000000;

/**
 * The most left-out tables the terminal text of `review` and of `gate` lists, the same cut for
 * both though each words its lines its own way; the rest are counted, and all are in the record.
 */
export const SHOWN_LEFT_OUT = 20;

/**
 * The most migrations removed, and the most edited, that a text or the pull request comment lists
 * (as of 2026-12-23), as squashing old ones removes many at once; the rest are counted, and all are
 * in the record.
 */
export const SHOWN_MERGED_MIGRATIONS = 10;

/** The severities from the gravest to the lightest: the order the terminal tells findings in. */
export const SEVERITIES: FindingSeverity[] = ['danger', 'warning', 'note'];

/**
 * The most findings, or changes when there are no findings, a text lists; the rest are counted,
 * and all are in the record.
 */
export const SHOWN_FINDINGS = 20;

/**
 * The four kinds the terminal's `Not checked:` line names before it counts the others (as of
 * 2026-12-23), in the order it says them: each is a `word` of `SNAPSHOT_NOT_CHECKED`, which
 * `report/scope-words.unit.spec.ts` holds. The count of the others is told from the snapshot's
 * list, never written by hand.
 */
export const NOT_CHECKED_NAMED: readonly string[] = ['functions', 'triggers', 'views', 'grants'];

/**
 * The heading of `how-it-works.md` that lists what is not checked, as the anchor GitHub gives it
 * (as of 2026-12-23): where the footer's `Not checked:` line links to, which
 * `manual/links-docs.unit.spec.ts` holds to the page. Not `NOT_CHECKED_ANCHOR`, which is the
 * pull request comment's own.
 */
export const MANUAL_NOT_CHECKED_ANCHOR = 'not-checked';

/**
 * The option of `bfloo gate` that accepts the dangers the project's file does not (as of
 * 2026-11-23): what a row says a danger was accepted by, and the verdict, as a key.
 */
export const ACCEPT_DANGER_FLAG = '--accept-danger';

/**
 * The option of `bfloo review` and `bfloo gate` that writes the record (as of 2026-12-23): a list
 * the terminal cut says it writes the rest, as a command.
 */
export const RECORD_FLAG = '--record';

/**
 * The option of `bfloo gate` that stops it counting the rows of the target (as of 2026-12-10):
 * the footer's note of a run that read none names it as a command.
 */
export const NO_ROWS_FLAG = '--no-rows';

/**
 * The encoding the footer says nothing of (as of 2026-12-11): a replay in it reads as it always
 * did, and `replayedWords` names any other. The one place the name is decided in `report`.
 */
export const USUAL_ENCODING = 'UTF8';

/**
 * The narrowest a rule is drawn above and below the entries to paste (as of 2026-11-24): a rule is
 * as wide as the widest line of the block, and never narrower than this, so a short entry still
 * has a rule that reads as one.
 */
export const RULE_MIN_WIDTH = 30;

/**
 * What a rule is drawn with, repeated: above and below the entries to paste, and above each part
 * that `bfloo licenses --full` prints.
 */
export const RULE_CHARACTER = '─';

/**
 * The spaces an entry sits in under `dangers:` in the file (as of 2026-11-24): `fileLines` puts
 * them in the pull request comment's fence, and the terminal's block gets the same from the
 * report's margin.
 */
export const ENTRY_INDENT = ' '.repeat(PART_INDENT);

/**
 * The repository's raw address on GitHub (as of 2026-11-30), before the ref the comment's images
 * are read at.
 */
export const COMMENT_IMAGES_ROOT = 'https://raw.githubusercontent.com/bfloo-crew/bfloo';

/** The folder of the repository, from its root, that holds the comment's image files. */
export const COMMENT_IMAGES_FOLDER = 'assets/comment';

/**
 * Every image of the pull request comment, with the size, the title of its file and the
 * alternative text the comment writes it with (as of 2026-11-30). A banner is two files, a wide
 * one (720 by 48) and a narrow one (280 by 48) for a narrow window; a group's title has an icon
 * (19 by 22), and a small icon (14 by 16) stands before a line. A banner's alternative text is the
 * verdict in words, the one thing it says (the sentence below it does not repeat it); an icon's is
 * empty, as every icon stands before the words that say the same (the group's title, `Compared`),
 * so a reader where no image loads, an e-mail or an agent reading the Markdown, reads each once
 * (`Danger 4 Dangers`, as the alternative text `Danger` would make it, is what this avoids). The
 * title is what the file calls itself, for a reader who opens it. `packages/verify` holds the files
 * in `assets/comment/` to this table, in both directions, in size and in title. Its file names are
 * literal types, so `commentImageUrl` takes only a file of this table.
 */
export const COMMENT_IMAGES = [
  {
    file: 'banner-passed.svg',
    width: 720,
    height: 48,
    title: 'bfloo review passed',
    alt: 'bfloo review passed'
  },
  {
    file: 'banner-passed-narrow.svg',
    width: 280,
    height: 48,
    title: 'bfloo review passed',
    alt: 'bfloo review passed'
  },
  {
    file: 'banner-accepted.svg',
    width: 720,
    height: 48,
    title: 'bfloo review passed with dangers accepted',
    alt: 'bfloo review passed with dangers accepted'
  },
  {
    file: 'banner-accepted-narrow.svg',
    width: 280,
    height: 48,
    title: 'bfloo review passed with dangers accepted',
    alt: 'bfloo review passed with dangers accepted'
  },
  {
    file: 'banner-failed.svg',
    width: 720,
    height: 48,
    title: 'bfloo review failed',
    alt: 'bfloo review failed'
  },
  {
    file: 'banner-failed-narrow.svg',
    width: 280,
    height: 48,
    title: 'bfloo review failed',
    alt: 'bfloo review failed'
  },
  {
    file: 'banner-not-run.svg',
    width: 720,
    height: 48,
    title: 'bfloo review could not run',
    alt: 'bfloo review could not run'
  },
  {
    file: 'banner-not-run-narrow.svg',
    width: 280,
    height: 48,
    title: 'bfloo review could not run',
    alt: 'bfloo review could not run'
  },
  { file: 'danger-title.svg', width: 19, height: 22, title: 'Danger', alt: '' },
  { file: 'warning-title.svg', width: 19, height: 22, title: 'Warning', alt: '' },
  { file: 'note-title.svg', width: 19, height: 22, title: 'Note', alt: '' },
  { file: 'removed-title.svg', width: 19, height: 22, title: 'Removed', alt: '' },
  { file: 'changed-title.svg', width: 19, height: 22, title: 'Changed', alt: '' },
  { file: 'added-title.svg', width: 19, height: 22, title: 'Added', alt: '' },
  { file: 'danger.svg', width: 14, height: 16, title: 'Danger', alt: '' },
  { file: 'warning.svg', width: 14, height: 16, title: 'Warning', alt: '' },
  { file: 'note.svg', width: 14, height: 16, title: 'Note', alt: '' },
  { file: 'removed.svg', width: 14, height: 16, title: 'Removed', alt: '' },
  { file: 'changed.svg', width: 14, height: 16, title: 'Changed', alt: '' },
  { file: 'added.svg', width: 14, height: 16, title: 'Added', alt: '' },
  { file: 'compared.svg', width: 14, height: 16, title: 'Compared', alt: '' }
] as const satisfies readonly CommentImage[];

/**
 * The two files of each verdict's banner (as of 2026-11-30): the wide one, which the comment
 * shows except where `BANNER_NARROW_MEDIA` holds, and the narrow one, which fits a phone.
 */
export const COMMENT_BANNERS: Record<
  CommentVerdict,
  { wide: CommentImageFile; narrow: CommentImageFile }
> = {
  passed: { wide: 'banner-passed.svg', narrow: 'banner-passed-narrow.svg' },
  accepted: { wide: 'banner-accepted.svg', narrow: 'banner-accepted-narrow.svg' },
  failed: { wide: 'banner-failed.svg', narrow: 'banner-failed-narrow.svg' },
  'not-run': { wide: 'banner-not-run.svg', narrow: 'banner-not-run-narrow.svg' }
};

/**
 * The media query that chooses a banner's narrow file: a window up to 1219 pixels wide, where a
 * pull request's comment is narrower than the wide banner's 720 pixels (measured on GitHub on
 * 2026-11-30).
 */
export const BANNER_NARROW_MEDIA = '(max-width: 1219px)';

/**
 * The shape of a repository's address the comment links from: `http` or `https`, a host, an
 * optional port and a path of plain segments, with no query, no fragment and no trailing slash,
 * so no character of it can end a link or open a tag.
 */
export const REPOSITORY_URL = /^https?:\/\/[A-Za-z0-9.-]+(:\d+)?(\/[A-Za-z0-9._~-]+)*$/;

/**
 * What each group of the comment's items is called (as of 2026-11-30): the title's word for the
 * plural and for one, the file of the icon that stands before it, and whether the group is judged
 * by findings (the separator `---` stands between the judged groups and the plain ones).
 */
export const COMMENT_GROUPS: Record<
  CommentGroup,
  { plural: string; singular: string; icon: CommentImageFile; judged: boolean }
> = {
  danger: { plural: 'Dangers', singular: 'Danger', icon: 'danger-title.svg', judged: true },
  warning: { plural: 'Warnings', singular: 'Warning', icon: 'warning-title.svg', judged: true },
  note: { plural: 'Notes', singular: 'Note', icon: 'note-title.svg', judged: true },
  removed: { plural: 'Removed', singular: 'Removed', icon: 'removed-title.svg', judged: false },
  changed: { plural: 'Changed', singular: 'Changed', icon: 'changed-title.svg', judged: false },
  added: { plural: 'Added', singular: 'Added', icon: 'added-title.svg', judged: false }
};

/** The groups in the order the comment lists them: the judged ones, then the plain changes. */
export const COMMENT_GROUP_ORDER: readonly CommentGroup[] = [
  'danger',
  'warning',
  'note',
  'removed',
  'changed',
  'added'
];

/** The line that sets one part of the comment apart from the next, a Markdown rule. */
export const COMMENT_RULE = '---';

/**
 * The name of the anchor before "Not checked" in the comment's last dropdown (as of 2026-12-04),
 * which the sentence of a pass with no change links to. GitHub gives every name in a comment the
 * prefix `user-content-`, so the link is `#user-content-bfloo-not-checked`, never
 * `#bfloo-not-checked`: tried on GitHub, the link without the prefix leaves the dropdown closed,
 * and the one with it opens the dropdown and goes to the list. A comment about a folder or a
 * database adds them to the name (`notCheckedAnchor`), as one page must not have a name twice.
 */
export const NOT_CHECKED_ANCHOR = 'bfloo-not-checked';

/**
 * What a cut list's closing line says the rest is in (as of 2026-11-30): the run's job summary,
 * which holds the whole text. The words are a link to the run when its address is known.
 */
export const JOB_SUMMARY_WORDS = "this run's job summary";

/**
 * The lists of the comment in the order a comment too long for GitHub is cut, the first to go
 * first (as of 2026-11-30): the Equivalent SQL, the references' list, the lists inside "What was
 * checked" (the schemas and the tables not compared), the Notes, the plain changes (Added, then
 * Changed, then Removed), the Warnings, the Dangers, and last the entries to copy. A list is cut
 * from its end, only as far as the comment needs, and ends with a line that counts what was cut.
 * Never cut: the banner, the sentence, the compared line, the boxes, each group's title with its
 * whole count, the lines for the approver and the next step.
 */
export const COMMENT_CUT_ORDER: readonly CommentCut[] = [
  'sql',
  'references',
  'schemas',
  'tables',
  'note',
  'added',
  'changed',
  'removed',
  'warning',
  'danger',
  'entries'
];

/**
 * The comment of the Equivalent SQL starts with these lines (as of 2026-11-30): the script is the
 * Bfloo CLI's own, written from the two schemas' difference, never the statements the migrations
 * ran.
 */
export const SQL_NOTE_LINES: readonly string[] = [
  '-- Written by the Bfloo CLI from the difference between the two schemas, in an order that runs.',
  '-- These are not the statements the migrations ran.'
];
