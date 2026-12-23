// The pull request comment, in Markdown, rendered from a review record (rebuilt on 2026-11-30): the
// marker, a banner, the verdict's sentence, the compared line, the boxes (a note and warnings),
// then the groups of what the pull request does (dangers, warnings, notes, and the plain changes),
// each item numbered and ending with its code as a link, after the dangers the next step and the
// entries to copy, and, below a rule, three closed dropdowns: the Equivalent SQL, the references
// not checked and what was checked with how the review was run. Its words are the terminal's
// (`report/review-words.ts`, `finding-parts.ts`, `change-parts.ts`); here every name is in a code
// span. A comment too long for GitHub is cut from its end (`cutToFit`), and the job summary's text
// the same way to its own, much larger limit

import { type Accepting, NO_ACCEPTING } from '../acceptance/accepting.ts';
import { ACCEPTED_DANGERS_FILE } from '../acceptance/constants.ts';
import type { ReviewRecord, ScriptLine } from '../review/types.ts';
import { commentBoxes } from './comment-boxes.ts';
import { checkedFold } from './comment-checked.ts';
import { comparedMarkdown, type ComparedNames } from './comment-compared.ts';
import { type CommentTotals, cutToFit } from './comment-cut.ts';
import { afterDangersLines, entryTotal } from './comment-dangers.ts';
import { groupLines } from './comment-groups.ts';
import { bannerMarkdown } from './comment-images.ts';
import { type CommentItems, commentItems } from './comment-items.ts';
import type { CommentPlace } from './comment-place.ts';
import { sqlFold, sqlStatements, sqlUnitCount } from './comment-sql.ts';
import { commentVerdict, verdictMarkdown } from './comment-verdict.ts';
import { COMMENT_MARKER, COMMENT_MAX_CHARS, COMMENT_RULE, SUMMARY_MAX_BYTES } from './constants.ts';
import type { FooterNotes } from './footer.ts';
import { referenceItems, referencesFold } from './references-markdown.ts';
import type { CommentGroup } from './types.ts';

/** What the comment is told beyond the record, the notes and the compared names. */
export interface CommentExtras {
  /**
   * The record's script, every change's SQL in an order that runs, each line with the place of the
   * change that wrote it (`recordScript`); left out: no Equivalent SQL, as the record alone cannot
   * order the statements of many changes.
   */
  script?: readonly ScriptLine[];
  /**
   * The address of the run, which the closing line of a cut list links to, "in this run's job
   * summary" (`REPOSITORY_URL` holds its shape); left out: plain words.
   */
  runUrl?: string;
  /**
   * Whether the text is the job summary's: cut to `SUMMARY_MAX_BYTES` bytes, which it seldom needs,
   * each cut list ending `and 3 more` with no link, as the summary is the fullest text there is;
   * left out: the comment's, cut to `COMMENT_MAX_CHARS` characters.
   */
  summary?: boolean;
}

// The folder of the project in the repository, read from where the file of accepted dangers is
// (`apps/api/bfloo/accepted-dangers.yaml` is in `apps/api`); empty for a project at the repository's
// root or a file named some other way
function projectFolder(file: string): string {
  const inFolder = `/${ACCEPTED_DANGERS_FILE}`;
  return file.endsWith(inFolder) ? file.slice(0, -inFolder.length) : '';
}

// How many items a group has; none for a group the comment does not have
function itemsOf(groups: readonly CommentItems[], group: CommentGroup): number {
  return groups.find((entry) => entry.group === group)?.items.length ?? 0;
}

