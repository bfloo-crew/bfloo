// `judge`, `madeNothingToCompare`, `schemasMade`, `noneListedRefusal`, `noTablesRefusal` and
// `replayOrRefuse`: what both commands do between finding the commits and building their record,
// and the refusal of a run in which no listed schema was found: the snapshots compared as one
// database, the findings, the accepted dangers matched to them and each snapshot's left-out tables
// and the server's version carried along; a replay that made no table, enum type or schema in the
// schemas compared, in all the combinations of them at the two commits and on a throwaway that held
// some already, and the refusal it ends with, which names a schema made that the config does not
// list; a replay that can't be made, or a throwaway on another major than the one expected, ends
// the run as a refusal, in the form asked for, the checklist finished first; and the image a
// started throwaway comes from, the person's or the expected major's

import { describe, expect, test } from 'bun:test';

import type { ServerFacts } from '@bfloo/database/connection/session';
import { plain } from '@bfloo/words';

import { entryFor } from '../acceptance/match.fixtures.ts';
import type { Finding } from '../findings/types.ts';
import { render } from '../output/terminal.ts';
import type { Outcome } from '../output/types.ts';
import type { Existing, Replayed, ReplayedCommit } from '../replay/types.ts';
import { NO_TREES, nothingRead } from '../snapshot/stored.fixtures.ts';
import type { Snapshot, SnapshotEnum, SnapshotLeftOut, SnapshotTable } from '../snapshot/types.ts';
import { fakeDocker } from '../test/docker.fixtures.ts';
import { alwaysHeld } from '../test/lock.fixtures.ts';
import { recordedProgress } from '../test/progress.fixtures.ts';
import type { AcceptedFile } from './accepted-dangers.ts';
import { checklistOf } from './checklist.ts';
import { POSTGRES_IMAGES } from './constants.ts';
import {
  judge,
  madeNothingToCompare,
  noneListedRefusal,
  noTablesRefusal,
  replayOrRefuse,
  schemasMade
} from './judge.ts';
import type { ReplayedOn, ServerReader } from './replaying.ts';
import { throwawayOf } from './repository.ts';
import type { ExpectedMajor, Refused } from './types.ts';

// The table `public.users`, with one column, as the database holds it before the head's migrations
const USERS: SnapshotTable = {
  oid: 1,
  namespace: 'public',
  name: 'users',
  kind: 'table',
  partitionOf: null,
  partitionKey: null,
  columns: [
    {
      attnum: 1,
      name: 'id',
      type: 'integer',
      notNull: false,
      notNullValidated: true,
      default: null,
      identity: null,
      generated: null,
      generatedKind: null,
      collation: null,
      typeOver: null,
      typeOid: 23,
      typeModifier: -1,
      collationOid: 0,
      defaultStored: null,
      generatedStored: null
    }
  ],
  constraints: [],
  indexes: [],
  clonedConstraints: [],
  clonedIndexes: [],
  trees: NO_TREES
};

// A table a snapshot leaves out, told apart from another by its name
function leftOutNamed(name: string): SnapshotLeftOut {
  return { namespace: 'public', name, why: 'bookkeeping', tool: 'Prisma' };
}

// What a fresh throwaway holds before anything runs: the schema `public` and no enum type
const FRESH: Existing = { schemas: ['public'], enums: [] };

// What a replay ran at one commit: the snapshot, and nothing else a judgment reads
function ranWith(snapshot: Snapshot): ReplayedCommit {
  return { snapshot, exit: 0, output: '' };
}

// A replay whose head's migrations dropped `public.users`, each snapshot leaving out a table of its
// own name
const DROPPED: ReplayedOn = {
  engineVersion: '16.11',
  encoding: 'UTF8',
  image: null,
  existed: FRESH,
  baseTakenAsEmpty: false,
  before: ranWith({
    tables: [USERS],
    enums: [],
    leftOut: [leftOutNamed('_before')],
    schemas: [],
    references: [],
    ...nothingRead()
  }),
  after: ranWith({
    tables: [],
    enums: [],
    leftOut: [leftOutNamed('_after')],
    schemas: [],
    references: [],
    ...nothingRead()
  })
};

// A snapshot that holds the given tables and left-out tables, and no enum type
function snapshotOf(tables: SnapshotTable[], leftOut: SnapshotLeftOut[]): Snapshot {
  return { tables, enums: [], leftOut, schemas: [], references: [], ...nothingRead() };
}

// What a snapshot of a spec holds besides its references: each list left out is empty
interface Contents {
  tables?: SnapshotTable[];
  leftOut?: SnapshotLeftOut[];
  enums?: SnapshotEnum[];
  schemas?: string[];
}

