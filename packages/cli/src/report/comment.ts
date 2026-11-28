// The pull request comment, in Markdown, rendered from a review record in the design of the
// terminal's report (as of 2026-11-22): a heading with the verdict, the direction, the counts as a
// table, the findings (or the changes) grouped by table, the next step, and the rest collapsed.
// Under the direction come the schemas compared and not; after the next step, the references not
// checked, the changes and the tables not compared, each collapsed. Its words are the terminal's
// (`report/review-words.ts`, `finding-parts.ts`, `change-parts.ts`); here every name is in a code
// span and the marks are emoji

import { displayWidth } from '@bfloo/terminal';
import { plain } from '@bfloo/words';

import { type Accepting, NO_ACCEPTING } from '../acceptance/accepting.ts';
import { ACCEPTED_DANGERS_DOCS } from '../acceptance/constants.ts';
import { shortCommit } from '../lib/git.ts';
import { FINDINGS_DOCS } from '../review/constants.ts';
import { CODE_MARKS } from '../review/finding-marks.ts';
import { inlineCode } from '../review/inline-code.ts';
import type { AcceptedWay, ReviewRecord } from '../review/types.ts';
import { fileLines } from './accepting.ts';
import { imageNotUsedMarkdown } from './config-notes-markdown.ts';
import {
  ACCEPT_DANGER_FLAG,
  BLOCK_RESERVE_CHARS,
  COMMENT_CONTINUATION,
  COMMENT_MARKER,
  COMMENT_MARKS,
  COMMENT_MAX_CHARS,
  COMMENT_WRAP_WIDTH
} from './constants.ts';
import type { FindingGroup } from './finding-parts.ts';
import type { FooterNotes } from './footer.ts';
import type { TreeEntry } from './grouped-tree.ts';
import { codeFence, markdownText, markdownWords } from './markdown-words.ts';
import { wrappedMarkdown } from './markdown-wrap.ts';
import { placeOf } from './place.ts';
import { howMany, wordFor } from './plural.ts';
import { referenceItems } from './references-markdown.ts';
import { LEFT_OUT_INTRO, leftOutSentence } from './report-words.ts';
import { acceptedTally, branchNote, nextWords, verdictSentence } from './review-words.ts';
import { schemasMarkdown } from './schemas-markdown.ts';
import {
  checkedWords,
  notCheckedWords,
  replayedWords,
  reviewReferencesWords,
  submodulesWords
} from './scope-words.ts';
import { changeEntries, findingEntries } from './tree-entries.ts';

// One bullet of a list, wrapped, with the table it is under. Its fields: `key`, which table or enum
// type it is under, so a heading is shown when this changes; `heading`, that table's heading
// (`### `users``), shown once above the table's first bullet; and `lines`, the bullet's lines, the
// first with its `- `, the others under its text
interface Row {
  key: string;
  heading: string;
  lines: string[];
}

// The line that stands for the bullets a cut list leaves out
function moreLine(count: number): string {
  return `- and ${count} more, see the review record`;
}

// The line that stands for the references a cut list of them leaves out, saying the record holds
// every one (as of 2026-11-28)
function moreReferencesLine(count: number): string {
  return `- and ${count} more ${wordFor(count, 'reference')}, see the review record`;
}

// How many leading items fit in the room, with space kept for the "more" line when some are cut
function fitCount(items: string[], room: number, more: (count: number) => string): number {
  // 1. Everything fits
  const total = items.reduce((sum, item) => sum + item.length + 1, 0);
  if (total <= room) return items.length;

  // 2. The leading items that fit beside the "more" line (counted for all items: never too short)
  const limit = room - more(items.length).length - 1;
  let used = 0;
  let count = 0;
  for (const item of items) {
    used += item.length + 1;
    if (used > limit) break;
    count += 1;
  }
  return count;
}

// The items that fit in the room, then a "more" line for the rest when some were cut
function fitted(
  items: string[],
  room: number,
  more: (count: number) => string = moreLine
): string[] {
  const count = fitCount(items, room, more);
  if (count === items.length) return items;
  return [...items.slice(0, count), more(items.length - count)];
}

