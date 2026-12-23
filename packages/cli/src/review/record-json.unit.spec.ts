// `snakeCase`, `snakeKeys` and `recordJson`: names, depth, arrays, null and values left alone, and
// a review and a gate record holding every kind of change and finding, whose JSON has no key with a
// capital at any depth and whose every key is listed

import { describe, expect, test } from 'bun:test';

import type { Change } from '../diff/types.ts';
import type { SnapshotConstraint } from '../snapshot/types.ts';
import { recordJson, recordText, snakeCase, snakeKeys } from './record-json.ts';
import {
  at,
  CHANGES,
  column,
  constraint,
  FINDINGS,
  found,
  foundConstraint,
  gateRecordWith,
  IMAGE_DIGEST,
  indexOf,
  recordOf
} from './review.fixtures.ts';
import type { FindingRows, RecordReference, RecordRun } from './types.ts';

// A reference of a record: a foreign key of `public.profiles` onto `auth.users (id)`, as a gate's
// record holds it (`added` null)
const REFERENCE: RecordReference = {
  target: { schema: 'auth', name: ['users', 'id'] },
  from: { schema: 'public', table: 'profiles', columns: ['id'], name: 'profiles_id_fkey' },
  kind: 'foreign_key',
  added: null
};

// What a gate counted for a finding that has NULLs, with every field of `rows` set to a value (the
// `values` of a count that groups rows is null in this version)
const COUNTED: FindingRows = {
  counted: 'null',
  count: 12,
  changed: null,
  sequenceValue: null,
  tableRows: 48_310,
  values: null,
  nameInTarget: 'public.orders.shipped',
  query: 'SELECT * FROM public.orders WHERE shipped IS NOT DISTINCT FROM NULL LIMIT 100;',
  notCounted: null
};

// Every key a review record with every kind of change and finding holds, once each, sorted, as
// `recordJson` writes them. The code names each one (a finding's `facts`, `accepted` and the
// `counts` too), so
// a name that came out odd, or a key added without thought, shows here
const KEYS = [
  'accepted',
  'added',
  'after',
  'after_expression',
  'after_name',
  'after_namespace',
  'after_virtual',
  'base',
  'base_taken_as_empty',
  'before',
  'before_expression',
  'before_name',
  'before_namespace',
  'bfloo_version',
  'bound',
  'by',
  'can_lose_data',
  'changes',
  'checked',
  'code',
  'collation',
  'column',
  'columns',
  'commit',
  'compared',
  'constraint',
  'counts',
  'danger',
  'database',
  'default',
  'deferrable',
  'deferrable_after',
  'deferrable_before',
  'deferred',
  'deferred_after',
  'deferred_before',
  'definition',
  'digest',
  'docs',
  'enforced',
  'engine_version',
  'entry',
  'enum_type',
  'expression',
  'extension',
  'facts',
  'fields',
  'findings',
  'format_version',
  'from',
  'generated',
  'generated_kind',
  'generation',
  'head',
  'identity',
  'image',
  'includes',
  'index',
  'kind',
  'label',
  'labels',
  'left_out',
  'line',
  'major_from',
  'match',
  'method',
  'migration_files_changed',
  'migrations_edited',
  'migrations_removed',
  'name',
  'namespace',
  'new',
  'no_inherit',
  'not_checked',
  'not_compared',
  'not_found',
  'not_null',
  'not_null_validated',
  'note',
  'nulls_not_distinct',
  'on_delete',
  'on_delete_columns',
  'on_update',
  'options',
  'outcome',
  'parent',
  'parent_name',
  'parent_namespace',
  'partition_key',
  'partitions',
  'path',
  'preceded_by',
  'reads_can_fail',
  'reason',
  'ref',
  'references',
  'references_name',
  'references_namespace',
  'retyped',
  'rewrites',
  'run',
  'schema',
  'schemas',
  'sentence',
  'severity',
  'sql',
  'submodules',
  'submodules_moved',
  'table',
  'table_kind',
  'target',
  'tool',
  'type',
  'unique',
  'unique_before',
  'valid',
  'validated',
  'virtual',
  'warning',
  'was_not_enforced',
  'why'
];

// The keys a record leaves out wherever a column, a constraint or an index is: the ids and column
// numbers of one database, the stored trees, and the fields only the code reads beside the names
// (`column_names`, `key_names`, `include_names`, `on_delete_column_names`, which the record writes
// as `columns`, `includes` and `on_delete_columns`)
const LEFT_OUT = [
  'attnum',
  'oid',
  'type_oid',
  'type_modifier',
  'collation_oid',
  'default_stored',
  'generated_stored',
  'check_stored',
  'backing_index_oid',
  'table_oid',
  'expressions_stored',
  'predicate_stored',
  'column_names',
  'key_names',
  'include_names',
  'on_delete_column_names'
];