// A snapshot that holds what is given
function snapshotWith(contents: Contents): Snapshot {
  return {
    tables: contents.tables ?? [],
    enums: contents.enums ?? [],
    leftOut: contents.leftOut ?? [],
    schemas: contents.schemas ?? [],
    references: [],
    ...nothingRead()
  };
}

// A replay whose snapshots hold what is given at each commit, on a throwaway that held `existed`
function replayWith(base: Contents, head: Contents, existed: Existing = FRESH): Replayed {
  return {
    existed,
    baseTakenAsEmpty: false,
    before: ranWith(snapshotWith(base)),
    after: ranWith(snapshotWith(head))
  };
}

// The enum type `public.status`, as a first migration of types makes it
const STATUS: SnapshotEnum = {
  oid: 16_500,
  arrayOid: 16_499,
  namespace: 'public',
  name: 'status',
  labels: [
    { oid: 16_501, label: 'open' },
    { oid: 16_502, label: 'done' }
  ]
};

// An accepted-dangers file with the entries given, at the repository's root
function fileWith(entries: AcceptedFile['entries']): AcceptedFile {
  return {
    entries,
    earlier: [],
    withdrawn: [],
    exists: true,
    uncommitted: false,
    path: 'bfloo/accepted-dangers.yaml',
    shown: 'bfloo/accepted-dangers.yaml'
  };
}

// A replay whose head's migrations narrowed `users.id` from bigint to integer, as the net change
// of two pull requests may be
function narrowedId(): ReplayedOn {
  const bigint = USERS.columns.map((column) => ({ ...column, type: 'bigint', typeOid: 20 }));
  return {
    engineVersion: '16.11',
    encoding: 'UTF8',
    image: null,
    existed: FRESH,
    baseTakenAsEmpty: false,
    before: ranWith(snapshotOf([{ ...USERS, columns: bigint }], [])),
    after: ranWith(snapshotOf([USERS], []))
  };
}

// A finding's code, the name of its table (none for an enum type's) and the names of the partitions
// folded into it
function tableAndPartitions(found: Finding): [string, string | null, string[]] {
  const table = 'table' in found ? found.table.name : null;
  return [found.code, table, found.partitions.map(({ name }) => name)];
}

// A replay whose head's migrations dropped the column `payload` from the partitioned table
// `public.orders` and from each of its two partitions, which stay attached with the same bounds
function droppedFromPartitioned(): ReplayedOn {
  const [id] = USERS.columns;
  if (id === undefined) throw new Error('the table `USERS` has no column');
  const payload = { ...id, attnum: 2, name: 'payload', type: 'text', typeOid: 25 };
  const tableOf = (
    oid: number,
    name: string,
    parent: SnapshotTable | null,
    columns: SnapshotTable['columns']
  ) => ({
    ...USERS,
    oid,
    name,
    kind: parent === null ? ('partitioned' as const) : ('table' as const),
    partitionOf:
      parent === null
        ? null
        : {
            oid: parent.oid,
            namespace: 'public',
            name: parent.name,
            bound: `FOR VALUES IN (${oid})`
          },
    columns
  });
  const tables = (columns: SnapshotTable['columns']) => {
    const orders = tableOf(10, 'orders', null, columns);
    return [
      orders,
      tableOf(11, 'orders_eu', orders, columns),
      tableOf(12, 'orders_us', orders, columns)
    ];
  };
  return {
    engineVersion: '16.11',
    encoding: 'UTF8',
    image: null,
    existed: FRESH,
    baseTakenAsEmpty: false,
    before: ranWith(snapshotOf(tables([id, payload]), [])),
    after: ranWith(snapshotOf(tables([id]), []))
  };
}