// The room left for items in the comment so far, with the given number of collapsed blocks still
// to come kept back
function roomLeft(lines: string[], blocks: number): number {
  return COMMENT_MAX_CHARS - (lines.join('\n').length + 1) - blocks * BLOCK_RESERVE_CHARS;
}

// A table or an enum type as the heading over its bullets: its name in a code span, an enum type
// after the word `type`, as the terminal's tree has it
function headingOf({ kind, name }: FindingGroup): string {
  return `### ${kind === 'type' ? 'type ' : ''}${inlineCode(name)}`;
}

// A row's words as one string: the plain text of its line (a row from the report's entries holds
// only text)
function textOf(entry: TreeEntry): string {
  return entry.text.filter((span) => typeof span === 'string').join('');
}

// An entry as a row: its bullet wrapped, under its table's heading
function rowOf(entry: TreeEntry, bullet: string): Row {
  return {
    key: `${entry.group.kind}:${entry.group.name}`,
    heading: headingOf(entry.group),
    lines: wrappedMarkdown(bullet, COMMENT_WRAP_WIDTH, COMMENT_CONTINUATION)
  };
}

// What a row says of what it is about under its table, bold in a code span with a colon after it;
// nothing for a row about the table itself, which the heading names
function aboutOf(entry: TreeEntry): string {
  return entry.object === null ? '' : `**${inlineCode(entry.object)}**: `;
}

// How a finding was accepted, said after its words: the file and the line of the entry (an earlier
// entry said `accepted earlier`) with the reason it gives, which is a person's text made safe, or
// the option that accepted it
function acceptedText(way: AcceptedWay): string {
  if (way.by === 'flag') return `, accepted by ${inlineCode(ACCEPT_DANGER_FLAG)}`;
  const { path, line, reason, new: fresh } = way.entry;
  return `, accepted${fresh ? '' : ' earlier'} in ${inlineCode(path)} line ${line}: “${markdownText(reason)}”`;
}

// A finding as a row: its mark, what it is about, its words, its code as a link to its section of
// the findings page (`docs`, from the record's findings), and how it was accepted when it was. A
// danger an entry nearly names has a note under its bullet (the tree's `after`), as a bullet of
// its own
function findingRow(entry: TreeEntry, docs: ReadonlyMap<string, string>): Row {
  // 1. The bullet
  const mark = COMMENT_MARKS[entry.mark ?? 'note'];
  const code = entry.code;
  const link =
    code === undefined ? '' : ` ([${code}](${docs.get(code) ?? `${FINDINGS_DOCS}#${code}`}))`;
  const way = entry.finding?.accepted ?? null;
  const row = rowOf(
    entry,
    `- ${mark} ${aboutOf(entry)}${textOf(entry)}${link}${way === null ? '' : acceptedText(way)}`
  );

  // 2. The notes under it, each wrapped as a bullet nested in it
  const notes = (entry.after ?? []).flatMap((line) => {
    const nested = wrappedMarkdown(
      `- ${markdownWords(line)}`,
      COMMENT_WRAP_WIDTH - 2,
      COMMENT_CONTINUATION
    );
    return nested.map((text) => `  ${text}`);
  });
  return { ...row, lines: [...row.lines, ...notes] };
}

// The lines that tell the reviewer what the pull request accepts, when it accepts anything: the
// dangers a new entry accepts, which this pull request decides, and apart from them those an
// entry from before it accepts, which only still hold. Each is left out when there is none
function reviewerLines(record: ReviewRecord): string[] {
  const { fresh, earlier } = acceptedTally(record);
  const accepts = `**This pull request accepts ${howMany(fresh, 'danger')}.** Approve it only if each reason holds.`;
  const before = `**${howMany(earlier, 'danger')} ${earlier === 1 ? 'is' : 'are'} accepted by an entry from before this pull request.** Check that ${earlier === 1 ? 'its' : 'their'} reason still holds for this change.`;
  return [
    ...(fresh === 0 ? [] : [...wrappedMarkdown(accepts, COMMENT_WRAP_WIDTH, ''), '']),
    ...(earlier === 0 ? [] : [...wrappedMarkdown(before, COMMENT_WRAP_WIDTH, ''), ''])
  ];
}

