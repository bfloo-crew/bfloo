// `matchDangers`: which danger findings the entries of the file accept, for each code, by every
// key compared exactly, by the database, several entries, the entry that is named, the near miss,
// the skipped match (an entry for another database) and what is left silent; and the gate's way,
// which matches a type change on its final type alone

import { describe, expect, test } from 'bun:test';

import type { Finding } from '../findings/types.ts';
import { at, found, foundEnum } from '../review/review.fixtures.ts';
import { DANGER_KEYS } from './constants.ts';
import { isDangerCode } from './finding-keys.ts';
import { DANGER_VALUES, DANGERS, entryFor } from './match.fixtures.ts';
import { matchDangers } from './match.ts';
import type { AcceptedDanger } from './types.ts';

// The seven codes a file can accept, each with its own case below
const CODES = Object.keys(DANGER_KEYS).filter(isDangerCode);

describe('matchDangers, an entry that accepts a finding', () => {
  test.each(CODES.map((code) => ({ code })))(
    'accepts the $code finding when every key its code takes is equal',
    ({ code }) => {
      const entry = entryFor(code);

      const matched = matchDangers([DANGERS[code]], [entry]);

      expect(matched.accepted).toEqual([{ finding: DANGERS[code], entry, match: 'exact' }]);
      expect(matched.nearMisses).toEqual([]);
    }
  );

  test.each(CODES.flatMap((code) => DANGER_KEYS[code].map((key) => ({ code, key }))))(
    'does not accept the $code finding when its $key differs',
    ({ code, key }) => {
      const entry = entryFor(code, { keys: { [key]: 'other' } });

      expect(matchDangers([DANGERS[code]], [entry]).accepted).toEqual([]);
    }
  );

  test('does not accept a column dropped by an entry for the same column replaced', () => {
    const entry = entryFor('column-replaced');

    expect(matchDangers([DANGERS['column-dropped']], [entry]).accepted).toEqual([]);
  });

  test('compares exactly: no case folding, no trimming', () => {
    expect(
      matchDangers(
        [DANGERS['column-dropped']],
        [entryFor('column-dropped', { keys: { column: 'Nickname' } })]
      ).accepted
    ).toEqual([]);
    expect(
      matchDangers(
        [DANGERS['column-dropped']],
        [entryFor('column-dropped', { keys: { column: 'nickname ' } })]
      ).accepted
    ).toEqual([]);
  });

  test('takes a table dropped by the name the finding gives, its earlier one', () => {
    const finding = found(
      'table-dropped',
      'danger',
      null,
      { kind: 'table' },
      at('accounts', 'billing')
    );
    const entry = entryFor('table-dropped', { keys: { schema: 'billing', table: 'accounts' } });

    expect(matchDangers([finding], [entry]).accepted).toEqual([{ finding, entry, match: 'exact' }]);
  });

  test('takes the enum type’s own schema and name, not a table’s', () => {
    const finding = foundEnum(
      'enum-label-removed',
      'danger',
      { label: 'A' },
      {
        namespace: 'sales',
        name: 'stage'
      }
    );
    const entry = entryFor('enum-label-removed', {
      keys: { schema: 'sales', enum: 'stage', label: 'A' }
    });

    expect(matchDangers([finding], [entry]).accepted).toEqual([{ finding, entry, match: 'exact' }]);
  });

  test('compares a name with a dot or a capital as it is', () => {
    const finding = found('column-dropped', 'danger', 'Odd.Name', {}, at('User Data', 'My.Schema'));
    const entry = entryFor('column-dropped', {
      keys: { schema: 'My.Schema', table: 'User Data', column: 'Odd.Name' }
    });

    expect(matchDangers([finding], [entry]).accepted).toEqual([{ finding, entry, match: 'exact' }]);
  });

  test('never accepts a finding that is not a danger, though an entry names its code and object', () => {
    const warning = found('type-changed', 'warning', 'id', { before: 'integer', after: 'bigint' });

    const matched = matchDangers([warning], [entryFor('type-changed')]);

    expect(matched).toEqual({ accepted: [], nearMisses: [], skipped: [] });
  });

  test('never accepts a finding of a code no file can name', () => {
    const renamed = found('column-renamed', 'warning', 'name', { before: 'a', after: 'name' });

    expect(matchDangers([renamed], [entryFor('column-dropped')])).toEqual({
      accepted: [],
      nearMisses: [],
      skipped: []
    });
  });

  test('does not accept a type change whose facts hold no types', () => {
    const finding = found('type-changed', 'danger', 'id', {});

    expect(matchDangers([finding], [entryFor('type-changed')]).accepted).toEqual([]);
  });
});