// A foreign key of `orders` onto `users`, with the names its columns have in each place a test
// wants to tell apart: its own column, the referenced ones (`id` unless given) and the
// `ON DELETE SET NULL` column `note`; the numbers are another column's on purpose, so a name made
// of them would show
function foreignKeyNamed(
  name: string,
  own: string,
  referenced: string[] = ['id']
): SnapshotConstraint {
  return constraint(name, 'FOREIGN KEY (user_id) REFERENCES users', {
    oid: 41,
    kind: 'foreign-key',
    columns: [7],
    columnNames: [own],
    checkStored: null,
    backingIndexOid: null,
    references: {
      tableOid: 2,
      namespace: 'public',
      name: 'users',
      columns: [9],
      columnNames: referenced,
      onUpdate: 'no action',
      onDelete: 'set null',
      onDeleteColumns: [8],
      onDeleteColumnNames: ['note'],
      match: 'simple'
    }
  });
}

// Every key of a value, at any depth, each once, sorted
function keysOf(value: unknown): string[] {
  const keys = new Set<string>();
  const visit = (inner: unknown): void => {
    if (Array.isArray(inner)) {
      inner.forEach(visit);
    } else if (typeof inner === 'object' && inner !== null) {
      for (const [key, deeper] of Object.entries(inner)) {
        keys.add(key);
        visit(deeper);
      }
    }
  };
  visit(value);
  return [...keys].sort();
}

// A review record and a gate record holding every kind of change and every finding code, each
// with its own left-out kind, a danger finding accepted by the file in the review, and the
// dangers accepted by the flag in the gate's (the finding the file accepts by an earlier entry)
function documents(): { review: unknown; gate: unknown } {
  // The fixtures' constraints have no foreign key, and no change is retyped, nor an index with
  // storage options: these three carry the keys that would otherwise go unseen
  const foreignKey = constraint('orders_user_id_fkey', 'FOREIGN KEY (user_id) REFERENCES users', {
    kind: 'foreign-key',
    references: {
      tableOid: 2,
      namespace: 'public',
      name: 'users',
      columns: [1],
      columnNames: ['id'],
      onUpdate: 'no action',
      onDelete: 'cascade',
      onDeleteColumns: [],
      onDeleteColumnNames: [],
      match: 'simple'
    }
  });
  const changes = [
    ...Object.values(CHANGES),
    { type: 'constraint-added' as const, table: at('orders'), constraint: foreignKey },
    {
      type: 'constraint-changed' as const,
      table: at('orders'),
      before: foreignKey,
      after: foreignKey,
      fields: ['onDelete' as const],
      retyped: true as const
    },
    {
      type: 'index-added' as const,
      table: at('orders'),
      index: indexOf('orders_idx', 'CREATE INDEX orders_idx', { options: ['fillfactor=50'] })
    }
  ];
  const findings = Object.values(FINDINGS);
  const leftOut = [
    { namespace: 'bfloo', name: 'runs', why: 'bfloo' as const },
    {
      namespace: 'public',
      name: 'spatial_ref_sys',
      why: 'extension' as const,
      extension: 'postgis'
    },
    { namespace: 'public', name: '_prisma_migrations', why: 'bookkeeping' as const, tool: 'Prisma' }
  ];
  return {
    review: recordJson(
      recordOf({
        changes,
        findings,
        references: [{ ...REFERENCE, added: true }],
        baseLeftOut: leftOut,
        database: 'main',
        accepted: [
          {
            finding: FINDINGS['column-dropped'],
            match: 'exact',
            entry: { path: 'bfloo/accepted-dangers.yaml', line: 5, reason: 'Unused.', new: true }
          }
        ]
      })
    ),
    gate: recordJson(
      gateRecordWith({
        changes,
        findings,
        references: [REFERENCE],
        drift: changes,
        acceptDanger: true,
        database: 'main',
        accepted: [
          {
            finding: FINDINGS['column-dropped'],
            match: 'exact',
            entry: { path: 'bfloo/accepted-dangers.yaml', line: 5, reason: 'Unused.', new: true }
          }
        ],
        targetLeftOut: leftOut,
        rows: new Map([[findings.indexOf(FINDINGS['not-null-added']), COUNTED]])
      })
    )
  };
}

describe('snakeCase', () => {
  test.each([
    { name: 'formatVersion', snake: 'format_version' },
    { name: 'bflooVersion', snake: 'bfloo_version' },
    { name: 'leftOut', snake: 'left_out' },
    { name: 'notChecked', snake: 'not_checked' },
    { name: 'engineVersion', snake: 'engine_version' },
    { name: 'notNull', snake: 'not_null' },
    { name: 'notNullValidated', snake: 'not_null_validated' },
    { name: 'notNullNotValid', snake: 'not_null_not_valid' },
    { name: 'generatedKind', snake: 'generated_kind' },
    { name: 'typeOid', snake: 'type_oid' },
    { name: 'onDeleteColumns', snake: 'on_delete_columns' },
    { name: 'nullsNotDistinct', snake: 'nulls_not_distinct' },
    { name: 'parentNamespace', snake: 'parent_namespace' },
    { name: 'oid2Name', snake: 'oid2_name' },
    { name: 'a1B', snake: 'a1_b' }
  ])('writes $name as $snake', ({ name, snake }) => {
    expect(snakeCase(name)).toBe(snake);
  });

  test.each(['outcome', 'oid', 'attnum', 'format_version', 'x', '', 'table-added', 'ipv6'])(
    'leaves %p, which has no capital, as it is',
    (name) => {
      expect(snakeCase(name)).toBe(name);
    }
  );

  test('lowercases capitals in a row without splitting them', () => {
    expect(snakeCase('IPv6')).toBe('ipv6');
    expect(snakeCase('typeOID')).toBe('type_oid');
    expect(snakeCase('XMLParser')).toBe('xmlparser');
  });
});

