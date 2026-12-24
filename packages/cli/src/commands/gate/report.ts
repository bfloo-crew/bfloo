// What `bfloo gate` shows, pure: the verdict, which way the gate looked (the target against the
// deployed commit, and the deployed commit against the head), the counts, the drift as a tree by
// table, the findings (or, with none, the changes) as a tree by table, the rows the gate counted of
// the target for them, what to do next, and the tables left out and the file written, each part
// under the verdict as the design draws it. The pieces it shares with `bfloo review` are in
// `report/`. The unit spec checks it whole

import type { Label } from '@bfloo/terminal';
import { asCommand, asPath, say } from '@bfloo/words';

import { type Accepting, NO_ACCEPTING } from '../../acceptance/accepting.ts';
import { narrowingOfFacts } from '../../findings/type-changes.ts';
import { commitWords, shortCommit } from '../../lib/git.ts';
import { directionLines } from '../../output/direction.ts';
import { hung } from '../../output/layout.ts';
import { nextStep } from '../../output/next-step.ts';
import { mark } from '../../output/spans.ts';
import type { ExitCode, Line, Text } from '../../output/types.ts';
import { verdictLine } from '../../output/verdict.ts';
import { acceptingAdvice, uncommittedNote } from '../../report/accepting.ts';
import { assembled, type FlushLine } from '../../report/assemble.ts';
import { gateMajorNoteLine, schemaTypoLines } from '../../report/config-notes.ts';
import { SHOWN_FINDINGS } from '../../report/constants.ts';
import { recordCounts } from '../../report/counts.ts';
import { emptyBaseLines } from '../../report/empty-base.ts';
import { findingsLink } from '../../report/findings-link.ts';
import { type FooterNotes, reportFooter } from '../../report/footer.ts';
import { listed } from '../../report/listing.ts';
import { mergedMigrationsClause, mergedMigrationsLines } from '../../report/merged-migrations.ts';
import { placeOf } from '../../report/place.ts';
import { howMany } from '../../report/plural.ts';
import { gateReferencesLines } from '../../report/references-lines.ts';
import { acceptedWords } from '../../report/review-words.ts';
import { schemasLines } from '../../report/schemas-block.ts';
import type { GateMajorNote } from '../../report/scope-words.ts';
import { changeEntries, driftEntries, findingEntries } from '../../report/tree-entries.ts';
import type { GateRecord } from '../../review/types.ts';
import type { CountedRows } from '../../rows/count.ts';
import { failsMigration } from '../../rows/fails-migration.ts';
import { sequenceSetting } from '../../rows/identity-sequence.ts';
import { SHOWN_DRIFT } from './constants.ts';
import { rowsLines } from './rows-block.ts';

// How many danger findings neither the file nor `--accept-danger` let through
function refusedDangers(record: GateRecord): number {
  return record.counts.danger - record.counts.accepted;
}

// How many of the record's counts say the migration fails (`failsMigration`), as of 2026-12-18
function failingCounts(record: GateRecord): number {
  return record.findings.filter((finding) => failsMigration(finding)).length;
}

// Whether any count that says the migration fails found rows it fails on, and not only an identity
// column's sequence outside its new type
function anyRowFails(record: GateRecord): boolean {
  return record.findings.some(
    (finding) => failsMigration(finding) && (finding.rows?.count ?? 0) > 0
  );
}

// What the counts say of a pass whose migration fails on the target as it is now: `the migration
// fails unless it changes rows in production first (2 counts)`. The gate counts before the
// migration runs and cannot see that it changes those rows itself, so the sentence keeps to that
// condition. It names what fails: rows, a sequence or sequences, and, when both do, rows and a
// sequence (`rows and sequences` for several; as of 2026-12-23)
function failureSentence(record: GateRecord): string {
  // 1. The sequences outside their types, which are named by how many there are
  const failing = failingCounts(record);
  const outside = sequenceSettings(record).length;
  const sequences = outside === 1 ? 'a sequence' : 'sequences';

  // 2. What fails: rows, sequences, or both
  const what = !anyRowFails(record) ? sequences : outside === 0 ? 'rows' : `rows and ${sequences}`;
  return `the migration fails unless it changes ${what} in ${record.environment} first (${howMany(failing, 'count')})`;
}