describe('matchDangers, the database', () => {
  test('lets an entry with no database accept the finding in any run', () => {
    const entry = entryFor('column-dropped');

    expect(matchDangers([DANGERS['column-dropped']], [entry], 'analytics').accepted).toHaveLength(
      1
    );
    expect(matchDangers([DANGERS['column-dropped']], [entry], undefined).accepted).toHaveLength(1);
  });

  test('lets an entry that names the run’s database accept the finding', () => {
    const entry = entryFor('column-dropped', { database: 'analytics' });

    expect(matchDangers([DANGERS['column-dropped']], [entry], 'analytics').accepted).toHaveLength(
      1
    );
  });

  test('does not let an entry that names another database accept the finding', () => {
    const entry = entryFor('column-dropped', { database: 'main' });

    expect(matchDangers([DANGERS['column-dropped']], [entry], 'analytics').accepted).toEqual([]);
  });

  test('lets a run that names no database match only the entries that name none', () => {
    const named = entryFor('column-dropped', { database: 'main' });

    expect(matchDangers([DANGERS['column-dropped']], [named]).accepted).toEqual([]);
    expect(
      matchDangers([DANGERS['column-dropped']], [named, entryFor('column-dropped', { line: 9 })])
        .accepted[0]?.entry.line
    ).toBe(9);
  });

  test('compares the database exactly', () => {
    const entry = entryFor('column-dropped', { database: 'Analytics' });

    expect(matchDangers([DANGERS['column-dropped']], [entry], 'analytics').accepted).toEqual([]);
  });
});

describe('matchDangers, several findings and entries', () => {
  test('accepts every finding an entry matches, in the findings’ order', () => {
    const findings = [
      DANGERS['table-dropped'],
      DANGERS['column-dropped'],
      DANGERS['not-null-added']
    ];
    const entries = [entryFor('not-null-added'), entryFor('table-dropped')];

    const matched = matchDangers(findings, entries);

    expect(matched.accepted.map(({ finding }) => finding.code)).toEqual([
      'table-dropped',
      'not-null-added'
    ]);
  });

  test('names the first entry in file order that matches, though several do', () => {
    const entries = [
      entryFor('column-dropped', { line: 3 }),
      entryFor('column-dropped', { line: 9 })
    ];

    const matched = matchDangers([DANGERS['column-dropped']], entries);

    expect(matched.accepted).toHaveLength(1);
    expect(matched.accepted[0]?.entry.line).toBe(3);
  });

  test('skips an earlier entry for another database to name a later one that applies', () => {
    const entries = [
      entryFor('column-dropped', { line: 3, database: 'main' }),
      entryFor('column-dropped', { line: 9, database: 'analytics' })
    ];

    expect(
      matchDangers([DANGERS['column-dropped']], entries, 'analytics').accepted[0]?.entry.line
    ).toBe(9);
  });

  test('accepts two dangers about one column by their own codes', () => {
    const replaced = DANGERS['column-replaced'];
    const dropped = DANGERS['column-dropped'];

    const matched = matchDangers(
      [replaced, dropped],
      [entryFor('column-dropped', { line: 3 }), entryFor('column-replaced', { line: 9 })]
    );

    expect(matched.accepted.map(({ finding, entry }) => [finding.code, entry.line])).toEqual([
      ['column-replaced', 9],
      ['column-dropped', 3]
    ]);
  });

  test('keeps the finding as the very object it was given', () => {
    const [match] = matchDangers(
      [DANGERS['column-dropped']],
      [entryFor('column-dropped')]
    ).accepted;

    expect(match?.finding).toBe(DANGERS['column-dropped']);
  });
});