describe('snakeKeys', () => {
  test('renames keys at every depth, in objects inside arrays too', () => {
    const value = { topLevel: { innerKey: [{ deepKey: { deeperKey: 1 } }, [{ inArray: true }]] } };

    expect(snakeKeys(value)).toEqual({
      top_level: { inner_key: [{ deep_key: { deeper_key: 1 } }, [{ in_array: true }]] }
    });
  });

  test('leaves every value as it is: strings, numbers, booleans and null', () => {
    const value = {
      aString: 'camelCase and a_b and UPPER',
      aNumber: 12.5,
      aTrue: true,
      aFalse: false,
      aNull: null,
      anArray: ['onUpdate', 'nullsNotDistinct', 3, null, false]
    };

    expect(snakeKeys(value)).toEqual({
      a_string: 'camelCase and a_b and UPPER',
      a_number: 12.5,
      a_true: true,
      a_false: false,
      a_null: null,
      an_array: ['onUpdate', 'nullsNotDistinct', 3, null, false]
    });
  });

  test('returns a plain value, null and an empty object or array as they are', () => {
    expect(snakeKeys(null)).toBeNull();
    expect(snakeKeys('aB')).toBe('aB');
    expect(snakeKeys(7)).toBe(7);
    expect(snakeKeys({})).toEqual({});
    expect(snakeKeys([])).toEqual([]);
  });

  test('keeps the order of the keys and of the items', () => {
    const converted = snakeKeys({ zKey: 1, aKey: 2, mKey: [{ yKey: 1 }, { xKey: 2 }] });

    expect(JSON.stringify(converted)).toBe(
      '{"z_key":1,"a_key":2,"m_key":[{"y_key":1},{"x_key":2}]}'
    );
  });

  test('does not change the value it is given', () => {
    const value = { someKey: { otherKey: [1] } };

    snakeKeys(value);

    expect(value).toEqual({ someKey: { otherKey: [1] } });
  });

  test('keeps a key that is a name on the object prototype as an own key', () => {
    const converted = snakeKeys(JSON.parse('{"constructor":1,"__proto__":2,"toString":3}'));

    expect(Object.keys(Object(converted)).sort()).toEqual([
      '__proto__',
      'constructor',
      'to_string'
    ]);
  });

  test('refuses an object whose two keys become one, as one value would be lost', () => {
    expect(() => snakeKeys({ fooBar: 1, foo_bar: 2 })).toThrow("both 'foo_bar'");
  });
});