describe('judge', () => {
  test('compares the snapshots as one database and finds the danger among the changes', () => {
    const judged = judge({ replayed: DROPPED, file: fileWith([]) });

    expect(judged.changes.map(({ type }) => type)).toEqual(['table-removed']);
    expect(judged.findings.map(({ code, severity }) => [code, severity])).toEqual([
      ['table-dropped', 'danger']
    ]);
  });

  test('tells a column dropped from a partitioned table once, its partitions folded into it', () => {
    const judged = judge({ replayed: droppedFromPartitioned(), file: fileWith([]) });

    expect(judged.findings.map(tableAndPartitions)).toEqual([
      ['column-dropped', 'orders', ['orders_eu', 'orders_us']]
    ]);
  });

  test('tells a rename from a drop by the ids, as the snapshots are of one database', () => {
    // The same table (same id) under another name
    const renamed: ReplayedOn = {
      engineVersion: '16.11',
      encoding: 'UTF8',
      image: null,
      existed: FRESH,
      baseTakenAsEmpty: false,
      before: DROPPED.before,
      after: ranWith({
        tables: [{ ...USERS, name: 'people' }],
        enums: [],
        leftOut: [],
        schemas: [],
        references: [],
        ...nothingRead()
      })
    };

    const judged = judge({ replayed: renamed, file: fileWith([]) });

    expect(judged.changes.map(({ type }) => type)).toEqual(['table-renamed']);
    expect(judged.findings.some(({ severity }) => severity === 'danger')).toBe(false);
  });

  test('carries the tables each snapshot leaves out, the base’s and the head’s apart', () => {
    const judged = judge({ replayed: DROPPED, file: fileWith([]) });

    expect(judged.baseLeftOut).toEqual([leftOutNamed('_before')]);
    expect(judged.headLeftOut).toEqual([leftOutNamed('_after')]);
  });

  test('matches the danger to an entry that accepts it, with no entry to paste', () => {
    const judged = judge({ replayed: DROPPED, file: fileWith([entryFor('table-dropped')]) });

    expect(judged.accepted.map(({ finding }) => finding.code)).toEqual(['table-dropped']);
    expect(judged.accepting.entries).toEqual([]);
  });

  test('gives the entry to paste for a danger nothing accepts, naming the database when told to', () => {
    const named = judge({ replayed: DROPPED, file: fileWith([]), entryDatabase: 'analytics' });
    const unnamed = judge({ replayed: DROPPED, file: fileWith([]) });

    expect(named.accepted).toEqual([]);
    expect(named.accepting.entries).toContain('  database: analytics');
    expect(unnamed.accepting.entries.join('\n')).not.toContain('database');
  });

  test('matches an entry by the run’s database', () => {
    const entry = entryFor('table-dropped', { database: 'analytics' });

    const same = judge({ replayed: DROPPED, file: fileWith([entry]), database: 'analytics' });
    const other = judge({ replayed: DROPPED, file: fileWith([entry]), database: 'main' });

    expect(same.accepted).toHaveLength(1);
    expect(other.accepted).toEqual([]);
  });

  test('matches a type change exactly unless told to match by its final type', () => {
    const narrowed = narrowedId();
    const entry = entryFor('type-changed', {
      keys: { column: 'id', from: 'smallint', to: 'integer' }
    });

    const exact = judge({ replayed: narrowed, file: fileWith([entry]) });
    const byType = judge({ replayed: narrowed, file: fileWith([entry]), matching: 'final_type' });

    expect(exact.findings.map(({ code }) => code)).toEqual(['type-changed']);
    expect(exact.accepted).toEqual([]);
    expect(exact.accepting.nearMisses.map(({ key }) => key)).toEqual(['from']);
    expect(byType.accepted.map(({ match, entry: held }) => [match, held.from])).toEqual([
      ['final_type', 'smallint']
    ]);
    expect(byType.accepting.entries).toEqual([]);
  });
});

// The major a review replays on when nothing says otherwise, and why
const EXPECTED_SIXTEEN: ExpectedMajor = { major: 16, because: { found: 'default' } };

// What `replayOrRefuse` is given for a replay that can't start: a throwaway database at a port
// nothing listens on, which the replay can't read
const input = (format: 'text' | 'json', shown: ReturnType<typeof checklistOf>) => {
  const throwaway = throwawayOf(
    { BFLOO_REPLAY_DATABASE_URL: 'postgresql://user:secret@127.0.0.1:1/throwaway' },
    '/'
  );
  if ('problem' in throwaway) throw new Error('the throwaway address is usable');
  return {
    options: {
      start: 'main',
      startOption: 'base',
      migrate: 'true',
      timeLimit: 60_000
    },
    expected: EXPECTED_SIXTEEN,
    schemas: ['public'],
    repo: '/',
    startCommit: 'a'.repeat(40),
    headCommit: 'b'.repeat(40),
    headName: 'feature',
    shell: {},
    environment: {},
    throwaway,
    // The address is made up and nothing is connected to: the lock is taken by a stand-in
    takeLock: alwaysHeld,
    shown,
    format,
    command: 'review' as const
  };
};

// The run's ending and its problem when the replay can't start; a replay that did start is a bug of
// the spec
async function refusedRun(
  format: 'text' | 'json',
  shown: ReturnType<typeof checklistOf>
): Promise<Refused> {
  const result = await replayOrRefuse(input(format, shown));
  if (!('outcome' in result)) throw new Error('the replay should have stopped');
  return result;
}

// What the run ends with when the replay can't start
async function refused(
  format: 'text' | 'json',
  shown: ReturnType<typeof checklistOf>
): Promise<Outcome> {
  return (await refusedRun(format, shown)).outcome;
}