// The next step of a failed review, wrapped, and under it what goes into the file as a code block
// (the fence sets it apart, so no rules) and the link to how to accept a danger
function nextLinesOf(record: ReviewRecord, accepting: Accepting): string[] {
  // 1. Nothing to do after a pass
  const entries = accepting.entries;
  const next = nextWords(record, accepting.file, accepting.newFile, entries.length > 0);
  if (next === undefined) return [];

  // 2. The words, then the lines a person pastes into the file, each kept whole, and the link
  const words = wrappedMarkdown(`**Next:** ${markdownWords(next)}`, COMMENT_WRAP_WIDTH, '');
  if (entries.length === 0) return [...words, ''];
  return [
    ...words,
    '',
    ...codeFence(fileLines(entries, accepting.newFile), 'yaml'),
    '',
    `[How to accept a danger](${ACCEPTED_DANGERS_DOCS})`,
    ''
  ];
}

// A change as a row: its sign in a code span, what it is about, and its words
function changeRow(entry: TreeEntry): Row {
  const sign = entry.sign === undefined ? '' : `${inlineCode(entry.sign)} `;
  return rowOf(entry, `- ${sign}${aboutOf(entry)}${textOf(entry)}`);
}

// What the run checked and what it did not, as one italic line under the counts, wrapped as the
// comment's lines are (as of 2026-11-23): the terminal's two sentences, which the footer says too,
// and last the one that says which PostgreSQL the replay ran on. A repository with git submodules
// has the footer's warning under them, as an italic line of its own after a blank line, its mark
// the comment's (as of 2026-11-23). The version says where its major came from when it was not the
// default, and the image the config gave, in the footer's words (as of 2026-11-28). Last, as a
// paragraph of its own, the note of an image the config names that the run did not use
function scopeLines(record: ReviewRecord, notes: FooterNotes): string[] {
  const replayed = replayedWords(record.engineVersion, notes.source, notes.image);
  const text = `_${plain(checkedWords())} ${plain(notCheckedWords())} ${plain(replayed)}_`;
  const warnings = [
    ...(record.submodules
      ? [
          wrappedMarkdown(
            `_${COMMENT_MARKS.warn} ${plain(submodulesWords())}_`,
            COMMENT_WRAP_WIDTH,
            ''
          )
        ]
      : [])
  ];
  const imageNotUsed =
    notes.imageNotUsed === undefined ? [] : [imageNotUsedMarkdown(notes.imageNotUsed)];
  return [
    ...wrappedMarkdown(text, COMMENT_WRAP_WIDTH, ''),
    ...[...warnings, ...imageNotUsed].flatMap((paragraph) => ['', ...paragraph])
  ];
}

// The rows as lines: each table's heading, a blank line, its bullets, a blank line after the last.
// Only the leading rows that fit the room are kept, and a "more" line counts the rest
function listLines(rows: Row[], room: number): string[] {
  // 1. What each row costs: its lines, and the heading when it starts its table
  const costs = rows.map((row, at) => {
    const starts = rows[at - 1]?.key !== row.key;
    return row.lines.reduce(
      (sum, line) => sum + line.length + 1,
      starts ? row.heading.length + 3 : 0
    );
  });

  // 2. How many leading rows fit, with space kept for the "more" line when some are cut
  const total = costs.reduce((sum, cost) => sum + cost, 0);
  const limit = total <= room ? total : room - moreLine(rows.length).length - 1;
  let used = 0;
  let count = 0;
  for (const cost of costs) {
    used += cost;
    if (used > limit) break;
    count += 1;
  }

  // 3. The kept rows under their headings, then the count of the rest
  const lines: string[] = [];
  rows.slice(0, count).forEach((row, at) => {
    if (rows[at - 1]?.key !== row.key) {
      if (at > 0) lines.push('');
      lines.push(row.heading, '');
    }
    lines.push(...row.lines);
  });
  if (count < rows.length) lines.push(moreLine(rows.length - count));
  return [...lines, ''];
}

// A collapsed block: the summary line, a blank line (so the list renders as Markdown), the lines
function details(summary: string, lines: string[]): string[] {
  return ['<details>', `<summary>${summary}</summary>`, '', ...lines, '</details>', ''];
}