// The sentence of the verdict: what blocks the deploy, or that nothing does, or, for a pass that
// accepted dangers, how many were and how many by an earlier entry (`acceptedWords`); a pass whose
// counts say the migration fails says so after those words, as the gate still lets it through; and
// a pass that removes or edits a merged migration ends with how many (as of 2026-12-23)
function verdictSentence(record: GateRecord): Line {
  // 1. A pass: nothing blocks it, or the dangers that were accepted are counted, and then the
  // counts that say the migration fails, when there are any, and the merged migrations touched
  if (record.outcome === 'passed') {
    const failing = failingCounts(record);
    const accepted = record.counts.accepted === 0 ? [] : acceptedWords(record);
    const nothing = accepted.length === 0 && failing === 0 ? ['nothing blocks this deploy'] : [];
    const merged = mergedMigrationsClause(record.run);
    return [
      ...nothing,
      ...accepted,
      ...(failing === 0 ? [] : [`${accepted.length === 0 ? '' : ' · '}${failureSentence(record)}`]),
      ...(merged === '' ? [] : [merged])
    ];
  }

  // 2. A block: the drift, the dangers not accepted, or both
  const refused = refusedDangers(record);
  const dangers = `${howMany(refused, 'danger')} ${refused === 1 ? 'is' : 'are'} not accepted`;
  if (record.drift.length === 0) return [dangers];
  return refused > 0
    ? [`${record.environment} has drifted, and ${dangers}`]
    : [`${record.environment} has drifted from what ${shortCommit(record.deployed.ref)} deploys`];
}

// The verdict's label: blocked in red, passed in green, and passed in yellow when dangers were
// accepted, a count says the migration fails or a merged migration was removed or edited, as it is
// a pass someone should know the cost of
function verdictLabel(record: GateRecord): Label {
  if (record.outcome === 'blocked') return { label: 'blocked', tone: 'red' };
  const costly =
    record.counts.accepted > 0 ||
    failingCounts(record) > 0 ||
    mergedMigrationsClause(record.run) !== '';
  return { label: 'passed', tone: costly ? 'yellow' : 'green' };
}

// Which way the gate looked: the target against the deployed commit, with how many differences at
// the right, or that there is none in what was checked (as of 2026-12-23: a function made by hand
// is not looked for, so `no drift` alone would claim too much), and the deployed commit against
// the head
function direction(record: GateRecord, headName: string): Line[] {
  const deployed = placeOf(record.deployed.ref, record.deployed.commit);
  const drift = record.drift.length;
  return [
    ...directionLines({
      from: { name: record.environment },
      to: deployed,
      kind: drift > 0 ? 'drift' : 'match',
      right:
        drift > 0
          ? [mark('fail'), ` ${howMany(drift, 'difference')}`]
          : [mark('ok'), ' no drift in what was checked']
    }),
    ...directionLines({
      from: deployed,
      to: placeOf(headName, record.head.commit),
      kind: 'change'
    })
  ];
}

// A bold heading over a part of the report
function heading(text: string): Line {
  return [{ text, style: 'heading' }];
}

// The drift under its heading, as a tree by table, the first ones and how many more there are;
// nothing when the target is what the deployed commit makes. `recorded` is whether the run writes
// the record, which the line for the rest then says holds them (as of 2026-12-23)
function driftPart(record: GateRecord, recorded: boolean): Line[] {
  if (record.drift.length === 0) return [];
  return [
    heading(`Drift on ${record.environment}`),
    ...listed(driftEntries(record.drift, record.environment), SHOWN_DRIFT, 'difference', recorded)
  ];
}