describe('matchDangers, the near miss', () => {
  // The near misses of one finding against some entries, as `[line, key, written, found]`
  function nearOf(finding: Finding, entries: AcceptedDanger[], database?: string) {
    return matchDangers([finding], entries, database).nearMisses.map((near) => [
      near.entry.line,
      near.key,
      near.written,
      near.found
    ]);
  }

  test('tells an entry of the same code that differs in exactly one key, with the key and both values', () => {
    const entry = entryFor('column-dropped', { keys: { column: 'nikname' } });

    expect(nearOf(DANGERS['column-dropped'], [entry])).toEqual([
      [5, 'column', 'nikname', 'nickname']
    ]);
  });

  test.each(CODES.flatMap((code) => DANGER_KEYS[code].map((key) => ({ code, key }))))(
    'tells a near miss of the $code finding in its $key',
    ({ code, key }) => {
      const entry = entryFor(code, { keys: { [key]: 'other' } });
      const [near] = matchDangers([DANGERS[code]], [entry]).nearMisses;

      expect(near).toEqual({
        finding: DANGERS[code],
        at: 0,
        entry,
        key,
        written: 'other',
        found: DANGER_VALUES[code][key] ?? ''
      });
    }
  );

  test('tells none when two keys differ', () => {
    const entry = entryFor('column-dropped', { keys: { table: 'people', column: 'nikname' } });

    expect(nearOf(DANGERS['column-dropped'], [entry])).toEqual([]);
  });

  test('tells none when the code differs, whatever the keys', () => {
    const entry = entryFor('column-replaced', { keys: { column: 'nikname' } });

    expect(nearOf(DANGERS['column-dropped'], [entry])).toEqual([]);
  });

  test('tells the first such entry in file order, only one for a finding', () => {
    const entries = [
      entryFor('column-dropped', { line: 3, keys: { column: 'nikname' } }),
      entryFor('column-dropped', { line: 9, keys: { table: 'people' } })
    ];

    expect(nearOf(DANGERS['column-dropped'], entries)).toEqual([
      [3, 'column', 'nikname', 'nickname']
    ]);
  });

  test('tells none for a danger an entry accepts, though another entry nearly names it', () => {
    const entries = [
      entryFor('column-dropped', { line: 3, keys: { column: 'nikname' } }),
      entryFor('column-dropped', { line: 9 })
    ];

    const matched = matchDangers([DANGERS['column-dropped']], entries);

    expect(matched.accepted[0]?.entry.line).toBe(9);
    expect(matched.nearMisses).toEqual([]);
  });

  test('does not look at an entry for another database', () => {
    const entry = entryFor('column-dropped', { database: 'main', keys: { column: 'nikname' } });

    expect(nearOf(DANGERS['column-dropped'], [entry], 'analytics')).toEqual([]);
    expect(nearOf(DANGERS['column-dropped'], [entry], 'main')).toHaveLength(1);
  });

  test('tells a near miss for each danger it belongs to, in the findings’ order', () => {
    const findings = [DANGERS['table-dropped'], DANGERS['column-dropped']];
    const entries = [
      entryFor('column-dropped', { keys: { column: 'nikname' } }),
      entryFor('table-dropped', { keys: { table: 'user' } })
    ];

    const matched = matchDangers(findings, entries);

    expect(matched.nearMisses.map(({ finding }) => finding.code)).toEqual([
      'table-dropped',
      'column-dropped'
    ]);
  });

  test('tells where each finding is among those given, so a text finds its row', () => {
    const findings = [DANGERS['table-dropped'], DANGERS['column-dropped']];
    const entries = [entryFor('column-dropped', { keys: { column: 'nikname' } })];

    const matched = matchDangers(findings, entries);

    expect(matched.nearMisses.map(({ at }) => at)).toEqual([1]);
  });
});

describe('matchDangers, silence', () => {
  test('says nothing for entries and no findings', () => {
    expect(matchDangers([], [entryFor('column-dropped')])).toEqual({
      accepted: [],
      nearMisses: [],
      skipped: []
    });
  });

  test('says nothing for findings and no entries', () => {
    expect(matchDangers(Object.values(DANGERS), [])).toEqual({
      accepted: [],
      nearMisses: [],
      skipped: []
    });
  });

  test('says nothing of an entry that matches no finding, for another object or another code', () => {
    const entries = [
      entryFor('column-dropped', { keys: { table: 'orders', column: 'total' } }),
      entryFor('enum-label-removed', { keys: { enum: 'mood', label: 'SAD' } })
    ];

    expect(matchDangers([DANGERS['column-dropped'], DANGERS['table-dropped']], entries)).toEqual({
      accepted: [],
      nearMisses: [],
      skipped: []
    });
  });
});

