// Test only: the field paths of the review and gate records as the CLI's code builds them, for
// kept-surface.integration.spec.ts. It builds records that hold every kind of change and finding,
// a finding with the partitions folded into it, each way a finding is accepted and each kind of
// table left out, writes them as the CLI's JSON
// (`recordJson`) and lists the paths the manual keeps. It imports the CLI's source by path, as this
// package does not depend on the CLI's

import { recordJson } from '../../../cli/src/review/record-json.ts';
import {
  CHANGES,
  FINDINGS,
  gateRecordWith,
  PUBLIC_ONLY,
  recordOf
} from '../../../cli/src/review/review.fixtures.ts';
import type { AcceptedEntry, FindingRows, RecordReference } from '../../../cli/src/review/types.ts';
import type { SnapshotLeftOut } from '../../../cli/src/snapshot/types.ts';
import { fieldPaths } from '../kept-surface.ts';

// A reference of a record: a foreign key of `public.profiles` onto `auth.users (id)`
const REFERENCE: RecordReference = {
  target: { schema: 'auth', name: ['users', 'id'] },
  from: { schema: 'public', table: 'profiles', columns: ['id'], name: 'profiles_id_fkey' },
  kind: 'foreign_key',
  added: true
};

// One table left out for each reason a record gives
const LEFT_OUT: SnapshotLeftOut[] = [
  { namespace: 'bfloo', name: 'state', why: 'bfloo' },
  { namespace: 'public', name: 'spatial_ref_sys', why: 'extension', extension: 'postgis' },
  { namespace: 'public', name: '_prisma_migrations', why: 'bookkeeping', tool: 'Prisma' }
];

// A partitioned table dropped with one partition, whose finding lists it (`partitions`)
const PARTITIONED_DROP = {
  ...FINDINGS['table-dropped'],
  partitions: [{ namespace: 'public', name: 'events_2026' }]
};

// The entry of the file that accepts a danger, as a record holds it
const ENTRY: AcceptedEntry = {
  path: 'bfloo/accepted-dangers.yaml',
  line: 1,
  reason: 'Unused.',
  new: true
};

// What the gate counted of the target for a finding with NULLs, with every field of `rows` present
// (its `values` is null: no count of this version groups rows; as of 2026-12-10)
const ROWS: FindingRows = {
  counted: 'null',
  count: 12,
  changed: null,
  sequenceValue: null,
  tableRows: 48_310,
  values: null,
  nameInTarget: 'public.orders.shipped',
  query: 'SELECT * FROM public.orders WHERE shipped IS NULL LIMIT 100;',
  notCounted: null
};

/**
 * The field paths of the review record and of the gate record, as the code builds them: every
 * change kind and finding code, a finding with its partitions, a danger accepted by an entry of the file (exactly, and by its
 * final type with the entry's own `from`) and by `--accept-danger`, each kind of table left out, a
 * reference and, in the gate's, what it counted of the target for a finding (`rows`).
 *
 * @returns The paths of each record, sorted (`fieldPaths`).
 */
export function builtFieldPaths(): { review: string[]; gate: string[] } {
  // 1. The inputs both records share: every finding, one with its partitions, and every change
  const findings = [...Object.values(FINDINGS), PARTITIONED_DROP];
  const changes = Object.values(CHANGES);
  const shared = {
    findings,
    changes,
    references: [REFERENCE],
    baseLeftOut: LEFT_OUT,
    database: 'main'
  };

  // 2. A review accepted by the file's entry, and a gate accepted by its final type and by the
  // flag, with what it counted for a finding of NOT NULL added (a review counts nothing)
  // (the review also says a schema was taken off the config's list, which only a review does)
  const review = recordOf({
    ...shared,
    schemas: { ...PUBLIC_ONLY, removed: ['app'] },
    accepted: [{ finding: FINDINGS['column-dropped'], match: 'exact', entry: ENTRY }]
  });
  // The gate's drift also holds an index that differs with what differs named (`differences`),
  // which only a comparison across two databases gives
  const named = {
    ...CHANGES['index-changed'],
    differences: [
      {
        part: 'index' as const,
        kind: 'operator_class' as const,
        before: 'int4_ops',
        after: 'int8_ops'
      }
    ]
  };
  const gate = gateRecordWith({
    ...shared,
    drift: [...changes, named],
    acceptDanger: true,
    accepted: [
      {
        finding: FINDINGS['column-dropped'],
        match: 'final_type',
        entry: { ...ENTRY, from: 'bigint' }
      }
    ],
    rows: new Map([[findings.indexOf(FINDINGS['not-null-added']), ROWS]])
  });

  // 3. Each record as the JSON it is written as, and its paths
  return {
    review: fieldPaths([recordJson(review)]),
    gate: fieldPaths([recordJson(gate)])
  };
}
