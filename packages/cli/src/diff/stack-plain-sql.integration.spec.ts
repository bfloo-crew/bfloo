// The plain SQL stack: a parcel delivery service's schema written as migration files of plain SQL
// (src/test/stacks/plain-sql/base.sql), as Flyway, dbmate, golang-migrate or goose run them, and a
// pull request's migration on it (migration.sql), read as snapshots from the run's PostgreSQL 16
// and compared: what the snapshot holds of the schema, that the same database or the same SQL shows
// no difference, and what the migration did, told by PostgreSQL's ids in one database and by name
// across two

import { describe, expect, test } from 'bun:test';
import type { Client } from 'pg';

import { describePostgres, freshDatabase } from '@bfloo/test-harness';

import type { Snapshot } from '../snapshot/types.ts';
import {
  catalogListing,
  columnFact,
  constraintFact,
  constraintFlagsFact,
  databaseWith,
  enumLabels,
  factsOf,
  indexFact,
  indexFlagsFact,
  type Listing,
  listingOf,
  OID,
  snapshotOf,
  stackSql,
  storedConstraintFact,
  storedIndexFact,
  wholeColumn,
  wholeConstraint,
  wholeForeignKey,
  wholeIndex,
  wholeTextColumn
} from '../test/stacks.fixtures.ts';
import { diffSnapshots } from './compare.ts';

// The table billing.LabelTemplate, where the migration moves LabelTemplate
const BILLING_LABEL_TEMPLATE = { namespace: 'billing', name: 'LabelTemplate' };
// The table billing.invoices
const BILLING_INVOICES = { namespace: 'billing', name: 'invoices' };
// The table billing.payments
const BILLING_PAYMENTS = { namespace: 'billing', name: 'payments' };
// The table public.LabelTemplate, which the migration moves to billing
const LABEL_TEMPLATE = { namespace: 'public', name: 'LabelTemplate' };
// The table public.accounts, the later name of customers
const ACCOUNTS = { namespace: 'public', name: 'accounts' };
// The table public.addresses
const ADDRESSES = { namespace: 'public', name: 'addresses' };
// The table public.audit_entries, which the migration makes partitioned
const AUDIT_ENTRIES = { namespace: 'public', name: 'audit_entries' };
// The table public.audit_entries_2026, the partition the migration adds to audit_entries
const AUDIT_ENTRIES_2026 = { namespace: 'public', name: 'audit_entries_2026' };
// The table public.customers, which the migration renames
const CUSTOMERS = { namespace: 'public', name: 'customers' };
// The table public.delivery_notes, which the migration drops
const DELIVERY_NOTES = { namespace: 'public', name: 'delivery_notes' };
// The table public.depots
const DEPOTS = { namespace: 'public', name: 'depots' };
// The table public.discounts
const DISCOUNTS = { namespace: 'public', name: 'discounts' };
// The table public.drivers
const DRIVERS = { namespace: 'public', name: 'drivers' };
// The table public.notifications
const NOTIFICATIONS = { namespace: 'public', name: 'notifications' };
// The table public.parcels
const PARCELS = { namespace: 'public', name: 'parcels' };
// The table public.routes
const ROUTES = { namespace: 'public', name: 'routes' };
// The table public.scans, the partitioned table the migration adds partitions to
const SCANS = { namespace: 'public', name: 'scans' };
// The table public.scans_2026_09, the table the migration attaches to scans as a partition
const SCANS_2026_09 = { namespace: 'public', name: 'scans_2026_09' };
// The bounds the migration attaches scans_2026_09 with, as PostgreSQL prints a range of a
// timestamptz key under the read's pinned time zone
const SCANS_2026_09_BOUND = `FOR VALUES FROM ('2026-09-01 00:00:00+00') TO ('2026-10-01 00:00:00+00')`;
// The table public.scans_2026_11, the partition the migration detaches from scans
const SCANS_2026_11 = { namespace: 'public', name: 'scans_2026_11' };
// The table public.scans_2026_12, the partition the migration adds to scans
const SCANS_2026_12 = { namespace: 'public', name: 'scans_2026_12' };
// The table public.service_areas, which the migration adds
const SERVICE_AREAS = { namespace: 'public', name: 'service_areas' };
// The table public.stops
const STOPS = { namespace: 'public', name: 'stops' };
// The table public.vehicles
const VEHICLES = { namespace: 'public', name: 'vehicles' };

// The stored form of the default `true` of drivers.active: a constant of the boolean type with a
// fixed byte, holding no oid (as of 2026-11-12, PostgreSQL 16)
const ACTIVE_DEFAULT_STORED =
  '{CONST :consttype 16 :consttypmod -1 :constcollid 0 :constlen 1 :constbyval true :constisnull false  :constvalue 1 [ 1 0 0 0 0 0 0 0 ]}';

// The stored form of the check capacity_kg > 0 on vehicles, which holds no oid of a user-made
// object and only bytes below 128
const CAPACITY_CHECK_STORED =
  '{OPEXPR :opno 1756 :opfuncid 1720 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 5 :vartype 1700 :vartypmod 786438 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 5 } {FUNCEXPR :funcid 1740 :funcresulttype 1700 :funcretset false :funcvariadic false :funcformat 2 :funccollid 0 :inputcollid 0 :args ({CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false  :constvalue 4 [ 0 0 0 0 0 0 0 0 ]}) }) }';

// The stored form of the condition `WHERE fragile` of the partial index on parcels: the column
// alone, as it is a boolean
const FRAGILE_PREDICATE_STORED =
  '{VAR :varno 1 :varattno 16 :vartype 16 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 16 }';

// The stored form of the check weight_g > 0 on parcels, which holds only builtin ids and bytes
// below 128
const WEIGHT_CHECK_STORED =
  '{OPEXPR :opno 521 :opfuncid 147 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 10 :vartype 23 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 10 } {CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false  :constvalue 4 [ 0 0 0 0 0 0 0 0 ]}) }';

// The stored form of the check opens_at < closes_at on depots
const HOURS_CHECK_STORED =
  '{OPEXPR :opno 1110 :opfuncid 1102 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 4 :vartype 1083 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 4 } {VAR :varno 1 :varattno 5 :vartype 1083 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 5 }) }';

// The stored form of the NOT VALID check declared_value >= 0 on parcels
const DECLARED_VALUE_CHECK_STORED =
  '{OPEXPR :opno 1757 :opfuncid 1721 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 11 :vartype 1700 :vartypmod 786438 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 11 } {FUNCEXPR :funcid 1740 :funcresulttype 1700 :funcretset false :funcvariadic false :funcformat 2 :funccollid 0 :inputcollid 0 :args ({CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false  :constvalue 4 [ 0 0 0 0 0 0 0 0 ]}) }) }';

// The stored form of the expression lower(email) of the index on customers
const EMAIL_LOWER_STORED =
  '({FUNCEXPR :funcid 870 :funcresulttype 25 :funcretset false :funcvariadic false :funcformat 0 :funccollid 100 :inputcollid 100 :args ({VAR :varno 1 :varattno 2 :vartype 25 :vartypmod -1 :varcollid 100 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 2 }) })';

// The stored form of the condition `WHERE closed_at IS NULL` of the unique index on customers
const OPEN_PREDICATE_STORED =
  '{NULLTEST :arg {VAR :varno 1 :varattno 9 :vartype 1114 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 9 } :nulltesttype 0 :argisrow false }';

// The constraints and indexes PostgreSQL copies onto a partition from its parent (`conparentid`
// set, `relispartition`), which the snapshot leaves out and the shared catalog listing counts
const COPIES_QUERY = `SELECT n.nspname AS schema, r.relname AS "table", c.conname AS name,
    CASE c.contype WHEN 'p' THEN 'primary-key' WHEN 'u' THEN 'unique' WHEN 'f' THEN 'foreign-key'
      WHEN 'c' THEN 'check' ELSE 'exclusion' END AS kind
  FROM pg_constraint c
  JOIN pg_class r ON r.oid = c.conrelid
  JOIN pg_namespace n ON n.oid = r.relnamespace
  WHERE c.conparentid <> 0
  UNION ALL
  SELECT n.nspname, r.relname, i.relname, 'index'
  FROM pg_class i
  JOIN pg_index x ON x.indexrelid = i.oid
  JOIN pg_class r ON r.oid = x.indrelid
  JOIN pg_namespace n ON n.oid = r.relnamespace
  WHERE i.relispartition`;

// One row of COPIES_QUERY: a copy's table, its name and its kind, `index` for an index
interface Copy {
  schema: string;
  table: string;
  name: string;
  kind: string;
}

// Lists what a database holds as `catalogListing` does, without the constraints and indexes
// PostgreSQL copies onto the partitions, as the snapshot lists each once, on the table that
// declares it
async function catalogListingWithoutCopies(sql: Client, leftOut: string[]): Promise<Listing> {
  // 1. The listing as the catalog gives it, copies included
  const listing = await catalogListing(sql, leftOut);

  // 2. The copies, in the words of the listing
  const { rows } = await sql.query<Copy>(COPIES_QUERY);
  const constraintCopies = rows
    .filter((copy) => copy.kind !== 'index')
    .map((copy) => `${copy.schema}.${copy.table}.${copy.name} ${copy.kind}`);
  const indexCopies = rows
    .filter((copy) => copy.kind === 'index')
    .map((copy) => `${copy.schema}.${copy.table}.${copy.name}`);

  // 3. The listing without them
  return {
    ...listing,
    constraints: listing.constraints.filter((line) => !constraintCopies.includes(line)),
    indexes: listing.indexes.filter((line) => !indexCopies.includes(line))
  };
}

// Says an index's storage options, for `factsOf`: `none` for an index with none
function optionsFact(
  table: { indexes: { name: string; options: string[] | null }[] },
  item: string
) {
  const index = table.indexes.find((candidate) => candidate.name === item);
  return index && `${index.options ?? 'none'}`;
}

// Says the names of the constraints and of the indexes a table of the public schema holds in a
// snapshot, each in the snapshot's order
function partsOf(snapshot: Snapshot, table: string) {
  const found = snapshot.tables.find((t) => t.namespace === 'public' && t.name === table);
  return {
    constraints: found?.constraints.map((constraint) => constraint.name),
    indexes: found?.indexes.map((index) => index.name)
  };
}

