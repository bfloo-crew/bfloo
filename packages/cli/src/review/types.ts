// The shape of a review record: what one run of the gate found in a pull request. Plain data only
// (strings, numbers, booleans, null, arrays and objects), as the record is JSON underneath and the
// hosted app takes it; the comment and the job summary are rendered from it. The fields here are
// camelCase, as the code's are; the JSON's keys are snake_case (`formatVersion` is
// `format_version`), made once at the edge by `recordJson` (`record-json.ts`), so `--json` and
// `--record` never show a camelCase key

import type { Change } from '../diff/types.ts';
import type { Finding, FindingSeverity } from '../findings/types.ts';
import type {
  ConstraintReference,
  ReferenceKind,
  ReferenceReferrer,
  ReferenceTarget,
  Snapshot,
  SnapshotColumn,
  SnapshotConstraint,
  SnapshotIndex,
  SnapshotLeftOut
} from '../snapshot/types.ts';

/**
 * A change as a record holds it (as of 2026-11-30): the diff's change and its `sql`, the
 * statements that make it, each ending with `;`, one to a line (`changeSql`). A line that begins
 * with `--` is a comment: a change the Bfloo CLI cannot write as SQL says so there.
 */
export type RecordChange = Change & {
  /** The statements that make the change, joined by a newline. */
  sql: string;
};

/**
 * A column as the JSON record writes it: the snapshot's column without what is only for the
 * comparison, which belongs to one database. Made in `recordJson`; the record in memory holds the
 * column whole.
 *
 * | Field              | Written | What it is                                            |
 * | ------------------ | ------- | ----------------------------------------------------- |
 * | `name`             | yes     | The column's name                                     |
 * | `type`             | yes     | Its type as PostgreSQL prints it, a modifier included |
 * | `notNull`          | yes     | Whether it refuses null                               |
 * | `notNullValidated` | yes     | Whether PostgreSQL has checked rows against it        |
 * | `default`          | yes     | The default as printed; `null` for none               |
 * | `identity`         | yes     | How it is an identity column; `null` for none         |
 * | `generated`        | yes     | The generation expression as printed; `null` for none |
 * | `generatedKind`    | yes     | `stored` or `virtual`; `null` for none                |
 * | `collation`        | yes     | The collation, where it differs from the type's       |
 * | `attnum`           | no      | The column's number in its table                      |
 * | `typeOver`         | no      | The types under its domain                            |
 * | `typeOid`          | no      | The type's oid                                        |
 * | `typeModifier`     | no      | The type's modifier, which `type` prints              |
 * | `collationOid`     | no      | The collation's oid                                   |
 * | `defaultStored`    | no      | The default's stored tree                             |
 * | `generatedStored`  | no      | The generation expression's stored tree               |
 */
export type ColumnRecord = Omit<
  SnapshotColumn,
  | 'attnum'
  | 'typeOver'
  | 'typeOid'
  | 'typeModifier'
  | 'collationOid'
  | 'defaultStored'
  | 'generatedStored'
>;

/**
 * The table a foreign key points at as the JSON record writes it: the snapshot's reference with its
 * columns by name and without the table's oid. Made in `recordJson`.
 *
 * | Field                 | Written | What it is                                                  |
 * | --------------------- | ------- | ----------------------------------------------------------- |
 * | `namespace`, `name`   | yes     | The referenced table's schema and name                      |
 * | `columns`             | names   | The referenced columns' names, in the key's order           |
 * | `onUpdate`            | yes     | What `ON UPDATE` does                                       |
 * | `onDelete`            | yes     | What `ON DELETE` does                                       |
 * | `onDeleteColumns`     | names   | The columns of `ON DELETE SET NULL (...)`, none for none    |
 * | `match`               | yes     | How a null in a composite key is matched                    |
 * | `tableOid`            | no      | The referenced table's oid                                  |
 * | `columnNames`         | no      | Read beside `columns`; written as `columns`                 |
 * | `onDeleteColumnNames` | no      | Read beside `onDeleteColumns`; written as `onDeleteColumns` |
 */
export type ReferenceRecord = Omit<
  ConstraintReference,
  'tableOid' | 'columns' | 'columnNames' | 'onDeleteColumns' | 'onDeleteColumnNames'
> & {
  /** The referenced columns' names, in the key's order. */
  columns: string[];
  /** The names of the columns `ON DELETE SET NULL (...)` or `SET DEFAULT (...)` acts on. */
  onDeleteColumns: string[];
};