/**
 * Renders the pull request comment from a record. Its first line is `COMMENT_MARKER`, so a later
 * run edits this comment instead of adding another. Then, each part a blank line apart:
 *
 * - the banner (`<picture>`, a narrow file and a wide one, the image of the verdict: passed,
 *   passed with dangers accepted, failed) and the sentence under it, real text that says the
 *   verdict where the image does not load (`verdictMarkdown`);
 * - the compared line, `Compared `feat/orders` with `main`` with the `compared` icon before it, the
 *   names the branches the run was given and links to GitHub when it was given the repository's
 *   address, else the two commits as seven characters, and after them the database the run named
 *   and the project's folder, `` for the database `billing` in `apps/api` `` (`comparedMarkdown`);
 * - the note of a base with no migrations yet (`noteBoxes`, as of 2026-12-23), GitHub's `> [!NOTE]`
 *   alert, once, when the run took the base as an empty database, before the warnings;
 * - the warning boxes (`warningBoxes`), GitHub's `> [!WARNING]` alerts: the migrations the base has
 *   that the pull request removes or edits, a schema the config lists that no migration makes, and
 *   the git submodules the pull request moves;
 * - the groups, in this order: Dangers, Warnings, Notes, a `---`, then Removed, Changed, Added (the
 *   rule only when a judged group comes before one); each a level-3 title with its icon and its
 *   count (`3 Dangers`, `2 Dangers, 1 accepted`), a level-4 heading `Changes to `ref` schema` for
 *   each schema in the config's order, and the items as one numbered list whose numbers run on
 *   across the schemas: the words of the finding or the change with the object's name in bold
 *   code, and for a finding its code as a link to its section of the findings page; a danger an
 *   entry of the file accepts keeps its place and says under it where and why
 *   (`commentItems`, `groupLines`);
 * - after the Dangers group, what the approver is to check, the next step of a failed review and
 *   the entries to copy, folded (`afterDangersLines`);
 * - a `---`, then the closed dropdowns, each left out when it has nothing to say: the Equivalent
 *   SQL (`sqlFold`), the references not checked (`referencesFold`: those the change adds, grouped
 *   by what they refer to) and "What was checked" (`checkedFold`), whose parts are the schemas, the
 *   references and the tables not compared, what was and was not checked, and how the review was
 *   run.
 *
 * Every name and type a team wrote is in a code span, so none can break the comment or add HTML.
 * The body stays within `COMMENT_MAX_CHARS`, as GitHub refuses a longer one: the lists are cut
 * from their end, one after another in `COMMENT_CUT_ORDER` (the Equivalent SQL, the references,
 * the schemas and tables not compared, the Notes, Added, Changed, Removed, the Warnings, the
 * Dangers, and last the entries to copy), only as far as it needs, and each ends with a line that
 * counts what was left out and says it is in the run's job summary, a link to the run when its
 * address is given. Never cut: the marker, the banner, the sentence, the compared line, the boxes,
 * every group's title with its whole count, the lines for the approver and the next step.
 *
 * The job summary's text (`extras.summary`) is cut the same way and in the same order to
 * `SUMMARY_MAX_BYTES` bytes, measured as UTF-8; its cut lists only count (`and 3 more`), with no
 * link, as it is the fullest text there is. A summary that fits is the whole text.
 *
 * @param record - The review record. Its `bflooVersion` decides the ref the images are read at.
 * @param accepting - What is told of the project's accepted dangers beyond the record, see
 * {@link Accepting}; its file is a path from the repository's root, which tells the folder of a
 * project in one (`apps/api/bfloo/accepted-dangers.yaml`).
 * @param notes - What the run adds beyond the record (as of 2026-11-25): the image the config
 * named that a given database made unused, and the variable that gives the database, both said in
 * "How it was run" ({@link FooterNotes}; the other notes are the terminal's alone); left out:
 * none.
 * @param compared - The names of the pull request's branches and the repository's address, which
 * the compared line and "How it was run" show and link ({@link ComparedNames}); left out: the two
 * commits, as text.
 * @param extras - The script of the changes' SQL, the run's address and whether the text is the
 * job summary's ({@link CommentExtras}); left out: no Equivalent SQL, the comment's cut to its
 * limit, plain words.
 * @returns The comment's Markdown, ending with a newline.
 */
export function commentOf(
  record: ReviewRecord,
  accepting: Accepting = NO_ACCEPTING,
  notes: FooterNotes = {},
  compared: ComparedNames = {},
  extras: CommentExtras = {}
): string {
  // 1. The top of the comment: the marker, the banner, the verdict, what was compared, with the
  // database and the folder the comment is about, and the warning boxes
  const place: CommentPlace = {
    database: record.database,
    folder: projectFolder(accepting.file)
  };
  const version = record.bflooVersion;
  const boxes = commentBoxes(record, compared.baseBranch);
  const head = [
    COMMENT_MARKER,
    bannerMarkdown(commentVerdict(record), version),
    '',
    verdictMarkdown(record, accepting.file, place),
    '',
    comparedMarkdown(record, compared, version, place),
    '',
    ...(boxes.length === 0 ? [] : [...boxes, ''])
  ];

  // 2. The groups, and what each dropdown draws from: the statements under their items, the
  // references the change adds, and the words "How it was run" is told
  const groups = commentItems(record, accepting);
  const dangers = groups.find((entry) => entry.group === 'danger')?.items ?? [];
  const statements = sqlStatements(extras.script ?? [], record.changes, groups);
  const added = record.references.filter((reference) => reference.added === true);
  const items = referenceItems(added);
  const unchanged = record.references.length - added.length;
  const runWords = { names: compared, notes, place };

  // 3. How many items each cut list holds
  const totals: CommentTotals = {
    sql: sqlUnitCount(statements),
    references: items.length,
    schemas: record.schemas.notCompared.length,
    tables: record.leftOut.length,
    danger: dangers.length,
    warning: itemsOf(groups, 'warning'),
    note: itemsOf(groups, 'note'),
    removed: itemsOf(groups, 'removed'),
    changed: itemsOf(groups, 'changed'),
    added: itemsOf(groups, 'added'),
    entries: entryTotal(accepting)
  };

  // 4. The whole text for a number of items shown of each cut list
  const inSummary = extras.summary === true;
  const draw = (shown: CommentTotals): string => {
    const lines = [
      ...head,
      ...groupLines(
        groups,
        version,
        shown,
        afterDangersLines(record, accepting, dangers, shown.entries, inSummary),
        extras.runUrl,
        inSummary
      ),
      COMMENT_RULE,
      '',
      ...sqlFold(statements, shown.sql, inSummary),
      ...referencesFold(items, unchanged, shown.references, extras.runUrl, inSummary),
      ...checkedFold(
        record,
        runWords,
        { schemas: shown.schemas, tables: shown.tables },
        extras.runUrl,
        inSummary
      )
    ];
    return `${lines.join('\n').trimEnd()}\n`;
  };

  // 5. Whole when it fits, else cut from the end until it does: the comment by characters, the
  // job summary by the bytes of the file
  if (inSummary) {
    const size = (shown: CommentTotals): number => Buffer.byteLength(draw(shown), 'utf8');
    return draw(cutToFit(totals, size, SUMMARY_MAX_BYTES));
  }
  return draw(cutToFit(totals, (shown) => draw(shown).length, COMMENT_MAX_CHARS));
}