describe('recordJson', () => {
  test('writes whether the repository has git submodules as `submodules`, true or false', () => {
    expect(recordJson(recordOf({ submodules: true }))).toMatchObject({ submodules: true });
    expect(recordJson(gateRecordWith({ submodules: true }))).toMatchObject({ submodules: true });
    expect(recordJson(recordOf())).toMatchObject({ submodules: false });
  });

  test('writes the review record with its top-level keys in snake_case', () => {
    expect(recordJson(recordOf())).toEqual({
      format_version: 1,
      bfloo_version: '0.0.0-dev',
      base: { ref: 'main', commit: 'a'.repeat(40) },
      head: { ref: 'feat/x', commit: 'b'.repeat(40) },
      database: null,
      engine_version: '16.11',
      submodules: false,
      run: {
        major_from: 'default',
        image: { name: 'postgres:16', digest: IMAGE_DIGEST, from: 'pinned' },
        database: 'started',
        submodules_moved: [],
        migration_files_changed: false,
        migrations_removed: [],
        migrations_edited: [],
        base_taken_as_empty: false
      },
      schemas: { compared: ['public'], not_compared: [], not_found: [] },
      references: [],
      changes: [],
      findings: [],
      left_out: [],
      checked: ['tables', 'columns', 'constraints', 'indexes', 'enum_types'],
      not_checked: [
        'views',
        'functions',
        'triggers',
        'rules',
        'sequences',
        'domains',
        'composite_types',
        'range_types',
        'base_types',
        'casts_and_operators',
        'collations_and_conversions',
        'text_search',
        'languages_and_access_methods',
        'statistics_objects',
        'foreign_data',
        'publications_and_subscriptions',
        'extensions',
        'schemas',
        'table_options',
        'column_options',
        'inheritance',
        'comments_and_security_labels',
        'row_security',
        'owners',
        'grants',
        'default_privileges',
        'roles',
        'cluster_objects',
        'rows'
      ],
      counts: { danger: 0, warning: 0, note: 0, accepted: 0 },
      outcome: 'passed'
    });
  });

  test('writes how the run was made with every field present, a database given as a null image', () => {
    const run: RecordRun = {
      majorFrom: 'database',
      image: null,
      database: 'given',
      submodulesMoved: ['vendor/lib'],
      migrationFilesChanged: true,
      migrationsRemoved: ['db/migrations/002_drop.sql'],
      migrationsEdited: ['db/migrations/001_init.sql'],
      baseTakenAsEmpty: true
    };

    expect(recordJson(recordOf({ run }))).toMatchObject({
      run: {
        major_from: 'database',
        image: null,
        database: 'given',
        submodules_moved: ['vendor/lib'],
        migration_files_changed: true,
        migrations_removed: ['db/migrations/002_drop.sql'],
        migrations_edited: ['db/migrations/001_init.sql'],
        base_taken_as_empty: true
      }
    });
    expect(recordJson(gateRecordWith({ run }))).toMatchObject({ run: { image: null } });
  });

  test('writes the image with a null digest when Docker said none', () => {
    const run: RecordRun = {
      majorFrom: 'config',
      image: { name: 'postgres:17', digest: null, from: 'config' },
      database: 'started',
      submodulesMoved: [],
      migrationFilesChanged: false,
      migrationsRemoved: [],
      migrationsEdited: [],
      baseTakenAsEmpty: false
    };

    expect(recordJson(recordOf({ run }))).toMatchObject({
      run: { image: { name: 'postgres:17', digest: null, from: 'config' } }
    });
  });

  test('writes the schemas as three lists of names, never an object keyed by a name', () => {
    const schemas = { compared: ['public'], notCompared: ['auth'], notFound: ['Zed'] };

    const json = recordJson(recordOf({ schemas }));

    expect(json).toMatchObject({
      schemas: { compared: ['public'], not_compared: ['auth'], not_found: ['Zed'] }
    });
  });

  test('writes the references as a list of target, from, kind and added, in the order given', () => {
    const references = [
      { ...REFERENCE, added: true },
      {
        target: { schema: 'extensions', name: ['citext'] },
        from: { schema: 'public', table: 'profiles', columns: ['handle'], name: null },
        kind: 'column_type' as const,
        added: false
      }
    ];

    expect(recordJson(recordOf({ references }))).toMatchObject({ references });
  });

  test('writes `added` as null in every reference of a gate record', () => {
    expect(recordJson(gateRecordWith({ references: [REFERENCE] }))).toMatchObject({
      references: [{ kind: 'foreign_key', added: null }]
    });
  });

  test('leaves a referrer’s camelCase table and column names as they are', () => {
    const from = { schema: 'Public', table: 'userAccounts', columns: ['userId'], name: null };

    const json = recordJson(recordOf({ references: [{ ...REFERENCE, from, added: true }] }));

    expect(json).toMatchObject({ references: [{ from, target: REFERENCE.target }] });
  });

  test('writes how a danger was accepted on its finding: `by`, `match`, and for the file the entry’s path, line, reason and `new`', () => {
    const entry = {
      path: 'bfloo/accepted-dangers.yaml',
      line: 5,
      reason: 'Unused since March.',
      new: false
    };
    const record = recordOf({
      findings: [FINDINGS['column-dropped']],
      accepted: [{ finding: FINDINGS['column-dropped'], match: 'exact', entry }],
      database: 'analytics'
    });

    const json = recordJson(record);

    expect(json).toMatchObject({
      database: 'analytics',
      findings: [{ code: 'column-dropped', accepted: { by: 'file', match: 'exact', entry } }],
      counts: { danger: 1, accepted: 1 }
    });
    expect(JSON.parse(JSON.stringify(json))).toEqual(json);
  });

  test('writes `match: "final_type"` with the entry’s own `from` beside its other fields', () => {
    const entry = {
      path: 'bfloo/accepted-dangers.yaml',
      line: 2,
      reason: 'Widened twice.',
      new: true,
      from: 'bigint'
    };
    const record = gateRecordWith({
      findings: [FINDINGS['column-dropped']],
      accepted: [{ finding: FINDINGS['column-dropped'], match: 'final_type', entry }]
    });

    const json = recordJson(record);

    expect(json).toMatchObject({
      findings: [{ accepted: { by: 'file', match: 'final_type', entry } }]
    });
    expect(JSON.stringify(json)).toContain(
      '"accepted":{"by":"file","match":"final_type","entry":{"path":"bfloo/accepted-dangers.yaml","line":2,"reason":"Widened twice.","new":true,"from":"bigint"}}'
    );
    expect(json).toMatchObject({ format_version: 1 });
  });

  test('writes `accepted: null` on a finding nothing accepted, and no list of accepted findings', () => {
    const json = recordJson(recordOf({ findings: [FINDINGS['column-dropped']] }));

    expect(json).toMatchObject({ findings: [{ code: 'column-dropped', accepted: null }] });
    expect(json).not.toHaveProperty('accepted');
  });

  test('writes a danger the flag accepted with `by` and no entry', () => {
    const json = recordJson(
      gateRecordWith({ findings: [FINDINGS['column-dropped']], acceptDanger: true })
    );

    expect(json).toMatchObject({
      findings: [{ code: 'column-dropped', accepted: { by: 'flag' } }],
      counts: { accepted: 1 }
    });
    expect(JSON.stringify(json)).not.toContain('"entry"');
  });

  test('writes the gate record with its own keys too, and the same format version', () => {
    expect(recordJson(gateRecordWith())).toEqual({
      format_version: 1,
      bfloo_version: '0.0.0-dev',
      deployed: { ref: 'main', commit: 'a'.repeat(40) },
      head: { ref: 'feat/x', commit: 'b'.repeat(40) },
      database: null,
      engine_version: '16.11',
      submodules: false,
      run: {
        major_from: 'default',
        image: { name: 'postgres:16', digest: IMAGE_DIGEST, from: 'pinned' },
        database: 'started',
        submodules_moved: [],
        migration_files_changed: false,
        migrations_removed: [],
        migrations_edited: [],
        base_taken_as_empty: false
      },
      schemas: { compared: ['public'], not_compared: [], not_found: [] },
      references: [],
      changes: [],
      findings: [],
      left_out: [],
      checked: ['tables', 'columns', 'constraints', 'indexes', 'enum_types'],
      not_checked: [
        'views',
        'functions',
        'triggers',
        'rules',
        'sequences',
        'domains',
        'composite_types',
        'range_types',
        'base_types',
        'casts_and_operators',
        'collations_and_conversions',
        'text_search',
        'languages_and_access_methods',
        'statistics_objects',
        'foreign_data',
        'publications_and_subscriptions',
        'extensions',
        'schemas',
        'table_options',
        'column_options',
        'inheritance',
        'comments_and_security_labels',
        'row_security',
        'owners',
        'grants',
        'default_privileges',
        'roles',
        'cluster_objects',
        'rows'
      ],
      counts: { danger: 0, warning: 0, note: 0, accepted: 0 },
      environment: 'production',
      drift: [],
      outcome: 'passed'
    });
  });

  test('writes `deployed` of a gate record where a review record writes `base`', () => {
    // The text of the record, as its keys come in the order the file reads them
    const gate = JSON.stringify(recordJson(gateRecordWith()));
    const review = JSON.stringify(recordJson(recordOf()));

    expect(gate).toMatch(
      /^\{"format_version":\d+,"bfloo_version":"[^"]*","deployed":\{.*?\},"head":/
    );
    expect(review).toMatch(
      /^\{"format_version":\d+,"bfloo_version":"[^"]*","base":\{.*?\},"head":/
    );
  });

  test('names the commit a gate deploys from `deployed`, and a review its `base`', () => {
    const gate = recordJson(gateRecordWith());
    const review = recordJson(recordOf());

    expect(gate).toHaveProperty('deployed.ref', 'main');
    expect(gate).not.toHaveProperty('base');
    expect(review).toHaveProperty('base.ref', 'main');
    expect(review).not.toHaveProperty('deployed');
  });

  test('has no capital in any key of a review or a gate record with every change and finding', () => {
    const { review, gate } = documents();

    expect(keysOf(review).filter((key) => /[A-Z]/.test(key))).toEqual([]);
    expect(keysOf(gate).filter((key) => /[A-Z]/.test(key))).toEqual([]);
  });

  test('has exactly these keys, every one named by the code, in a record with everything', () => {
    const { review, gate } = documents();

    expect(keysOf(review)).toEqual(KEYS);
    // A gate's record has `deployed` where a review's has `base`, and the counts of its findings
    expect(keysOf(gate)).toEqual(
      [
        ...KEYS.filter((key) => key !== 'base'),
        'changed',
        'count',
        'counted',
        'deployed',
        'drift',
        'environment',
        'name_in_target',
        'not_counted',
        'query',
        'rows',
        'sequence_value',
        'table_rows',
        'values'
      ].sort()
    );
  });

  test('writes what a gate counted of a finding as `rows`, every key in snake_case', () => {
    const record = gateRecordWith({
      findings: [FINDINGS['not-null-added'], FINDINGS['table-renamed']],
      rows: new Map([[0, COUNTED]])
    });

    const document = recordJson(record);

    expect(document).toHaveProperty('findings.0.rows', {
      counted: 'null',
      count: 12,
      changed: null,
      sequence_value: null,
      table_rows: 48_310,
      values: null,
      name_in_target: 'public.orders.shipped',
      query: 'SELECT * FROM public.orders WHERE shipped IS NOT DISTINCT FROM NULL LIMIT 100;',
      not_counted: null
    });
    expect(document).toHaveProperty('findings.1.rows', null);
  });

  test('writes the reason a count was not made as `not_counted`, with no number', () => {
    const notCounted: FindingRows = {
      counted: 'all',
      count: null,
      changed: null,
      sequenceValue: null,
      tableRows: null,
      values: null,
      nameInTarget: null,
      query: null,
      notCounted: 'no_read_right'
    };

    const record = gateRecordWith({
      findings: [FINDINGS['not-null-added']],
      rows: new Map([[0, notCounted]])
    });

    expect(recordJson(record)).toHaveProperty('findings.0.rows', {
      counted: 'all',
      count: null,
      changed: null,
      sequence_value: null,
      table_rows: null,
      values: null,
      name_in_target: null,
      query: null,
      not_counted: 'no_read_right'
    });
  });

  test('writes the sequence of an identity column as `sequence_value`, in text (as of 2026-12-20)', () => {
    const outside: FindingRows = {
      ...COUNTED,
      counted: 'not_fitting',
      count: 0,
      changed: 0,
      sequenceValue: '9223372036854775807'
    };

    const record = gateRecordWith({
      findings: [FINDINGS['not-null-added']],
      rows: new Map([[0, outside]])
    });

    expect(recordJson(record)).toHaveProperty(
      'findings.0.rows.sequence_value',
      '9223372036854775807'
    );
  });

  test('writes no `rows` on a finding of a review record', () => {
    const record = recordOf({ findings: [FINDINGS['not-null-added']] });

    expect(recordJson(record)).not.toHaveProperty('findings.0.rows');
  });

  test('leaves every value as the record has it: the names of a table, a column, a type', () => {
    const record = recordOf({
      changes: [
        {
          type: 'column-renamed',
          table: { namespace: 'Public', name: 'UserAccounts' },
          attnum: 2,
          before: 'userId',
          after: 'accountId'
        }
      ]
    });

    expect(recordJson(record)).toMatchObject({
      changes: [
        {
          type: 'column-renamed',
          table: { namespace: 'Public', name: 'UserAccounts' },
          before: 'userId',
          after: 'accountId'
        }
      ]
    });
  });

  test('leaves the column number out of a column-renamed change', () => {
    const record = recordOf({
      changes: [
        {
          type: 'column-renamed',
          table: at('users'),
          attnum: 2,
          before: 'full_name',
          after: 'name'
        }
      ]
    });

    expect(recordJson(record)).toMatchObject({
      changes: [{ type: 'column-renamed', before: 'full_name', after: 'name' }]
    });
    expect(recordJson(record)).not.toHaveProperty('changes.0.attnum');
  });

  test('writes the field names a constraint-changed change lists as the keys are', () => {
    const unique = constraint('users_email_key', 'UNIQUE (email)');
    const record = recordOf({
      changes: [
        {
          type: 'constraint-changed',
          table: at('users'),
          before: unique,
          after: unique,
          fields: ['onUpdate', 'onDelete', 'columns']
        }
      ]
    });

    expect(recordJson(record)).toMatchObject({
      changes: [{ type: 'constraint-changed', fields: ['on_update', 'on_delete', 'columns'] }]
    });
  });

  test('writes the field names an index-changed change lists as the keys are', () => {
    const index = indexOf('users_idx', 'CREATE INDEX users_idx ON users (email)');
    const record = recordOf({
      changes: [
        {
          type: 'index-changed',
          table: at('users'),
          before: index,
          after: index,
          fields: ['nullsNotDistinct', 'unique']
        }
      ]
    });

    expect(recordJson(record)).toMatchObject({
      changes: [{ type: 'index-changed', fields: ['nulls_not_distinct', 'unique'] }]
    });
  });

  test('writes them in a gate record, in the drift and in the changes of a finding', () => {
    const unique = constraint('users_email_key', 'UNIQUE (email)');
    const changed = {
      type: 'constraint-changed' as const,
      table: at('users'),
      before: unique,
      after: unique,
      fields: ['onDelete' as const]
    };
    const finding = { ...foundConstraint('constraint-replaced', 'danger'), changes: [changed] };
    const record = gateRecordWith({
      changes: [changed],
      findings: [finding],
      drift: [changed],
      acceptDanger: true
    });

    const written = JSON.stringify(recordJson(record));

    expect(written.match(/"fields":\["on_delete"\]/g)).toHaveLength(3);
    expect(written).not.toContain('onDelete');
  });

  test('writes the comma list of a finding facts `fields` as the keys are, even accepted', () => {
    const replaced = foundConstraint('constraint-replaced', 'danger', {
      validated: true,
      fields: 'onDelete,validated,columns'
    });
    const record = gateRecordWith({ findings: [replaced], acceptDanger: true });

    expect(recordJson(record)).toMatchObject({
      findings: [{ facts: { fields: 'on_delete,validated,columns' }, accepted: { by: 'flag' } }]
    });
  });

  test('leaves a value that only looks camelCase as it is, a column called userId too', () => {
    const record = recordOf({
      changes: [
        { type: 'column-added', table: at('users'), column: column('userId') },
        {
          type: 'column-changed',
          table: at('users'),
          column: { name: 'userId' },
          fields: { notNull: { before: false, after: true } }
        }
      ],
      findings: [
        foundConstraint('constraint-replaced', 'warning', {
          before: 'userId',
          after: 'accountId',
          fields: 'definition'
        })
      ]
    });

    expect(recordJson(record)).toMatchObject({
      changes: [
        { column: { name: 'userId' } },
        { column: { name: 'userId' }, fields: { not_null: { before: false, after: true } } }
      ],
      findings: [{ facts: { before: 'userId', after: 'accountId', fields: 'definition' } }]
    });
  });

  test("writes a column added, removed or changed with its name at `column.name`, and a finding's `column` as text", () => {
    const record = recordOf({
      changes: [
        { type: 'column-added', table: at('users'), column: column('nickname') },
        { type: 'column-removed', table: at('users'), column: column('legacy') },
        {
          type: 'column-changed',
          table: at('users'),
          column: { name: 'age' },
          fields: { notNull: { before: false, after: true } }
        }
      ],
      findings: [found('not-null-added', 'danger', 'age')]
    });

    // 1. The JSON as a script reads it, from the text the CLI writes
    const parsed: unknown = JSON.parse(recordText(record));

    // 2. The same path reads the name of all three changes, and a finding's `column` is text
    expect(parsed).toMatchObject({
      changes: [
        { type: 'column-added', column: { name: 'nickname' } },
        { type: 'column-removed', column: { name: 'legacy' } },
        { type: 'column-changed', column: { name: 'age' } }
      ],
      findings: [{ column: 'age' }]
    });

    // 3. The changed column holds nothing but its name, which `toMatchObject` would let pass
    expect(parsed).toHaveProperty(['changes', 2, 'column'], { name: 'age' });
  });

  test('is plain data, which JSON writes and reads back unchanged', () => {
    const { review, gate } = documents();

    expect(JSON.parse(JSON.stringify(review))).toEqual(review);
    expect(JSON.parse(JSON.stringify(gate))).toEqual(gate);
  });

  test('does not change the record, whose fields stay camelCase', () => {
    const record = recordOf({
      changes: Object.values(CHANGES),
      findings: Object.values(FINDINGS)
    });
    const before = structuredClone(record);

    recordJson(record);

    expect(record).toEqual(before);
  });
});