describe('replayOrRefuse', () => {
  test('ends the run as one that could not be made when the replay can’t start', async () => {
    const outcome = await refused('text', undefined);

    expect(outcome.exitCode).toBe(4);
    expect(JSON.stringify(outcome.stderr)).toContain('could not be made');
    expect(JSON.stringify(outcome.stderr)).toContain('refused the connection');
  });

  test('says it as a --json problem for --json', async () => {
    const outcome = await refused('json', undefined);

    expect(outcome.exitCode).toBe(4);
    expect(outcome.stdout.join('\n')).toContain('"kind":"replay_failed"');
  });

  test('keeps the problem it said as data, for the comment of a review that could not run', async () => {
    const { problem } = await refusedRun('text', undefined);

    expect(plain(problem.what)).toBe('the throwaway database could not be read');
    expect(problem.fields?.map(({ label }) => label)).toEqual(['why']);
  });

  test('finishes the checklist as the last thing it does for a run it ends', async () => {
    const shown = recordedProgress();
    const checklist = checklistOf('text', shown.start);

    await refused('text', checklist);

    expect(shown.events.at(-1)).toBe('finish');
  });
});

// What a server of the given version says of itself, as the fake reader answers: only the version
// matters to the check
function serverOf(version: string): ServerFacts {
  const [major = '0', minor = '0'] = version.split('.');
  return {
    versionNumber: Number(major) * 10_000 + Number(minor),
    version,
    role: 'postgres',
    database: 'throwaway',
    superuser: true,
    tls: null,
    encoding: 'UTF8'
  };
}

describe('replayOrRefuse, the version of the throwaway', () => {
  test('ends the run as one that could not be made when the throwaway runs another PostgreSQL', async () => {
    const outcome = await refusedOnVersion('18.1', 'text', undefined);

    expect(outcome.exitCode).toBe(4);

    const text = render(outcome.stderr, 0);

    expect(text).toContain(
      'the throwaway database is PostgreSQL 18, and bfloo replays on PostgreSQL 16 unless told otherwise'
    );
    expect(text).toContain('127.0.0.1:1/throwaway');
    expect(text).not.toContain('secret');
  });

  test('says it as a no_database problem for --json, with no password in it', async () => {
    const outcome = await refusedOnVersion('17.2', 'json', undefined);

    const document = outcome.stdout.join('\n');

    expect(outcome.exitCode).toBe(4);
    expect(document).toContain('"kind":"no_database"');
    expect(document).toContain('PostgreSQL 17, and bfloo replays on PostgreSQL 16');
    expect(document).toContain('Give a PostgreSQL 16 database in BFLOO_REPLAY_DATABASE_URL');
    expect(document).not.toContain('secret');
  });

  test('finishes the checklist, with a line of its own as failed, before the error', async () => {
    const shown = recordedProgress();

    await refusedOnVersion('15.4', 'text', checklistOf('text', shown.start));

    expect(shown.events).toContain('fail Could not prepare the replay');
    expect(shown.events.at(-1)).toBe('finish');
  });

  test('says a database that cannot be asked its version as one that cannot be read', async () => {
    const outcome = await refusedRead(
      () => Promise.resolve({ problem: { what: ['it refused the connection'] } }),
      'text',
      undefined
    );

    expect(outcome.exitCode).toBe(4);
    expect(JSON.stringify(outcome.stderr)).toContain('could not be read');
  });
});

// A gate's expectation: the database of `production` runs 16 and is in LATIN1
const LATIN1_SIXTEEN: ExpectedMajor = {
  major: 16,
  because: { found: 'database', environment: 'production', encoding: 'LATIN1' }
};

// What `replayOrRefuse` ends with when a throwaway given, which answers as the fake reader says
// (the version expected, in the encoding given), is held to a target in LATIN1; an answer that
// lets the replay start is a bug of the spec
async function refusedOnEncoding(
  encoding: string,
  format: 'text' | 'json',
  shown: ReturnType<typeof checklistOf>
): Promise<Outcome> {
  const result = await replayOrRefuse({
    ...input(format, shown),
    expected: LATIN1_SIXTEEN,
    readVersion: () => Promise.resolve({ server: { ...serverOf('16.2'), encoding } })
  });
  if (!('outcome' in result)) throw new Error('the replay should have stopped');
  return result.outcome;
}

