// `judge` and `replayOrRefuse`: what both commands do between finding the commits and building
// their record: the snapshots compared as one database, the findings, the accepted dangers matched
// to them and each snapshot's left-out tables carried along; and a replay that can't be made ends
// the run as a refusal, in the form asked for, the checklist finished first

import { describe, expect, test } from 'bun:test';

import { entryFor } from '../acceptance/match.fixtures.ts';
import type { Outcome } from '../output/types.ts';
import type { Replayed, ReplayedCommit } from '../replay/types.ts';
import type { Snapshot, SnapshotLeftOut, SnapshotTable } from '../snapshot/types.ts';
import { recordedProgress } from '../test/progress.fixtures.ts';
import type { AcceptedFile } from './accepted-dangers.ts';
import { checklistOf } from './checklist.ts';
import { judge, replayOrRefuse } from './judge.ts';
import { throwawayOf } from './repository.ts';

// The table `public.users`, with one column, as the database holds it before the head's migrations
const USERS: SnapshotTable = {
  oid: 1,
  namespace: 'public',
  name: 'users',
  kind: 'table',
  partitionOf: null,
  columns: [
    {
      attnum: 1,
      name: 'id',
      type: 'integer',
      notNull: false,
      default: null,
      identity: null,
      generated: null,
      collation: null,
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
  clonedIndexes: []
};

// A table a snapshot leaves out, told apart from another by its name
function leftOutNamed(name: string): SnapshotLeftOut {
  return { namespace: 'public', name, why: 'bookkeeping', tool: 'Prisma' };
}

// What a replay ran at one commit: the snapshot, and nothing else a judgment reads
function ranWith(snapshot: Snapshot): ReplayedCommit {
  return { snapshot, exit: 0, output: '' };
}

// A replay whose head's migrations dropped `public.users`, each snapshot leaving out a table of its
// own name
const DROPPED: Replayed = {
  before: ranWith({ tables: [USERS], enums: [], leftOut: [leftOutNamed('_before')] }),
  after: ranWith({ tables: [], enums: [], leftOut: [leftOutNamed('_after')] })
};

// An accepted-dangers file with the entries given, at the repository's root
function fileWith(entries: AcceptedFile['entries']): AcceptedFile {
  return {
    entries,
    earlier: [],
    exists: true,
    uncommitted: false,
    path: 'bfloo/accepted-dangers.yaml',
    shown: 'bfloo/accepted-dangers.yaml'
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

  test('tells a rename from a drop by the ids, as the snapshots are of one database', () => {
    // The same table (same id) under another name
    const renamed: Replayed = {
      before: DROPPED.before,
      after: ranWith({ tables: [{ ...USERS, name: 'people' }], enums: [], leftOut: [] })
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
});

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
      base: 'main',
      migrate: 'true',
      timeLimit: 60_000,
      postgresImage: 'postgres:16-alpine'
    },
    repo: '/',
    baseCommit: 'a'.repeat(40),
    headCommit: 'b'.repeat(40),
    headName: 'feature',
    shell: {},
    throwaway,
    shown,
    format,
    command: 'review' as const
  };
};

// What the run ends with when the replay can't start; a replay that did start is a bug of the spec
async function refused(
  format: 'text' | 'json',
  shown: ReturnType<typeof checklistOf>
): Promise<Outcome> {
  const result = await replayOrRefuse(input(format, shown));
  if (!('outcome' in result)) throw new Error('the replay should have stopped');
  return result.outcome;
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

  test('finishes the checklist as the last thing it does for a run it ends', async () => {
    const shown = recordedProgress();
    const checklist = checklistOf('text', shown.start);

    await refused('text', checklist);

    expect(shown.events.at(-1)).toBe('finish');
  });
});
