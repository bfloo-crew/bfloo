// Test only: hand-built changes, findings and records for the specs of the review area and of the
// report area, which draws them (as of 2026-11-23).

import type { Change, EnumName, TableName } from '../diff/types.ts';
import type {
  ConstraintFinding,
  ConstraintFindingCode,
  EnumFinding,
  EnumFindingCode,
  Finding,
  FindingCode,
  FindingSeverity,
  IndexFinding,
  IndexFindingCode,
  TableFinding,
  TableFindingCode
} from '../findings/types.ts';
import { nothingRead } from '../snapshot/stored.fixtures.ts';
import type {
  Snapshot,
  SnapshotColumn,
  SnapshotConstraint,
  SnapshotIndex
} from '../snapshot/types.ts';
import { changeSql } from './change-sql.ts';
import { gateRecordOf } from './gate-record.ts';
import { reviewRecordOf } from './record.ts';
import type {
  GateInput,
  GateRecord,
  RecordChange,
  RecordRun,
  RecordSchemas,
  ReviewInput,
  ReviewRecord,
  ReviewRevision,
  RunSnapshots
} from './types.ts';

/** Makes a table, in `public` unless another schema is given. */
export function at(name: string, namespace = 'public'): TableName {
  return { namespace, name };
}

/** Makes a column with the fields a test doesn't care about at their plain values. */
export function column(name: string, type = 'integer'): SnapshotColumn {
  return {
    attnum: 1,
    name,
    type,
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
  };
}

/** Makes an enum type, in `public` unless another schema is given. */
export function enumAt(name: string, namespace = 'public'): EnumName {
  return { namespace, name };
}

/** Makes a constraint with the fields a test doesn't care about at their plain values. */
export function constraint(
  name: string,
  definition: string,
  parts: Partial<SnapshotConstraint> = {}
): SnapshotConstraint {
  return {
    oid: 1,
    name,
    kind: 'unique',
    definition,
    columns: [1],
    columnNames: ['id'],
    deferrable: false,
    deferred: false,
    validated: true,
    enforced: true,
    references: null,
    checkStored: null,
    noInherit: false,
    backingIndexOid: null,
    backingStored: null,
    ...parts
  };
}

/** Makes an index with the fields a test doesn't care about at their plain values. */
export function indexOf(
  name: string,
  definition: string,
  parts: Partial<SnapshotIndex> = {}
): SnapshotIndex {
  return {
    oid: 1,
    name,
    definition,
    method: 'btree',
    unique: false,
    columns: [1],
    keyNames: ['id'],
    includes: [],
    includeNames: [],
    expressionsStored: null,
    predicateStored: null,
    nullsNotDistinct: false,
    valid: true,
    options: null,
    ...parts
  };
}

/** Makes a finding about `users` (or another table) with the given code, severity, column and facts. */
export function found(
  code: TableFindingCode,
  severity: FindingSeverity,
  columnName: string | null,
  facts: Finding['facts'] = {},
  table: TableName = at('users')
): TableFinding {
  return { code, severity, table, column: columnName, changes: [], facts, partitions: [] };
}

/** Makes a finding about the enum type `status` (or another) with the given code, severity and facts. */
export function foundEnum(
  code: EnumFindingCode,
  severity: FindingSeverity,
  facts: Finding['facts'] = {},
  enumType: EnumName = enumAt('status')
): EnumFinding {
  return { code, severity, enumType, changes: [], facts, partitions: [] };
}

/** Makes a finding about the constraint `c` of `users` (or another) with the given code, severity and facts. */
export function foundConstraint(
  code: ConstraintFindingCode,
  severity: FindingSeverity,
  facts: Finding['facts'] = {},
  constraint = 'c',
  table: TableName = at('users')
): ConstraintFinding {
  return { code, severity, table, constraint, changes: [], facts, partitions: [] };
}

/** Makes a finding about the index `i` of `users` (or another) with the given code, severity and facts. */
export function foundIndex(
  code: IndexFindingCode,
  severity: FindingSeverity,
  facts: Finding['facts'] = {},
  index = 'i',
  table: TableName = at('users')
): IndexFinding {
  return { code, severity, table, index, changes: [], facts, partitions: [] };
}