describe('replayOrRefuse, the encoding of a throwaway given', () => {
  test('ends the run as one that could not be made when the throwaway is in another encoding than the target', async () => {
    const outcome = await refusedOnEncoding('UTF8', 'text', undefined);

    expect(outcome.exitCode).toBe(4);

    const text = render(outcome.stderr, 0);

    expect(text).toContain(
      'the throwaway database is in the encoding UTF8, and production is in LATIN1'
    );
    expect(text).toContain('127.0.0.1:1/throwaway');
    expect(text).toContain(
      'give a database in the encoding LATIN1 in BFLOO_REPLAY_DATABASE_URL, or leave it unset so bfloo starts one.'
    );
    expect(text).not.toContain('secret');
  });

  test('says it as a no_database problem for --json, with no password in it', async () => {
    const outcome = await refusedOnEncoding('UTF8', 'json', undefined);

    const document = outcome.stdout.join('\n');

    expect(outcome.exitCode).toBe(4);
    expect(document).toContain('"kind":"no_database"');
    expect(document).toContain('the throwaway database is in the encoding UTF8');
    expect(document).not.toContain('secret');
  });

  test('finishes the checklist, with a line of its own as failed, before the error', async () => {
    const shown = recordedProgress();

    await refusedOnEncoding('UTF8', 'text', checklistOf('text', shown.start));

    expect(shown.events).toContain('fail Could not prepare the replay');
    expect(shown.events.at(-1)).toBe('finish');
  });

  test('is asked after the major, so a throwaway of another major is told as that', async () => {
    const result = await replayOrRefuse({
      ...input('text', undefined),
      expected: LATIN1_SIXTEEN,
      readVersion: () => Promise.resolve({ server: serverOf('18.1') })
    });

    expect('outcome' in result && render(result.outcome.stderr, 0)).toContain(
      'the throwaway database is PostgreSQL 18'
    );
  });
});

// What `replayOrRefuse` ends with when the fake reader answers as given, so no server of another
// version is started; an answer that lets the replay start is a bug of the spec
async function refusedRead(
  readVersion: ServerReader,
  format: 'text' | 'json',
  shown: ReturnType<typeof checklistOf>
): Promise<Outcome> {
  const result = await replayOrRefuse({ ...input(format, shown), readVersion });
  if (!('outcome' in result)) throw new Error('the replay should have stopped');
  return result.outcome;
}

// What `replayOrRefuse` ends with when the throwaway answers with a version bfloo does not read
function refusedOnVersion(
  version: string,
  format: 'text' | 'json',
  shown: ReturnType<typeof checklistOf>
): Promise<Outcome> {
  return refusedRead(() => Promise.resolve({ server: serverOf(version) }), format, shown);
}

describe('madeNothingToCompare', () => {
  // `madeNothingToCompare` for the schemas compared, `public` unless given
  function noTables(replayed: Replayed, schemas: readonly string[] = ['public']): boolean {
    return madeNothingToCompare(replayed, schemas);
  }

  test('is true when neither commit holds a table or a left-out table', () => {
    expect(noTables(replayWith({}, {}))).toBe(true);
  });

  test('is false for a first migration that makes only an enum type in a schema compared', () => {
    expect(noTables(replayWith({}, { enums: [STATUS] }))).toBe(false);
  });

  test('is false for an enum type at the base alone, as for a table', () => {
    expect(noTables(replayWith({ enums: [STATUS] }, {}))).toBe(false);
  });

  test('does not count an enum type in a schema that is not compared', () => {
    expect(noTables(replayWith({}, { enums: [{ ...STATUS, namespace: 'other' }] }))).toBe(true);
  });

  test('does not count an enum type the throwaway held before anything ran', () => {
    const existed = { schemas: ['public'], enums: [{ namespace: 'public', name: 'status' }] };

    expect(noTables(replayWith({ enums: [STATUS] }, { enums: [STATUS] }, existed))).toBe(true);
  });

  test('is false for a first migration that makes only a schema compared', () => {
    expect(noTables(replayWith({}, { schemas: ['app', 'public'] }), ['app', 'public'])).toBe(false);
  });

  test('is false for a schema made at the base alone', () => {
    expect(noTables(replayWith({ schemas: ['app', 'public'] }, {}), ['app'])).toBe(false);
  });

  test('is true when the only schema compared is the one every fresh database has', () => {
    expect(noTables(replayWith({ schemas: ['public'] }, { schemas: ['public'] }))).toBe(true);
  });

  test('does not count a schema a database given had already, listed', () => {
    const existed = { schemas: ['app', 'public'], enums: [] };

    expect(
      noTables(
        replayWith({ schemas: ['app', 'public'] }, { schemas: ['app', 'public'] }, existed),
        ['app']
      )
    ).toBe(true);
  });

  test('does not count a schema the config does not list: the command made no table in any listed', () => {
    expect(noTables(replayWith({}, { schemas: ['drizzle', 'public'] }))).toBe(true);
  });

  test('is false for a first migration: nothing at the base, a table at the head', () => {
    expect(noTables(replayWith({}, { tables: [USERS] }))).toBe(false);
  });

  test('is false for tables at the base and none at the head, which is a real change', () => {
    expect(noTables(replayWith({ tables: [USERS] }, {}))).toBe(false);
  });

  test('is false for tables at both commits', () => {
    expect(noTables(replayWith({ tables: [USERS] }, { tables: [USERS] }))).toBe(false);
  });

  test('is false for a project whose tool made only its own bookkeeping table, at the head', () => {
    expect(noTables(replayWith({}, { leftOut: [leftOutNamed('_prisma_migrations')] }))).toBe(false);
  });

  test('is false for a left-out table at the base alone', () => {
    expect(noTables(replayWith({ leftOut: [leftOutNamed('_prisma_migrations')] }, {}))).toBe(false);
  });

  test('is false for a left-out table at both commits and no table at either', () => {
    const left = [leftOutNamed('_prisma_migrations')];

    expect(noTables(replayWith({ leftOut: left }, { leftOut: left }))).toBe(false);
  });

  test('does not count a table in a schema that is not compared', () => {
    const elsewhere = { ...USERS, namespace: 'other' };

    expect(noTables(replayWith({}, { tables: [elsewhere] }))).toBe(true);
  });

  test('does not count a table in bfloo’s own namespace for one the migrations made', () => {
    const own: SnapshotLeftOut = { namespace: 'bfloo', name: 'lock', why: 'bfloo' };
    const held = { ...USERS, namespace: 'bfloo' };

    expect(noTables(replayWith({ leftOut: [own] }, { leftOut: [own], tables: [held] }))).toBe(true);
  });

  test('counts a table in any of the schemas compared', () => {
    const app = { ...USERS, namespace: 'app' };

    expect(noTables(replayWith({}, { tables: [app] }), ['public', 'app'])).toBe(false);
  });
});