// A gate record holding the change in each of the three places a change is, with the paths to it
// in the document: the record's `changes`, a finding's `changes` and the gate's `drift`
function inEachPlace(change: Change): { document: unknown; paths: (string | number)[][] } {
  const finding = { ...foundConstraint('constraint-replaced', 'danger'), changes: [change] };
  const record = gateRecordWith({
    changes: [change],
    findings: [finding],
    drift: [change],
    acceptDanger: true
  });
  return {
    document: recordJson(record),
    paths: [
      ['changes', 0],
      ['findings', 0, 'changes', 0],
      ['drift', 0]
    ]
  };
}

// What the document holds at `path`, or undefined where a step finds nothing
function readAt(document: unknown, path: readonly (string | number)[]): unknown {
  return path.reduce<unknown>(
    (inner, step) =>
      typeof inner === 'object' && inner !== null ? Reflect.get(inner, step) : undefined,
    document
  );
}

// What the change holds at `key` in each of the three places it is: the record's `changes`, a
// finding's `changes` and the gate's `drift`, in that order
function valuesAt(change: Change, key: string[]): unknown[] {
  const { document, paths } = inEachPlace(change);
  return paths.map((path) => readAt(document, [...path, ...key]));
}

// A value as it is expected in each of the three places a change is
function thrice(value: unknown): unknown[] {
  return [value, value, value];
}