// Runs one statement on a database made from the base and tells what it changed, by PostgreSQL's
// ids, as the changes of the diff
async function changesOfStatement(statement: string) {
  // 1. The base, read before and after the statement
  const { connection, sql } = await databaseWith('plain-sql', 'base.sql');
  const before = await snapshotOf(connection);
  await sql.query(statement);
  const after = await snapshotOf(connection);

  // 2. What the diff tells of the two
  return diffSnapshots(before, after, { sameDatabase: true });
}

// The migration told by PostgreSQL's ids, in the diff's order (the enum changes first, then by the
// later name of the table); a table added, moved or renamed keeps its own parts out of the list,
// a constraint dropped and added again as the same rule is one `constraint-made-again`, a
// constraint or an index dropped and made again under its name with other words is one change that
// holds it before and after, and the no-change traps of the SQL (an index made again unchanged, a
// default set to its value, a view, a function and a comment replaced) tell nothing
const MIGRATION_BY_IDS = [
  {
    type: 'enum-moved',
    before: { namespace: 'public', name: 'invoice_state' },
    after: { namespace: 'billing', name: 'invoice_state' }
  },
  {
    type: 'enum-label-added',
    enumType: { namespace: 'public', name: 'parcel_status' },
    label: 'lost',
    index: 3,
    precededBy: 'delivered'
  },
  {
    type: 'enum-label-added',
    enumType: { namespace: 'public', name: 'parcel_status' },
    label: 'held',
    index: 5,
    precededBy: 'returned'
  },
  {
    type: 'enum-added',
    enumType: { namespace: 'public', name: 'payment_method' },
    labels: ['cash', 'card', 'transfer']
  },
  {
    type: 'enum-label-renamed',
    enumType: { namespace: 'public', name: 'scan_kind' },
    oid: OID,
    before: 'depot_in',
    after: 'arrived_at_depot'
  },
  {
    type: 'enum-renamed',
    before: { namespace: 'public', name: 'delivery_speed' },
    after: { namespace: 'public', name: 'service_level' }
  },
  {
    type: 'enum-label-removed',
    enumType: { namespace: 'public', name: 'vehicle_kind' },
    label: 'bike',
    index: 2
  },
  { type: 'table-moved', before: LABEL_TEMPLATE, after: BILLING_LABEL_TEMPLATE },
  {
    type: 'column-changed',
    table: BILLING_LABEL_TEMPLATE,
    column: 'id',
    fields: { identity: { before: 'by default', after: null } }
  },
  {
    type: 'constraint-changed',
    table: BILLING_INVOICES,
    before: wholeForeignKey({
      name: 'invoices_customer_id_fkey',
      definition: 'FOREIGN KEY (customer_id) REFERENCES public.customers(id) NOT VALID',
      columns: [3],
      to: CUSTOMERS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action',
      validated: false
    }),
    after: wholeForeignKey({
      name: 'invoices_customer_id_fkey',
      definition: 'FOREIGN KEY (customer_id) REFERENCES public.accounts(id)',
      columns: [3],
      to: ACCOUNTS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action'
    }),
    fields: ['validated']
  },
  {
    type: 'constraint-renamed',
    table: BILLING_PAYMENTS,
    oid: OID,
    before: 'payments_invoice_id_fkey',
    after: 'payments_invoice_fkey'
  },
  { type: 'table-renamed', before: CUSTOMERS, after: ACCOUNTS },
  {
    type: 'column-changed',
    table: ACCOUNTS,
    column: 'full_name',
    fields: { notNull: { before: true, after: false } }
  },
  {
    type: 'column-changed',
    table: ACCOUNTS,
    column: 'loyalty_points',
    fields: { default: { before: '0', after: '10' } }
  },
  { type: 'column-renamed', table: ADDRESSES, attnum: 4, before: 'line2', after: 'unit' },
  {
    type: 'index-changed',
    table: ADDRESSES,
    before: wholeIndex({
      name: 'addresses_postcode_idx',
      definition:
        "CREATE INDEX addresses_postcode_idx ON public.addresses USING btree (postcode) WITH (fillfactor='70')",
      unique: false,
      columns: [5],
      options: ['fillfactor=70']
    }),
    after: wholeIndex({
      name: 'addresses_postcode_idx',
      definition:
        "CREATE INDEX addresses_postcode_idx ON public.addresses USING btree (postcode) WITH (fillfactor='90')",
      unique: false,
      columns: [5],
      options: ['fillfactor=90']
    }),
    fields: ['options']
  },
  { type: 'table-removed', table: AUDIT_ENTRIES, tableKind: 'table' },
  { type: 'table-added', table: AUDIT_ENTRIES, tableKind: 'partitioned' },
  { type: 'table-added', table: AUDIT_ENTRIES_2026, tableKind: 'table' },
  { type: 'table-removed', table: DELIVERY_NOTES, tableKind: 'table' },
  {
    type: 'column-changed',
    table: DEPOTS,
    column: 'region',
    fields: { collation: { before: '"C"', after: '"POSIX"' } }
  },
  {
    type: 'column-changed',
    table: DEPOTS,
    column: 'capacity',
    fields: { default: { before: '5000', after: null } }
  },
  {
    type: 'index-added',
    table: DEPOTS,
    index: wholeIndex({
      name: 'depots_name_idx',
      definition: 'CREATE UNIQUE INDEX depots_name_idx ON public.depots USING btree (name)',
      unique: true,
      columns: [2]
    })
  },
  {
    type: 'column-changed',
    table: DISCOUNTS,
    column: 'slot',
    fields: { identity: { before: null, after: 'by default' } }
  },
  {
    type: 'constraint-changed',
    table: DISCOUNTS,
    before: wholeConstraint({
      name: 'discounts_pkey',
      kind: 'primary-key',
      definition: 'PRIMARY KEY (code)',
      columns: [1]
    }),
    after: wholeConstraint({
      name: 'discounts_pkey',
      kind: 'primary-key',
      definition: 'PRIMARY KEY (code, slot)',
      columns: [1, 3]
    }),
    fields: ['columns']
  },
  { type: 'column-added', table: DRIVERS, column: wholeTextColumn(11, 'home_depot', false) },
  {
    type: 'column-added',
    table: DRIVERS,
    column: wholeColumn({
      attnum: 12,
      name: 'active',
      type: 'boolean',
      notNull: true,
      typeOid: 16,
      collationOid: 0,
      default: 'true',
      defaultStored: ACTIVE_DEFAULT_STORED
    })
  },
  {
    type: 'constraint-added',
    table: DRIVERS,
    constraint: wholeForeignKey({
      name: 'drivers_home_depot_fkey',
      definition: 'FOREIGN KEY (home_depot) REFERENCES public.depots(code) ON DELETE SET NULL',
      columns: [11],
      to: DEPOTS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'set null'
    })
  },
  {
    type: 'column-changed',
    table: PARCELS,
    column: 'volume_l',
    fields: {
      generated: {
        before: '(((length_cm * width_cm) * height_cm) / (1000)::numeric)',
        after: null
      }
    }
  },
  {
    type: 'column-changed',
    table: PARCELS,
    column: 'description',
    fields: { default: { before: null, after: "''::text" } }
  },
  {
    type: 'constraint-changed',
    table: PARCELS,
    before: wholeConstraint({
      name: 'parcels_declared_value_check',
      kind: 'check',
      definition: 'CHECK ((declared_value >= (0)::numeric)) NOT VALID',
      columns: [11],
      validated: false,
      checkStored: DECLARED_VALUE_CHECK_STORED
    }),
    after: wholeConstraint({
      name: 'parcels_declared_value_check',
      kind: 'check',
      definition: 'CHECK ((declared_value >= (0)::numeric))',
      columns: [11],
      checkStored: DECLARED_VALUE_CHECK_STORED
    }),
    fields: ['validated']
  },
  {
    type: 'constraint-changed',
    table: PARCELS,
    before: wholeForeignKey({
      name: 'parcels_origin_id_fkey',
      definition:
        'FOREIGN KEY (origin_id) REFERENCES public.addresses(id) ON UPDATE RESTRICT ON DELETE RESTRICT',
      columns: [4],
      to: ADDRESSES,
      toColumns: [1],
      onUpdate: 'restrict',
      onDelete: 'restrict'
    }),
    after: wholeForeignKey({
      name: 'parcels_origin_id_fkey',
      definition:
        'FOREIGN KEY (origin_id) REFERENCES public.addresses(id) ON UPDATE RESTRICT ON DELETE SET NULL',
      columns: [4],
      to: ADDRESSES,
      toColumns: [1],
      onUpdate: 'restrict',
      onDelete: 'set null'
    }),
    fields: ['onDelete']
  },
  {
    type: 'index-removed',
    table: PARCELS,
    index: wholeIndex({
      name: 'parcels_customer_idx',
      definition:
        'CREATE INDEX parcels_customer_idx ON public.parcels USING btree (customer_id, status) INCLUDE (weight_g, created_at)',
      unique: false,
      columns: [3, 8],
      includes: [10, 20]
    })
  },
  {
    type: 'index-renamed',
    table: PARCELS,
    oid: OID,
    before: 'parcels_fragile_idx',
    after: 'parcels_fragile_created_idx'
  },
  {
    type: 'index-changed',
    table: PARCELS,
    before: wholeIndex({
      name: 'parcels_status_created_idx',
      definition:
        'CREATE INDEX parcels_status_created_idx ON public.parcels USING btree (status, created_at)',
      unique: false,
      columns: [8, 20]
    }),
    after: wholeIndex({
      name: 'parcels_status_created_idx',
      definition:
        'CREATE INDEX parcels_status_created_idx ON public.parcels USING btree (status, weight_g)',
      unique: false,
      columns: [8, 10]
    }),
    fields: ['columns']
  },
  {
    type: 'column-changed',
    table: ROUTES,
    column: 'distance_km',
    fields: { type: { before: 'integer', after: 'numeric(8,1)' } }
  },
  {
    type: 'constraint-removed',
    table: ROUTES,
    constraint: wholeForeignKey({
      name: 'routes_driver_id_fkey',
      definition:
        'FOREIGN KEY (driver_id) REFERENCES public.drivers(id) ON UPDATE SET NULL ON DELETE SET NULL',
      columns: [2],
      to: DRIVERS,
      toColumns: [1],
      onUpdate: 'set null',
      onDelete: 'set null'
    })
  },
  {
    type: 'constraint-added',
    table: ROUTES,
    constraint: wholeConstraint({
      name: 'routes_driver_overlap_excl',
      kind: 'exclusion',
      definition: 'EXCLUDE USING gist (driver_id WITH =, planned_window WITH &&)',
      columns: [2, 6]
    })
  },
  { type: 'partition-attached', table: SCANS_2026_09, parent: SCANS, bound: SCANS_2026_09_BOUND },
  { type: 'partition-detached', table: SCANS_2026_11, parent: SCANS },
  { type: 'table-added', table: SCANS_2026_12, tableKind: 'table' },
  { type: 'table-added', table: SERVICE_AREAS, tableKind: 'table' },
  {
    type: 'column-changed',
    table: STOPS,
    column: 'planned_arrival',
    fields: { notNull: { before: false, after: true } }
  },
  // By hand in the migration: a foreign key dropped and added again as it was, which checked its
  // rows again all the same
  {
    type: 'constraint-made-again',
    table: STOPS,
    before: wholeForeignKey({
      name: 'stops_address_id_fkey',
      definition:
        'FOREIGN KEY (address_id) REFERENCES public.addresses(id) MATCH FULL ON UPDATE CASCADE',
      columns: [3],
      to: ADDRESSES,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'no action',
      match: 'full'
    }),
    after: wholeForeignKey({
      name: 'stops_address_id_fkey',
      definition:
        'FOREIGN KEY (address_id) REFERENCES public.addresses(id) MATCH FULL ON UPDATE CASCADE',
      columns: [3],
      to: ADDRESSES,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'no action',
      match: 'full'
    })
  },
  {
    type: 'constraint-added',
    table: STOPS,
    constraint: wholeConstraint({
      name: 'stops_route_address_key',
      kind: 'unique',
      definition: 'UNIQUE (route_id, address_id)',
      columns: [1, 3]
    })
  },
  {
    type: 'constraint-changed',
    table: STOPS,
    before: wholeForeignKey({
      name: 'stops_route_id_fkey',
      definition:
        'FOREIGN KEY (route_id) REFERENCES public.routes(id) ON UPDATE CASCADE ON DELETE CASCADE',
      columns: [1],
      to: ROUTES,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'cascade'
    }),
    after: wholeForeignKey({
      name: 'stops_route_id_fkey',
      definition:
        'FOREIGN KEY (route_id) REFERENCES public.routes(id) ON UPDATE CASCADE ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED',
      columns: [1],
      to: ROUTES,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'cascade',
      deferrable: true,
      deferred: true
    }),
    fields: ['deferrable', 'deferred']
  },
  {
    type: 'index-added',
    table: STOPS,
    index: wholeIndex({
      name: 'stops_address_id_idx',
      definition: 'CREATE INDEX stops_address_id_idx ON public.stops USING btree (address_id)',
      unique: false,
      columns: [3]
    })
  },
  {
    type: 'column-removed',
    table: VEHICLES,
    column: wholeColumn({
      attnum: 6,
      name: 'fuel_per_100km',
      type: 'real',
      notNull: false,
      typeOid: 700,
      collationOid: 0
    })
  },
  {
    type: 'constraint-added',
    table: VEHICLES,
    constraint: wholeConstraint({
      name: 'vehicles_capacity_check',
      kind: 'check',
      definition: 'CHECK ((capacity_kg > (0)::numeric)) NOT VALID',
      columns: [5],
      validated: false,
      checkStored: CAPACITY_CHECK_STORED
    })
  }
];