describe('noneListedRefusal', () => {
  // What the refusal is for the schemas the config lists and those some database had
  function noneListedFor(
    compared: readonly string[],
    format: 'text' | 'json' = 'text',
    checklistShown = false,
    command: 'review' | 'gate' = 'review'
  ): Refused | undefined {
    return noneListedRefusal({
      listed: ['pubic', 'app'],
      compared,
      format,
      command,
      checklistShown
    });
  }

  test('gives nothing when a listed schema was compared', () => {
    expect(noneListedFor(['app'])).toBeUndefined();
  });

  test('keeps the problem as data, a run that could not be made, for the comment', () => {
    const problem = noneListedFor([])?.problem;

    expect(plain(problem?.what ?? [])).toBe(
      "none of the schemas bfloo/config.yaml lists is in the databases: 'pubic', 'app'"
    );
    expect(problem?.standalone).toBeUndefined();
    expect(problem?.fields?.map(({ label }) => label)).toEqual(['migrations']);
  });

  test('ends with exit code 4, in the words of the command that ran', () => {
    const review = noneListedFor([]);
    const gate = noneListedFor([], 'text', false, 'gate');

    expect(review?.outcome.exitCode).toBe(4);
    expect(render(review?.outcome.stderr ?? [], 0)).toContain(
      "✗ bfloo review could not be made: none of the schemas bfloo/config.yaml lists is in the databases: 'pubic', 'app'"
    );
    expect(render(gate?.outcome.stderr ?? [], 0)).toContain('✗ bfloo gate could not be made:');
  });

  test('starts the error with a blank line after a shown checklist, and not otherwise', () => {
    expect(noneListedFor([], 'text', true)?.outcome.stderr[0]).toEqual([]);
    expect(noneListedFor([], 'text', false)?.outcome.stderr[0]).not.toEqual([]);
  });

  test('says it as a config problem with --json, the migrations ran and the next step in one message', () => {
    const outcome = noneListedFor([], 'json')?.outcome;

    expect(outcome?.exitCode).toBe(4);
    expect(outcome?.stderr).toEqual([]);
    expect(JSON.parse(render(outcome?.stdout ?? [], 0))).toEqual({
      problems: [
        {
          kind: 'config',
          message: expect.stringContaining(
            "bfloo review could not be made: none of the schemas bfloo/config.yaml lists is in the databases: 'pubic', 'app'. migrations: ran at both commits. Check the names of the schemas in bfloo/config.yaml, then run it again."
          )
        }
      ]
    });
  });
});