// The findings as a tree by table, or with none the changes the same way, under a heading only
// when the drift is shown above them: alone they need none, as in a review. With drift and no
// changes, nothing: the counts line has said it. `recorded` is as in `driftPart`
function findingsPart(record: GateRecord, accepting: Accepting, recorded: boolean): Line[] {
  const drifted = record.drift.length > 0;
  if (record.findings.length > 0) {
    return [
      ...(drifted ? [heading('Findings')] : []),
      ...listed(
        findingEntries(record.findings, {
          via: 'gate',
          file: accepting.file,
          nearMisses: accepting.nearMisses,
          deployed: commitWords(record.deployed.ref, record.deployed.commit),
          skipped: accepting.skipped
        }),
        SHOWN_FINDINGS,
        'finding',
        recorded
      )
    ];
  }
  if (record.changes.length === 0) return [];
  return [
    ...(drifted ? [heading('Changes')] : []),
    ...listed(changeEntries(record.changes), SHOWN_FINDINGS, 'change', recorded)
  ];
}

// How each identity column whose sequence is outside its new type, among the counts that say the
// migration fails, is to be set (as of 2026-12-20): `lower` when the sequence is above the type,
// `higher` when it is below; none when no sequence is outside its type
function sequenceSettings(record: GateRecord): ('lower' | 'higher')[] {
  return record.findings
    .filter((finding) => failsMigration(finding))
    .flatMap(({ rows, facts }) => {
      const value = rows?.sequenceValue ?? null;
      return value === null ? [] : [sequenceSetting(value, narrowingOfFacts(facts))];
    });
}

// What is to be set of the sequences outside their types, as the words name it: `the sequence` or
// `the sequences`, and `lower` when all are above their type, `higher` when all are below it, and
// `to values that fit` when both
function sequencesToSet(settings: readonly ('lower' | 'higher')[]): { noun: string; way: string } {
  const noun = settings.length === 1 ? 'the sequence' : 'the sequences';
  if (settings.every((setting) => setting === 'lower')) return { noun, way: 'lower' };
  if (settings.every((setting) => setting === 'higher')) return { noun, way: 'higher' };
  return { noun, way: 'to values that fit' };
}

// What the next step of a pass whose counts say the migration fails says (as of 2026-12-23): that
// there is nothing to do if the migration changes the rows counted first, and else what to change:
// the rows, and, for each identity column whose sequence is outside its new type, the sequence,
// lower or higher, which the migration can do first instead (`sequencesToSet`). It ends with why
// the gate does not know: it counts before the migration runs, and does not block on rows
function rowsStep(record: GateRecord): string {
  // 1. The sequences that are to be set, and whether any row fails
  const settings = sequenceSettings(record);
  const rowsFail = anyRowFails(record);
  const wait =
    'The gate counts before the migration runs, and does not block on rows in this version.';

  // 2. No sequence: the rows alone
  if (settings.length === 0) {
    return `if your migration changes these rows first, there is nothing to do. If not, change them, or make the migration do it. ${wait}`;
  }

  // 3. A sequence, set as it needs, with the rows when some fail
  const { noun, way } = sequencesToSet(settings);
  const first = `your migration sets ${noun} ${way} first`;
  const set = `set ${noun} ${way}`;
  if (!rowsFail) {
    return `if ${first}, there is nothing to do. If not, ${set}, or make the migration do it. ${wait}`;
  }
  return `if your migration changes these rows and sets ${noun} ${way} first, there is nothing to do. If not, change the rows and ${set}, or make the migration do both. ${wait}`;
}