/**
 * A constraint as the JSON record writes it: the snapshot's constraint with its columns by name and
 * without what is only for the comparison. Made in `recordJson`.
 *
 * | Field                    | Written | What it is                                                             |
 * | ------------------------ | ------- | ---------------------------------------------------------------------- |
 * | `name`                   | yes     | The constraint's name                                                  |
 * | `kind`                   | yes     | Its kind                                                               |
 * | `definition`             | yes     | `pg_get_constraintdef`'s print                                         |
 * | `columns`                | names   | The covered columns' names, in the key's order                         |
 * | `deferrable`, `deferred` | yes     | Whether it may be deferred, and is by default                          |
 * | `validated`, `enforced`  | yes     | Whether rows were checked, and whether it is checked                   |
 * | `references`             | yes     | The foreign key's table (`ReferenceRecord`); `null` for any other kind |
 * | `noInherit`              | yes     | Whether a check is NO INHERIT                                          |
 * | `oid`                    | no      | The constraint's oid                                                   |
 * | `columnNames`            | no      | Read beside `columns`; written as `columns`                            |
 * | `checkStored`            | no      | The check's stored tree                                                |
 * | `backingIndexOid`        | no      | The oid of the index that backs it                                     |
 * | `backingStored`          | no      | The other columns that index reads, by number and stored tree          |
 */
export type ConstraintRecord = Omit<
  SnapshotConstraint,
  | 'oid'
  | 'columns'
  | 'columnNames'
  | 'references'
  | 'checkStored'
  | 'backingIndexOid'
  | 'backingStored'
> & {
  /** The covered columns' names, in the key's order; an exclusion's expression as printed. */
  columns: string[];
  /** The foreign key's table; `null` for any other kind. */
  references: ReferenceRecord | null;
};

/**
 * An index as the JSON record writes it: the snapshot's index with its columns by name and without
 * what is only for the comparison. Made in `recordJson`.
 *
 * | Field                | Written | What it is                                                    |
 * | -------------------- | ------- | ------------------------------------------------------------- |
 * | `name`               | yes     | The index's name                                              |
 * | `definition`         | yes     | `pg_get_indexdef`'s print                                     |
 * | `method`             | yes     | The access method                                             |
 * | `unique`             | yes     | Whether it refuses duplicates                                 |
 * | `columns`            | names   | The key's names; an expression as PostgreSQL prints it        |
 * | `includes`           | names   | The `INCLUDE` columns' names, none for none                   |
 * | `nullsNotDistinct`   | yes     | Whether a unique index counts nulls as equal                  |
 * | `valid`              | yes     | Whether the index is usable                                   |
 * | `options`            | yes     | The storage options; `null` for none                          |
 * | `oid`                | no      | The index's oid                                               |
 * | `keyNames`           | no      | Read beside `columns`; written as `columns`                   |
 * | `includeNames`       | no      | Read beside `includes`; written as `includes`                 |
 * | `expressionsStored`  | no      | The key expressions' stored tree                              |
 * | `predicateStored`    | no      | The `WHERE` condition's stored tree                           |
 */
export type IndexRecord = Omit<
  SnapshotIndex,
  | 'oid'
  | 'columns'
  | 'keyNames'
  | 'includes'
  | 'includeNames'
  | 'expressionsStored'
  | 'predicateStored'
> & {
  /** The key's names, in key order; an expression as PostgreSQL prints it. */
  columns: string[];
  /** The `INCLUDE` columns' names, in order; empty for none. */
  includes: string[];
};

/**
 * The two snapshots a run's changes were diffed from, one database before the head's migrations
 * and after them (as of 2026-11-30). The record keeps neither: it writes the SQL of each change
 * with them.
 */
export interface RunSnapshots {
  /** The snapshot the changes start from. */
  before: Snapshot;
  /** The snapshot the changes lead to. */
  after: Snapshot;
}

/**
 * What the writer of a change's SQL reads besides the change (`changeSql`, as of 2026-11-30): the
 * two snapshots the changes come from, which hold what a change alone does not (a new table's
 * columns, a column's type when only its collation changed, the columns of an enum type), and the
 * PostgreSQL major the replay ran on, as a few statements differ between majors.
 */
export interface SqlContext extends RunSnapshots {
  /** The PostgreSQL major the snapshots were read on (`16`). */
  major: number;
}

/**
 * One piece of a change's SQL (as of 2026-11-30): a statement ending with `;`, or a `--` comment
 * line, and the phase it runs in (`SQL_PHASES`) and, within a phase, its rank (a table before the
 * partitions of it, a table dropped after the tables that point at it).
 */
export interface SqlStep {
  /** The phase the statement runs in, one of the values of `SQL_PHASES`. */
  phase: number;
  /** The order within the phase, lowest first. */
  rank: number;
  /** The statement or the comment line. */
  sql: string;
}