// The same migration told by name, across a database at the base and another that has the
// migration run: a rename can only be said as a removal and an addition, a table made partitioned
// is a change of its kind, an object kept under its name with other words is a change of its
// definition, and a partition attached is told as that alone, not as the copies of the parent's key
// and index PostgreSQL makes on it
const MIGRATION_BY_NAME = [
  {
    type: 'enum-added',
    enumType: { namespace: 'billing', name: 'invoice_state' },
    labels: ['draft', 'sent', 'paid']
  },
  {
    type: 'enum-removed',
    enumType: { namespace: 'public', name: 'delivery_speed' },
    labels: ['standard', 'express']
  },
  {
    type: 'enum-removed',
    enumType: { namespace: 'public', name: 'invoice_state' },
    labels: ['draft', 'sent', 'paid']
  },
  {
    type: 'enum-label-added',
    enumType: { namespace: 'public', name: 'parcel_status' },
    label: 'lost',
    index: 3,
    precededBy: 'delivered'
  },
  {
    type: 'enum-label-added',
    enumType: { namespace: 'public', name: 'parcel_status' },
    label: 'held',
    index: 5,
    precededBy: 'returned'
  },
  {
    type: 'enum-added',
    enumType: { namespace: 'public', name: 'payment_method' },
    labels: ['cash', 'card', 'transfer']
  },
  {
    type: 'enum-label-added',
    enumType: { namespace: 'public', name: 'scan_kind' },
    label: 'arrived_at_depot',
    index: 1,
    precededBy: 'pickup'
  },
  {
    type: 'enum-label-removed',
    enumType: { namespace: 'public', name: 'scan_kind' },
    label: 'depot_in',
    index: 1
  },
  {
    type: 'enum-added',
    enumType: { namespace: 'public', name: 'service_level' },
    labels: ['standard', 'express']
  },
  {
    type: 'enum-label-removed',
    enumType: { namespace: 'public', name: 'vehicle_kind' },
    label: 'bike',
    index: 2
  },
  { type: 'table-added', table: BILLING_LABEL_TEMPLATE, tableKind: 'table' },
  {
    type: 'column-changed',
    table: BILLING_INVOICES,
    column: 'state',
    fields: {
      type: { before: 'public.invoice_state', after: 'billing.invoice_state' },
      default: {
        before: "'draft'::public.invoice_state",
        after: "'draft'::billing.invoice_state"
      }
    }
  },
  {
    type: 'constraint-changed',
    table: BILLING_INVOICES,
    before: wholeForeignKey({
      name: 'invoices_customer_id_fkey',
      definition: 'FOREIGN KEY (customer_id) REFERENCES public.customers(id) NOT VALID',
      columns: [3],
      to: CUSTOMERS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action',
      validated: false
    }),
    after: wholeForeignKey({
      name: 'invoices_customer_id_fkey',
      definition: 'FOREIGN KEY (customer_id) REFERENCES public.accounts(id)',
      columns: [3],
      to: ACCOUNTS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action'
    }),
    fields: ['definition', 'validated']
  },
  {
    type: 'constraint-added',
    table: BILLING_PAYMENTS,
    constraint: wholeForeignKey({
      name: 'payments_invoice_fkey',
      definition:
        'FOREIGN KEY (invoice_id) REFERENCES billing.invoices(id) ON UPDATE CASCADE ON DELETE CASCADE',
      columns: [2],
      to: BILLING_INVOICES,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'cascade'
    })
  },
  {
    type: 'constraint-removed',
    table: BILLING_PAYMENTS,
    constraint: wholeForeignKey({
      name: 'payments_invoice_id_fkey',
      definition:
        'FOREIGN KEY (invoice_id) REFERENCES billing.invoices(id) ON UPDATE CASCADE ON DELETE CASCADE',
      columns: [2],
      to: BILLING_INVOICES,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'cascade'
    })
  },
  { type: 'table-removed', table: LABEL_TEMPLATE, tableKind: 'table' },
  { type: 'table-added', table: ACCOUNTS, tableKind: 'table' },
  {
    type: 'column-removed',
    table: ADDRESSES,
    column: wholeColumn({
      attnum: 4,
      name: 'line2',
      type: 'character varying(120)',
      notNull: false,
      typeOid: 1043,
      collationOid: 100,
      typeModifier: 124
    })
  },
  {
    type: 'column-added',
    table: ADDRESSES,
    column: wholeColumn({
      attnum: 4,
      name: 'unit',
      type: 'character varying(120)',
      notNull: false,
      typeOid: 1043,
      collationOid: 100,
      typeModifier: 124
    })
  },
  {
    type: 'constraint-changed',
    table: ADDRESSES,
    before: wholeForeignKey({
      name: 'addresses_customer_id_fkey',
      definition: 'FOREIGN KEY (customer_id) REFERENCES public.customers(id) ON DELETE CASCADE',
      columns: [2],
      to: CUSTOMERS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'cascade'
    }),
    after: wholeForeignKey({
      name: 'addresses_customer_id_fkey',
      definition: 'FOREIGN KEY (customer_id) REFERENCES public.accounts(id) ON DELETE CASCADE',
      columns: [2],
      to: ACCOUNTS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'cascade'
    }),
    fields: ['definition']
  },
  {
    type: 'constraint-changed',
    table: ADDRESSES,
    before: wholeConstraint({
      name: 'addresses_customer_id_line2_key',
      kind: 'unique',
      definition: 'UNIQUE NULLS NOT DISTINCT (customer_id, line2)',
      columns: [2, 4]
    }),
    after: wholeConstraint({
      name: 'addresses_customer_id_line2_key',
      kind: 'unique',
      definition: 'UNIQUE NULLS NOT DISTINCT (customer_id, unit)',
      columns: [2, 4]
    }),
    fields: ['definition']
  },
  {
    type: 'index-changed',
    table: ADDRESSES,
    before: wholeIndex({
      name: 'addresses_postcode_idx',
      definition:
        "CREATE INDEX addresses_postcode_idx ON public.addresses USING btree (postcode) WITH (fillfactor='70')",
      unique: false,
      columns: [5],
      options: ['fillfactor=70']
    }),
    after: wholeIndex({
      name: 'addresses_postcode_idx',
      definition:
        "CREATE INDEX addresses_postcode_idx ON public.addresses USING btree (postcode) WITH (fillfactor='90')",
      unique: false,
      columns: [5],
      options: ['fillfactor=90']
    }),
    fields: ['definition']
  },
  {
    type: 'table-kind-changed',
    table: AUDIT_ENTRIES,
    tableKind: { before: 'table', after: 'partitioned' }
  },
  {
    type: 'constraint-changed',
    table: AUDIT_ENTRIES,
    before: wholeConstraint({
      name: 'audit_entries_pkey',
      kind: 'primary-key',
      definition: 'PRIMARY KEY (id)',
      columns: [1]
    }),
    after: wholeConstraint({
      name: 'audit_entries_pkey',
      kind: 'primary-key',
      definition: 'PRIMARY KEY (id, at)',
      columns: [1, 3]
    }),
    fields: ['definition']
  },
  { type: 'table-added', table: AUDIT_ENTRIES_2026, tableKind: 'table' },
  { type: 'table-removed', table: CUSTOMERS, tableKind: 'table' },
  { type: 'table-removed', table: DELIVERY_NOTES, tableKind: 'table' },
  {
    type: 'column-changed',
    table: DEPOTS,
    column: 'region',
    fields: { collation: { before: '"C"', after: '"POSIX"' } }
  },
  {
    type: 'column-changed',
    table: DEPOTS,
    column: 'capacity',
    fields: { default: { before: '5000', after: null } }
  },
  {
    type: 'index-added',
    table: DEPOTS,
    index: wholeIndex({
      name: 'depots_name_idx',
      definition: 'CREATE UNIQUE INDEX depots_name_idx ON public.depots USING btree (name)',
      unique: true,
      columns: [2]
    })
  },
  {
    type: 'column-changed',
    table: DISCOUNTS,
    column: 'slot',
    fields: { identity: { before: null, after: 'by default' } }
  },
  {
    type: 'constraint-changed',
    table: DISCOUNTS,
    before: wholeConstraint({
      name: 'discounts_pkey',
      kind: 'primary-key',
      definition: 'PRIMARY KEY (code)',
      columns: [1]
    }),
    after: wholeConstraint({
      name: 'discounts_pkey',
      kind: 'primary-key',
      definition: 'PRIMARY KEY (code, slot)',
      columns: [1, 3]
    }),
    fields: ['definition']
  },
  { type: 'column-added', table: DRIVERS, column: wholeTextColumn(11, 'home_depot', false) },
  {
    type: 'column-added',
    table: DRIVERS,
    column: wholeColumn({
      attnum: 12,
      name: 'active',
      type: 'boolean',
      notNull: true,
      typeOid: 16,
      collationOid: 0,
      default: 'true',
      defaultStored: ACTIVE_DEFAULT_STORED
    })
  },
  {
    type: 'constraint-added',
    table: DRIVERS,
    constraint: wholeForeignKey({
      name: 'drivers_home_depot_fkey',
      definition: 'FOREIGN KEY (home_depot) REFERENCES public.depots(code) ON DELETE SET NULL',
      columns: [11],
      to: DEPOTS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'set null'
    })
  },
  {
    type: 'constraint-changed',
    table: NOTIFICATIONS,
    before: wholeForeignKey({
      name: 'notifications_customer_id_fkey',
      definition: 'FOREIGN KEY (customer_id) REFERENCES public.customers(id) ON DELETE CASCADE',
      columns: [2],
      to: CUSTOMERS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'cascade'
    }),
    after: wholeForeignKey({
      name: 'notifications_customer_id_fkey',
      definition: 'FOREIGN KEY (customer_id) REFERENCES public.accounts(id) ON DELETE CASCADE',
      columns: [2],
      to: ACCOUNTS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'cascade'
    }),
    fields: ['definition']
  },
  {
    type: 'column-changed',
    table: PARCELS,
    column: 'speed',
    fields: {
      type: { before: 'public.delivery_speed', after: 'public.service_level' },
      default: {
        before: "'standard'::public.delivery_speed",
        after: "'standard'::public.service_level"
      }
    }
  },
  {
    type: 'column-changed',
    table: PARCELS,
    column: 'volume_l',
    fields: {
      generated: {
        before: '(((length_cm * width_cm) * height_cm) / (1000)::numeric)',
        after: null
      }
    }
  },
  {
    type: 'column-changed',
    table: PARCELS,
    column: 'description',
    fields: { default: { before: null, after: "''::text" } }
  },
  {
    type: 'constraint-changed',
    table: PARCELS,
    before: wholeForeignKey({
      name: 'parcels_customer_id_fkey',
      definition: 'FOREIGN KEY (customer_id) REFERENCES public.customers(id)',
      columns: [3],
      to: CUSTOMERS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action'
    }),
    after: wholeForeignKey({
      name: 'parcels_customer_id_fkey',
      definition: 'FOREIGN KEY (customer_id) REFERENCES public.accounts(id)',
      columns: [3],
      to: ACCOUNTS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action'
    }),
    fields: ['definition']
  },
  {
    type: 'constraint-changed',
    table: PARCELS,
    before: wholeConstraint({
      name: 'parcels_declared_value_check',
      kind: 'check',
      definition: 'CHECK ((declared_value >= (0)::numeric)) NOT VALID',
      columns: [11],
      validated: false,
      checkStored: DECLARED_VALUE_CHECK_STORED
    }),
    after: wholeConstraint({
      name: 'parcels_declared_value_check',
      kind: 'check',
      definition: 'CHECK ((declared_value >= (0)::numeric))',
      columns: [11],
      checkStored: DECLARED_VALUE_CHECK_STORED
    }),
    fields: ['definition', 'validated']
  },
  {
    type: 'constraint-changed',
    table: PARCELS,
    before: wholeForeignKey({
      name: 'parcels_origin_id_fkey',
      definition:
        'FOREIGN KEY (origin_id) REFERENCES public.addresses(id) ON UPDATE RESTRICT ON DELETE RESTRICT',
      columns: [4],
      to: ADDRESSES,
      toColumns: [1],
      onUpdate: 'restrict',
      onDelete: 'restrict'
    }),
    after: wholeForeignKey({
      name: 'parcels_origin_id_fkey',
      definition:
        'FOREIGN KEY (origin_id) REFERENCES public.addresses(id) ON UPDATE RESTRICT ON DELETE SET NULL',
      columns: [4],
      to: ADDRESSES,
      toColumns: [1],
      onUpdate: 'restrict',
      onDelete: 'set null'
    }),
    fields: ['definition']
  },
  {
    type: 'index-removed',
    table: PARCELS,
    index: wholeIndex({
      name: 'parcels_customer_idx',
      definition:
        'CREATE INDEX parcels_customer_idx ON public.parcels USING btree (customer_id, status) INCLUDE (weight_g, created_at)',
      unique: false,
      columns: [3, 8],
      includes: [10, 20]
    })
  },
  {
    type: 'index-added',
    table: PARCELS,
    index: wholeIndex({
      name: 'parcels_fragile_created_idx',
      definition:
        'CREATE INDEX parcels_fragile_created_idx ON public.parcels USING btree (created_at) WHERE fragile',
      unique: false,
      columns: [20],
      predicateStored: FRAGILE_PREDICATE_STORED
    })
  },
  {
    type: 'index-removed',
    table: PARCELS,
    index: wholeIndex({
      name: 'parcels_fragile_idx',
      definition:
        'CREATE INDEX parcels_fragile_idx ON public.parcels USING btree (created_at) WHERE fragile',
      unique: false,
      columns: [20],
      predicateStored: FRAGILE_PREDICATE_STORED
    })
  },
  {
    type: 'index-changed',
    table: PARCELS,
    before: wholeIndex({
      name: 'parcels_status_created_idx',
      definition:
        'CREATE INDEX parcels_status_created_idx ON public.parcels USING btree (status, created_at)',
      unique: false,
      columns: [8, 20]
    }),
    after: wholeIndex({
      name: 'parcels_status_created_idx',
      definition:
        'CREATE INDEX parcels_status_created_idx ON public.parcels USING btree (status, weight_g)',
      unique: false,
      columns: [8, 10]
    }),
    fields: ['definition']
  },
  {
    type: 'column-changed',
    table: ROUTES,
    column: 'distance_km',
    fields: { type: { before: 'integer', after: 'numeric(8,1)' } }
  },
  {
    type: 'constraint-removed',
    table: ROUTES,
    constraint: wholeForeignKey({
      name: 'routes_driver_id_fkey',
      definition:
        'FOREIGN KEY (driver_id) REFERENCES public.drivers(id) ON UPDATE SET NULL ON DELETE SET NULL',
      columns: [2],
      to: DRIVERS,
      toColumns: [1],
      onUpdate: 'set null',
      onDelete: 'set null'
    })
  },
  {
    type: 'constraint-added',
    table: ROUTES,
    constraint: wholeConstraint({
      name: 'routes_driver_overlap_excl',
      kind: 'exclusion',
      definition: 'EXCLUDE USING gist (driver_id WITH =, planned_window WITH &&)',
      columns: [2, 6]
    })
  },
  { type: 'partition-attached', table: SCANS_2026_09, parent: SCANS, bound: SCANS_2026_09_BOUND },
  { type: 'partition-detached', table: SCANS_2026_11, parent: SCANS },
  { type: 'table-added', table: SCANS_2026_12, tableKind: 'table' },
  { type: 'table-added', table: SERVICE_AREAS, tableKind: 'table' },
  {
    type: 'column-changed',
    table: STOPS,
    column: 'planned_arrival',
    fields: { notNull: { before: false, after: true } }
  },
  {
    type: 'constraint-added',
    table: STOPS,
    constraint: wholeConstraint({
      name: 'stops_route_address_key',
      kind: 'unique',
      definition: 'UNIQUE (route_id, address_id)',
      columns: [1, 3]
    })
  },
  {
    type: 'constraint-changed',
    table: STOPS,
    before: wholeForeignKey({
      name: 'stops_route_id_fkey',
      definition:
        'FOREIGN KEY (route_id) REFERENCES public.routes(id) ON UPDATE CASCADE ON DELETE CASCADE',
      columns: [1],
      to: ROUTES,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'cascade'
    }),
    after: wholeForeignKey({
      name: 'stops_route_id_fkey',
      definition:
        'FOREIGN KEY (route_id) REFERENCES public.routes(id) ON UPDATE CASCADE ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED',
      columns: [1],
      to: ROUTES,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'cascade',
      deferrable: true,
      deferred: true
    }),
    fields: ['definition', 'deferrable', 'deferred']
  },
  {
    type: 'index-added',
    table: STOPS,
    index: wholeIndex({
      name: 'stops_address_id_idx',
      definition: 'CREATE INDEX stops_address_id_idx ON public.stops USING btree (address_id)',
      unique: false,
      columns: [3]
    })
  },
  {
    type: 'index-removed',
    table: STOPS,
    index: wholeIndex({
      name: 'stops_route_address_idx',
      definition:
        'CREATE UNIQUE INDEX stops_route_address_idx ON public.stops USING btree (route_id, address_id)',
      unique: true,
      columns: [1, 3]
    })
  },
  {
    type: 'column-removed',
    table: VEHICLES,
    column: wholeColumn({
      attnum: 6,
      name: 'fuel_per_100km',
      type: 'real',
      notNull: false,
      typeOid: 700,
      collationOid: 0
    })
  },
  {
    type: 'constraint-added',
    table: VEHICLES,
    constraint: wholeConstraint({
      name: 'vehicles_capacity_check',
      kind: 'check',
      definition: 'CHECK ((capacity_kg > (0)::numeric)) NOT VALID',
      columns: [5],
      validated: false,
      checkStored: CAPACITY_CHECK_STORED
    })
  }
];