describe('noTablesRefusal', () => {
  // What the refusal is for a replay with the tables given at the head and none at the base, the
  // problem kept as data beside the outcome
  function refusedFor(
    after: SnapshotTable[],
    format: 'text' | 'json' = 'text',
    checklistShown = false
  ): Refused | undefined {
    return refusedWith(replayWith({}, { tables: after }), ['public'], format, checklistShown);
  }

  // What the refusal is for any replay, with the schemas the config lists
  function refusedWith(
    replayed: Replayed,
    schemas: readonly string[],
    format: 'text' | 'json' = 'text',
    checklistShown = false
  ): Refused | undefined {
    return noTablesRefusal({
      replayed,
      schemas,
      options: { start: 'main', migrate: 'true' },
      startCommit: 'a'.repeat(40),
      headCommit: 'b'.repeat(40),
      headName: 'feature',
      format,
      command: 'review',
      checklistShown
    });
  }

  // What the refusal says for the same replay, as the run ends with it
  function refusalFor(
    after: SnapshotTable[],
    format: 'text' | 'json' = 'text',
    checklistShown = false
  ): Outcome | undefined {
    return refusedFor(after, format, checklistShown)?.outcome;
  }

  test('keeps the problem as data, with the command and no one commit, for the comment', () => {
    const problem = refusedFor([])?.problem;

    expect(plain(problem?.what ?? [])).toBe('the migrate command made no tables');
    expect(problem?.commit).toBeUndefined();
    expect(problem?.fields?.map(({ label }) => label)).toEqual(['command', 'commits', 'ended']);
  });

  test('gives nothing when the replay made a table in the schemas compared', () => {
    expect(refusalFor([USERS])).toBeUndefined();
  });

  test('ends a replay that made none with exit code 4 and says the migrate command did nothing', () => {
    const outcome = refusalFor([]);

    expect(outcome?.exitCode).toBe(4);
    expect(render(outcome?.stderr ?? [], 0)).toContain('the migrate command made no tables');
  });

  test('starts the error with a blank line after a shown checklist, and not otherwise', () => {
    expect(refusalFor([], 'text', true)?.stderr[0]).toEqual([]);
    expect(refusalFor([], 'text', false)?.stderr[0]).not.toEqual([]);
  });

  test('says it as a replay_failed problem with --json', () => {
    const outcome = refusalFor([], 'json');

    expect(outcome?.stdout.join('\n')).toContain('"kind":"replay_failed"');
  });

  test('gives nothing for a first migration that makes only an enum type', () => {
    expect(refusedWith(replayWith({}, { enums: [STATUS] }), ['public'])).toBeUndefined();
  });

  test('gives nothing for a first migration that makes a listed schema and an unlisted one', () => {
    const made = replayWith({}, { schemas: ['app', 'drizzle', 'public'] });

    expect(refusedWith(made, ['app', 'public'])).toBeUndefined();
  });

  test('says nothing of a schema made when a listed one was, or when the command made none', () => {
    expect(refusedFor([])?.problem.fields?.map(({ label }) => label)).toEqual([
      'command',
      'commits',
      'ended'
    ]);
  });

  describe('when the command made a schema the config does not list', () => {
    // A replay whose migrations made the schemas given and nothing in `public`
    const madeOnly = (...schemas: string[]) =>
      replayWith({}, { schemas: [...schemas, 'public'].sort() });

    test('names it in a field after how the command ended', () => {
      const problem = refusedWith(madeOnly('drizzle'), ['public'])?.problem;

      expect(problem?.fields?.map(({ label }) => label)).toEqual([
        'command',
        'commits',
        'ended',
        'made'
      ]);
      expect(plain(problem?.fields?.[3]?.value ?? [])).toBe(
        'schema drizzle, which the config does not list'
      );
    });

    test('keeps the summary and the page, and says in the next step what to list', () => {
      const problem = refusedWith(madeOnly('drizzle'), ['public'])?.problem;

      expect(plain(problem?.what ?? [])).toBe('the migrate command made no tables');
      expect(plain(problem?.next ?? [])).toBe(
        'the command ran, but made nothing in the schemas the config lists (public). Check that it found your migrations. If they make things in drizzle, list it under schemas in bfloo/config.yaml.'
      );
      expect(problem?.see?.url).toContain('migrate-command.md');
    });

    test('reads several as a list, in byte order, in the field and the next step', () => {
      const problem = refusedWith(madeOnly('supabase_migrations', 'audit'), ['public'])?.problem;

      expect(plain(problem?.fields?.[3]?.value ?? [])).toBe(
        'schemas audit and supabase_migrations, which the config does not list'
      );
      expect(plain(problem?.next ?? [])).toBe(
        'the command ran, but made nothing in the schemas the config lists (public). Check that it found your migrations. If they make things in audit or supabase_migrations, list them under schemas in bfloo/config.yaml.'
      );
    });

    test('names every schema the config lists, one no snapshot has included, never none', () => {
      const problem = refusedWith(madeOnly('drizzle'), ['missing', 'public'])?.problem;

      expect(plain(problem?.next ?? [])).toContain(
        'the schemas the config lists (missing and public).'
      );
    });

    test('names a schema made alone, the checklist shown or not, with --json too', () => {
      const outcome = refusedWith(madeOnly('drizzle'), ['public'], 'json', true)?.outcome;

      expect(outcome?.stdout.join('\n')).toContain(
        'made: schema drizzle, which the config does not list'
      );
    });

    test('does not name a schema a database given had already', () => {
      const existed = { schemas: ['drizzle', 'public'], enums: [] };
      const had = replayWith({}, { schemas: ['drizzle', 'public'] }, existed);

      expect(refusedWith(had, ['public'])?.problem.fields?.map(({ label }) => label)).toEqual([
        'command',
        'commits',
        'ended'
      ]);
    });
  });
});

