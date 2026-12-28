// A drift check: the `jq` command of `manual/cli/gate.md` that stops a deploy on the rows a gate
// counted says the same as `failsMigration`, for a record of every kind of count, with and without
// rows, a sequence's value, a count not made, no `rows` at all and a table's drop. Each record is
// the real JSON writer's, so a field renamed there is caught here

import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FindingCode } from '../findings/types.ts';
import { recordJson } from '../review/record-json.ts';
import { FINDINGS, gateRecordWith } from '../review/review.fixtures.ts';
import type { FindingRows, RowsCounted } from '../review/types.ts';
import { failsMigration } from './fails-migration.ts';

// The page the command is read from
const PAGE = readFileSync(join(import.meta.dirname, '../../../../manual/cli/gate.md'), 'utf8');

// The command's filter: the text between the quotes of the page's `jq -e '…' gate.json` line
const FILTER = /^jq -e '([^\n']*)' gate\.json$/m.exec(PAGE)?.[1] ?? '';

// A finding of the code each kind of count is made for, one entry for every kind, so a kind added
// without one is a type error
const CODE_OF: Record<RowsCounted, FindingCode> = {
  null: 'not-null-added',
  duplicate: 'unique-index-added',
  failing_check: 'constraint-added',
  orphan: 'constraint-added',
  all: 'not-null-added',
  label: 'enum-label-removed',
  not_fitting: 'type-changed',
  value: 'column-dropped'
};

// Whether a text names a kind of count
function isKind(text: string): text is RowsCounted {
  return Object.hasOwn(CODE_OF, text);
}

// What a gate holds for a count of the given kind: 3 rows found, unless the parts say otherwise
function rowsOf(counted: RowsCounted, parts: Partial<FindingRows> = {}): FindingRows {
  return {
    counted,
    count: 3,
    changed: null,
    sequenceValue: null,
    tableRows: 100,
    values: null,
    nameInTarget: null,
    query: null,
    notCounted: null,
    ...parts
  };
}

// What a count that was not made holds: a reason and no number
function notMade(counted: RowsCounted): FindingRows {
  return rowsOf(counted, { count: null, tableRows: null, notCounted: 'locked' });
}

// The exit code of the page's command on a record of the findings given, each with its rows (`null`
// for a finding the gate did not count). `jq -e` ends with `1` when the command says a count fails
// the migration, and with `0` when it says none does
function jqExitCode(findings: readonly [FindingCode, FindingRows | null][]): number {
  // 1. The record, as the writer makes it, in a folder of its own
  const folder = mkdtempSync(join(tmpdir(), 'bfloo-fails-migration-docs-'));
  try {
    const record = gateRecordWith({
      findings: findings.map(([code]) => FINDINGS[code]),
      rows: new Map(
        findings.flatMap(([, rows], index): [number, FindingRows][] =>
          rows === null ? [] : [[index, rows]]
        )
      )
    });
    const file = join(folder, 'gate.json');
    writeFileSync(file, JSON.stringify(recordJson(record)));

    // 2. The page's filter run on it; a run ended by a signal has no code to compare
    const { exitCode, signalCode } = Bun.spawnSync(['jq', '-e', FILTER, file]);
    if (exitCode === null) throw new Error(`jq was ended by ${signalCode ?? 'a signal'}.`);
    return exitCode;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

// The cases: a title, the finding's code and its rows (`null` for none)
const CASES: [string, FindingCode, FindingRows | null][] = [
  ...Object.entries(CODE_OF).flatMap(([kind, code]): [string, FindingCode, FindingRows][] =>
    isKind(kind)
      ? [
          [`${kind} on ${code} with 3 rows`, code, rowsOf(kind)],
          [`${kind} on ${code} with no row`, code, rowsOf(kind, { count: 0 })],
          [`${kind} on ${code} not counted`, code, notMade(kind)]
        ]
      : []
  ),
  ['all on table-dropped with every row', 'table-dropped', rowsOf('all', { count: 100 })],
  [
    'not_fitting with no row failing and 31 changed',
    'type-changed',
    rowsOf('not_fitting', { count: 0, changed: 31 })
  ],
  [
    'not_fitting with no row failing and a sequence past the type',
    'type-changed',
    rowsOf('not_fitting', { count: 0, changed: 0, sequenceValue: '3000000000' })
  ],
  [
    'not_fitting with rows failing and a sequence past the type',
    'type-changed',
    rowsOf('not_fitting', { count: 2, sequenceValue: '3000000000' })
  ],
  ['a finding with no rows', 'not-null-added', null],
  ['a table drop with no rows', 'table-dropped', null]
];

describe('the jq command of manual/cli/gate.md that stops a deploy on counted rows', () => {
  test('is on the page', () => {
    expect(FILTER).not.toBe('');
  });

  // Skipped where jq is not installed and this is not CI, which must have it: there the cases run,
  // and the first fails when the tool is missing
  // eslint-disable-next-line no-restricted-syntax -- TODO(test-harness): a gate of the harness for a tool a machine may lack, which lists the suite it skipped after the run as it does for Docker
  describe.skipIf(Bun.which('jq') === null && (process.env.CI ?? '') === '')('run by jq', () => {
    test('is installed', () => {
      expect(Bun.which('jq')).not.toBeNull();
    });

    test.each(CASES)('says what failsMigration says of %s', (_title, code, rows) => {
      // 1. The command ends with 1 for a count that fails the migration, and 0 for the rest
      const exitCode = jqExitCode([[code, rows]]);

      expect([0, 1]).toContain(exitCode);

      // 2. The same as the rule the gate's verdict reads
      expect(exitCode === 1).toBe(failsMigration({ code, rows }));
    });

    test('stops on one count that fails among others that do not', () => {
      const exitCode = jqExitCode([
        ['table-dropped', rowsOf('all', { count: 100 })],
        ['column-dropped', rowsOf('value')],
        ['not-null-added', rowsOf('null')]
      ]);

      expect(exitCode).toBe(1);
    });

    test('lets a record with no count that fails through', () => {
      const exitCode = jqExitCode([
        ['table-dropped', rowsOf('all', { count: 100 })],
        ['column-dropped', rowsOf('value')],
        ['not-null-added', notMade('null')],
        ['unique-index-added', null]
      ]);

      expect(exitCode).toBe(0);
    });
  });
});