describePostgres('the plain SQL stack', () => {
  describe('the snapshot of the base', () => {
    test('holds every table, column, constraint, index and enum the catalog holds', async () => {
      const { connection, sql } = await databaseWith('plain-sql', 'base.sql');

      const listing = listingOf(await snapshotOf(connection));

      expect(listing).toEqual(
        await catalogListingWithoutCopies(sql, ['public.flyway_schema_history'])
      );
      expect({
        tables: listing.tables,
        columns: listing.columns.length,
        constraints: listing.constraints.length,
        indexes: listing.indexes.length,
        enums: listing.enums.length
      }).toEqual({
        tables: [
          'billing.invoices',
          'billing.payments',
          'public.LabelTemplate',
          'public.addresses',
          'public.audit_entries',
          'public.customers',
          'public.delivery_notes',
          'public.depots',
          'public.discounts',
          'public.drivers',
          'public.notifications',
          'public.notifications_email',
          'public.notifications_other',
          'public.parcels',
          'public.routes',
          'public.scans',
          'public.scans_2026_09',
          'public.scans_2026_10',
          'public.scans_2026_11',
          'public.stops',
          'public.vehicles'
        ],
        columns: 144,
        constraints: 48,
        indexes: 19,
        enums: 5
      });
    });

    test('reads the ids: serial, bigserial, identity, uuid, natural and composite keys', async () => {
      const { connection } = await databaseWith('plain-sql', 'base.sql');
      const names = [
        'public.vehicles.id',
        'public.customers.id',
        'public.addresses.id',
        'public.LabelTemplate.id',
        'public.drivers.id',
        'public.depots.code',
        'public.stops.route_id',
        'public.stops.seq',
        'billing.invoices.id',
        'billing.invoices.number',
        'public.scans.id',
        'public.notifications.id'
      ];

      const facts = factsOf(await snapshotOf(connection), names, columnFact);

      // Each as type | notNull | default | identity | generated | collation
      expect(facts).toEqual({
        'public.vehicles.id': `integer | true | nextval('public.vehicles_id_seq'::regclass) | null | null | null`,
        'public.customers.id': `bigint | true | nextval('public.customers_id_seq'::regclass) | null | null | null`,
        'public.addresses.id': 'bigint | true | null | always | null | null',
        'public.LabelTemplate.id': 'integer | true | null | by default | null | null',
        'public.drivers.id': 'uuid | true | gen_random_uuid() | null | null | null',
        'public.depots.code': 'text | true | null | null | null | null',
        'public.stops.route_id': 'bigint | true | null | null | null | null',
        'public.stops.seq': 'smallint | true | null | null | null | null',
        'billing.invoices.id': `integer | true | nextval('billing.invoices_id_seq'::regclass) | null | null | null`,
        'billing.invoices.number': `bigint | true | nextval('billing.invoice_number_seq'::regclass) | null | null | null`,
        'public.scans.id': `bigint | true | nextval('public.scans_id_seq'::regclass) | null | null | null`,
        'public.notifications.id': 'bigint | true | null | null | null | null'
      });
    });

    test('reads the numbers, the text and the times as PostgreSQL holds them', async () => {
      const { connection } = await databaseWith('plain-sql', 'base.sql');
      const names = [
        'public.customers.email',
        'public.customers.country',
        'public.addresses.line1',
        'public.addresses.floor',
        'public.customers.loyalty_points',
        'public.parcels.weight_g',
        'public.parcels.declared_value',
        'public.parcels.length_cm',
        'public.vehicles.fuel_per_100km',
        'public.vehicles.in_service',
        'public.vehicles.last_service',
        'public.customers.created_at',
        'public.customers.closed_at',
        'public.depots.opens_at',
        'public.drivers.max_shift',
        'public.drivers.hired_on',
        'public.depots.region',
        'public.parcels.tracking_code'
      ];

      const facts = factsOf(await snapshotOf(connection), names, columnFact);

      // Each as type | notNull | default | identity | generated | collation
      expect(facts).toEqual({
        'public.customers.email': 'text | true | null | null | null | null',
        'public.customers.country': `character(2) | true | 'DE'::bpchar | null | null | null`,
        'public.addresses.line1': 'character varying(120) | true | null | null | null | null',
        'public.addresses.floor': 'smallint | false | null | null | null | null',
        'public.customers.loyalty_points': 'integer | true | 0 | null | null | null',
        'public.parcels.weight_g': 'integer | true | null | null | null | null',
        'public.parcels.declared_value': 'numeric(12,2) | false | null | null | null | null',
        'public.parcels.length_cm': 'numeric(6,1) | false | null | null | null | null',
        'public.vehicles.fuel_per_100km': 'real | false | null | null | null | null',
        'public.vehicles.in_service': 'boolean | true | false | null | null | null',
        'public.vehicles.last_service': 'date | false | null | null | null | null',
        'public.customers.created_at':
          'timestamp with time zone | true | now() | null | null | null',
        'public.customers.closed_at':
          'timestamp without time zone | false | null | null | null | null',
        'public.depots.opens_at': `time without time zone | true | '06:00:00'::time without time zone | null | null | null`,
        'public.drivers.max_shift': `interval | true | '09:00:00'::interval | null | null | null`,
        'public.drivers.hired_on': 'date | true | CURRENT_DATE | null | null | null',
        'public.depots.region': `text | true | 'north'::text | null | null | "C"`,
        'public.parcels.tracking_code': 'text | true | null | null | null | "C"'
      });
    });

    test('reads arrays, documents, ranges, a domain, an enum and the generated columns', async () => {
      const { connection } = await databaseWith('plain-sql', 'base.sql');
      const names = [
        'public.drivers.skills',
        'public.drivers.rest_days',
        'public.parcels.tags',
        'public.drivers.profile',
        'public.drivers.photo',
        'public.drivers.last_ip',
        'public.scans.device_id',
        'public.routes.planned_window',
        'public.addresses.postcode',
        'public.parcels.status',
        'billing.invoices.state',
        'public.parcels.eta',
        'billing.invoices.tax_rate',
        'public.parcels.volume_l',
        'public.parcels.search',
        'billing.invoices.gross',
        'public.LabelTemplate.widthMm',
        'public.LabelTemplate.default'
      ];

      const facts = factsOf(await snapshotOf(connection), names, columnFact);

      // Each as type | notNull | default | identity | generated | collation
      expect(facts).toEqual({
        'public.drivers.skills': `text[] | true | '{}'::text[] | null | null | null`,
        'public.drivers.rest_days': 'integer[] | false | ARRAY[6, 7] | null | null | null',
        'public.parcels.tags': 'text[] | false | null | null | null | null',
        'public.drivers.profile': `jsonb | true | '{}'::jsonb | null | null | null`,
        'public.drivers.photo': 'bytea | false | null | null | null | null',
        'public.drivers.last_ip': 'inet | false | null | null | null | null',
        'public.scans.device_id': 'uuid | false | null | null | null | null',
        'public.routes.planned_window': 'tstzrange | true | null | null | null | null',
        'public.addresses.postcode': 'public.postcode | true | null | null | null | null',
        'public.parcels.status': `public.parcel_status | true | 'created'::public.parcel_status | null | null | null`,
        'billing.invoices.state': `public.invoice_state | true | 'draft'::public.invoice_state | null | null | null`,
        'public.parcels.eta': 'date | false | (CURRENT_DATE + 3) | null | null | null',
        'billing.invoices.tax_rate': 'numeric(5,4) | true | 0.19 | null | null | null',
        'public.parcels.volume_l':
          'numeric(10,3) | false | null | null | (((length_cm * width_cm) * height_cm) / (1000)::numeric) | null',
        'public.parcels.search': `tsvector | false | null | null | to_tsvector('english'::regconfig, COALESCE(description, ''::text)) | null`,
        'billing.invoices.gross':
          'numeric(12,2) | false | null | null | (net * ((1)::numeric + tax_rate)) | null',
        'public.LabelTemplate.widthMm': 'smallint | true | 100 | null | null | null',
        'public.LabelTemplate.default': 'boolean | true | false | null | null | null'
      });
    });

    test('reads primary keys, inline, at the table’s end, natural and composite', async () => {
      const { connection } = await databaseWith('plain-sql', 'base.sql');
      const names = [
        'public.customers.customers_pkey',
        'public.routes.routes_pkey',
        'public.depots.depots_pkey',
        'public.stops.stops_pkey',
        'public.scans.scans_pkey',
        'public.notifications.notifications_pkey',
        'public.LabelTemplate.LabelTemplate_pkey',
        'billing.invoices.invoices_pkey'
      ];

      const facts = factsOf(await snapshotOf(connection), names, constraintFact);

      // Each as kind | columns | referenced table | referenced columns | on update | on delete |
      // definition
      expect(facts).toEqual({
        'public.customers.customers_pkey':
          'primary-key | 1 | null | null | null | null | PRIMARY KEY (id)',
        'public.routes.routes_pkey':
          'primary-key | 1 | null | null | null | null | PRIMARY KEY (id)',
        'public.depots.depots_pkey':
          'primary-key | 1 | null | null | null | null | PRIMARY KEY (code)',
        'public.stops.stops_pkey':
          'primary-key | 1,2 | null | null | null | null | PRIMARY KEY (route_id, seq)',
        'public.scans.scans_pkey':
          'primary-key | 1,3 | null | null | null | null | PRIMARY KEY (id, scanned_at)',
        'public.notifications.notifications_pkey':
          'primary-key | 1,3 | null | null | null | null | PRIMARY KEY (id, channel)',
        'public.LabelTemplate.LabelTemplate_pkey':
          'primary-key | 1 | null | null | null | null | PRIMARY KEY (id)',
        'billing.invoices.invoices_pkey':
          'primary-key | 1 | null | null | null | null | PRIMARY KEY (id)'
      });
    });

    test('reads uniques, named and named by PostgreSQL, and NULLS NOT DISTINCT', async () => {
      const { connection } = await databaseWith('plain-sql', 'base.sql');
      const names = [
        'public.customers.customers_email_key',
        'public.parcels.parcels_tracking_code_key',
        'public.vehicles.vehicles_plate_key',
        'public.addresses.addresses_customer_id_line1_key',
        'public.addresses.addresses_customer_id_line2_key',
        'billing.invoices.invoices_number_key'
      ];

      const facts = factsOf(await snapshotOf(connection), names, constraintFact);

      // Each as kind | columns | referenced table | referenced columns | on update | on delete |
      // definition
      expect(facts).toEqual({
        'public.customers.customers_email_key':
          'unique | 2 | null | null | null | null | UNIQUE (email)',
        'public.parcels.parcels_tracking_code_key':
          'unique | 2 | null | null | null | null | UNIQUE (tracking_code)',
        'public.vehicles.vehicles_plate_key':
          'unique | 2 | null | null | null | null | UNIQUE (plate)',
        'public.addresses.addresses_customer_id_line1_key':
          'unique | 2,3 | null | null | null | null | UNIQUE (customer_id, line1)',
        'public.addresses.addresses_customer_id_line2_key':
          'unique | 2,4 | null | null | null | null | UNIQUE NULLS NOT DISTINCT (customer_id, line2)',
        'billing.invoices.invoices_number_key':
          'unique | 2 | null | null | null | null | UNIQUE (number)'
      });
    });

    test('reads each action of a foreign key, the self-reference and the composite one', async () => {
      const { connection } = await databaseWith('plain-sql', 'base.sql');
      const names = [
        'public.customers.customers_referred_by_fkey',
        'public.addresses.addresses_customer_id_fkey',
        'public.parcels.parcels_customer_id_fkey',
        'public.vehicles.vehicles_depot_code_fkey',
        'public.routes.routes_depot_code_fkey',
        'public.routes.routes_vehicle_fk',
        'public.routes.routes_driver_id_fkey',
        'public.stops.stops_route_id_fkey',
        'public.stops.stops_address_id_fkey',
        'public.parcels.parcels_route_stop_fkey',
        'public.scans.scans_parcel_id_fkey',
        'billing.payments.payments_invoice_id_fkey'
      ];

      const facts = factsOf(await snapshotOf(connection), names, constraintFact);

      // Each as kind | columns | referenced table | referenced columns | on update | on delete |
      // definition
      expect(facts).toEqual({
        'public.customers.customers_referred_by_fkey':
          'foreign-key | 6 | public.customers | 1 | no action | set null | FOREIGN KEY (referred_by) REFERENCES public.customers(id) ON DELETE SET NULL',
        'public.addresses.addresses_customer_id_fkey':
          'foreign-key | 2 | public.customers | 1 | no action | cascade | FOREIGN KEY (customer_id) REFERENCES public.customers(id) ON DELETE CASCADE',
        'public.parcels.parcels_customer_id_fkey':
          'foreign-key | 3 | public.customers | 1 | no action | no action | FOREIGN KEY (customer_id) REFERENCES public.customers(id)',
        'public.vehicles.vehicles_depot_code_fkey':
          'foreign-key | 4 | public.depots | 1 | set default | set default | FOREIGN KEY (depot_code) REFERENCES public.depots(code) ON UPDATE SET DEFAULT ON DELETE SET DEFAULT',
        'public.routes.routes_depot_code_fkey':
          'foreign-key | 4 | public.depots | 1 | restrict | restrict | FOREIGN KEY (depot_code) REFERENCES public.depots(code) ON UPDATE RESTRICT ON DELETE RESTRICT',
        'public.routes.routes_vehicle_fk':
          'foreign-key | 3 | public.vehicles | 1 | no action | no action | FOREIGN KEY (vehicle_id) REFERENCES public.vehicles(id)',
        'public.routes.routes_driver_id_fkey':
          'foreign-key | 2 | public.drivers | 1 | set null | set null | FOREIGN KEY (driver_id) REFERENCES public.drivers(id) ON UPDATE SET NULL ON DELETE SET NULL',
        'public.stops.stops_route_id_fkey':
          'foreign-key | 1 | public.routes | 1 | cascade | cascade | FOREIGN KEY (route_id) REFERENCES public.routes(id) ON UPDATE CASCADE ON DELETE CASCADE',
        'public.stops.stops_address_id_fkey':
          'foreign-key | 3 | public.addresses | 1 | cascade | no action | FOREIGN KEY (address_id) REFERENCES public.addresses(id) MATCH FULL ON UPDATE CASCADE',
        'public.parcels.parcels_route_stop_fkey':
          'foreign-key | 6,7 | public.stops | 1,2 | no action | no action | FOREIGN KEY (route_id, stop_seq) REFERENCES public.stops(route_id, seq) MATCH FULL DEFERRABLE INITIALLY DEFERRED',
        'public.scans.scans_parcel_id_fkey':
          'foreign-key | 2 | public.parcels | 1 | no action | cascade | FOREIGN KEY (parcel_id) REFERENCES public.parcels(id) ON DELETE CASCADE',
        'billing.payments.payments_invoice_id_fkey':
          'foreign-key | 2 | billing.invoices | 1 | cascade | cascade | FOREIGN KEY (invoice_id) REFERENCES billing.invoices(id) ON UPDATE CASCADE ON DELETE CASCADE'
      });
    });

    test('reads the flags of a foreign key: deferrable, deferred, NOT VALID and the match', async () => {
      const { connection } = await databaseWith('plain-sql', 'base.sql');
      const names = [
        'public.parcels.parcels_route_stop_fkey',
        'public.parcels.parcels_destination_id_fkey',
        'billing.invoices.invoices_customer_id_fkey',
        'public.stops.stops_address_id_fkey',
        'public.parcels.parcels_customer_id_fkey',
        'public.parcels.parcels_declared_value_check',
        'public.parcels.parcels_weight_g_check',
        'public.customers.customers_pkey'
      ];

      const facts = factsOf(await snapshotOf(connection), names, constraintFlagsFact);

      // Each as deferrable | deferred | validated | match, the match being null for a constraint
      // that is not a foreign key
      expect(facts).toEqual({
        'public.parcels.parcels_route_stop_fkey': 'true | true | true | full',
        'public.parcels.parcels_destination_id_fkey': 'true | false | true | simple',
        'billing.invoices.invoices_customer_id_fkey': 'false | false | false | simple',
        'public.stops.stops_address_id_fkey': 'false | false | true | full',
        'public.parcels.parcels_customer_id_fkey': 'false | false | true | simple',
        'public.parcels.parcels_declared_value_check': 'false | false | false | null',
        'public.parcels.parcels_weight_g_check': 'false | false | true | null',
        'public.customers.customers_pkey': 'false | false | true | null'
      });
    });

    test('reads checks, inline, named, over several columns and calling a function, and the exclusion', async () => {
      const { connection } = await databaseWith('plain-sql', 'base.sql');
      const names = [
        'public.parcels.parcels_weight_g_check',
        'public.depots.depots_capacity_check',
        'public.parcels.parcels_tracking_code_check',
        'public.parcels.parcels_dims_check',
        'public.depots.depots_hours_check',
        'public.parcels.parcels_declared_value_check',
        'billing.invoices.invoices_due_check',
        'public.discounts.discounts_percent_check',
        'public.routes.routes_vehicle_overlap_excl'
      ];

      const facts = factsOf(await snapshotOf(connection), names, constraintFact);

      // Each as kind | columns | referenced table | referenced columns | on update | on delete |
      // definition
      expect(facts).toEqual({
        'public.parcels.parcels_weight_g_check':
          'check | 10 | null | null | null | null | CHECK ((weight_g > 0))',
        'public.depots.depots_capacity_check':
          'check | 6 | null | null | null | null | CHECK ((capacity > 0))',
        'public.parcels.parcels_tracking_code_check':
          'check | 2 | null | null | null | null | CHECK (((length(tracking_code) >= 8) AND (length(tracking_code) <= 20)))',
        'public.parcels.parcels_dims_check':
          'check | 12,13,14 | null | null | null | null | CHECK (((length_cm > (0)::numeric) AND (width_cm > (0)::numeric) AND (height_cm > (0)::numeric)))',
        'public.depots.depots_hours_check':
          'check | 4,5 | null | null | null | null | CHECK ((opens_at < closes_at))',
        'public.parcels.parcels_declared_value_check':
          'check | 11 | null | null | null | null | CHECK ((declared_value >= (0)::numeric)) NOT VALID',
        'billing.invoices.invoices_due_check':
          'check | 9,8 | null | null | null | null | CHECK (((due_on IS NULL) OR (due_on >= issued_on)))',
        'public.discounts.discounts_percent_check':
          'check | 2 | null | null | null | null | CHECK (((percent >= 1) AND (percent <= 100)))',
        'public.routes.routes_vehicle_overlap_excl':
          'exclusion | 3,6 | null | null | null | null | EXCLUDE USING gist (vehicle_id WITH =, planned_window WITH &&)'
      });
    });

    test('reads the stored form of a check and the index behind a key', async () => {
      const { connection } = await databaseWith('plain-sql', 'base.sql');
      const names = [
        'public.parcels.parcels_weight_g_check',
        'public.parcels.parcels_declared_value_check',
        'public.depots.depots_hours_check',
        'public.customers.customers_pkey',
        'public.addresses.addresses_customer_id_line1_key',
        'public.routes.routes_vehicle_overlap_excl',
        'public.parcels.parcels_customer_id_fkey'
      ];

      const facts = factsOf(await snapshotOf(connection), names, storedConstraintFact);

      // Each as the check's stored expression | whether the constraint has an index behind it
      expect(facts).toEqual({
        'public.parcels.parcels_weight_g_check': `${WEIGHT_CHECK_STORED} | none`,
        'public.parcels.parcels_declared_value_check': `${DECLARED_VALUE_CHECK_STORED} | none`,
        'public.depots.depots_hours_check': `${HOURS_CHECK_STORED} | none`,
        'public.customers.customers_pkey': 'null | an index',
        'public.addresses.addresses_customer_id_line1_key': 'null | an index',
        'public.routes.routes_vehicle_overlap_excl': 'null | an index',
        'public.parcels.parcels_customer_id_fkey': 'null | none'
      });
    });

    test('reads btree indexes: composite, unique, partial, on an expression, descending, with an operator class', async () => {
      const { connection } = await databaseWith('plain-sql', 'base.sql');
      const names = [
        'public.parcels.parcels_created_at_idx',
        'public.parcels.parcels_status_created_idx',
        'public.stops.stops_route_address_idx',
        'public.parcels.parcels_fragile_idx',
        'public.customers.customers_open_email_idx',
        'public.customers.customers_email_lower_idx',
        'public.parcels.parcels_eta_idx',
        'public.parcels.parcels_tracking_prefix_idx',
        'public.drivers.drivers_licence_idx'
      ];

      const facts = factsOf(await snapshotOf(connection), names, indexFact);

      // Each as unique | method | columns (0 for an expression) | definition
      expect(facts).toEqual({
        'public.parcels.parcels_created_at_idx':
          'false | btree | 20 | CREATE INDEX parcels_created_at_idx ON public.parcels USING btree (created_at)',
        'public.parcels.parcels_status_created_idx':
          'false | btree | 8,20 | CREATE INDEX parcels_status_created_idx ON public.parcels USING btree (status, created_at)',
        'public.stops.stops_route_address_idx':
          'true | btree | 1,3 | CREATE UNIQUE INDEX stops_route_address_idx ON public.stops USING btree (route_id, address_id)',
        'public.parcels.parcels_fragile_idx':
          'false | btree | 20 | CREATE INDEX parcels_fragile_idx ON public.parcels USING btree (created_at) WHERE fragile',
        'public.customers.customers_open_email_idx':
          'true | btree | 2 | CREATE UNIQUE INDEX customers_open_email_idx ON public.customers USING btree (email) WHERE (closed_at IS NULL)',
        'public.customers.customers_email_lower_idx':
          'false | btree | 0 | CREATE INDEX customers_email_lower_idx ON public.customers USING btree (lower(email))',
        'public.parcels.parcels_eta_idx':
          'false | btree | 21 | CREATE INDEX parcels_eta_idx ON public.parcels USING btree (eta DESC NULLS LAST)',
        'public.parcels.parcels_tracking_prefix_idx':
          'false | btree | 2 | CREATE INDEX parcels_tracking_prefix_idx ON public.parcels USING btree (tracking_code text_pattern_ops)',
        'public.drivers.drivers_licence_idx':
          'true | btree | 3 | CREATE UNIQUE INDEX drivers_licence_idx ON public.drivers USING btree (licence) NULLS NOT DISTINCT'
      });
    });

    test('reads indexes of the other methods: gin, gist, hash and brin', async () => {
      const { connection } = await databaseWith('plain-sql', 'base.sql');
      const names = [
        'public.drivers.drivers_profile_idx',
        'public.parcels.parcels_search_idx',
        'public.LabelTemplate.LabelTemplate_layout_idx',
        'public.routes.routes_window_idx',
        'public.vehicles.vehicles_plate_hash_idx',
        'public.parcels.parcels_created_brin_idx'
      ];

      const facts = factsOf(await snapshotOf(connection), names, indexFact);

      // Each as unique | method | columns | definition
      expect(facts).toEqual({
        'public.drivers.drivers_profile_idx':
          'false | gin | 8 | CREATE INDEX drivers_profile_idx ON public.drivers USING gin (profile)',
        'public.parcels.parcels_search_idx':
          'false | gin | 18 | CREATE INDEX parcels_search_idx ON public.parcels USING gin (search)',
        'public.LabelTemplate.LabelTemplate_layout_idx':
          'false | gin | 5 | CREATE INDEX "LabelTemplate_layout_idx" ON public."LabelTemplate" USING gin (layout jsonb_path_ops)',
        'public.routes.routes_window_idx':
          'false | gist | 6 | CREATE INDEX routes_window_idx ON public.routes USING gist (planned_window)',
        'public.vehicles.vehicles_plate_hash_idx':
          'false | hash | 2 | CREATE INDEX vehicles_plate_hash_idx ON public.vehicles USING hash (plate)',
        'public.parcels.parcels_created_brin_idx':
          'false | brin | 20 | CREATE INDEX parcels_created_brin_idx ON public.parcels USING brin (created_at)'
      });
    });

    test('reads what an index carries besides its key: INCLUDE columns and storage options', async () => {
      const { connection } = await databaseWith('plain-sql', 'base.sql');
      const snapshot = await snapshotOf(connection);
      const names = [
        'public.parcels.parcels_customer_idx',
        'public.addresses.addresses_postcode_idx',
        'public.drivers.drivers_licence_idx'
      ];

      const flags = factsOf(snapshot, names, indexFlagsFact);
      const options = factsOf(snapshot, names, optionsFact);

      // Flags as the included columns | whether nulls count as equal; options as the storage
      // options
      expect(flags).toEqual({
        'public.parcels.parcels_customer_idx': '10,20 | false',
        'public.addresses.addresses_postcode_idx': ' | false',
        'public.drivers.drivers_licence_idx': ' | true'
      });
      expect(options).toEqual({
        'public.parcels.parcels_customer_idx': 'none',
        'public.addresses.addresses_postcode_idx': 'fillfactor=70',
        'public.drivers.drivers_licence_idx': 'none'
      });
    });

    test('reads the stored form of an index’s expression and condition', async () => {
      const { connection } = await databaseWith('plain-sql', 'base.sql');
      const names = [
        'public.customers.customers_email_lower_idx',
        'public.customers.customers_open_email_idx',
        'public.parcels.parcels_fragile_idx',
        'public.parcels.parcels_status_created_idx'
      ];

      const facts = factsOf(await snapshotOf(connection), names, storedIndexFact);

      // Each as expressions | WHERE condition, both stored; null for an index with neither
      expect(facts).toEqual({
        'public.customers.customers_email_lower_idx': `${EMAIL_LOWER_STORED} | null`,
        'public.customers.customers_open_email_idx': `null | ${OPEN_PREDICATE_STORED}`,
        'public.parcels.parcels_fragile_idx': `null | ${FRAGILE_PREDICATE_STORED}`,
        'public.parcels.parcels_status_created_idx': 'null | null'
      });
    });

    test('reads the partitioned tables, with an index on the parent and none copied to a partition', async () => {
      const { connection } = await databaseWith('plain-sql', 'base.sql');
      const snapshot = await snapshotOf(connection);
      const indexNames = [
        'public.scans.scans_parcel_idx',
        'public.notifications.notifications_unsent_idx',
        'public.scans_2026_10.scans_2026_10_parcel_id_scanned_at_idx'
      ];
      const constraintNames = [
        'public.scans.scans_pkey',
        'public.scans_2026_10.scans_2026_10_pkey',
        'public.scans_2026_10.scans_parcel_id_fkey'
      ];

      const partitioned = snapshot.tables
        .filter((table) => table.kind === 'partitioned')
        .map((table) => `${table.namespace}.${table.name}`);
      const indexes = factsOf(snapshot, indexNames, indexFact);
      const constraints = factsOf(snapshot, constraintNames, constraintFlagsFact);

      // The partitions are tables of their own; the indexes print ON ONLY, as PostgreSQL does for
      // the parent's, and the parent's key is there while the copies of it and of the foreign key
      // on the partition are not
      expect(partitioned).toEqual(['public.notifications', 'public.scans']);
      expect(indexes).toEqual({
        'public.scans.scans_parcel_idx':
          'false | btree | 2,3 | CREATE INDEX scans_parcel_idx ON ONLY public.scans USING btree (parcel_id, scanned_at DESC)',
        'public.notifications.notifications_unsent_idx':
          'false | btree | 2 | CREATE INDEX notifications_unsent_idx ON ONLY public.notifications USING btree (customer_id) WHERE (sent_at IS NULL)',
        'public.scans_2026_10.scans_2026_10_parcel_id_scanned_at_idx': 'missing'
      });
      expect(constraints).toEqual({
        'public.scans.scans_pkey': 'false | false | true | null',
        'public.scans_2026_10.scans_2026_10_pkey': 'missing',
        'public.scans_2026_10.scans_parcel_id_fkey': 'missing'
      });
    });

    test('reads the five enum types with their labels in order', async () => {
      const { connection } = await databaseWith('plain-sql', 'base.sql');

      const labels = enumLabels(await snapshotOf(connection));

      expect(labels).toEqual({
        'public.delivery_speed': ['standard', 'express'],
        'public.invoice_state': ['draft', 'sent', 'paid'],
        'public.parcel_status': ['created', 'in_transit', 'delivered', 'returned'],
        'public.scan_kind': ['pickup', 'depot_in', 'depot_out', 'delivery'],
        'public.vehicle_kind': ['van', 'truck', 'bike']
      });
    });

    test('holds exactly the constraints and indexes the tables of a trigger, a comment and a view declare', async () => {
      const { connection } = await databaseWith('plain-sql', 'base.sql');

      const snapshot = await snapshotOf(connection);

      // The trigger hangs on customers; the comments and the view on parcels
      expect({
        customers: partsOf(snapshot, 'customers'),
        parcels: partsOf(snapshot, 'parcels')
      }).toEqual({
        customers: {
          constraints: ['customers_email_key', 'customers_pkey', 'customers_referred_by_fkey'],
          indexes: ['customers_email_lower_idx', 'customers_open_email_idx']
        },
        parcels: {
          constraints: [
            'parcels_customer_id_fkey',
            'parcels_declared_value_check',
            'parcels_destination_id_fkey',
            'parcels_dims_check',
            'parcels_origin_id_fkey',
            'parcels_pkey',
            'parcels_route_stop_fkey',
            'parcels_tracking_code_check',
            'parcels_tracking_code_key',
            'parcels_weight_g_check'
          ],
          indexes: [
            'parcels_created_at_idx',
            'parcels_created_brin_idx',
            'parcels_customer_idx',
            'parcels_eta_idx',
            'parcels_fragile_idx',
            'parcels_search_idx',
            'parcels_status_created_idx',
            'parcels_tracking_prefix_idx'
          ]
        }
      });
    });

    test('leaves out Flyway’s own table, and says so', async () => {
      const { connection } = await databaseWith('plain-sql', 'base.sql');

      const snapshot = await snapshotOf(connection);

      expect(snapshot.tables.map((table) => table.name)).not.toContain('flyway_schema_history');
      expect(snapshot.leftOut).toEqual([
        { namespace: 'public', name: 'flyway_schema_history', why: 'bookkeeping', tool: 'Flyway' }
      ]);
    });
  });

  describe('the snapshot after the migration', () => {
    test('holds every table, column, constraint, index and enum the catalog holds', async () => {
      const { connection, sql } = await databaseWith('plain-sql', 'base.sql', 'migration.sql');

      const listing = listingOf(await snapshotOf(connection));

      expect(listing).toEqual(
        await catalogListingWithoutCopies(sql, ['public.flyway_schema_history'])
      );
      expect({
        tables: listing.tables.length,
        columns: listing.columns.length,
        constraints: listing.constraints.length,
        indexes: listing.indexes.length,
        enums: listing.enums.length
      }).toEqual({ tables: 23, columns: 156, constraints: 53, indexes: 20, enums: 6 });
    });
  });

  describe('a database read twice', () => {
    test('shows no change at the base', async () => {
      const { connection } = await databaseWith('plain-sql', 'base.sql');

      const first = await snapshotOf(connection);
      const second = await snapshotOf(connection);

      expect(diffSnapshots(first, second, { sameDatabase: true })).toEqual([]);
    });

    test('shows no change after the migration', async () => {
      const { connection } = await databaseWith('plain-sql', 'base.sql', 'migration.sql');

      const first = await snapshotOf(connection);
      const second = await snapshotOf(connection);

      expect(diffSnapshots(first, second, { sameDatabase: true })).toEqual([]);
    });
  });

  describe('two databases made from the same SQL', () => {
    test('show no difference at the base', async () => {
      const one = await databaseWith('plain-sql', 'base.sql');
      const other = await databaseWith('plain-sql', 'base.sql');

      const changes = diffSnapshots(
        await snapshotOf(one.connection),
        await snapshotOf(other.connection),
        { sameDatabase: false }
      );

      expect(changes).toEqual([]);
    });

    test('show no difference after the migration', async () => {
      const one = await databaseWith('plain-sql', 'base.sql', 'migration.sql');
      const other = await databaseWith('plain-sql', 'base.sql', 'migration.sql');

      const changes = diffSnapshots(
        await snapshotOf(one.connection),
        await snapshotOf(other.connection),
        { sameDatabase: false }
      );

      expect(changes).toEqual([]);
    });
  });

  describe('the migration', () => {
    test('is told exactly, by PostgreSQL’s ids, in the database it ran in', async () => {
      const { connection, sql } = await databaseWith('plain-sql', 'base.sql');
      const before = await snapshotOf(connection);
      await sql.query(stackSql('plain-sql', 'migration.sql'));
      const after = await snapshotOf(connection);

      const changes = diffSnapshots(before, after, { sameDatabase: true });

      // Typed as unknown so the expected list may hold matchers where a field is an oid
      expect<unknown>(changes).toEqual(MIGRATION_BY_IDS);
    });

    test('is told by name across a database at the base and one with the migration run', async () => {
      const base = await databaseWith('plain-sql', 'base.sql');
      const migrated = await databaseWith('plain-sql', 'base.sql', 'migration.sql');

      const changes = diffSnapshots(
        await snapshotOf(base.connection),
        await snapshotOf(migrated.connection),
        { sameDatabase: false }
      );

      expect<unknown>(changes).toEqual(MIGRATION_BY_NAME);
    });
  });

  describe('one statement run on the base', () => {
    test('that validates a NOT VALID check is told as a change of its validated flag', async () => {
      const changes = await changesOfStatement(
        'alter table parcels validate constraint parcels_declared_value_check'
      );

      expect<unknown>(changes).toEqual([
        {
          type: 'constraint-changed',
          table: PARCELS,
          before: wholeConstraint({
            name: 'parcels_declared_value_check',
            kind: 'check',
            definition: 'CHECK ((declared_value >= (0)::numeric)) NOT VALID',
            columns: [11],
            validated: false,
            checkStored: DECLARED_VALUE_CHECK_STORED
          }),
          after: wholeConstraint({
            name: 'parcels_declared_value_check',
            kind: 'check',
            definition: 'CHECK ((declared_value >= (0)::numeric))',
            columns: [11],
            checkStored: DECLARED_VALUE_CHECK_STORED
          }),
          fields: ['validated']
        }
      ]);
    });

    test('that makes a foreign key deferrable is told as a change of its deferral', async () => {
      const changes = await changesOfStatement(
        'alter table stops alter constraint stops_route_id_fkey deferrable initially deferred'
      );

      expect<unknown>(changes).toEqual([
        {
          type: 'constraint-changed',
          table: STOPS,
          before: wholeForeignKey({
            name: 'stops_route_id_fkey',
            definition:
              'FOREIGN KEY (route_id) REFERENCES public.routes(id) ON UPDATE CASCADE ON DELETE CASCADE',
            columns: [1],
            to: ROUTES,
            toColumns: [1],
            onUpdate: 'cascade',
            onDelete: 'cascade'
          }),
          after: wholeForeignKey({
            name: 'stops_route_id_fkey',
            definition:
              'FOREIGN KEY (route_id) REFERENCES public.routes(id) ON UPDATE CASCADE ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED',
            columns: [1],
            to: ROUTES,
            toColumns: [1],
            onUpdate: 'cascade',
            onDelete: 'cascade',
            deferrable: true,
            deferred: true
          }),
          fields: ['deferrable', 'deferred']
        }
      ]);
    });

    test('that makes a generated column plain is told as a change of its generation', async () => {
      const changes = await changesOfStatement(
        'alter table parcels alter column volume_l drop expression'
      );

      expect(changes).toEqual([
        {
          type: 'column-changed',
          table: PARCELS,
          column: 'volume_l',
          fields: {
            generated: {
              before: '(((length_cm * width_cm) * height_cm) / (1000)::numeric)',
              after: null
            }
          }
        }
      ]);
    });

    test('that makes a column an identity is told as a change of its identity', async () => {
      const changes = await changesOfStatement(
        'alter table discounts alter column slot add generated by default as identity'
      );

      expect(changes).toEqual([
        {
          type: 'column-changed',
          table: DISCOUNTS,
          column: 'slot',
          fields: { identity: { before: null, after: 'by default' } }
        }
      ]);
    });

    test('that adopts an index as a unique constraint tells the constraint and not the index', async () => {
      const changes = await changesOfStatement(
        'alter table stops add constraint stops_route_address_key unique using index stops_route_address_idx'
      );

      // Typed as unknown so the expected list may hold matchers where a field is an oid
      expect<unknown>(changes).toEqual([
        {
          type: 'constraint-added',
          table: STOPS,
          constraint: wholeConstraint({
            name: 'stops_route_address_key',
            kind: 'unique',
            definition: 'UNIQUE (route_id, address_id)',
            columns: [1, 3]
          })
        }
      ]);
    });
  });

  describe('a label left out of an enum type', () => {
    test('is told as removed across two databases, as PostgreSQL cannot drop one in place', async () => {
      const base = await databaseWith('plain-sql', 'base.sql');
      const original = stackSql('plain-sql', 'base.sql');
      const without = original.replace("('van', 'truck', 'bike')", "('van', 'bike')");
      const other = await freshDatabase();
      await other.sql.query(without);

      const changes = diffSnapshots(
        await snapshotOf(base.connection),
        await snapshotOf(other.connection),
        { sameDatabase: false }
      );

      // The replacement found the label, or the two databases would be alike
      expect(without).not.toBe(original);
      expect(changes).toEqual([
        {
          type: 'enum-label-removed',
          enumType: { namespace: 'public', name: 'vehicle_kind' },
          label: 'truck',
          index: 1
        }
      ]);
    });
  });

  describe('the labels of an enum type in another order', () => {
    test('are told as reordered across two databases, as PostgreSQL cannot reorder them', async () => {
      const base = await databaseWith('plain-sql', 'base.sql');
      const original = stackSql('plain-sql', 'base.sql');
      const reordered = original.replace("('standard', 'express')", "('express', 'standard')");
      const other = await freshDatabase();
      await other.sql.query(reordered);

      const changes = diffSnapshots(
        await snapshotOf(base.connection),
        await snapshotOf(other.connection),
        { sameDatabase: false }
      );

      // The replacement found the labels, or the two databases would be alike
      expect(reordered).not.toBe(original);
      expect(changes).toEqual([
        {
          type: 'enum-labels-reordered',
          enumType: { namespace: 'public', name: 'delivery_speed' },
          labels: { before: ['standard', 'express'], after: ['express', 'standard'] }
        }
      ]);
    });
  });
});