/** One finding of every code: the specs hold each code's words to it. */
export const FINDINGS: Record<FindingCode, Finding> = {
  'table-dropped': found('table-dropped', 'danger', null, { kind: 'table' }),
  'column-dropped': found('column-dropped', 'danger', 'email', { type: 'text', virtual: false }),
  'column-replaced': found('column-replaced', 'danger', 'email', {
    before: 'text',
    after: 'text',
    virtual: false,
    afterVirtual: false,
    beforeExpression: null,
    afterExpression: null
  }),
  'not-null-added': found('not-null-added', 'danger', 'age', { expression: null }),
  'not-null-added-not-valid': found('not-null-added-not-valid', 'note', 'age', {
    expression: null
  }),
  'not-null-validated': found('not-null-validated', 'warning', 'age'),
  'type-changed': found('type-changed', 'warning', 'id', {
    before: 'integer',
    after: 'bigint',
    rewrites: true,
    canLoseData: false,
    virtual: false,
    readsCanFail: false,
    notNull: false
  }),
  'type-changed-unknown': found('type-changed-unknown', 'danger', 'score', {
    before: 'point',
    after: 'box',
    rewrites: null,
    canLoseData: null,
    virtual: false,
    readsCanFail: false,
    notNull: false
  }),
  'table-renamed': found(
    'table-renamed',
    'warning',
    null,
    { before: 'users', after: 'people' },
    at('people')
  ),
  'table-moved': found(
    'table-moved',
    'warning',
    null,
    {
      beforeNamespace: 'public',
      beforeName: 'users',
      afterNamespace: 'audit',
      afterName: 'users'
    },
    at('users', 'audit')
  ),
  'column-renamed': found('column-renamed', 'warning', 'name', {
    before: 'full_name',
    after: 'name'
  }),
  'identity-added': found('identity-added', 'note', 'id', { kind: 'by default' }),
  'identity-removed': found('identity-removed', 'note', 'id', { kind: 'always' }),
  'generated-added': found('generated-added', 'note', 'total', {
    expression: 'a + b',
    virtual: false
  }),
  'generated-removed': found('generated-removed', 'note', 'total', {
    expression: 'a + b',
    virtual: false
  }),
  'generated-changed': found('generated-changed', 'note', 'total', {
    before: '(a + b)',
    after: '(a * b)',
    notNull: false
  }),
  'default-removed': found('default-removed', 'note', 'status', { before: "'new'::text" }),
  'partition-detached': found(
    'partition-detached',
    'warning',
    null,
    { parentNamespace: 'public', parentName: 'events' },
    at('events_2026')
  ),
  'partition-attached': found(
    'partition-attached',
    'warning',
    null,
    { parentNamespace: 'public', parentName: 'events', bound: 'FOR VALUES FROM (1) TO (10)' },
    at('events_2026')
  ),
  'partition-bound-changed': found(
    'partition-bound-changed',
    'warning',
    null,
    {
      parentNamespace: 'public',
      parentName: 'events',
      before: 'FOR VALUES FROM (1) TO (10)',
      after: 'FOR VALUES FROM (1) TO (20)'
    },
    at('events_2026')
  ),
  'constraint-added': foundConstraint('constraint-added', 'warning', {
    kind: 'unique',
    definition: 'UNIQUE (email)'
  }),
  'constraint-added-not-valid': foundConstraint('constraint-added-not-valid', 'note', {
    kind: 'check',
    definition: 'CHECK ((age > 0)) NOT VALID'
  }),
  'constraint-added-not-enforced': foundConstraint('constraint-added-not-enforced', 'note', {
    kind: 'check',
    definition: 'CHECK ((age > 0)) NOT ENFORCED'
  }),
  'constraint-validated': foundConstraint('constraint-validated', 'warning', {
    kind: 'check',
    definition: 'CHECK ((age > 0))'
  }),
  'constraint-enforced': foundConstraint('constraint-enforced', 'warning', {
    kind: 'check',
    definition: 'CHECK ((age > 0))',
    referencesNamespace: null,
    referencesName: null
  }),
  'constraint-not-valid': foundConstraint('constraint-not-valid', 'note', {
    kind: 'check',
    definition: 'CHECK ((age > 0)) NOT VALID',
    wasNotEnforced: false
  }),
  'constraint-not-enforced': foundConstraint('constraint-not-enforced', 'note', {
    kind: 'check',
    definition: 'CHECK ((age > 0)) NOT ENFORCED',
    referencesNamespace: null,
    referencesName: null
  }),
  'constraint-replaced': foundConstraint('constraint-replaced', 'warning', {
    kind: 'check',
    before: 'CHECK ((age > 0))',
    after: 'CHECK ((age > 18))',
    validated: true,
    enforced: true,
    fields: 'check,definition'
  }),
  'constraint-retyped': foundConstraint('constraint-retyped', 'note', {
    kind: 'check',
    before: 'CHECK ((age >= (0)::numeric))',
    after: 'CHECK (((age)::numeric >= (0)::numeric))'
  }),
  'constraint-made-again': foundConstraint('constraint-made-again', 'warning', {
    kind: 'unique',
    beforeName: 'b',
    afterName: 'c',
    referencesNamespace: null,
    referencesName: null
  }),
  'constraint-removed': foundConstraint('constraint-removed', 'warning', {
    kind: 'foreign-key',
    definition: 'FOREIGN KEY (team_id) REFERENCES teams(id)'
  }),
  'constraint-added-on-new-columns': foundConstraint('constraint-added-on-new-columns', 'note', {
    kind: 'foreign-key',
    definition: 'FOREIGN KEY (team_id) REFERENCES teams(id)',
    referencesNamespace: 'public',
    referencesName: 'teams'
  }),
  'constraint-deferral-changed': foundConstraint('constraint-deferral-changed', 'note', {
    kind: 'unique',
    before: 'UNIQUE (email)',
    after: 'UNIQUE (email) DEFERRABLE',
    deferrableBefore: false,
    deferrableAfter: true,
    deferredBefore: false,
    deferredAfter: false
  }),
  'unique-index-added': foundIndex('unique-index-added', 'warning', {
    definition: 'CREATE UNIQUE INDEX i ON public.users USING btree (email)'
  }),
  'index-added': foundIndex('index-added', 'note', {
    definition: 'CREATE INDEX i ON public.users USING btree (email)'
  }),
  'index-invalid': foundIndex('index-invalid', 'warning', {
    definition: 'CREATE INDEX i ON public.users USING btree (email)'
  }),
  'unique-index-removed': foundIndex('unique-index-removed', 'warning', {
    definition: 'CREATE UNIQUE INDEX i ON public.users USING btree (email)'
  }),
  'index-removed': foundIndex('index-removed', 'note', {
    definition: 'CREATE INDEX i ON public.users USING btree (email)'
  }),
  'index-replaced': foundIndex('index-replaced', 'note', {
    before: 'CREATE INDEX i ON public.users USING btree (email)',
    after: 'CREATE INDEX i ON public.users USING btree (name)',
    unique: false,
    uniqueBefore: false,
    fields: 'columns'
  }),
  'enum-renamed': foundEnum('enum-renamed', 'warning', { before: 'state', after: 'status' }),
  'enum-moved': foundEnum(
    'enum-moved',
    'warning',
    {
      beforeNamespace: 'public',
      beforeName: 'status',
      afterNamespace: 'audit',
      afterName: 'status'
    },
    enumAt('status', 'audit')
  ),
  'enum-label-removed': foundEnum('enum-label-removed', 'danger', { label: 'ARCHIVED' }),
  'enum-label-renamed': foundEnum('enum-label-renamed', 'warning', {
    before: 'Flea bite',
    after: 'Flea bites'
  }),
  'enum-labels-reordered': foundEnum('enum-labels-reordered', 'note')
};