/**
 * One line of a script of many changes' SQL (as of 2026-11-30), in the order the script runs: the
 * statement or the `--` comment, and which change wrote it, so a text can say what each statement
 * is for.
 */
export interface ScriptLine {
  /** The statement ending with `;`, or the `--` comment line. */
  sql: string;
  /** The place, in the list of changes the script was made from, of the change that wrote it. */
  change: number;
}

/** One side of a pull request: the ref as given and the commit it was at. */
export interface ReviewRevision {
  /** The ref's name as the caller gave it (`main`, `feat/orders`). */
  ref: string;
  /** The commit's full hash. */
  commit: string;
}

/** Whether the check passes: the pull request can't merge while it is `failed`. */
export type ReviewOutcome = 'passed' | 'failed';

/** What a record adds to each finding: its sentence, in Markdown, and where the page tells it. */
export interface FindingWords {
  /**
   * The sentence the record tells the finding in, as `findingSentence` tells it, every name in a
   * code span. The comment and the terminal's text of `bfloo review` and `bfloo gate` tell it in
   * parts instead (`findingParts`, as of 2026-11-20).
   */
  sentence: string;
  /** The link to the finding's section of the findings page, from `findingDocs`. */
  docs: string;
}

// A kind of finding without its `changes`, which a record's finding holds with their SQL; made for
// each kind of the union in turn, so the kinds stay apart
type WithoutChanges<T> = T extends unknown ? Omit<T, 'changes'> : never;

/**
 * A finding as a record holds it: the finding, its `sentence` and `docs`, and `accepted`: how the
 * run let it through, or `null` when it did not (as of 2026-11-23). Every text reads it from here.
 * Its changes are the record's, each with its `sql` (as of 2026-11-30).
 */
export type RecordFinding = WithoutChanges<Finding> &
  FindingWords & {
    /** How the finding was accepted; `null` when it was not. */
    accepted: AcceptedWay | null;
    /** The changes it takes in, each with the SQL that makes it. */
    changes: RecordChange[];
  };

/**
 * The entry of a project's `bfloo/accepted-dangers.yaml` that accepted a danger: where it is, why
 * the team said it is safe, and whether it is new in this pull request.
 */
export interface AcceptedEntry {
  /** The file's path from the repository's root, with `/`: `bfloo/accepted-dangers.yaml`. */
  path: string;
  /** The line the entry starts on, from 1. */
  line: number;
  /** The reason the entry gives, as written. */
  reason: string;
  /**
   * Whether the entry is new: `true` when the base's file holds no entry with the same code,
   * database and keys (`earlierSignatures`); `false` for an earlier entry, which was accepted before
   * this pull request, or before the commit deployed, and still accepts (as of 2026-11-23).
   */
  new: boolean;
  /**
   * The type the entry says the column went from, as written; set only for a match by the final
   * type, where it may differ from what the finding has (as of 2026-11-23), and left out
   * otherwise.
   */
  from?: string;
}

/**
 * How an entry matched a danger (as of 2026-11-23): `exact`, every key its code takes equal to
 * the finding's, or `final_type`, a type change matched on its final type alone (its code,
 * `schema`, `table`, `column` and `to`), whatever the entry says it went `from`, which only the
 * gate does (`matchDangers`).
 */
export type MatchKind = 'exact' | 'final_type';

/**
 * A danger finding the file accepts, as a run gives it to the record: the finding (the same object
 * as in the run's findings), how the entry matched it and the entry that accepts it. The record's
 * builder finds the finding among the input's findings by that identity, once, and keeps no trace
 * of it: the record's own findings say `accepted` themselves.
 */
export interface FileAcceptance {
  /** The finding, an element of the input's `findings`. */
  finding: Finding;
  /** How the entry matched it. */
  match: MatchKind;
  /** The entry that accepts it. */
  entry: AcceptedEntry;
}

/**
 * How a danger was accepted, as a finding's `accepted` says it: `by: 'file'` with how it matched
 * (`match`) and the entry that accepts it, or `by: 'flag'` (`bfloo gate --accept-danger`), which
 * accepts the dangers the file does not.
 */
export type AcceptedWay = AcceptedByFile | AcceptedByFlag;

/**
 * A danger the project's file accepts: `by: 'file'`, how the entry matched it and the entry that
 * does.
 */
export interface AcceptedByFile {
  /** Which way it was accepted. */
  by: 'file';
  /** How the entry matched it; a review's is always `exact` (as of 2026-11-23). */
  match: MatchKind;
  /** The entry that accepts it; with `from` when it matched by the final type. */
  entry: AcceptedEntry;
}

/** A danger `--accept-danger` accepts: `by: 'flag'`. */
export interface AcceptedByFlag {
  /** Which way it was accepted. */
  by: 'flag';
}