// The warning above the next step of a gate that is blocked by dangers nothing accepts, when its
// counts also say the migration fails (as of 2026-12-23): accepting lets the gate pass, and the
// migration still fails unless it changes the rows counted, or sets the sequences, first. The mark
// is a warning's and the words carry on under their own start when wrapped
function stillFailsLine(record: GateRecord): Line {
  // 1. What the migration has to do first: the rows, the sequences, or both (the rows when no
  // sequence is outside its type, as the next step of a pass says it)
  const settings = sequenceSettings(record);
  const first = [
    ...(anyRowFails(record) || settings.length === 0 ? ['changes the rows counted above'] : []),
    ...(settings.length === 0 ? [] : [`sets ${sequencesToSet(settings).noun}`])
  ].join(' and ');

  // 2. The warning
  return hung(
    [mark('warn'), ' '],
    [`Accepting lets the gate pass, but the migration still fails unless it ${first} first`]
  );
}

// Whether the gate counted a danger that nothing accepts at 0 rows and found nothing else in the
// count (as of 2026-12-23): the count was made, no row fails, no row is changed (rounded or with
// trailing spaces cut) and no sequence is outside its type, so the 0 is a clean one
function anyRefusedDangerAtZero(record: GateRecord): boolean {
  return record.findings.some(
    ({ severity, accepted, rows }) =>
      severity === 'danger' &&
      accepted === null &&
      rows !== null &&
      rows.notCounted === null &&
      rows.count === 0 &&
      (rows.changed ?? 0) === 0 &&
      rows.sequenceValue === null
  );
}

// The note above the next step of a gate that is blocked by dangers nothing accepts, with no count
// that says the migration fails and a refused danger counted at 0 (as of 2026-12-23): a count of 0
// is not a promise, as rows can change before the migration runs. The mark is a note's and the
// words carry on under their own start when wrapped, as in `emptyBaseLines`
function zeroCountNote(): Line {
  return hung(
    [mark('note'), ' '],
    ['A danger blocks even when its count is 0: rows can change before the migration runs']
  );
}

// What to do and where each finding is told: the next step when it is blocked (the drift's when
// there is drift, which nothing lets through, and which may be a wrong `--deployed`, so it says
// what that is; else the danger's, with the entries to paste under it, with the way at deploy and
// the link to how to accept a danger: `acceptingAdvice`), or, for a pass whose counts say the
// migration fails, to change those rows (as of 2026-12-18), and a link to the page that tells every
// finding when there is any
function advice(record: GateRecord, accepting: Accepting): (Line | FlushLine)[] {
  const refused = refusedDangers(record);
  const next: (Line | FlushLine)[] = [];
  if (record.drift.length > 0) {
    const { environment, deployed } = record;
    next.push(
      nextStep([
        `put ${environment} right, or deploy what it holds. Nothing lets drift through. `,
        `If ${environment} is not at ${commitWords(deployed.ref, deployed.commit)}, `,
        'give the commit deployed there with ',
        asCommand('--deployed'),
        '.'
      ])
    );
  } else if (refused > 0) {
    // Accepting lets the gate pass but not the migration, when the counts say it fails
    if (failingCounts(record) > 0) next.push(stillFailsLine(record));
    else if (anyRefusedDangerAtZero(record)) next.push(zeroCountNote());
    next.push(...acceptingAdvice('gate', refused, accepting, record.bflooVersion));
  } else if (record.outcome === 'passed' && failingCounts(record) > 0) {
    next.push(nextStep([rowsStep(record)]));
  }
  return [...next, ...(record.findings.length > 0 ? [findingsLink(record.bflooVersion)] : [])];
}