describe('matchDangers, the skipped match', () => {
  test('tells an entry for a database that names the danger exactly when the run names none', () => {
    const entry = entryFor('column-dropped', { database: 'analytics', line: 7 });

    const matched = matchDangers([DANGERS['column-dropped']], [entry]);

    expect(matched.accepted).toEqual([]);
    expect(matched.skipped).toEqual([
      {
        finding: DANGERS['column-dropped'],
        at: 0,
        entry,
        entryDatabase: 'analytics',
        runDatabase: undefined
      }
    ]);
  });

  test('tells an entry for a database when the run names another one, and which', () => {
    const entry = entryFor('column-dropped', { database: 'analytics', line: 7 });

    const matched = matchDangers([DANGERS['column-dropped']], [entry], 'main');

    expect(matched.skipped).toEqual([
      {
        finding: DANGERS['column-dropped'],
        at: 0,
        entry,
        entryDatabase: 'analytics',
        runDatabase: 'main'
      }
    ]);
  });

  test.each(CODES.map((code) => ({ code })))(
    'tells a skipped match of the $code finding',
    ({ code }) => {
      const entry = entryFor(code, { database: 'analytics' });

      expect(matchDangers([DANGERS[code]], [entry], 'main').skipped).toHaveLength(1);
    }
  );

  test('tells nothing when the entry applies: it accepts, and nothing is skipped', () => {
    const entry = entryFor('column-dropped', { database: 'analytics' });

    const matched = matchDangers([DANGERS['column-dropped']], [entry], 'analytics');

    expect(matched.accepted).toHaveLength(1);
    expect(matched.skipped).toEqual([]);
  });

  test('tells nothing for an entry that names no database, which applies to every run', () => {
    const matched = matchDangers([DANGERS['column-dropped']], [entryFor('column-dropped')]);

    expect(matched.skipped).toEqual([]);
  });

  test('tells nothing when an applicable entry accepts, though another entry is for another database', () => {
    const entries = [
      entryFor('column-dropped', { database: 'analytics', line: 3 }),
      entryFor('column-dropped', { line: 9 })
    ];

    const matched = matchDangers([DANGERS['column-dropped']], entries, 'main');

    expect(matched.accepted[0]?.entry.line).toBe(9);
    expect(matched.skipped).toEqual([]);
  });

  test('tells nothing when a key differs, though the database does too', () => {
    const entry = entryFor('column-dropped', {
      database: 'analytics',
      keys: { column: 'nikname' }
    });

    expect(matchDangers([DANGERS['column-dropped']], [entry], 'main').skipped).toEqual([]);
  });

  test('tells the first such entry in file order, only one for a finding', () => {
    const entries = [
      entryFor('column-dropped', { database: 'analytics', line: 3 }),
      entryFor('column-dropped', { database: 'reports', line: 9 })
    ];

    const matched = matchDangers([DANGERS['column-dropped']], entries);

    expect(matched.skipped.map(({ entry }) => entry.line)).toEqual([3]);
  });

  test('wins over a near miss of the same finding', () => {
    const entries = [
      entryFor('column-dropped', { line: 3, keys: { column: 'nikname' } }),
      entryFor('column-dropped', { database: 'analytics', line: 9 })
    ];

    const matched = matchDangers([DANGERS['column-dropped']], entries);

    expect(matched.skipped.map(({ entry }) => entry.line)).toEqual([9]);
    expect(matched.nearMisses).toEqual([]);
  });

  test('tells where each finding is among those given, in the findings’ order', () => {
    const findings = [DANGERS['table-dropped'], DANGERS['column-dropped']];
    const entries = [entryFor('column-dropped', { database: 'analytics' })];

    const matched = matchDangers(findings, entries);

    expect(matched.skipped.map(({ at }) => at)).toEqual([1]);
  });
});

// The two codes whose entries the gate matches by their final type
const TYPE_CODES = ['type-changed', 'type-changed-unknown'] as const;