/**
 * How many findings a record has of each severity, and how many were accepted (as of 2026-11-23);
 * a count with none is `0`.
 */
export interface RecordCounts extends Record<FindingSeverity, number> {
  /** How many findings were accepted, by the project's file or `--accept-danger`. */
  accepted: number;
}

/**
 * The schemas a run compared and the ones it did not (as of 2026-11-28), each a list of names
 * (never an object keyed by a name). Made by `schemasOf` from the config's list and the schemas
 * the snapshots the run read have. The config's list is `compared` and `notFound` together.
 */
export interface RecordSchemas {
  /**
   * The schemas the config lists for the run's database that some database the run read has, in
   * the config's order (as of 2026-11-30).
   */
  compared: string[];
  /**
   * Every schema the databases the run read have, empty ones included, less the listed ones, in
   * byte order. PostgreSQL's own and bfloo's are never in it.
   */
  notCompared: string[];
  /**
   * The listed schemas that none of the databases the run read has, in the config's order (named
   * `inNoDatabase` before 2026-11-30).
   */
  notFound: string[];
  /**
   * The schemas the config at the merge base listed for the run's database that the config the run
   * read no longer does: this pull request took them off the list, so the review did not look at
   * them (as of 2026-12-24). In the base's order; empty when it took none, when the merge base has
   * no config or one that can't be read; left out by the gate, which has no merge base.
   */
  removed?: string[];
}

/**
 * Where the PostgreSQL major a run replayed on came from (as of 2026-11-30): `default` (nothing
 * named one), `config` (the `version` of the databases the run replays), `option`
 * (`--engine-version`), or `database` (the database's own major: the one given in
 * `BFLOO_REPLAY_DATABASE_URL`, or the target's, which a gate's throwaway always runs).
 */
export type MajorFrom = 'default' | 'config' | 'option' | 'database';

/**
 * Who chose the image the throwaway was started from (as of 2026-11-30): `pinned` (the pinned image
 * of the major), `config` (the `image` of the databases the run replays) or `option`
 * (`--engine-image`).
 */
export type ImageFrom = 'pinned' | 'config' | 'option';

/** The image a run started its throwaway database from (as of 2026-11-30). */
export interface RecordImage {
  /** The image as it was given to Docker, such as `postgres:16`. */
  name: string;
  /**
   * The `sha256:…` Docker reported for the started container's image once it was up; `null` when
   * Docker did not say.
   */
  digest: string | null;
  /** Who chose the image. */
  from: ImageFrom;
}

/**
 * How a run was made, as the facts a reader needs to judge the result (as of 2026-11-30): every
 * field is always present.
 */
export interface RecordRun {
  /** Where the PostgreSQL major came from. */
  majorFrom: MajorFrom;
  /** The image the throwaway was started from; `null` when the database was given. */
  image: RecordImage | null;
  /** `started` when bfloo started the throwaway database with Docker, `given` when it was given. */
  database: 'started' | 'given';
  /**
   * The paths of the git submodules whose commit differs between the base and the head (the two
   * commits' trees: entries of mode 160000), in byte order; empty when none. The record's
   * `submodules` says only whether a `.gitmodules` file is there.
   */
  submodulesMoved: string[];
  /**
   * Whether a migration file (by its path, `isMigrationFile`) was added, changed, removed or moved
   * between the base and the head, the two commits the run replayed (as of 2026-12-04): `true`
   * when one was, and `true` when git can't say, so that the Action stays silent only when it is
   * sure.
   */
  migrationFilesChanged: boolean;
  /**
   * The paths of the migrations the base holds and the head removed, from the repository's root, in
   * byte order (as of 2026-12-23): only those a database runs once, known by the number their name
   * starts with (`runsOnce`), and none that only moved. Empty when none, and when git can't say.
   */
  migrationsRemoved: string[];
  /** The paths of the migrations the base holds and the head edited, as those removed are listed. */
  migrationsEdited: string[];
  /**
   * Whether the base was taken as an empty database (as of 2026-12-23): its install or migrate
   * command ended with an exit code, the base holds no migration file and the head holds some (a
   * project's first migrations), and the command had made no table in the schemas compared, no
   * enum type, and none of the schemas the config lists. The
   * base's snapshot is then the empty database's, not the result of any migration. `false` when
   * the base's command passed.
   */
  baseTakenAsEmpty: boolean;
}

/**
 * A reference from an object of a compared schema onto an object in a schema that is not compared,
 * as a record holds it (as of 2026-11-28): the snapshot's reference with its referrer named
 * `from`, and, for a review, whether the change adds it. In the JSON the record's list is
 * `references`, a list and never an object keyed by a name.
 */