/**
 * Renders what a gate found as a person reads it, on a terminal or in a pipe: the verdict line
 * (`bfloo gate`, `blocked` or `passed`, and one sentence: the drift, the dangers not accepted, that
 * nothing blocks, or, for a pass that accepted dangers, how many (`2 dangers accepted`, and `, 1 of
 * them earlier` for those by an entry the commit deployed already held; as of 2026-11-24 neither
 * the file nor `--accept-danger` is named: the rows say it); a pass with counts that say the
 * migration fails (`failsMigration`, as of 2026-12-18) says `the migration fails unless it changes
 * rows in production first (2 counts)` (as of 2026-12-23, `a sequence` or `sequences` in place of
 * `rows` when no row fails, `rows and a sequence` when a row and a sequence do, `rows and
 * sequences` for several) in place of `nothing blocks this deploy`, or after the dangers accepted,
 * `1 danger accepted · the migration fails unless it changes rows in production first (1 count)`,
 * and its label is yellow, as the gate still passes; a pass that removes or edits a merged migration
 * is yellow too, and its sentence ends with how many, `; 1 merged migration removed`, as of
 * 2026-12-23), under it, each part moved in two spaces and set apart by a blank line:
 *
 * - the direction, two lines: the target against the deployed commit (`production ≠ main
 *   ea37cc3` and the number of differences at the right, or `production matches main ea37cc3` and
 *   `✓ no drift in what was checked`, as of 2026-12-23), then the deployed commit against the head,
 *   an arrow between;
 * - when the deployed commit has no migrations yet and was taken as an empty database, a note
 *   line (`emptyBaseLines`, as of 2026-12-23): `• main has no migrations yet: compared with an
 *   empty database`, naming the deployed commit as the other lines do, outside the counts;
 * - the Schemas block (`schemasLines`, as of 2026-11-28), as a review's, and under it a line for
 *   each listed schema that is in no database (`schemaTypoLines`), outside the counts;
 * - the migrations of the deployed commit that the head removed or edited, as a review's, each
 *   warning ending `The next gate can then report drift.` (`mergedMigrationsLines`, as of
 *   2026-12-23), outside the counts;
 * - the counts: the changes and each severity, a zero dim, the dangers saying how many were
 *   accepted when any were;
 * - the drift, under the heading `Drift on <environment>`, as a tree by table: each difference
 *   marked as a failure, in words saying which side has what (the first {@link SHOWN_DRIFT}, the
 *   rest counted: `and 2 more differences: --record <file> writes them all`, or, when the run
 *   writes the record, `and 2 more differences: the record holds them all`, as of 2026-12-23, as
 *   for the findings and the changes);
 * - the findings as a tree by table as a review's, an accepted danger's words ending in
 *   `(accepted, <file>:<line>)`, `(accepted earlier, <file>:<line>)` with a note under its row for
 *   an entry the commit deployed already held (as of 2026-11-23), or `(accepted,
 *   --accept-danger)`, a type change an entry matched by its final type alone ending `(accepted
 *   by its final type, <file>:<line>; the entry says from bigint)` (`accepted earlier by its
 *   final type` with the note for an earlier entry; as of 2026-11-23), and a danger no entry
 *   accepts that one nearly names with a note under its row (the first {@link SHOWN_FINDINGS},
 *   the rest counted); a near miss on a name reads `<file>:<line> accepts it as nickname; the
 *   commit deployed, main 35e3b30, has it as nick: accept it under that name for this deploy`
 *   (the deployed commit as `commitWords` names it), one on `to` as a review's; with no
 *   findings, the changes as a tree by table. Under a heading, `Findings` or `Changes`, only
 *   when the drift is shown too;
 * - the rows the gate counted of the target for the findings it counted, under the heading `Rows
 *   in production` (the environment's name), a line for each in the findings' order, with the
 *   number found or why none was counted (`rowsLines`, as of 2026-12-10); nothing when no finding
 *   was counted, as with `--no-rows`;
 * - a danger no entry accepts that an entry for another database names, on every key the run
 *   compares, has a note under its row saying which entry, for which database, and which
 *   database the gate checks (as of 2026-11-23);
 * - when the head is the commit checked out and the file in the working folder differs from the
 *   commit's, a note line above the next step, or the link, saying the gate reads the commit (as
 *   of 2026-11-23);
 * - when it passes with counts that say the migration fails, the next step (as of 2026-12-18, in
 *   these words as of 2026-12-23) `if your migration changes these rows first, there is nothing to
 *   do. If not, change them, or make the migration do it. The gate counts before the migration
 *   runs, and does not block on rows in this version.`; with an identity column's sequence
 *   outside its new type (as of 2026-12-20), `if your migration changes these rows and sets the
 *   sequence lower first, there is nothing to do. If not, change the rows and set the sequence
 *   lower, or make the migration do both.` when rows fail too, `if your migration sets the
 *   sequence lower first, there is nothing to do. If not, set the sequence lower, or make the
 *   migration do it.` when none does (`the sequences` for several, `higher` when all are below
 *   their type, `to values that fit` when some are above and some below), then the same last
 *   sentence;
 * - when it is blocked by dangers nothing accepts and its counts say the migration fails too, with
 *   no drift (as of 2026-12-23), one line above the next step, with the warning mark: `⚠
 *   Accepting lets the gate pass, but the migration still fails unless it changes the rows
 *   counted above first` (`sets the sequence first` for a sequence outside its type, both joined
 *   by `and` when both fail); the verdict, the counts and the exit code are as they were;
 * - when it is blocked by dangers nothing accepts, with no drift and no count that says the
 *   migration fails, and a danger no entry accepts was counted at 0 rows (a count that was made,
 *   with no row changed and no sequence outside its type; as of 2026-12-23), a note line in that
 *   place, hung under its own text: `• A danger blocks even when its count is 0: rows can change
 *   before the migration runs`;
 * - when it is blocked, the next step (for drift: put the target right, or deploy what it holds,
 *   and, if the target is not at the commit `--deployed` names, give the commit deployed there
 *   with `--deployed`, naming the environment, the ref and its short commit (as of 2026-11-23);
 *   for dangers, as of 2026-11-24: fix them, or accept them by adding the entries to the file in
 *   a pull request, or creating it with these lines when the head commit has none; then, after a
 *   blank line, between two dim rules, the entries as the file holds them (two spaces in, no
 *   bars, never wrapped, `dangers:` first at column 0 for a new file), a blank line, the way at
 *   deploy (`bfloo gate --accept-danger`) and the link to how to accept a danger), and when
 *   there is a finding, the link to the page that tells each;
 * - the footer, dim, in groups a blank line apart (as a review's, as of 2026-11-28): the warning of
 *   git submodules when the repository has any (as of 2026-11-23), that of a checkout that stores a
 *   git token (`FooterNotes.tokenStored`, as of 2026-12-24) and which PostgreSQL the replay ran on;
 *   the references not checked, every reference of the replayed head with the total in the heading
 *   (`gateReferencesLines`); the tables left out; what was checked and what was not (as a
 *   review's, as of 2026-11-23); and where the record was written, then, when `--no-rows` kept
 *   the gate from counting (`FooterNotes.rowsNotRead`, as of 2026-12-10), `• Rows not read:
 *   --no-rows`, then the note of a key not followed, then the note of an image the config names
 *   that a given database made unused (as of 2026-11-28). The line that says which PostgreSQL the
 *   replay ran on says the image too when the config gave it.
 *
 * No Markdown shows: a name is bold. A finding's words for the tree are `findingParts`'s, and a
 * difference's `driftParts`'s.
 *
 * @param record - The gate record.
 * @param written - The path the record was written to; left out when it was not.
 * @param headName - The name to show for the head, which is the current branch for a head given
 * as `HEAD`; left out, the head's ref as typed.
 * @param accepting - What is told of the accepted dangers, see {@link Accepting}; left out: the
 * usual file and nothing more.
 * @param note - Set when the target's database has a `version` that differs from the major
 * the target runs (as of 2026-11-25): one dim `•` line under the footer, `bfloo/config.yaml says
 * PostgreSQL 17 for main; production runs 16, which the gate replayed on.`, with the link to every
 * config option; left out: no line.
 * @param notes - What the run adds to the footer beyond the record (as of 2026-11-28): the image
 * the config gave, after the version, or the lines of a note to end with, which come after
 * `note`'s ({@link FooterNotes}); left out: none.
 * @param counted - What the count told besides the findings' `rows`, the seven maps that travel
 * together (`CountedRows`), by the finding's place among the record's findings; left out: all
 * empty.
 * @param counted.problems - The sentence of each count that failed (as of 2026-12-10), as the server
 * said it: the rows block shows it after `not counted:` for a finding whose `rows.notCounted` is
 * `failed`; none: such a line says that the count could not be made.
 * @param counted.leafNames - The leaf each count that was not made was owed to (as of 2026-12-11),
 * as `schema.table`: the rows block names it before the reason (`public.fp1: the time for counting
 * ran out`; for a partition of a dropped table in a schema the gate does not compare, in the
 * reason's own words).
 * @param counted.partitions - How many partitions the count of a partitioned table's drop summed
 * (as of 2026-12-12): the rows block says it after the rows (`1,204,511 rows in 2 partitions`).
 * @param counted.tables - How many local tables the count of a check on a plain table with a
 * foreign child summed (as of 2026-12-12): the rows block says it after the rows (`9,120 rows in 3
 * tables`).
 * @param counted.referenced - The table each foreign key counted points at, and whether the change
 * adds it (as of 2026-12-12): the rows block names it in the line.
 * @param counted.labels - The columns each enum label counted was read in, each with its own count,
 * or that no column holds the type (as of 2026-12-18): the rows block names them in the line.
 * @param counted.checkedAgain - The keys, checks, foreign keys and indexes PostgreSQL tries again
 * over the values of each narrower type counted (as of 2026-12-20): the rows block names them in
 * the line.
 * @returns The lines to print.
 */