describe('schemasMade', () => {
  test('lists the schemas a snapshot has that the throwaway did not hold before, once each', () => {
    const replayed = replayWith({ schemas: ['b', 'public'] }, { schemas: ['a', 'b', 'public'] });

    expect(schemasMade(replayed)).toEqual(['a', 'b']);
  });

  test('lists a schema made at the base and dropped at the head, after the head’s', () => {
    const replayed = replayWith({ schemas: ['gone', 'public'] }, { schemas: ['kept', 'public'] });

    expect(schemasMade(replayed)).toEqual(['kept', 'gone']);
  });

  test('lists none when the throwaway held them all', () => {
    const existed = { schemas: ['a', 'public'], enums: [] };

    expect(schemasMade(replayWith({}, { schemas: ['a', 'public'] }, existed))).toEqual([]);
  });
});

describe('judge, the version', () => {
  test('carries the PostgreSQL version the replay ran on, as the server named it', () => {
    const judged = judge({ replayed: { ...DROPPED, engineVersion: '16.4' }, file: fileWith([]) });

    expect(judged.engineVersion).toBe('16.4');
  });
});

// What `replayOrRefuse` ends with when the throwaway, which answers with the version given, is
// held to the expected major; the run is expected to end, whichever way
async function endedWith(version: string, expected: ExpectedMajor): Promise<Outcome> {
  const result = await replayOrRefuse({
    ...input('text', undefined),
    expected,
    readVersion: () => Promise.resolve({ server: serverOf(version) })
  });
  if (!('outcome' in result)) throw new Error('the replay should have stopped');
  return result.outcome;
}

// The image `replayOrRefuse` starts the throwaway from, seen as the argument of the `docker run` a
// fake docker records, which starts nothing: the run ends as one that could not be made
async function imageStartedFor(
  expected: ExpectedMajor,
  engineImage: string | undefined
): Promise<string[]> {
  const docker = fakeDocker('case "$1" in run) exit 0;; esac');
  const given = input('text', undefined);
  const result = await replayOrRefuse({
    ...given,
    options: { ...given.options, ...(engineImage === undefined ? {} : { engineImage }) },
    expected,
    shell: docker.shell,
    throwaway: { start: true }
  });
  if (!('outcome' in result)) throw new Error('the replay should have stopped');
  return (
    docker
      .calls()
      .find((call) => call.startsWith('run '))
      ?.split(' ') ?? []
  );
}

describe('replayOrRefuse, the expected major', () => {
  test('says a gate’s refusal by the environment whose database runs the expected major', async () => {
    const outcome = await endedWith('16.2', {
      major: 17,
      because: { found: 'database', environment: 'production', encoding: 'UTF8' }
    });

    expect(render(outcome.stderr, 0)).toContain(
      'the throwaway database is PostgreSQL 16, and production runs PostgreSQL 17'
    );
  });

  test('accepts a throwaway of the expected major, whichever it is, and goes on to the replay', async () => {
    // The replay itself can't run here (the repository is `/`): it stops after the version was
    // accepted, as a replay that failed and not as a throwaway refused
    const outcome = await endedWith('17.2', {
      major: 17,
      because: { found: 'database', environment: 'production', encoding: 'UTF8' }
    });

    expect(outcome.exitCode).toBe(4);
    expect(render(outcome.stderr, 0)).toContain('the throwaway database could not be read');
  });
});

describe('replayOrRefuse, the image of a started throwaway', () => {
  test('is the pinned image of the expected major when --engine-image is left out', async () => {
    const sixteen = await imageStartedFor(EXPECTED_SIXTEEN, undefined);
    const seventeen = await imageStartedFor(
      {
        major: 17,
        because: { found: 'database', environment: 'production', encoding: 'UTF8' }
      },
      undefined
    );

    expect(sixteen).toContain(POSTGRES_IMAGES[16]);
    expect(seventeen).toContain(POSTGRES_IMAGES[17]);
    expect(seventeen).not.toContain(POSTGRES_IMAGES[16]);
  });

  test('is the image the person gave, whatever the expected major', async () => {
    const started = await imageStartedFor(EXPECTED_SIXTEEN, 'postgis/postgis:16-3.4');

    expect(started).toContain('postgis/postgis:16-3.4');
    expect(started).not.toContain(POSTGRES_IMAGES[16]);
  });
});