export interface RecordReference {
  /** What is referred to, in a schema not compared. */
  target: ReferenceTarget;
  /** What refers, in a schema compared. */
  from: ReferenceReferrer;
  /** How it refers. */
  kind: ReferenceKind;
  /**
   * Whether the change adds the reference, matched by name (`addedReferences`: a renamed referrer
   * is a new one), in a review; `null` in a gate, which lists what the replayed head makes, not
   * what a change adds.
   */
  added: boolean | null;
}

/** What `reviewRecordOf` is given. */
export interface ReviewInput {
  /** The version of bfloo that ran, as the `program` area has it (that area is not imported). */
  version: string;
  /** The pull request's base. */
  base: ReviewRevision;
  /** The pull request's head. */
  head: ReviewRevision;
  /** The throwaway server's version as it names it, such as `16.11` (as of 2026-11-23). */
  engineVersion: string;
  /**
   * Whether the base or the head holds a `.gitmodules` file, so that the replay, which does not
   * check submodules out, ran no migration inside one (as of 2026-11-23).
   */
  submodules: boolean;
  /** How the run was made: the major's source, the image, the database and the submodules moved. */
  run: RecordRun;
  /** The schemas the run compared and did not (`schemasOf`). */
  schemas: RecordSchemas;
  /** The head's references into schemas not compared (`recordReferencesOf`), in the snapshot's order. */
  references: RecordReference[];
  /** The diff's changes, from `diffSnapshots`. */
  changes: Change[];
  /**
   * The two snapshots `changes` were diffed from, which the SQL of a change is written with
   * (`changeSql`, as of 2026-11-30); the record keeps neither.
   */
  snapshots: RunSnapshots;
  /** The findings of those changes, from `findingsOf`. */
  findings: Finding[];
  /** The tables the base snapshot left out. */
  baseLeftOut: SnapshotLeftOut[];
  /** The tables the head snapshot left out. */
  headLeftOut: SnapshotLeftOut[];
  /**
   * The danger findings the project's file accepts, each with its entry (`matchDangers`); left
   * out: none.
   */
  accepted?: readonly FileAcceptance[];
  /**
   * The database the run checks, by its name in the config: `--db` for a review, the target's for
   * a gate; left out for a review that names none.
   */
  database?: string;
}

/** Whether a deploy may go on: `bfloo gate` blocks it on drift or on a danger finding. */
export type GateOutcome = 'passed' | 'blocked';

/**
 * What a count of rows is of (as of 2026-12-10), as a finding's `rows.counted` says it.
 *
 * | Value           | The count is of                                                        |
 * | --------------- | ---------------------------------------------------------------------- |
 * | `null`          | the rows of the finding's table that hold NULL in its column           |
 * | `all`           | every row: a column added NOT NULL, a table dropped (as of 2026-12-12) |
 * | `duplicate`     | the rows that share a value of a unique key added (as of 2026-12-11)   |
 * | `value`         | the rows holding a value in a column dropped (as of 2026-12-12)        |
 * | `failing_check` | the rows whose expression is false (as of 2026-12-12)                  |
 * | `orphan`        | the rows whose key matches no row it points at (as of 2026-12-12)      |
 * | `label`         | the rows that hold an enum label the change removes (as of 2026-12-18) |
 * | `not_fitting`   | the rows whose value a narrower type does not fit (as of 2026-12-20)   |
 *
 * `value` is of a column the change drops or replaces. `failing_check` is of a check the change
 * adds, validates, enforces or replaces, and `orphan` of a foreign key it does: the rows whose key
 * is set and matches no row of the table the key points at, or, for a table the change adds, the
 * rows that have a key. `label` is of an enum label the change removes (`enum-label-removed`): the
 * rows that still hold it in a column the migration converts, each row once, summed over the
 * tables read, which PostgreSQL's conversion of the column fails on. `not_fitting` is of a type the
 * change makes narrower (`type-changed`): the rows whose value the new type cannot hold, which the
 * migration fails on (`count`), and those it changes without failing (`FindingRows.changed`); of an
 * identity column it also reads the column's sequence, whose last value outside the new type fails
 * the migration too (`FindingRows.sequenceValue`, as of 2026-12-20). Later kinds of count add
 * their own values.
 */
export type RowsCounted =
  'null' | 'all' | 'duplicate' | 'value' | 'failing_check' | 'orphan' | 'label' | 'not_fitting';