/** One change of every type: the specs hold each type's line to it. */
export const CHANGES: Record<Change['type'], Change> = {
  'table-added': { type: 'table-added', table: at('users'), tableKind: 'table' },
  'table-removed': { type: 'table-removed', table: at('events'), tableKind: 'partitioned' },
  'table-renamed': { type: 'table-renamed', before: at('users'), after: at('people') },
  'table-moved': { type: 'table-moved', before: at('users'), after: at('users', 'audit') },
  'table-kind-changed': {
    type: 'table-kind-changed',
    table: at('events'),
    tableKind: { before: 'table', after: 'partitioned' }
  },
  'partition-key-changed': {
    type: 'partition-key-changed',
    table: at('events'),
    partitionKey: { before: 'RANGE (created_at)', after: 'LIST (region)' }
  },
  'partition-attached': {
    type: 'partition-attached',
    table: at('events_2026'),
    parent: at('events'),
    bound: 'FOR VALUES FROM (1) TO (10)'
  },
  'partition-bound-changed': {
    type: 'partition-bound-changed',
    table: at('events_2026'),
    parent: at('events'),
    bound: { before: 'FOR VALUES FROM (1) TO (10)', after: 'FOR VALUES FROM (1) TO (20)' }
  },
  'partition-detached': {
    type: 'partition-detached',
    table: at('events_2026'),
    parent: at('events')
  },
  'column-added': {
    type: 'column-added',
    table: at('users'),
    column: { ...column('age'), notNull: true, default: '0' }
  },
  'column-removed': { type: 'column-removed', table: at('users'), column: column('email', 'text') },
  'column-renamed': {
    type: 'column-renamed',
    table: at('users'),
    attnum: 2,
    before: 'full_name',
    after: 'name'
  },
  'column-changed': {
    type: 'column-changed',
    table: at('users'),
    column: { name: 'id' },
    fields: {
      type: { before: 'integer', after: 'bigint' },
      notNull: { before: false, after: true },
      default: { before: null, after: '0' }
    },
    generation: { kind: 'virtual', expression: '(a + 1)', notNull: false }
  },
  'enum-added': { type: 'enum-added', enumType: enumAt('status'), labels: ['NEW', 'DONE'] },
  'enum-removed': { type: 'enum-removed', enumType: enumAt('status'), labels: ['NEW', 'DONE'] },
  'enum-renamed': { type: 'enum-renamed', before: enumAt('state'), after: enumAt('status') },
  'enum-moved': { type: 'enum-moved', before: enumAt('status'), after: enumAt('status', 'audit') },
  'enum-label-added': {
    type: 'enum-label-added',
    enumType: enumAt('status'),
    label: 'NO_SHOW',
    index: 1,
    precededBy: 'NEW'
  },
  'enum-label-removed': {
    type: 'enum-label-removed',
    enumType: enumAt('status'),
    label: 'ARCHIVED',
    index: 2
  },
  'enum-label-renamed': {
    type: 'enum-label-renamed',
    enumType: enumAt('status'),
    oid: 5,
    before: 'Flea bite',
    after: 'Flea bites'
  },
  'enum-labels-reordered': {
    type: 'enum-labels-reordered',
    enumType: enumAt('status'),
    labels: { before: ['NEW', 'DONE'], after: ['DONE', 'NEW'] }
  },
  'constraint-added': {
    type: 'constraint-added',
    table: at('pet'),
    constraint: constraint('pet_clinic_fkey', 'FOREIGN KEY (clinic_id) REFERENCES clinic(id)', {
      kind: 'foreign-key',
      validated: false
    })
  },
  'constraint-removed': {
    type: 'constraint-removed',
    table: at('clinic'),
    constraint: constraint('clinic_name_key', 'UNIQUE (name)')
  },
  'constraint-renamed': {
    type: 'constraint-renamed',
    table: at('pet'),
    oid: 3,
    before: 'pet_fk',
    after: 'pet_clinic_fkey'
  },
  'constraint-made-again': {
    type: 'constraint-made-again',
    table: at('pet'),
    before: constraint('pet_fk', 'FOREIGN KEY (clinic_id) REFERENCES clinic(id)', {
      kind: 'foreign-key'
    }),
    after: constraint('pet_clinic_fkey', 'FOREIGN KEY (clinic_id) REFERENCES clinic(id)', {
      kind: 'foreign-key'
    })
  },
  'constraint-changed': {
    type: 'constraint-changed',
    table: at('pet'),
    before: constraint('pet_clinic_fkey', 'FOREIGN KEY (clinic_id) REFERENCES clinic(id)', {
      kind: 'foreign-key'
    }),
    after: constraint(
      'pet_clinic_fkey',
      'FOREIGN KEY (clinic_id) REFERENCES clinic(id) ON DELETE CASCADE DEFERRABLE',
      { kind: 'foreign-key', deferrable: true }
    ),
    fields: ['onDelete', 'definition', 'deferrable']
  },
  'index-added': {
    type: 'index-added',
    table: at('pet'),
    index: indexOf(
      'pet_species_idx',
      'CREATE INDEX pet_species_idx ON public.pet USING btree (species)'
    )
  },
  'index-removed': {
    type: 'index-removed',
    table: at('pet'),
    index: indexOf(
      'pet_name_key',
      'CREATE UNIQUE INDEX pet_name_key ON public.pet USING btree (name)',
      { unique: true }
    )
  },
  'index-renamed': {
    type: 'index-renamed',
    table: at('pet'),
    oid: 4,
    before: 'pet_sku_idx',
    after: 'pet_code_idx'
  },
  'index-changed': {
    type: 'index-changed',
    table: at('pet'),
    before: indexOf(
      'pet_species_idx',
      'CREATE INDEX pet_species_idx ON public.pet USING btree (species)'
    ),
    after: indexOf(
      'pet_species_idx',
      'CREATE INDEX pet_species_idx ON public.pet USING btree (species, name)',
      { columns: [1, 2], keyNames: ['species', 'name'] }
    ),
    fields: ['columns', 'definition']
  }
};