// The first line of the comment after its marker: the mark of the outcome (a warning for a pass
// that accepted dangers, the terminal's yellow), the command, the outcome, and the verdict's
// sentence, which the terminal's verdict line says too
function headingLine(record: ReviewRecord): string {
  const passMark = record.counts.accepted > 0 ? COMMENT_MARKS.warn : COMMENT_MARKS.ok;
  const mark = record.outcome === 'failed' ? COMMENT_MARKS.fail : passMark;
  return `## ${mark} bfloo review: ${record.outcome}: ${markdownWords(verdictSentence(record))}`;
}

// A commit's short form as the direction shows it: plain, as git writes it; a commit that is not
// hexadecimal (a record from elsewhere) is put in a code span, so nothing in it reaches the page
function commitText(commit: string): string {
  const short = shortCommit(commit);
  return /^[0-9a-f]+$/i.test(short) ? short : inlineCode(short);
}

// One end of the direction as `placeOf` says it (as of 2026-11-23): a name in a code span and its
// commit after it; the short hash alone, in a code span, when the name is that hash
function placeMarkdown(name: string, commit: string): string {
  const place = placeOf(name, commit);
  return place.commit === undefined
    ? inlineCode(place.name)
    : `${inlineCode(place.name)} ${commitText(place.commit)}`;
}

// The direction: the base's name and the merge base's commit, an arrow, the head's name and commit,
// then the note saying the head branched off the base, as the terminal's direction says it
function directionMarkdown(record: ReviewRecord, headName: string): string[] {
  const from = placeMarkdown(record.base.ref, record.base.commit);
  const to = placeMarkdown(headName, record.head.commit);
  return [`${from} → ${to}`, '', `_${branchNote(headName, record.base.ref, inlineCode)}_`];
}

// The counts as a one-row table, a zero shown as 0 and the dangers followed by how many were
// accepted when any were, its cells padded so the source lines up
function countsTable(record: ReviewRecord): string[] {
  const { danger, warning, note, accepted } = record.counts;
  const columns = [
    ['Changes', `${record.changes.length}`],
    [
      `${COMMENT_MARKS.fail} Dangers`,
      accepted > 0 ? `${danger} (${accepted} accepted)` : `${danger}`
    ],
    [`${COMMENT_MARKS.warn} Warnings`, `${warning}`],
    [`${COMMENT_MARKS.note} Notes`, `${note}`]
  ] as const;

  // Each column as wide as the wider of its heading and its count, as the emoji in a heading are
  // drawn (a cross is two columns wide)
  const widths = columns.map(([title, count]) =>
    Math.max(displayWidth(title), displayWidth(count))
  );
  const row = (cells: string[]) =>
    `| ${cells.map((cell, at) => cell + ' '.repeat((widths[at] ?? 0) - displayWidth(cell))).join(' | ')} |`;
  return [
    row(columns.map(([title]) => title)),
    `| ${widths.map((width) => '-'.repeat(width)).join(' | ')} |`,
    row(columns.map(([, count]) => count))
  ];
}