/**
 * Why a finding has no number (as of 2026-12-10), as a finding's `rows.notCounted` says it. Each
 * is a fact of the run, never a failure of it: the gate goes on, and a count never changes the
 * verdict.
 *
 * | Code                     | There is no number because                                                |
 * | ------------------------ | ------------------------------------------------------------------------- |
 * | `drift`                  | the target differs from what the deployed commit makes                    |
 * | `no_read_right`          | the gate's role may not read the table, the column or the sequence        |
 * | `row_security`           | row security shows the role only some of the rows                         |
 * | `time_limit`             | the time all the counts of the run may take was spent                     |
 * | `gave_way`               | another session needed the table, and the count stopped                   |
 * | `locked`                 | another session held a lock on the table                                  |
 * | `replica_conflict`       | the replica cancelled the read to apply changes                           |
 * | `no_watch`               | no second connection could watch the counts, so none ran                  |
 * | `new_column`             | a column the key, check or foreign key reads is new in the change         |
 * | `renamed`                | an expression or condition of the key or check reads a renamed column     |
 * | `not_same`               | what a key, check or foreign key uses is not on the target, or is unnamed |
 * | `operator_class`         | a key's class or a foreign key's period has an equality it cannot follow  |
 * | `foreign_partition`      | the key's table has a foreign partition, so no key can be made            |
 * | `partition_not_compared` | a partition of the dropped table is in a schema the gate does not compare |
 * | `column_not_compared`    | a column of the enum type is in a schema the gate does not compare        |
 * | `nested_type`            | a column holds the enum type inside a range or a composite type           |
 * | `no_safe_test`           | the target's PostgreSQL has no function to test the values with           |
 * | `failed`                 | the server said something else (its message is in the text only)          |
 *
 * Under `drift` a count would be of names the target may not have, as the finding's names come
 * from the deployed commit's migrations; under `row_security` it would be of fewer rows than the
 * table holds, so no number is given rather than a smaller one. `new_column`, `renamed`,
 * `not_same` and `operator_class` are of a count of duplicates (as of 2026-12-11), and
 * `new_column`, `renamed` and `not_same` of a count of the rows a check refuses too (as of
 * 2026-12-12), and `new_column` and `not_same` of a count of the rows a foreign key refuses (a
 * column of either table that is new or has another type in the change, or an equality operator
 * the target lacks, or a key column of a table the gate does not compare that has another type on
 * the target), and `operator_class` of a foreign key over a period (PostgreSQL 18), whose ranges
 * are matched by covering. Their words, which name the column, the function, the class, the
 * collation or the operator, are in the text only. A key column the change renames is counted
 * under the target's name, so `renamed` is of a column that only an expression or the condition of
 * the key, or a check, reads: the print of any is SQL text in the head's names, which the target
 * does not have. `foreign_partition` is of a count of duplicates (as of 2026-12-11), and of the
 * rows a foreign key refuses (as of 2026-12-12): PostgreSQL makes no unique key or foreign key on
 * a partitioned table that has a foreign partition, so there is nothing to count. A table counted
 * leaf by leaf (it has a foreign partition or child, which no count reads) has the reason of the
 * first leaf not counted (`no_read_right`, `row_security`, `time_limit`, and so on), which the text
 * names (`CountedRows`).
 * `partition_not_compared` is of a count of what dropping a partitioned table or one of its columns
 * loses (as of 2026-12-12): a partition of it is in a schema the gate does not compare, so the
 * change's own fate for it (dropped with the table, or detached first) cannot be seen, and the
 * text names the partition. `column_not_compared` and `nested_type` are of a count of the rows that
 * hold an enum label the change removes (as of 2026-12-18): a column of the type is in a schema the
 * gate does not compare, so what the change does to it cannot be seen, or a column the migration
 * converts holds the type inside a range, a multirange or a composite type, whose values the count
 * does not read; the text names the column. `no_safe_test` is of a count of the rows whose text a
 * change to `integer` cannot convert (as of 2026-12-20): PostgreSQL 15 has no `pg_input_is_valid`,
 * the one way to test a text without failing on it, so none is counted there. Every code is listed
 * for users in `manual/cli/json.md`.
 */
export type NotCountedReason =
  | 'drift'
  | 'no_read_right'
  | 'row_security'
  | 'time_limit'
  | 'gave_way'
  | 'locked'
  | 'replica_conflict'
  | 'no_watch'
  | 'new_column'
  | 'renamed'
  | 'not_same'
  | 'operator_class'
  | 'foreign_partition'
  | 'partition_not_compared'
  | 'column_not_compared'
  | 'nested_type'
  | 'no_safe_test'
  | 'failed';

/**
 * What the gate counted for one finding in the target database (as of 2026-12-10), or why it did
 * not: numbers and one query to copy, never a row's contents. Exactly one of `count` and
 * `notCounted` is `null`: a finding with a number has no reason, and one with a reason has no
 * number.
 */