/** The PostgreSQL version the fixture records were replayed on (as of 2026-11-23). */
export const REPLAYED_VERSION = '16.11';

/** The schemas of a record whose run compared `public` and saw no other (as of 2026-11-28). */
export const PUBLIC_ONLY: RecordSchemas = {
  compared: ['public'],
  notCompared: [],
  notFound: []
};

/**
 * The digest the fixture records say Docker reported for the throwaway's image (as of 2026-11-30).
 */
export const IMAGE_DIGEST = `sha256:${'c'.repeat(64)}`;

/**
 * How the fixture records' runs were made: the default major, the pinned image started with its
 * digest, no submodule moved, no migration file changed (as of 2026-12-04), no merged migration
 * removed or edited, and the base not taken as an empty database (as of 2026-12-23).
 */
export const STARTED_RUN: RecordRun = {
  majorFrom: 'default',
  image: { name: 'postgres:16', digest: IMAGE_DIGEST, from: 'pinned' },
  database: 'started',
  submodulesMoved: [],
  migrationFilesChanged: false,
  migrationsRemoved: [],
  migrationsEdited: [],
  baseTakenAsEmpty: false
};

/** Makes a snapshot of no table, enum type or schema (as of 2026-11-30). */
export function emptySnapshot(): Snapshot {
  return { tables: [], enums: [], leftOut: [], schemas: [], references: [], ...nothingRead() };
}