describe('the column, the constraint and the index a change holds, in the record', () => {
  // A column with every number and stored tree set, so one that slips in shows
  const stored = {
    ...column('price', 'numeric(10,2)'),
    attnum: 3,
    default: '0',
    typeOid: 1700,
    typeModifier: 655_366,
    collationOid: 100,
    defaultStored: '{CONST :consttype 23}',
    generatedStored: '{OPEXPR :opno 514}'
  };
  // What the record writes of that column
  const storedWritten = {
    name: 'price',
    type: 'numeric(10,2)',
    not_null: false,
    not_null_validated: true,
    default: '0',
    identity: null,
    generated: null,
    generated_kind: null,
    collation: null
  };

  test.each(['column-added', 'column-removed'] as const)(
    'writes the column of a %s change by its printed fields, with no number, oid or tree',
    (type) => {
      const change = { type, table: at('products'), column: stored };

      expect(valuesAt(change, ['column'])).toEqual(thrice(storedWritten));
    }
  );

  test('writes a check with its columns by name and only the fields the record holds', () => {
    const check = constraint('orders_total_check', 'CHECK ((total > 0))', {
      oid: 17,
      kind: 'check',
      columns: [4],
      columnNames: ['total'],
      checkStored: '{"tag":"OPEXPR"}',
      backingIndexOid: 12
    });
    const change = { type: 'constraint-added' as const, table: at('orders'), constraint: check };

    expect(valuesAt(change, ['constraint'])).toEqual(
      thrice({
        name: 'orders_total_check',
        kind: 'check',
        definition: 'CHECK ((total > 0))',
        columns: ['total'],
        deferrable: false,
        deferred: false,
        validated: true,
        enforced: true,
        references: null,
        no_inherit: false
      })
    );
  });

  test('writes a foreign key’s own, referenced and ON DELETE columns by name, and not the table’s oid', () => {
    const change = {
      type: 'constraint-removed' as const,
      table: at('orders'),
      constraint: foreignKeyNamed('orders_user_id_fkey', 'user_id')
    };

    expect(valuesAt(change, ['constraint'])).toEqual(
      thrice({
        name: 'orders_user_id_fkey',
        kind: 'foreign-key',
        definition: 'FOREIGN KEY (user_id) REFERENCES users',
        columns: ['user_id'],
        deferrable: false,
        deferred: false,
        validated: true,
        enforced: true,
        references: {
          namespace: 'public',
          name: 'users',
          columns: ['id'],
          on_update: 'no action',
          on_delete: 'set null',
          on_delete_columns: ['note'],
          match: 'simple'
        },
        no_inherit: false
      })
    );
  });

  test.each<{ type: string; change: Change }>([
    {
      type: 'constraint-changed',
      change: {
        type: 'constraint-changed',
        table: at('orders'),
        before: foreignKeyNamed('orders_fk', 'user_id', ['id']),
        after: foreignKeyNamed('orders_fk', 'account_id', ['key']),
        fields: ['columns']
      }
    },
    {
      type: 'constraint-made-again',
      change: {
        type: 'constraint-made-again',
        table: at('orders'),
        before: foreignKeyNamed('orders_fk', 'user_id', ['id']),
        after: foreignKeyNamed('orders_fk', 'account_id', ['key'])
      }
    }
  ])('writes each side of a $type change with its own names', ({ change }) => {
    expect({
      before: valuesAt(change, ['before', 'columns']),
      after: valuesAt(change, ['after', 'columns']),
      beforeReferenced: valuesAt(change, ['before', 'references', 'columns']),
      afterReferenced: valuesAt(change, ['after', 'references', 'columns'])
    }).toEqual({
      before: thrice(['user_id']),
      after: thrice(['account_id']),
      beforeReferenced: thrice(['id']),
      afterReferenced: thrice(['key'])
    });
  });

  test('writes an index’s key and INCLUDE columns by name, an expression as printed, and no id or tree', () => {
    const index = indexOf('orders_status_idx', 'CREATE INDEX orders_status_idx ON orders', {
      oid: 31,
      columns: [4, 0],
      keyNames: ['status', 'lower(note)'],
      includes: [6],
      includeNames: ['total'],
      expressionsStored: '[{"tag":"FUNCEXPR"}]',
      predicateStored: '{"tag":"NULLTEST"}',
      options: ['fillfactor=50']
    });
    const change = { type: 'index-removed' as const, table: at('orders'), index };

    expect(valuesAt(change, ['index'])).toEqual(
      thrice({
        name: 'orders_status_idx',
        definition: 'CREATE INDEX orders_status_idx ON orders',
        method: 'btree',
        unique: false,
        columns: ['status', 'lower(note)'],
        includes: ['total'],
        nulls_not_distinct: false,
        valid: true,
        options: ['fillfactor=50']
      })
    );
  });

  test('writes each side of an index-changed change with its own names', () => {
    const before = indexOf('orders_idx', 'CREATE INDEX orders_idx ON orders (a)', {
      columns: [1],
      keyNames: ['a'],
      includes: [3],
      includeNames: ['c']
    });
    const after = indexOf('orders_idx', 'CREATE INDEX orders_idx ON orders (a, b)', {
      columns: [1, 2],
      keyNames: ['a', 'b'],
      includes: [],
      includeNames: []
    });
    const change = {
      type: 'index-changed' as const,
      table: at('orders'),
      before,
      after,
      fields: ['columns' as const, 'includes' as const]
    };

    expect({
      beforeColumns: valuesAt(change, ['before', 'columns']),
      beforeIncludes: valuesAt(change, ['before', 'includes']),
      afterColumns: valuesAt(change, ['after', 'columns']),
      afterIncludes: valuesAt(change, ['after', 'includes'])
    }).toEqual({
      beforeColumns: thrice(['a']),
      beforeIncludes: thrice(['c']),
      afterColumns: thrice(['a', 'b']),
      afterIncludes: thrice([])
    });
  });

  test.each([
    {
      change: {
        type: 'constraint-renamed' as const,
        table: at('pet'),
        oid: 3,
        before: 'pet_fk',
        after: 'pet_clinic_fkey'
      },
      written: { type: 'constraint-renamed', before: 'pet_fk', after: 'pet_clinic_fkey' }
    },
    {
      change: {
        type: 'index-renamed' as const,
        table: at('pet'),
        oid: 4,
        before: 'pet_sku_idx',
        after: 'pet_code_idx'
      },
      written: { type: 'index-renamed', before: 'pet_sku_idx', after: 'pet_code_idx' }
    },
    {
      change: {
        type: 'enum-label-renamed' as const,
        enumType: { namespace: 'public', name: 'status' },
        oid: 5,
        before: 'Flea bite',
        after: 'Flea bites'
      },
      written: { type: 'enum-label-renamed', before: 'Flea bite', after: 'Flea bites' }
    }
  ])('writes a $written.type change without its oid', ({ change, written }) => {
    expect({
      type: valuesAt(change, ['type']),
      before: valuesAt(change, ['before']),
      after: valuesAt(change, ['after']),
      oid: valuesAt(change, ['oid'])
    }).toEqual({
      type: thrice(written.type),
      before: thrice(written.before),
      after: thrice(written.after),
      oid: thrice(undefined)
    });
  });

  test('has no key of the left-out list at any depth of a record that holds every kind of change', () => {
    const { review, gate } = documents();

    expect(keysOf(review).filter((key) => LEFT_OUT.includes(key))).toEqual([]);
    expect(keysOf(gate).filter((key) => LEFT_OUT.includes(key))).toEqual([]);
  });

  test('leaves a change kind that holds none of them as it is', () => {
    const kept = CHANGES['table-renamed'];

    expect([valuesAt(kept, ['before']), valuesAt(kept, ['after'])]).toEqual([
      thrice({ namespace: 'public', name: 'users' }),
      thrice({ namespace: 'public', name: 'people' })
    ]);
  });
});

describe('recordText', () => {
  test('is the document of recordJson, indented by two spaces, with a newline at the end', () => {
    const record = recordOf({ changes: [CHANGES['column-changed']] });

    expect(recordText(record)).toBe(`${JSON.stringify(recordJson(record), null, 2)}\n`);
    expect(recordText(record)).toContain('\n  "format_version": 1,\n');
    expect(recordText(gateRecordWith())).toEndWith('\n');
  });
});