export interface FindingRows {
  /** What the count is of (`RowsCounted`); set even when `notCounted` says no count was made. */
  counted: RowsCounted;
  /**
   * The rows counted, as `counted` says: those that hold NULL in the column, every row of the
   * table, those that share a value of the key with another row, those that hold a value in the
   * column the change drops, those whose expression is false for a check the change adds, or those
   * whose key matches no row of the table a foreign key the change adds points at (as of
   * 2026-12-12), or those that hold a label the change removes, each row once, over every column
   * the migration converts (as of 2026-12-18), or those whose value a narrower type does not fit,
   * which the migration fails on (as of 2026-12-20). An exact count, never a cap or a sample; `null`
   * when `notCounted` is set. For a partitioned table that the change drops, or drops a column of,
   * it is the sum over the table's local partitions, less those the change detaches first.
   */
  count: number | null;
  /**
   * For a narrower type (`not_fitting`, as of 2026-12-20): the rows the migration changes without
   * failing on them, rounded or with trailing spaces cut, never one that is in `count`; 0 for a
   * pair that changes no value. `null` for every other count, and when `notCounted` is set.
   */
  changed: number | null;
  /**
   * For a narrower type of an identity column (`not_fitting`, as of 2026-12-20): the last value of
   * the column's sequence as text (`"3000000000"`, as a `bigint` can pass what a JSON number holds
   * exactly), set only when the finding was counted and the value is outside the new type, which
   * the migration fails on (22023) even when every row fits and even when the value was never
   * handed out. `null` otherwise: a sequence that fits, a column with no sequence read, a count
   * that was not made and every other kind of count. `count` stays the rows that fail.
   */
  sequenceValue: string | null;
  /**
   * The rows the table held when the count was made (a partitioned table's: the sum over the
   * partitions counted, as of 2026-12-12); `null` when `notCounted` is set.
   */
  tableRows: number | null;
  /**
   * How many values are held by more than one row, for a count of duplicates (as of 2026-12-11);
   * `null` for any other count, which groups no rows, and when `notCounted` is set.
   */
  values: number | null;
  /**
   * The target's full name of what was counted (`public.orders.shipped` for a column,
   * `public.orders` for a table and for a key's table), set only when the change renames or moves
   * it: the finding names it as it is after the change, and the count is of the name the target
   * has. `null` when the name is the same on both sides.
   */
  nameInTarget: string | null;
  /**
   * The read-only SQL that lists the rows counted, to run with the reader's own access, under the
   * target's names and limited to a few rows. Set only when `count` is above 0; `null` otherwise.
   */
  query: string | null;
  /** Why there is no number; `null` when there is one. */
  notCounted: NotCountedReason | null;
}

/**
 * A finding as the gate's record holds it (as of 2026-12-10): the review record's finding, and
 * `rows`, what the gate counted of the target for it, or `null` when the run did not count it
 * (`--no-rows`, or a kind of finding the gate does not count). The review record's findings
 * have no `rows`: a review never connects to a database.
 */
export type GateFinding = RecordFinding & {
  /** What was counted for the finding, or why not; `null` when the run did not count it. */
  rows: FindingRows | null;
};

/**
 * What `gateRecordOf` is given: a review's input with the commit deployed in place of the base
 * (as of 2026-11-23), plus the drift and whether `--accept-danger` lets through the dangers the
 * file does not accept.
 */
export interface GateInput extends Omit<ReviewInput, 'base'> {
  /** The commit deployed to the target now: the ref as given and its full hash. */
  deployed: ReviewRevision;
  /** The differences between what the deployed commit makes and the target (`diffSnapshots`). */
  drift: Change[];
  /** Whether `--accept-danger` was given: the danger findings the file does not accept pass. */
  acceptDanger: boolean;
  /** The tables the target's snapshot left out. */
  targetLeftOut: SnapshotLeftOut[];
  /** The config's environment whose database is the target. */
  environment: string;
  /**
   * What the run counted of the target for its findings (as of 2026-12-10), by the finding's
   * place in `findings`; a finding with no entry was not counted and gets `rows: null`. An entry
   * whose place is no finding's is ignored.
   */
  rows: ReadonlyMap<number, FindingRows>;
}

/**
 * The record of one gate run: the review record's fields, with `deployed` in place of `base` (the
 * commit deployed to the target now, `ref` as given and `commit` its full hash; the changes and
 * findings are those of the deployed commit to the head; as of 2026-11-23), plus the drift of the
 * target and a gate's own outcome (as of 2026-11-12). It holds no time, as the review
 * record, and its JSON has snake_case keys as the review record's. Each finding's `accepted` says
 * whether the file accepts it or `--accept-danger` lets it through (as of 2026-11-23), and its
 * `rows` what the gate counted of the target for it (as of 2026-12-10).
 */