/**
 * Makes the two snapshots of a run that changed nothing the fixtures' changes name (as of
 * 2026-11-30): a change's SQL that needs a table or a type of the snapshots is then a comment line.
 */
export function emptySnapshots(): RunSnapshots {
  return { before: emptySnapshot(), after: emptySnapshot() };
}

/**
 * Makes a change as the fixture records hold it: with the SQL written from `emptySnapshots` for
 * the PostgreSQL major of `REPLAYED_VERSION` (as of 2026-11-30).
 */
export function recordChangeFor(change: Change): RecordChange {
  return { ...change, sql: changeSql(change, { ...emptySnapshots(), major: 16 }) };
}

/** Makes a revision of a pull request. */
export function revision(ref: string, commit: string): ReviewRevision {
  return { ref, commit };
}

/** Makes the record of a gate run from `main` to `feat/x`, with the given parts. */
export function gateRecordWith(parts: Partial<GateInput> = {}): GateRecord {
  return gateRecordOf({
    version: '0.0.0-dev',
    deployed: revision('main', 'a'.repeat(40)),
    head: revision('feat/x', 'b'.repeat(40)),
    engineVersion: REPLAYED_VERSION,
    submodules: false,
    run: { ...STARTED_RUN },
    schemas: { ...PUBLIC_ONLY },
    references: [],
    changes: [],
    snapshots: emptySnapshots(),
    findings: [],
    baseLeftOut: [],
    headLeftOut: [],
    drift: [],
    acceptDanger: false,
    targetLeftOut: [],
    environment: 'production',
    rows: new Map(),
    ...parts
  });
}

/** Makes the record of a pull request from `main` to `feat/x`, with the given parts. */
export function recordOf(parts: Partial<ReviewInput> = {}): ReviewRecord {
  return reviewRecordOf({
    version: '0.0.0-dev',
    base: revision('main', 'a'.repeat(40)),
    head: revision('feat/x', 'b'.repeat(40)),
    engineVersion: REPLAYED_VERSION,
    submodules: false,
    run: { ...STARTED_RUN },
    schemas: { ...PUBLIC_ONLY },
    references: [],
    changes: [],
    snapshots: emptySnapshots(),
    findings: [],
    baseLeftOut: [],
    headLeftOut: [],
    ...parts
  });
}