/**
 * Renders the pull request comment from a record, in the design of the terminal's report. Its
 * first line is `COMMENT_MARKER`, so a later run edits this comment instead of adding another.
 * Then, each part a blank line apart:
 *
 * - the heading, `## ❌ bfloo review: failed: 1 danger blocks this pull request`: the verdict's
 *   mark, `bfloo review`, the outcome and the terminal's verdict sentence (`verdictSentence`);
 * - the direction, `` `main` 6d062a8 → `drop-nickname` 751f309 ``, and the note that the head
 *   branched off the base;
 * - the schemas (`schemasMarkdown`, as of 2026-11-28): `**Schemas compared (2):** `public` · `app`
 *   _(bfloo/config.yaml)_`, a schema in no database marked `` `pubic` ⚠️ _in no database_ ``,
 *   then, after a blank line, the italic `_Schemas not compared (8): `auth` · `extensions` · …_`,
 *   and, under them, a warning line for each schema in no database and the link to the config's
 *   page once;
 * - the counts as a one-row table, a zero shown as 0, and under it one italic line saying what was
 *   checked and what was not (`_Checked: tables, columns, constraints, indexes and enum types. Not
 *   checked: views, functions, triggers, sequences, policies, roles, grants and rows. Replayed on
 *   PostgreSQL 16.11._`, wrapped, as of 2026-11-23), and for a repository with git submodules, a
 *   blank line and a second italic line, `_⚠️ this repository has git submodules; the replay does
 *   not check them out, so migrations inside one are not run_` (as of 2026-11-23);
 * - the findings grouped by table (`### `users``), the tables holding a danger first, then a
 *   warning, then only notes, and within a table the gravest first, as the terminal's tree orders
 *   them; each a bullet with its mark, what it is about in bold, the terminal's words for it, and
 *   its code linked to its section of the findings page. With no findings, the changes the same
 *   way, with their signs; with neither, `No schema changes.`;
 * - when a new entry accepted a danger, `**This pull request accepts 1 danger.** Approve it only if
 *   each reason holds.`, counting only the new entries' dangers; and when an entry from before the
 *   pull request accepted one, `**1 danger is accepted by an entry from before this pull request.**
 *   Check that its reason still holds for this change.` (`are` and `their` for several);
 * - on a failed review, `**Next:**` and the terminal's next step (`fix the danger, or accept it:
 *   add this entry to `bfloo/accepted-dangers.yaml`.`, or `create `bfloo/accepted-dangers.yaml`
 *   with these lines.` when the head commit holds no such file), followed, when there are entries
 *   to paste, by a fenced `yaml` block holding exactly what goes into the file (the entries two
 *   spaces in; for a new file `dangers:` first) and a line `[How to accept a danger](<the
 *   page>)`; no rules, the fence sets it apart (as of 2026-11-24);
 * - the references not checked (as of 2026-11-28): the ones the change adds, in a closed
 *   `<details>` under the terminal's heading, a nested list of them by what they refer to; with
 *   none added and some unchanged, the heading alone in italic;
 * - every change, by table, collapsed, when there are findings above it; and the tables not
 *   compared (`Tables not compared (N)`), collapsed.
 *
 * A danger the project's file accepts (as of 2026-11-23) changes the rest: the heading has the
 * mark `⚠️` and says `passed: 1 danger accepted` (`acceptedWords` says earlier entries too; a
 * failed review keeps its `❌`); the dangers count reads `1 (1 accepted)`; the danger's bullet
 * ends with `, accepted in `<path>` line N: “<reason>”` (`accepted earlier in` for an earlier
 * entry), the reason made safe for Markdown (`markdownText`: one line, nothing in it opens a
 * span, a tag or a link, and a mention is in a code span so it pings no one); and a danger an
 * entry nearly names, or an entry for another database names exactly, has the terminal's note as
 * a bullet under its own. The
 * terminal's hint that the file has changes not committed is not in the comment, which is of the
 * commit. The closing lines count every accepted danger,
 * including any whose bullet was cut for room; the review record holds them all.
 *
 * Every name and type a team wrote is in a code span, so none can break the comment or add HTML.
 * A bullet is wrapped at `COMMENT_WRAP_WIDTH` with two spaces under its text.
 *
 * The body stays within `COMMENT_MAX_CHARS`, as GitHub refuses a longer one. The marker, heading,
 * direction, counts and next step always stay, and so do the schemas lines, the warning lines under
 * them and the image note, a long list of them wrapped, never cut. The findings come first, the
 * gravest first, and are cut if they alone are too many; the changes, then the tables not
 * compared, then the references (drawn above the changes, but fitted last) fill what room is left.
 * A list that is cut ends with `- and N more, see the review record`, and the references' with
 * `- and N more references, see the review record`.
 *
 * @param record - The review record.
 * @param headName - The name to show for the head: the current branch for a head given as `HEAD`,
 * as the terminal shows it; left out: the head's ref as typed.
 * @param accepting - What is told of the project's accepted dangers beyond the record, see
 * {@link Accepting}; its file is a path from the repository's root, which a project in a
 * subfolder has (`apps/api/bfloo/accepted-dangers.yaml`).
 * @param notes - What the run adds beyond the record (as of 2026-11-25): where the PostgreSQL
 * major came from, said in parentheses after the version, and the image the config gave, said
 * after it ({@link FooterNotes}, of which the comment takes `source`, `image` and `imageNotUsed`,
 * the last as a note line of its own after the scope lines, as of 2026-11-28; the other lines
 * after the footer are the terminal's alone); left out: none.
 * @returns The comment's Markdown, ending with a newline.
 */