export interface GateRecord extends Omit<ReviewRecord, 'outcome' | 'base' | 'findings'> {
  /**
   * The destructive and risky steps of the change from the commit deployed to the head, as a
   * review record's findings, each with `rows` besides (as of 2026-12-10).
   */
  findings: GateFinding[];
  /** The commit deployed to the target now: the ref as given and its full hash. */
  deployed: ReviewRevision;
  /** The config's environment whose database was the target; never its address. */
  environment: string;
  /**
   * What differs between the database the deployed commit's migrations make and the target, as
   * `base` to `target` changes, by name; none when the target is what the deployed commit makes.
   */
  drift: Change[];
  /** `blocked` when there is drift or an unaccepted finding that fails the check, else `passed`. */
  outcome: GateOutcome;
}

/**
 * The record of one run. It holds no time: pure code has no clock, so a caller that wants one adds
 * it beside the record. Its fields are camelCase here; in the JSON of `--json` and `--record` every
 * key, nested ones too, is snake_case (`format_version`, `bfloo_version`, `left_out`), through
 * `recordJson`, and the format version stays 1 as nothing was published with the camelCase keys
 * (as of 2026-11-19).
 */
export interface ReviewRecord {
  /** The record format's version (`FORMAT_VERSION`). */
  formatVersion: number;
  /** The version of bfloo that wrote the record. */
  bflooVersion: string;
  /** The pull request's base. */
  base: ReviewRevision;
  /** The pull request's head. */
  head: ReviewRevision;
  /**
   * The database the run checked, by its name in the config: `--db` for a review, the target's for
   * a gate; `null` for a review that named none (as of 2026-11-23).
   */
  database: string | null;
  /**
   * The PostgreSQL version the replay ran on, in full as the server names it (`16.11`; `16.4` on
   * an older minor), so a record says which version judged the change (as of 2026-11-23).
   */
  engineVersion: string;
  /**
   * Whether the base or the head holds a `.gitmodules` file: the replay does not check
   * submodules out, so a migration inside one was not run, and the report says so (as of
   * 2026-11-23). `false` when neither commit holds one.
   */
  submodules: boolean;
  /**
   * How the run was made (as of 2026-11-30): where the PostgreSQL major came from, the image the
   * throwaway was started from and its digest, whether the database was started or given, and
   * the submodules whose commit moved between the base and the head. `format_version` stays 1: a
   * field added.
   */
  run: RecordRun;
  /**
   * The schemas the run compared (the config's listed schemas some database has), the ones the
   * databases it read have and it did not compare, and the listed ones none of them has (as of
   * 2026-11-28; `not_found`, as of 2026-11-30). `format_version` stays 1: a field added.
   */
  schemas: RecordSchemas;
  /**
   * The references from the compared schemas onto objects in schemas not compared (as of
   * 2026-11-28): a review's are the head's, each with `added` true or false; a gate's are the
   * replayed head's, what the deploy makes, each with `added` null. In the snapshot's order.
   * `format_version` stays 1: a field added.
   */
  references: RecordReference[];
  /**
   * Every change between the two snapshots, in the diff's order, each with the `sql` that makes
   * it (as of 2026-11-30). The diff's order is the order the statements of one table read best
   * in; the order that runs, which puts a foreign key's drop before the drop of the table it
   * points at, is `sqlScript`'s.
   */
  changes: RecordChange[];
  /**
   * The destructive and risky steps among them, in the changes' order, each with its `sentence`
   * and `docs` link, and `accepted`: how it was let through (`by`, with how the entry matched
   * (`match`) and the entry's path, line, reason, whether it is new and, for a final-type match,
   * its `from`, when the file did), or `null`. A review accepts by the file
   * alone; a gate by the file and, for the dangers the file does not name, by `--accept-danger`
   * (as of 2026-11-23).
   */
  findings: RecordFinding[];
  /** The tables either snapshot left out, de-duplicated and ordered by schema and name. */
  leftOut: SnapshotLeftOut[];
  /**
   * What the run checked, by the stable names of `SNAPSHOT_CHECKED`: what a snapshot reads. A pass
   * speaks only for these (as of 2026-12-04).
   */
  checked: string[];
  /**
   * What the run did not check, by the names of `SNAPSHOT_NOT_CHECKED`: what a snapshot does not
   * read. A kind under neither list is not checked either (as of 2026-12-04).
   */
  notChecked: string[];
  /**
   * How many findings have each severity and how many were accepted; a count with none is `0`.
   */
  counts: RecordCounts;
  /**
   * `failed` when a finding has a severity in `FAILING_SEVERITIES` and is not accepted, else
   * `passed`.
   */
  outcome: ReviewOutcome;
}