// Whether a code is one of the two type changes
function isTypeCode(code: string): boolean {
  return TYPE_CODES.some((type) => type === code);
}

// The gate's way: the findings against the entries, a type change matched on its final type alone
function byFinalType(findings: Finding[], entries: AcceptedDanger[], database?: string) {
  return matchDangers(findings, entries, database, 'final_type');
}

describe('matchDangers, the gate’s way: a type change by its final type alone', () => {
  test.each(TYPE_CODES.map((code) => ({ code })))(
    'accepts the $code finding whatever the entry says it went from, and says by its final type',
    ({ code }) => {
      const entry = entryFor(code, { keys: { from: 'smallint' } });

      const matched = byFinalType([DANGERS[code]], [entry]);

      expect(matched.accepted).toEqual([{ finding: DANGERS[code], entry, match: 'final_type' }]);
      expect(matched.nearMisses).toEqual([]);
    }
  );

  test.each(TYPE_CODES.map((code) => ({ code })))(
    'says exact for the $code finding an entry matches in every key, from too',
    ({ code }) => {
      const matched = byFinalType([DANGERS[code]], [entryFor(code)]);

      expect(matched.accepted.map(({ match }) => match)).toEqual(['exact']);
    }
  );

  test('lets an entry that matches exactly win over one by its final type, in either file order', () => {
    const loose = entryFor('type-changed', { line: 3, keys: { from: 'smallint' } });
    const exact = entryFor('type-changed', { line: 9 });

    const looseFirst = byFinalType([DANGERS['type-changed']], [loose, exact]);
    const exactFirst = byFinalType([DANGERS['type-changed']], [exact, loose]);

    expect(looseFirst.accepted.map(({ entry, match }) => [entry.line, match])).toEqual([
      [9, 'exact']
    ]);
    expect(exactFirst.accepted.map(({ entry, match }) => [entry.line, match])).toEqual([
      [9, 'exact']
    ]);
  });

  test('names the first entry in file order among several that match by their final type', () => {
    const entries = [
      entryFor('type-changed', { line: 3, keys: { from: 'smallint' } }),
      entryFor('type-changed', { line: 9, keys: { from: 'text' } })
    ];

    const matched = byFinalType([DANGERS['type-changed']], entries);

    expect(matched.accepted.map(({ entry }) => entry.line)).toEqual([3]);
  });

  test.each(TYPE_CODES.map((code) => ({ code })))(
    'does not accept the $code finding when to differs, and tells a near miss on to',
    ({ code }) => {
      const entry = entryFor(code, { keys: { from: 'smallint', to: 'numeric(10,2)' } });

      const matched = byFinalType([DANGERS[code]], [entry]);

      expect(matched.accepted).toEqual([]);
      expect(matched.nearMisses.map(({ key, written }) => [key, written])).toEqual([
        ['to', 'numeric(10,2)']
      ]);
    }
  );

  test.each(
    TYPE_CODES.flatMap((code) =>
      (['schema', 'table', 'column'] as const).map((key) => ({ code, key }))
    )
  )(
    'does not accept the $code finding when its $key differs, and tells a near miss on it',
    ({ code, key }) => {
      const entry = entryFor(code, { keys: { from: 'smallint', [key]: 'other' } });

      const matched = byFinalType([DANGERS[code]], [entry]);

      expect(matched.accepted).toEqual([]);
      expect(matched.nearMisses.map((near) => [near.key, near.written])).toEqual([[key, 'other']]);
    }
  );

  test('tells a near miss of the one other key that differs beside from, none for two others', () => {
    const one = entryFor('type-changed', { keys: { from: 'smallint', to: 'text' } });
    const two = entryFor('type-changed', { keys: { from: 'smallint', to: 'text', column: 'x' } });

    expect(byFinalType([DANGERS['type-changed']], [one]).nearMisses.map(({ key }) => key)).toEqual([
      'to'
    ]);
    expect(byFinalType([DANGERS['type-changed']], [two]).nearMisses).toEqual([]);
  });

  test('never crosses the codes: an entry of one type code does not accept a finding of the other', () => {
    const entry = entryFor('type-changed', {
      keys: { column: 'score', from: 'point', to: 'box' }
    });

    const matched = byFinalType([DANGERS['type-changed-unknown']], [entry]);

    expect(matched).toEqual({ accepted: [], nearMisses: [], skipped: [] });
  });

  test.each(
    CODES.filter((code) => !isTypeCode(code)).flatMap((code) =>
      DANGER_KEYS[code].map((key) => ({ code, key }))
    )
  )('keeps $code exact at the gate: a differing $key does not accept', ({ code, key }) => {
    const entry = entryFor(code, { keys: { [key]: 'other' } });

    const matched = byFinalType([DANGERS[code]], [entry]);

    expect(matched.accepted).toEqual([]);
    expect(matched.nearMisses.map((near) => near.key)).toEqual([key]);
  });

  test('compares the database as before: an entry for another one does not accept', () => {
    const entry = entryFor('type-changed', { database: 'analytics', keys: { from: 'smallint' } });

    expect(byFinalType([DANGERS['type-changed']], [entry], 'main').accepted).toEqual([]);
    expect(byFinalType([DANGERS['type-changed']], [entry], 'analytics').accepted).toHaveLength(1);
  });

  test('tells a skipped match for an entry for another database that matches by its final type', () => {
    const entries = [
      entryFor('type-changed', { line: 3, keys: { to: 'text' } }),
      entryFor('type-changed', { line: 9, database: 'analytics', keys: { from: 'smallint' } })
    ];

    const matched = byFinalType([DANGERS['type-changed']], entries, 'main');

    expect(matched.skipped.map(({ entry }) => entry.line)).toEqual([9]);
    expect(matched.nearMisses).toEqual([]);
  });
});