export function renderGate(
  record: GateRecord,
  written?: string,
  headName: string = record.head.ref,
  accepting: Accepting = NO_ACCEPTING,
  note?: GateMajorNote,
  notes: FooterNotes = {},
  counted: Pick<
    CountedRows,
    'problems' | 'leafNames' | 'partitions' | 'tables' | 'referenced' | 'labels' | 'checkedAgain'
  > = {
    problems: new Map(),
    leafNames: new Map(),
    partitions: new Map(),
    tables: new Map(),
    referenced: new Map(),
    labels: new Map(),
    checkedAgain: new Map()
  }
): Text {
  // 1. The verdict
  const verdict = verdictLine('gate', verdictLabel(record), verdictSentence(record));

  // 2. Each part that has anything to say, under it
  return assembled(verdict, [
    direction(record, headName),
    emptyBaseLines(record.run, placeOf(record.deployed.ref, record.deployed.commit).name),
    schemasLines(record.schemas),
    schemaTypoLines(record.schemas.notFound, record.bflooVersion),
    mergedMigrationsLines(
      record.run,
      placeOf(record.deployed.ref, record.deployed.commit).name,
      'gate'
    ),
    [recordCounts(record)],
    driftPart(record, written !== undefined),
    findingsPart(record, accepting, written !== undefined),
    rowsLines(record, counted),
    uncommittedNote(accepting, 'gate', headName, record.head.commit),
    advice(record, accepting),
    reportFooter(
      record.leftOut,
      written === undefined ? [] : [say`Wrote the record to ${asPath(written)}.`],
      record.engineVersion,
      record.submodules,
      gateReferencesLines(record.references),
      record.bflooVersion,
      {
        ...notes,
        after: [
          ...(note === undefined ? [] : [gateMajorNoteLine(note, record.bflooVersion)]),
          ...(notes.after ?? [])
        ]
      }
    )
  ]);
}

/**
 * The code a gate ends with: `1` when it blocked, else `0`.
 *
 * @param record - The gate record.
 * @returns The exit code.
 */
export function exitCodeOf(record: GateRecord): ExitCode {
  return record.outcome === 'blocked' ? 1 : 0;
}