export function commentOf(
  record: ReviewRecord,
  headName: string = record.head.ref,
  accepting: Accepting = NO_ACCEPTING,
  notes: FooterNotes = {}
): string {
  // 1. The marker, the heading, the direction, the schemas compared and the counts
  const schemas = schemasMarkdown(record.schemas);
  const lines = [
    COMMENT_MARKER,
    headingLine(record),
    '',
    ...directionMarkdown(record, headName),
    '',
    ...(schemas.length === 0 ? [] : [...schemas, '']),
    ...countsTable(record),
    '',
    ...scopeLines(record, notes),
    ''
  ];

  // 2. What is left to say after the list: what the pull request accepts, the next step with the
  // entries to paste, then the collapsed blocks. With findings the changes are collapsed; with
  // none they are the list, so no block repeats them
  const nextLines = [...reviewerLines(record), ...nextLinesOf(record, accepting)];
  const findings = record.findings.length > 0;
  const added = record.references.filter((reference) => reference.added === true);
  const changesBlock = findings && record.changes.length > 0;
  const blocks = [added.length > 0, changesBlock, record.leftOut.length > 0].filter(Boolean).length;

  // 3. The findings, or the changes when there are none, or why there is nothing to list
  if (record.changes.length === 0 && !findings) {
    lines.push('No schema changes.', '');
  } else {
    const docs = new Map(record.findings.map((found) => [found.code, found.docs]));
    const rows = findings
      ? findingEntries(record.findings, {
          file: accepting.file,
          nearMisses: accepting.nearMisses,
          skipped: accepting.skipped,
          marks: CODE_MARKS
        }).map((entry) => findingRow(entry, docs))
      : changeEntries(record.changes, CODE_MARKS).map(changeRow);
    const room = roomLeft(lines, blocks) - nextLines.join('\n').length - 1;
    lines.push(...listLines(rows, room));
  }
  lines.push(...nextLines);

  // 4. Every change, collapsed, as many as the room holds: fitted before the references, which
  // are drawn above it, so a long list of them never leaves the changes one row (as of 2026-11-28)
  const changesLines: string[] = [];
  if (changesBlock) {
    const rows = changeEntries(record.changes, CODE_MARKS).map(changeRow);
    changesLines.push(
      ...details(`All changes (${record.changes.length})`, listLines(rows, roomLeft(lines, blocks)))
    );
  }

  // 5. What the snapshots left out, collapsed, as many as the room holds, with the references'
  // room kept back
  const leftOutLines: string[] = [];
  if (record.leftOut.length > 0) {
    const out = record.leftOut.map((item) =>
      wrappedMarkdown(`- ${leftOutSentence(item)}`, COMMENT_WRAP_WIDTH, COMMENT_CONTINUATION).join(
        '\n'
      )
    );
    const shown = fitted(out, roomLeft([...lines, ...changesLines], added.length > 0 ? 2 : 1));
    leftOutLines.push(
      ...details(`Tables not compared (${record.leftOut.length})`, [
        LEFT_OUT_INTRO,
        '',
        ...shown,
        ''
      ])
    );
  }

  // 6. The references not checked (as of 2026-11-28): the ones the change adds, collapsed, as many
  // as the room left by the blocks below holds and the rest counted, under the heading the
  // terminal's footer has; with none added, the heading alone, in italic
  const unchanged = record.references.length - added.length;
  const referencesWords = plain(reviewReferencesWords(added.length, unchanged));
  const referencesLines: string[] = [];
  if (added.length > 0) {
    const room = roomLeft([...lines, ...changesLines, ...leftOutLines], 1);
    const shown = fitted(referenceItems(added), room, moreReferencesLine);
    referencesLines.push(...details(referencesWords, [...shown, '']));
  } else if (unchanged > 0) {
    referencesLines.push(`_${referencesWords}_`, '');
  }

  // 7. The blocks in the order they are read: the references, the changes, what was left out
  lines.push(...referencesLines, ...changesLines, ...leftOutLines);
  return `${lines.join('\n').trimEnd()}\n`;
}