describe('matchDangers, the review’s way beside the gate’s', () => {
  test('does not accept a type change whose from differs, though the gate does', () => {
    const entry = entryFor('type-changed', { keys: { from: 'smallint' } });

    expect(matchDangers([DANGERS['type-changed']], [entry]).accepted).toEqual([]);
    expect(matchDangers([DANGERS['type-changed']], [entry], undefined, 'exact').accepted).toEqual(
      []
    );
    expect(byFinalType([DANGERS['type-changed']], [entry]).accepted).toHaveLength(1);
  });

  test('tells a near miss on from alone, which the gate does not', () => {
    const entry = entryFor('type-changed', { keys: { from: 'smallint' } });

    const review = matchDangers([DANGERS['type-changed']], [entry]);

    expect(review.nearMisses.map(({ key, written, found }) => [key, written, found])).toEqual([
      ['from', 'smallint', 'integer']
    ]);
  });

  test('tells no near miss when from and to both differ', () => {
    const entry = entryFor('type-changed', { keys: { from: 'smallint', to: 'text' } });

    expect(matchDangers([DANGERS['type-changed']], [entry]).nearMisses).toEqual([]);
  });
});

describe('matchDangers, a table dropped with its partitions', () => {
  // `events` dropped with three partitions, folded into its one finding (`foldPartitions`)
  const partitions = ['events_2026', 'events_2027', 'events_2028'].map((name) => at(name));
  const dropped: Finding = {
    ...found('table-dropped', 'danger', null, { kind: 'partitioned' }, at('events')),
    partitions
  };

  // The entry of the file for a table of the folded finding, `events` or one of its partitions
  const entryOfTable = (table: string, line = 5): AcceptedDanger =>
    entryFor('table-dropped', { keys: { schema: 'public', table }, line });

  test('accepts the finding by one entry for the partitioned table', () => {
    const entry = entryOfTable('events');

    const matched = matchDangers([dropped], [entry]);

    expect(matched.accepted).toEqual([{ finding: dropped, entry, match: 'exact' }]);
  });

  test('accepts it by an older file with an entry for each partition, and says nothing of them', () => {
    const entries = [
      entryOfTable('events', 5),
      ...partitions.map((partition, index) => entryOfTable(partition.name, 6 + index))
    ];

    const matched = matchDangers([dropped], entries);

    expect(matched.accepted).toEqual([{ finding: dropped, entry: entries[0], match: 'exact' }]);
    expect(matched.nearMisses).toEqual([]);
    expect(matched.skipped).toEqual([]);
  });

  test('does not accept it by entries that name only its partitions', () => {
    const entries = partitions.map((partition) => entryOfTable(partition.name));

    expect(matchDangers([dropped], entries).accepted).toEqual([]);
  });
});
