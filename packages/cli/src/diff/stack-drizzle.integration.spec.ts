// The Drizzle stack: a climbing gym's schema written as Drizzle Kit writes it
// (src/test/stacks/drizzle/base.sql), and a pull request's migration on it (migration.sql), read
// as snapshots from the run's PostgreSQL and compared: what the snapshot holds of the schema,
// that the same database or the same SQL shows no difference, and what the migration did, told by
// PostgreSQL's ids in one database and by name across two

import { describe, expect, test } from 'bun:test';

import { describePostgres, freshDatabase } from '@bfloo/test-harness';

import { onServer } from '../test/node-trees.fixtures.ts';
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
import { changesAcross, withoutDifferences } from './across.fixtures.ts';
import { diffSnapshots } from './compare.ts';

// The table public.ascents
const ASCENTS = { namespace: 'public', name: 'ascents' };
// The table public.classes
const CLASSES = { namespace: 'public', name: 'classes' };
// The table public.members, which the migration renames
const MEMBERS = { namespace: 'public', name: 'members' };
// The table public.climbers, the later name of members
const CLIMBERS = { namespace: 'public', name: 'climbers' };
// The table public.gear
const GEAR = { namespace: 'public', name: 'gear' };
// The table public.gear_rentals, which the migration drops
const GEAR_RENTALS = { namespace: 'public', name: 'gear_rentals' };
// The table billing.invoices
const INVOICES = { namespace: 'billing', name: 'invoices' };
// The table public.membership_plans, which the migration moves
const PLANS = { namespace: 'public', name: 'membership_plans' };
// The table billing.membership_plans, where the migration moves it
const BILLING_PLANS = { namespace: 'billing', name: 'membership_plans' };
// The table public.passes
const PASSES = { namespace: 'public', name: 'passes' };
// The table public.route_setters
const ROUTE_SETTERS = { namespace: 'public', name: 'route_setters' };
// The table public.routes
const ROUTES = { namespace: 'public', name: 'routes' };
// The table public.shoe_fittings, which the migration adds
const SHOE_FITTINGS = { namespace: 'public', name: 'shoe_fittings' };
// The table public.visits
const VISITS = { namespace: 'public', name: 'visits' };
// The table public.walls
const WALLS = { namespace: 'public', name: 'walls' };

// The stored form of the default `1` of the smallint column public.ascents.attempt, which holds
// no oid of a user-made object (as of 2026-11-12, PostgreSQL 16)
const ATTEMPT_DEFAULT_STORED =
  '{FUNCEXPR :funcid 314 :funcresulttype 21 :funcretset false :funcvariadic false :funcformat 2 :funccollid 0 :inputcollid 0 :args ({CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false  :constvalue 4 [ 1 0 0 0 0 0 0 0 ]}) }';

// The stored form of the check "limit" > 0 on public.classes
const LIMIT_POSITIVE_STORED =
  '{OPEXPR :opno 521 :opfuncid 147 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 6 :vartype 23 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 6 } {CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false  :constvalue 4 [ 0 0 0 0 0 0 0 0 ]}) }';

// The stored form of the check "limit" >= 4 on public.classes, which replaces it
const LIMIT_AT_LEAST_FOUR_STORED =
  '{OPEXPR :opno 525 :opfuncid 150 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 6 :vartype 23 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 6 } {CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false  :constvalue 4 [ 4 0 0 0 0 0 0 0 ]}) }';

// The stored form of the check "visits_left" >= 0 on public.passes
const VISITS_LEFT_STORED =
  '{OPEXPR :opno 525 :opfuncid 150 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 5 :vartype 23 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 5 } {CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false  :constvalue 4 [ 0 0 0 0 0 0 0 0 ]}) }';

// The stored form of the check "guests" >= 0 on public.visits, which the migration adds
const GUESTS_STORED =
  '{OPEXPR :opno 525 :opfuncid 150 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 6 :vartype 23 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 6 } {CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false  :constvalue 4 [ 0 0 0 0 0 0 0 0 ]}) }';

// The stored form of the check "monthly_price" >= 0 on public.membership_plans
const PRICE_STORED =
  '{OPEXPR :opno 1757 :opfuncid 1721 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 3 :vartype 1700 :vartypmod 655366 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 3 } {FUNCEXPR :funcid 1740 :funcresulttype 1700 :funcretset false :funcvariadic false :funcformat 2 :funccollid 0 :inputcollid 0 :args ({CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false  :constvalue 4 [ 0 0 0 0 0 0 0 0 ]}) }) }';

// The stored form of the check char_length("grade") > 0 on public.routes
const GRADE_STORED =
  '{OPEXPR :opno 521 :opfuncid 147 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 :args ({FUNCEXPR :funcid 1381 :funcresulttype 23 :funcretset false :funcvariadic false :funcformat 0 :funccollid 0 :inputcollid 100 :args ({RELABELTYPE :arg {VAR :varno 1 :varattno 5 :vartype 1043 :vartypmod 12 :varcollid 100 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 5 } :resulttype 25 :resulttypmod -1 :resultcollid 100 :relabelformat 2 }) } {CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false  :constvalue 4 [ 0 0 0 0 0 0 0 0 ]}) }';

// The stored form of the generated column public.members.full_name before the migration
const FULL_NAME_BEFORE_STORED =
  '{OPEXPR :opno 654 :opfuncid 1258 :opresulttype 25 :opretset false :opcollid 100 :inputcollid 100 :args ({OPEXPR :opno 654 :opfuncid 1258 :opresulttype 25 :opretset false :opcollid 100 :inputcollid 100 :args ({RELABELTYPE :arg {VAR :varno 1 :varattno 3 :vartype 1043 :vartypmod 84 :varcollid 100 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 3 } :resulttype 25 :resulttypmod -1 :resultcollid 100 :relabelformat 2 } {CONST :consttype 25 :consttypmod -1 :constcollid 100 :constlen -1 :constbyval false :constisnull false  :constvalue 5 [ 20 0 0 0 32 ]}) } {RELABELTYPE :arg {VAR :varno 1 :varattno 4 :vartype 1043 :vartypmod 84 :varcollid 100 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 4 } :resulttype 25 :resulttypmod -1 :resultcollid 100 :relabelformat 2 }) }';

// The stored form of the generated column public.climbers.full_name after the migration
const FULL_NAME_AFTER_STORED =
  '{OPEXPR :opno 654 :opfuncid 1258 :opresulttype 25 :opretset false :opcollid 100 :inputcollid 100 :args ({OPEXPR :opno 654 :opfuncid 1258 :opresulttype 25 :opretset false :opcollid 100 :inputcollid 100 :args ({RELABELTYPE :arg {VAR :varno 1 :varattno 4 :vartype 1043 :vartypmod 84 :varcollid 100 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 4 } :resulttype 25 :resulttypmod -1 :resultcollid 100 :relabelformat 2 } {CONST :consttype 25 :consttypmod -1 :constcollid 100 :constlen -1 :constbyval false :constisnull false  :constvalue 6 [ 24 0 0 0 44 32 ]}) } {RELABELTYPE :arg {VAR :varno 1 :varattno 3 :vartype 1043 :vartypmod 84 :varcollid 100 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 3 } :resulttype 25 :resulttypmod -1 :resultcollid 100 :relabelformat 2 }) }';

// The stored WHERE condition of the partial index public.members.members_active_idx
const ACTIVE_PREDICATE_STORED =
  '{NULLTEST :arg {VAR :varno 1 :varattno 16 :vartype 1184 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 16 } :nulltesttype 0 :argisrow false }';

// The stored expression of the index public.members.members_email_lower_idx
const EMAIL_LOWER_STORED =
  '({FUNCEXPR :funcid 870 :funcresulttype 25 :funcretset false :funcvariadic false :funcformat 0 :funccollid 100 :inputcollid 100 :args ({VAR :varno 1 :varattno 2 :vartype 25 :vartypmod -1 :varcollid 100 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 2 }) })';

// The migration told by PostgreSQL's ids, in the diff's order (by the later name of the table, the
// enum changes first); an added table keeps its columns, constraints and indexes out of the list,
// while a moved or renamed table lists only the changes made to its own parts (its unchanged parts
// are not told as removed and added); a constraint dropped and added again as the same rule is one
// `constraint-made-again`; a constraint or an index dropped and made again under its name with
// other words is one change that holds it before and after; the type wall_kind,
// made again under its name without a label, is told as that label removed
const MIGRATION_BY_IDS = [
  {
    type: 'enum-moved',
    before: { namespace: 'public', name: 'pass_kind' },
    after: { namespace: 'billing', name: 'pass_kind' }
  },
  {
    type: 'enum-renamed',
    before: { namespace: 'public', name: 'gear_condition' },
    after: { namespace: 'public', name: 'gear_state' }
  },
  {
    type: 'enum-label-renamed',
    enumType: { namespace: 'public', name: 'gear_state' },
    oid: OID,
    before: 'worn',
    after: 'worn_out'
  },
  {
    type: 'enum-label-added',
    enumType: { namespace: 'public', name: 'member_level' },
    label: 'expert',
    index: 3,
    precededBy: 'advanced'
  },
  {
    type: 'enum-removed',
    enumType: { namespace: 'public', name: 'rental_state' },
    labels: ['out', 'returned', 'lost']
  },
  {
    type: 'enum-label-added',
    enumType: { namespace: 'public', name: 'route_status' },
    label: 'draft',
    index: 0,
    precededBy: null
  },
  {
    type: 'enum-added',
    enumType: { namespace: 'public', name: 'shoe_system' },
    labels: ['eu', 'us', 'uk']
  },
  {
    type: 'enum-label-removed',
    enumType: { namespace: 'public', name: 'wall_kind' },
    label: 'top_rope',
    index: 2
  },
  {
    type: 'column-changed',
    table: INVOICES,
    column: { name: 'number' },
    fields: { identity: { before: null, after: 'always' } }
  },
  { type: 'table-moved', before: PLANS, after: BILLING_PLANS },
  {
    type: 'column-changed',
    table: BILLING_PLANS,
    column: { name: 'id' },
    fields: { identity: { before: 'always', after: 'by default' } }
  },
  // By hand in the migration: a unique constraint dropped and added again as it was, which built
  // its index again all the same
  {
    type: 'constraint-made-again',
    table: BILLING_PLANS,
    before: wholeConstraint({
      name: 'membership_plans_name_unique',
      kind: 'unique',
      definition: 'UNIQUE (name)',
      columns: [2]
    }),
    after: wholeConstraint({
      name: 'membership_plans_name_unique',
      kind: 'unique',
      definition: 'UNIQUE (name)',
      columns: [2]
    })
  },
  {
    type: 'column-added',
    table: ASCENTS,
    column: wholeColumn({
      attnum: 5,
      name: 'attempt',
      type: 'smallint',
      notNull: true,
      default: '1',
      typeOid: 21,
      collationOid: 0,
      defaultStored: ATTEMPT_DEFAULT_STORED
    })
  },
  {
    type: 'constraint-changed',
    table: ASCENTS,
    before: wholeConstraint({
      name: 'ascents_pk',
      kind: 'primary-key',
      definition: 'PRIMARY KEY (visit_id, route_id)',
      columns: [1, 2]
    }),
    after: wholeConstraint({
      name: 'ascents_pk',
      kind: 'primary-key',
      definition: 'PRIMARY KEY (visit_id, route_id, attempt)',
      columns: [1, 2, 5]
    }),
    fields: ['columns']
  },
  {
    type: 'column-changed',
    table: CLASSES,
    column: { name: 'limit' },
    fields: { default: { before: '12', after: '16' } }
  },
  {
    type: 'constraint-changed',
    table: CLASSES,
    before: wholeConstraint({
      name: 'classes_limit_check',
      kind: 'check',
      definition: 'CHECK (("limit" > 0))',
      columns: [6],
      checkStored: LIMIT_POSITIVE_STORED
    }),
    after: wholeConstraint({
      name: 'classes_limit_check',
      kind: 'check',
      definition: 'CHECK (("limit" >= 4))',
      columns: [6],
      checkStored: LIMIT_AT_LEAST_FOUR_STORED
    }),
    fields: ['check']
  },
  {
    type: 'constraint-added',
    table: CLASSES,
    constraint: wholeConstraint({
      name: 'classes_title_starts_at_unique',
      kind: 'unique',
      definition: 'UNIQUE (title, starts_at)',
      columns: [2, 5]
    })
  },
  // By hand in the migration: a foreign key dropped and added again as it was, which checked its
  // rows again all the same
  {
    type: 'constraint-made-again',
    table: CLASSES,
    before: wholeForeignKey({
      name: 'classes_wall_id_walls_id_fk',
      definition: 'FOREIGN KEY (wall_id) REFERENCES public.walls(id)',
      columns: [4],
      to: WALLS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action'
    }),
    after: wholeForeignKey({
      name: 'classes_wall_id_walls_id_fk',
      definition: 'FOREIGN KEY (wall_id) REFERENCES public.walls(id)',
      columns: [4],
      to: WALLS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action'
    })
  },
  { type: 'table-renamed', before: MEMBERS, after: CLIMBERS },
  {
    type: 'column-removed',
    table: CLIMBERS,
    column: wholeTextColumn(5, 'full_name', false, {
      generated: "(((first_name)::text || ' '::text) || (last_name)::text)",
      generatedStored: FULL_NAME_BEFORE_STORED
    })
  },
  {
    type: 'column-added',
    table: CLIMBERS,
    column: wholeTextColumn(17, 'full_name', false, {
      generated: "(((last_name)::text || ', '::text) || (first_name)::text)",
      generatedStored: FULL_NAME_AFTER_STORED
    })
  },
  {
    type: 'index-renamed',
    table: CLIMBERS,
    oid: OID,
    before: 'members_plan_id_idx',
    after: 'climbers_plan_id_idx'
  },
  {
    type: 'column-changed',
    table: GEAR,
    column: { name: 'price_cents' },
    fields: { type: { before: 'bigint', after: 'integer' } },
    notNull: true
  },
  {
    type: 'index-changed',
    table: GEAR,
    before: wholeIndex({
      name: 'gear_name_include_idx',
      definition:
        'CREATE INDEX gear_name_include_idx ON public.gear USING btree (name) INCLUDE (size)',
      unique: false,
      columns: [2],
      includes: [3]
    }),
    after: wholeIndex({
      name: 'gear_name_include_idx',
      definition:
        'CREATE INDEX gear_name_include_idx ON public.gear USING btree (name) INCLUDE (serial)',
      unique: false,
      columns: [2],
      includes: [4]
    }),
    fields: ['includes']
  },
  {
    type: 'index-added',
    table: GEAR,
    index: wholeIndex({
      name: 'gear_name_size_unique_idx',
      definition:
        'CREATE UNIQUE INDEX gear_name_size_unique_idx ON public.gear USING btree (name, size)',
      unique: true,
      columns: [2, 3]
    })
  },
  { type: 'table-removed', table: GEAR_RENTALS, tableKind: 'table' },
  {
    type: 'column-changed',
    table: PASSES,
    column: { name: 'code' },
    fields: { notNull: { before: true, after: false } }
  },
  {
    type: 'column-added',
    table: PASSES,
    column: wholeColumn({
      attnum: 9,
      name: 'plan_id',
      type: 'integer',
      notNull: false,
      typeOid: 23,
      collationOid: 0
    })
  },
  {
    type: 'constraint-removed',
    table: PASSES,
    constraint: wholeConstraint({
      name: 'passes_member_id_kind_valid_from_unique',
      kind: 'unique',
      definition: 'UNIQUE (member_id, kind, valid_from)',
      columns: [2, 3, 6]
    })
  },
  {
    type: 'constraint-added',
    table: PASSES,
    constraint: wholeForeignKey({
      name: 'passes_plan_id_membership_plans_id_fk',
      definition:
        'FOREIGN KEY (plan_id) REFERENCES billing.membership_plans(id) ON DELETE SET NULL',
      columns: [9],
      to: BILLING_PLANS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'set null'
    })
  },
  {
    type: 'column-changed',
    table: ROUTE_SETTERS,
    column: { name: 'id' },
    fields: { identity: { before: 'by default', after: null } }
  },
  {
    type: 'column-renamed',
    table: ROUTE_SETTERS,
    attnum: 3,
    before: 'hired_on',
    after: 'started_on'
  },
  {
    type: 'column-changed',
    table: ROUTE_SETTERS,
    column: { name: 'started_on' },
    fields: { notNull: { before: false, after: true } }
  },
  {
    type: 'column-changed',
    table: ROUTES,
    column: { name: 'set_on' },
    fields: { default: { before: 'now()', after: null } }
  },
  {
    type: 'column-removed',
    table: ROUTES,
    column: wholeColumn({
      attnum: 8,
      name: 'meta',
      type: 'json',
      notNull: false,
      typeOid: 114,
      collationOid: 0
    })
  },
  {
    type: 'constraint-renamed',
    table: ROUTES,
    oid: OID,
    before: 'routes_wall_id_name_unique',
    after: 'routes_wall_id_name_key'
  },
  {
    type: 'constraint-changed',
    table: ROUTES,
    before: wholeForeignKey({
      name: 'routes_wall_id_walls_id_fk',
      definition: 'FOREIGN KEY (wall_id) REFERENCES public.walls(id) ON DELETE CASCADE',
      columns: [2],
      to: WALLS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'cascade'
    }),
    after: wholeForeignKey({
      name: 'routes_wall_id_walls_id_fk',
      definition:
        'FOREIGN KEY (wall_id) REFERENCES public.walls(id) ON UPDATE CASCADE ON DELETE RESTRICT',
      columns: [2],
      to: WALLS,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'restrict'
    }),
    fields: ['onUpdate', 'onDelete']
  },
  {
    type: 'index-removed',
    table: ROUTES,
    index: wholeIndex({
      name: 'routes_setter_id_idx',
      definition: 'CREATE INDEX routes_setter_id_idx ON public.routes USING btree (setter_id)',
      unique: false,
      columns: [3]
    })
  },
  {
    type: 'index-changed',
    table: ROUTES,
    before: wholeIndex({
      name: 'routes_wall_id_status_idx',
      definition:
        'CREATE INDEX routes_wall_id_status_idx ON public.routes USING btree (wall_id, status)',
      unique: false,
      columns: [2, 6]
    }),
    after: wholeIndex({
      name: 'routes_wall_id_status_idx',
      definition:
        'CREATE INDEX routes_wall_id_status_idx ON public.routes USING btree (wall_id, grade)',
      unique: false,
      columns: [2, 5]
    }),
    fields: ['columns']
  },
  { type: 'table-added', table: SHOE_FITTINGS, tableKind: 'table' },
  {
    type: 'column-changed',
    table: VISITS,
    column: { name: 'guests' },
    fields: { type: { before: 'smallint', after: 'integer' } },
    notNull: true
  },
  {
    type: 'constraint-added',
    table: VISITS,
    constraint: wholeConstraint({
      name: 'visits_guests_check',
      kind: 'check',
      definition: 'CHECK ((guests >= 0))',
      columns: [6],
      checkStored: GUESTS_STORED
    })
  },
  {
    type: 'constraint-removed',
    table: VISITS,
    constraint: wholeForeignKey({
      name: 'visits_pass_id_passes_id_fk',
      definition: 'FOREIGN KEY (pass_id) REFERENCES public.passes(id)',
      columns: [3],
      to: PASSES,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action'
    })
  },
  {
    type: 'index-added',
    table: VISITS,
    index: wholeIndex({
      name: 'visits_checked_out_at_idx',
      definition:
        'CREATE INDEX visits_checked_out_at_idx ON public.visits USING btree (checked_out_at)',
      unique: false,
      columns: [5]
    })
  },
  {
    type: 'index-changed',
    table: VISITS,
    before: wholeIndex({
      name: 'visits_member_id_pass_id_unique_idx',
      definition:
        'CREATE UNIQUE INDEX visits_member_id_pass_id_unique_idx ON public.visits USING btree (member_id, pass_id) NULLS NOT DISTINCT',
      unique: true,
      columns: [2, 3],
      nullsNotDistinct: true
    }),
    after: wholeIndex({
      name: 'visits_member_id_pass_id_unique_idx',
      definition:
        'CREATE UNIQUE INDEX visits_member_id_pass_id_unique_idx ON public.visits USING btree (member_id, pass_id)',
      unique: true,
      columns: [2, 3]
    }),
    fields: ['nullsNotDistinct']
  },
  {
    type: 'column-changed',
    table: WALLS,
    column: { name: 'height_m' },
    fields: { notNull: { before: false, after: true } }
  },
  {
    type: 'column-changed',
    table: WALLS,
    column: { name: 'angle_degrees' },
    fields: { default: { before: null, after: '0' } }
  },
  { type: 'column-added', table: WALLS, column: wholeTextColumn(10, 'notes', false) }
];

// The same migration told by name, across a database at the base and another that has the
// migration run: a moved or renamed type or table can only be said as a removal and an addition,
// and the foreign keys that pointed at the renamed table are changes of their definition; a
// primary key kept under its name with other columns is a change of its definition too
const MIGRATION_BY_NAME = [
  {
    type: 'enum-added',
    enumType: { namespace: 'billing', name: 'pass_kind' },
    labels: ['single', 'ten_visit', 'monthly']
  },
  {
    type: 'enum-removed',
    enumType: { namespace: 'public', name: 'gear_condition' },
    labels: ['new', 'good', 'worn']
  },
  {
    type: 'enum-added',
    enumType: { namespace: 'public', name: 'gear_state' },
    labels: ['new', 'good', 'worn_out']
  },
  {
    type: 'enum-label-added',
    enumType: { namespace: 'public', name: 'member_level' },
    label: 'expert',
    index: 3,
    precededBy: 'advanced'
  },
  {
    type: 'enum-removed',
    enumType: { namespace: 'public', name: 'pass_kind' },
    labels: ['single', 'ten_visit', 'monthly']
  },
  {
    type: 'enum-removed',
    enumType: { namespace: 'public', name: 'rental_state' },
    labels: ['out', 'returned', 'lost']
  },
  {
    type: 'enum-label-added',
    enumType: { namespace: 'public', name: 'route_status' },
    label: 'draft',
    index: 0,
    precededBy: null
  },
  {
    type: 'enum-added',
    enumType: { namespace: 'public', name: 'shoe_system' },
    labels: ['eu', 'us', 'uk']
  },
  {
    type: 'enum-label-removed',
    enumType: { namespace: 'public', name: 'wall_kind' },
    label: 'top_rope',
    index: 2
  },
  {
    type: 'column-changed',
    table: INVOICES,
    column: { name: 'number' },
    fields: { identity: { before: null, after: 'always' } }
  },
  {
    type: 'constraint-changed',
    table: INVOICES,
    before: wholeForeignKey({
      name: 'invoices_member_id_members_id_fk',
      definition: 'FOREIGN KEY (member_id) REFERENCES public.members(id) ON DELETE CASCADE',
      columns: [2],
      to: MEMBERS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'cascade'
    }),
    after: wholeForeignKey({
      name: 'invoices_member_id_members_id_fk',
      definition: 'FOREIGN KEY (member_id) REFERENCES public.climbers(id) ON DELETE CASCADE',
      columns: [2],
      to: CLIMBERS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'cascade'
    }),
    fields: ['definition']
  },
  { type: 'table-added', table: BILLING_PLANS, tableKind: 'table' },
  {
    type: 'column-added',
    table: ASCENTS,
    column: wholeColumn({
      attnum: 5,
      name: 'attempt',
      type: 'smallint',
      notNull: true,
      default: '1',
      typeOid: 21,
      collationOid: 0,
      defaultStored: ATTEMPT_DEFAULT_STORED
    })
  },
  {
    type: 'constraint-changed',
    table: ASCENTS,
    before: wholeConstraint({
      name: 'ascents_pk',
      kind: 'primary-key',
      definition: 'PRIMARY KEY (visit_id, route_id)',
      columns: [1, 2]
    }),
    after: wholeConstraint({
      name: 'ascents_pk',
      kind: 'primary-key',
      definition: 'PRIMARY KEY (visit_id, route_id, attempt)',
      columns: [1, 2, 5]
    }),
    fields: ['definition']
  },
  {
    type: 'constraint-changed',
    table: { namespace: 'public', name: 'class_bookings' },
    before: wholeForeignKey({
      name: 'class_bookings_member_id_members_id_fk',
      definition: 'FOREIGN KEY (member_id) REFERENCES public.members(id) ON DELETE CASCADE',
      columns: [2],
      to: MEMBERS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'cascade'
    }),
    after: wholeForeignKey({
      name: 'class_bookings_member_id_members_id_fk',
      definition: 'FOREIGN KEY (member_id) REFERENCES public.climbers(id) ON DELETE CASCADE',
      columns: [2],
      to: CLIMBERS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'cascade'
    }),
    fields: ['definition']
  },
  {
    type: 'column-changed',
    table: CLASSES,
    column: { name: 'limit' },
    fields: { default: { before: '12', after: '16' } }
  },
  {
    type: 'constraint-changed',
    table: CLASSES,
    before: wholeConstraint({
      name: 'classes_limit_check',
      kind: 'check',
      definition: 'CHECK (("limit" > 0))',
      columns: [6],
      checkStored: LIMIT_POSITIVE_STORED
    }),
    after: wholeConstraint({
      name: 'classes_limit_check',
      kind: 'check',
      definition: 'CHECK (("limit" >= 4))',
      columns: [6],
      checkStored: LIMIT_AT_LEAST_FOUR_STORED
    }),
    fields: ['definition']
  },
  {
    type: 'constraint-added',
    table: CLASSES,
    constraint: wholeConstraint({
      name: 'classes_title_starts_at_unique',
      kind: 'unique',
      definition: 'UNIQUE (title, starts_at)',
      columns: [2, 5]
    })
  },
  { type: 'table-added', table: CLIMBERS, tableKind: 'table' },
  {
    type: 'column-changed',
    table: GEAR,
    column: { name: 'condition' },
    fields: {
      type: { before: 'public.gear_condition', after: 'public.gear_state' },
      default: {
        before: "'new'::public.gear_condition",
        after: "'new'::public.gear_state"
      }
    },
    notNull: true
  },
  {
    type: 'column-changed',
    table: GEAR,
    column: { name: 'price_cents' },
    fields: { type: { before: 'bigint', after: 'integer' } },
    notNull: true
  },
  {
    type: 'index-changed',
    table: GEAR,
    before: wholeIndex({
      name: 'gear_name_include_idx',
      definition:
        'CREATE INDEX gear_name_include_idx ON public.gear USING btree (name) INCLUDE (size)',
      unique: false,
      columns: [2],
      includes: [3]
    }),
    after: wholeIndex({
      name: 'gear_name_include_idx',
      definition:
        'CREATE INDEX gear_name_include_idx ON public.gear USING btree (name) INCLUDE (serial)',
      unique: false,
      columns: [2],
      includes: [4]
    }),
    fields: ['definition']
  },
  {
    type: 'index-added',
    table: GEAR,
    index: wholeIndex({
      name: 'gear_name_size_unique_idx',
      definition:
        'CREATE UNIQUE INDEX gear_name_size_unique_idx ON public.gear USING btree (name, size)',
      unique: true,
      columns: [2, 3]
    })
  },
  { type: 'table-removed', table: GEAR_RENTALS, tableKind: 'table' },
  { type: 'table-removed', table: MEMBERS, tableKind: 'table' },
  { type: 'table-removed', table: PLANS, tableKind: 'table' },
  {
    type: 'column-changed',
    table: PASSES,
    column: { name: 'kind' },
    fields: { type: { before: 'public.pass_kind', after: 'billing.pass_kind' } },
    notNull: true
  },
  {
    type: 'column-changed',
    table: PASSES,
    column: { name: 'code' },
    fields: { notNull: { before: true, after: false } }
  },
  {
    type: 'column-added',
    table: PASSES,
    column: wholeColumn({
      attnum: 9,
      name: 'plan_id',
      type: 'integer',
      notNull: false,
      typeOid: 23,
      collationOid: 0
    })
  },
  {
    type: 'constraint-removed',
    table: PASSES,
    constraint: wholeConstraint({
      name: 'passes_member_id_kind_valid_from_unique',
      kind: 'unique',
      definition: 'UNIQUE (member_id, kind, valid_from)',
      columns: [2, 3, 6]
    })
  },
  {
    type: 'constraint-changed',
    table: PASSES,
    before: wholeForeignKey({
      name: 'passes_member_id_members_id_fk',
      definition: 'FOREIGN KEY (member_id) REFERENCES public.members(id) ON DELETE CASCADE',
      columns: [2],
      to: MEMBERS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'cascade'
    }),
    after: wholeForeignKey({
      name: 'passes_member_id_members_id_fk',
      definition: 'FOREIGN KEY (member_id) REFERENCES public.climbers(id) ON DELETE CASCADE',
      columns: [2],
      to: CLIMBERS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'cascade'
    }),
    fields: ['definition']
  },
  {
    type: 'constraint-added',
    table: PASSES,
    constraint: wholeForeignKey({
      name: 'passes_plan_id_membership_plans_id_fk',
      definition:
        'FOREIGN KEY (plan_id) REFERENCES billing.membership_plans(id) ON DELETE SET NULL',
      columns: [9],
      to: BILLING_PLANS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'set null'
    })
  },
  {
    type: 'column-changed',
    table: ROUTE_SETTERS,
    column: { name: 'id' },
    fields: { identity: { before: 'by default', after: null } }
  },
  {
    type: 'column-removed',
    table: ROUTE_SETTERS,
    column: wholeColumn({
      attnum: 3,
      name: 'hired_on',
      type: 'date',
      notNull: false,
      typeOid: 1082,
      collationOid: 0
    })
  },
  {
    type: 'column-added',
    table: ROUTE_SETTERS,
    column: wholeColumn({
      attnum: 3,
      name: 'started_on',
      type: 'date',
      notNull: true,
      typeOid: 1082,
      collationOid: 0
    })
  },
  {
    type: 'column-changed',
    table: ROUTES,
    column: { name: 'set_on' },
    fields: { default: { before: 'now()', after: null } }
  },
  {
    type: 'column-removed',
    table: ROUTES,
    column: wholeColumn({
      attnum: 8,
      name: 'meta',
      type: 'json',
      notNull: false,
      typeOid: 114,
      collationOid: 0
    })
  },
  {
    type: 'constraint-added',
    table: ROUTES,
    constraint: wholeConstraint({
      name: 'routes_wall_id_name_key',
      kind: 'unique',
      definition: 'UNIQUE (wall_id, name)',
      columns: [2, 4]
    })
  },
  {
    type: 'constraint-removed',
    table: ROUTES,
    constraint: wholeConstraint({
      name: 'routes_wall_id_name_unique',
      kind: 'unique',
      definition: 'UNIQUE (wall_id, name)',
      columns: [2, 4]
    })
  },
  {
    type: 'constraint-changed',
    table: ROUTES,
    before: wholeForeignKey({
      name: 'routes_wall_id_walls_id_fk',
      definition: 'FOREIGN KEY (wall_id) REFERENCES public.walls(id) ON DELETE CASCADE',
      columns: [2],
      to: WALLS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'cascade'
    }),
    after: wholeForeignKey({
      name: 'routes_wall_id_walls_id_fk',
      definition:
        'FOREIGN KEY (wall_id) REFERENCES public.walls(id) ON UPDATE CASCADE ON DELETE RESTRICT',
      columns: [2],
      to: WALLS,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'restrict'
    }),
    fields: ['definition']
  },
  {
    type: 'index-removed',
    table: ROUTES,
    index: wholeIndex({
      name: 'routes_setter_id_idx',
      definition: 'CREATE INDEX routes_setter_id_idx ON public.routes USING btree (setter_id)',
      unique: false,
      columns: [3]
    })
  },
  {
    type: 'index-changed',
    table: ROUTES,
    before: wholeIndex({
      name: 'routes_wall_id_status_idx',
      definition:
        'CREATE INDEX routes_wall_id_status_idx ON public.routes USING btree (wall_id, status)',
      unique: false,
      columns: [2, 6]
    }),
    after: wholeIndex({
      name: 'routes_wall_id_status_idx',
      definition:
        'CREATE INDEX routes_wall_id_status_idx ON public.routes USING btree (wall_id, grade)',
      unique: false,
      columns: [2, 5]
    }),
    fields: ['definition']
  },
  { type: 'table-added', table: SHOE_FITTINGS, tableKind: 'table' },
  // The default `0` is a constant of the column's type, so its tree changes with the type: a
  // column whose type differs has its default told by its printed text, so it lists none
  // (as of 2026-12-10)
  {
    type: 'column-changed',
    table: VISITS,
    column: { name: 'guests' },
    fields: { type: { before: 'smallint', after: 'integer' } },
    notNull: true
  },
  {
    type: 'constraint-added',
    table: VISITS,
    constraint: wholeConstraint({
      name: 'visits_guests_check',
      kind: 'check',
      definition: 'CHECK ((guests >= 0))',
      columns: [6],
      checkStored: GUESTS_STORED
    })
  },
  {
    type: 'constraint-changed',
    table: VISITS,
    before: wholeForeignKey({
      name: 'visits_member_id_members_id_fk',
      definition: 'FOREIGN KEY (member_id) REFERENCES public.members(id) ON DELETE RESTRICT',
      columns: [2],
      to: MEMBERS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'restrict'
    }),
    after: wholeForeignKey({
      name: 'visits_member_id_members_id_fk',
      definition: 'FOREIGN KEY (member_id) REFERENCES public.climbers(id) ON DELETE RESTRICT',
      columns: [2],
      to: CLIMBERS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'restrict'
    }),
    fields: ['definition']
  },
  {
    type: 'constraint-removed',
    table: VISITS,
    constraint: wholeForeignKey({
      name: 'visits_pass_id_passes_id_fk',
      definition: 'FOREIGN KEY (pass_id) REFERENCES public.passes(id)',
      columns: [3],
      to: PASSES,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action'
    })
  },
  {
    type: 'index-added',
    table: VISITS,
    index: wholeIndex({
      name: 'visits_checked_out_at_idx',
      definition:
        'CREATE INDEX visits_checked_out_at_idx ON public.visits USING btree (checked_out_at)',
      unique: false,
      columns: [5]
    })
  },
  {
    type: 'index-changed',
    table: VISITS,
    before: wholeIndex({
      name: 'visits_member_id_pass_id_unique_idx',
      definition:
        'CREATE UNIQUE INDEX visits_member_id_pass_id_unique_idx ON public.visits USING btree (member_id, pass_id) NULLS NOT DISTINCT',
      unique: true,
      columns: [2, 3],
      nullsNotDistinct: true
    }),
    after: wholeIndex({
      name: 'visits_member_id_pass_id_unique_idx',
      definition:
        'CREATE UNIQUE INDEX visits_member_id_pass_id_unique_idx ON public.visits USING btree (member_id, pass_id)',
      unique: true,
      columns: [2, 3]
    }),
    fields: ['definition']
  },
  {
    type: 'column-changed',
    table: WALLS,
    column: { name: 'height_m' },
    fields: { notNull: { before: false, after: true } }
  },
  {
    type: 'column-changed',
    table: WALLS,
    column: { name: 'angle_degrees' },
    fields: { default: { before: null, after: '0' } }
  },
  { type: 'column-added', table: WALLS, column: wholeTextColumn(10, 'notes', false) }
];

describePostgres(
  'the Drizzle stack',
  () => {
    describe('the snapshot of the base', () => {
      test('reads ids as PostgreSQL holds them: serial, identity, uuid and text', async () => {
        const { connection } = await databaseWith('drizzle', 'base.sql');
        const names = [
          'public.members.id',
          'billing.payments.id',
          'public.membership_plans.id',
          'public.route_setters.id',
          'public.passes.id',
          'billing.invoices.id',
          'public.walls.id'
        ];

        const facts = factsOf(await snapshotOf(connection), names, columnFact);

        // Each as type | notNull | default | identity | generated | collation
        expect(facts).toEqual({
          'public.members.id': `integer | true | nextval('public.members_id_seq'::regclass) | null | null | null`,
          'billing.payments.id': `integer | true | nextval('billing.payments_id_seq'::regclass) | null | null | null`,
          'public.membership_plans.id': 'integer | true | null | always | null | null',
          'public.route_setters.id': 'bigint | true | null | by default | null | null',
          'public.passes.id': 'uuid | true | gen_random_uuid() | null | null | null',
          'billing.invoices.id': 'uuid | true | gen_random_uuid() | null | null | null',
          'public.walls.id': 'text | true | null | null | null | null'
        });
      });

      test('reads column types as PostgreSQL holds them', async () => {
        const { connection } = await databaseWith('drizzle', 'base.sql');
        const names = [
          'public.members.email',
          'public.members.first_name',
          'public.classes.limit',
          'public.gear.price_cents',
          'public.walls.angle_degrees',
          'public.membership_plans.discount_rate',
          'public.walls.height_m',
          'public.membership_plans.monthly_price',
          'public.membership_plans.includes_classes',
          'public.members.joined_at',
          'public.members.deleted_at',
          'public.passes.valid_until',
          'public.members.birth_date',
          'public.walls.closes_at',
          'public.walls.rest_between',
          'public.walls.layout',
          'public.members.displayName',
          'billing.payments.paid_at'
        ];

        const facts = factsOf(await snapshotOf(connection), names, columnFact);

        // Each as type | notNull | default | identity | generated | collation
        expect(facts).toEqual({
          'public.members.email': 'text | true | null | null | null | null',
          'public.members.first_name': 'character varying(80) | true | null | null | null | null',
          'public.classes.limit': 'integer | true | 12 | null | null | null',
          'public.gear.price_cents': 'bigint | true | null | null | null | null',
          'public.walls.angle_degrees': 'smallint | false | null | null | null | null',
          'public.membership_plans.discount_rate': 'real | true | 0 | null | null | null',
          'public.walls.height_m': 'double precision | false | null | null | null | null',
          'public.membership_plans.monthly_price':
            'numeric(10,2) | true | null | null | null | null',
          'public.membership_plans.includes_classes': 'boolean | true | false | null | null | null',
          'public.members.joined_at':
            'timestamp without time zone | true | now() | null | null | null',
          'public.members.deleted_at':
            'timestamp with time zone | false | null | null | null | null',
          'public.passes.valid_until':
            'timestamp(3) without time zone | false | null | null | null | null',
          'public.members.birth_date': 'date | false | null | null | null | null',
          'public.walls.closes_at': 'time without time zone | false | null | null | null | null',
          'public.walls.rest_between': 'interval | false | null | null | null | null',
          'public.walls.layout': 'json | false | null | null | null | null',
          'public.members.displayName': 'text | false | null | null | null | null',
          'billing.payments.paid_at': 'timestamp with time zone | false | null | null | null | null'
        });
      });

      test('reads defaults, arrays, enum columns and the generated column', async () => {
        const { connection } = await databaseWith('drizzle', 'base.sql');
        const names = [
          'public.members.prefs',
          'public.members.interests',
          'public.members.level',
          'public.members.preferred_levels',
          'public.walls.kind',
          'billing.invoices.status',
          'public.classes.price',
          'public.classes.instructor_id',
          'public.members.full_name'
        ];

        const facts = factsOf(await snapshotOf(connection), names, columnFact);

        // Each as type | notNull | default | identity | generated | collation
        expect(facts).toEqual({
          'public.members.prefs': `jsonb | true | '{}'::jsonb | null | null | null`,
          'public.members.interests': `text[] | false | '{}'::text[] | null | null | null`,
          'public.members.level': `public.member_level | true | 'beginner'::public.member_level | null | null | null`,
          'public.members.preferred_levels':
            'public.member_level[] | false | null | null | null | null',
          'public.walls.kind': `public.wall_kind | true | 'boulder'::public.wall_kind | null | null | null`,
          'billing.invoices.status': `billing.invoice_status | true | 'open'::billing.invoice_status | null | null | null`,
          'public.classes.price': `numeric(10,2) | true | '0'::numeric | null | null | null`,
          'public.classes.instructor_id': 'bigint | true | 1 | null | null | null',
          'public.members.full_name': `text | false | null | null | (((first_name)::text || ' '::text) || (last_name)::text) | null`
        });
      });

      test('reads primary keys, the composite ones included, and the uniques as constraints', async () => {
        const { connection } = await databaseWith('drizzle', 'base.sql');
        const names = [
          'public.members.members_pkey',
          'public.walls.walls_pkey',
          'public.passes.passes_pkey',
          'public.ascents.ascents_pk',
          'public.class_bookings.class_bookings_class_id_member_id_pk',
          'public.members.members_email_unique',
          'public.passes.passes_member_id_kind_valid_from_unique',
          'public.gear.gear_serial_unique'
        ];

        const facts = factsOf(await snapshotOf(connection), names, constraintFact);

        // Each as kind | columns | referenced table | referenced columns | on update | on delete |
        // definition
        expect(facts).toEqual({
          'public.members.members_pkey':
            'primary-key | 1 | null | null | null | null | PRIMARY KEY (id)',
          'public.walls.walls_pkey':
            'primary-key | 1 | null | null | null | null | PRIMARY KEY (id)',
          'public.passes.passes_pkey':
            'primary-key | 1 | null | null | null | null | PRIMARY KEY (id)',
          'public.ascents.ascents_pk':
            'primary-key | 1,2 | null | null | null | null | PRIMARY KEY (visit_id, route_id)',
          'public.class_bookings.class_bookings_class_id_member_id_pk':
            'primary-key | 1,2 | null | null | null | null | PRIMARY KEY (class_id, member_id)',
          'public.members.members_email_unique':
            'unique | 2 | null | null | null | null | UNIQUE (email)',
          'public.passes.passes_member_id_kind_valid_from_unique':
            'unique | 2,3,6 | null | null | null | null | UNIQUE (member_id, kind, valid_from)',
          'public.gear.gear_serial_unique':
            'unique | 4 | null | null | null | null | UNIQUE NULLS NOT DISTINCT (serial)'
        });
      });

      test('reads the flags of the keys and uniques, and the index behind each', async () => {
        const { connection } = await databaseWith('drizzle', 'base.sql');
        const snapshot = await snapshotOf(connection);
        const names = [
          'public.members.members_pkey',
          'public.members.members_email_unique',
          'public.gear.gear_serial_unique',
          'public.visits.visits_member_id_members_id_fk'
        ];

        const flags = factsOf(snapshot, names, constraintFlagsFact);
        const stored = factsOf(snapshot, names, storedConstraintFact);

        // Each as deferrable | deferred | validated | match (null for a key that is no foreign key)
        expect(flags).toEqual({
          'public.members.members_pkey': 'false | false | true | null',
          'public.members.members_email_unique': 'false | false | true | null',
          'public.gear.gear_serial_unique': 'false | false | true | null',
          'public.visits.visits_member_id_members_id_fk': 'false | false | true | simple'
        });
        // Each as the check's stored expression | whether the key has an index behind it
        expect(stored).toEqual({
          'public.members.members_pkey': 'null | an index',
          'public.members.members_email_unique': 'null | an index',
          'public.gear.gear_serial_unique': 'null | an index',
          'public.visits.visits_member_id_members_id_fk': 'null | none'
        });
      });

      test('reads each action of a foreign key, the self-reference and the composite one', async () => {
        const { connection } = await databaseWith('drizzle', 'base.sql');
        const names = [
          'public.passes.passes_member_id_members_id_fk',
          'public.routes.routes_setter_id_route_setters_id_fk',
          'public.ascents.ascents_route_id_routes_id_fk',
          'public.visits.visits_member_id_members_id_fk',
          'public.visits.visits_pass_id_passes_id_fk',
          'public.classes.classes_instructor_id_route_setters_id_fk',
          'public.members.members_referred_by_members_id_fk',
          'public.class_checkins.class_checkins_class_id_member_id_fk',
          'billing.payments.payments_invoice_id_invoices_id_fk',
          'billing.invoices.invoices_member_id_members_id_fk'
        ];

        const facts = factsOf(await snapshotOf(connection), names, constraintFact);

        // Each as kind | columns | referenced table | referenced columns | on update | on delete |
        // definition
        expect(facts).toEqual({
          'public.passes.passes_member_id_members_id_fk':
            'foreign-key | 2 | public.members | 1 | no action | cascade | FOREIGN KEY (member_id) REFERENCES public.members(id) ON DELETE CASCADE',
          'public.routes.routes_setter_id_route_setters_id_fk':
            'foreign-key | 3 | public.route_setters | 1 | cascade | set null | FOREIGN KEY (setter_id) REFERENCES public.route_setters(id) ON UPDATE CASCADE ON DELETE SET NULL',
          'public.ascents.ascents_route_id_routes_id_fk':
            'foreign-key | 2 | public.routes | 1 | restrict | cascade | FOREIGN KEY (route_id) REFERENCES public.routes(id) ON UPDATE RESTRICT ON DELETE CASCADE',
          'public.visits.visits_member_id_members_id_fk':
            'foreign-key | 2 | public.members | 1 | no action | restrict | FOREIGN KEY (member_id) REFERENCES public.members(id) ON DELETE RESTRICT',
          'public.visits.visits_pass_id_passes_id_fk':
            'foreign-key | 3 | public.passes | 1 | no action | no action | FOREIGN KEY (pass_id) REFERENCES public.passes(id)',
          'public.classes.classes_instructor_id_route_setters_id_fk':
            'foreign-key | 3 | public.route_setters | 1 | no action | set default | FOREIGN KEY (instructor_id) REFERENCES public.route_setters(id) ON DELETE SET DEFAULT',
          'public.members.members_referred_by_members_id_fk':
            'foreign-key | 10 | public.members | 1 | no action | set null | FOREIGN KEY (referred_by) REFERENCES public.members(id) ON DELETE SET NULL',
          'public.class_checkins.class_checkins_class_id_member_id_fk':
            'foreign-key | 2,3 | public.class_bookings | 1,2 | no action | cascade | FOREIGN KEY (class_id, member_id) REFERENCES public.class_bookings(class_id, member_id) ON DELETE CASCADE',
          'billing.payments.payments_invoice_id_invoices_id_fk':
            'foreign-key | 2 | billing.invoices | 1 | no action | cascade | FOREIGN KEY (invoice_id) REFERENCES billing.invoices(id) ON DELETE CASCADE',
          'billing.invoices.invoices_member_id_members_id_fk':
            'foreign-key | 2 | public.members | 1 | no action | cascade | FOREIGN KEY (member_id) REFERENCES public.members(id) ON DELETE CASCADE'
        });
      });

      test('reads the check constraints, with their stored forms', async () => {
        const { connection } = await databaseWith('drizzle', 'base.sql');
        const snapshot = await snapshotOf(connection);
        const names = [
          'public.membership_plans.membership_plans_price_check',
          'public.passes.passes_visits_left_check',
          'public.classes.classes_limit_check',
          'public.routes.routes_grade_check'
        ];

        const facts = factsOf(snapshot, names, constraintFact);
        const stored = factsOf(snapshot, names, storedConstraintFact);

        // Each as kind | columns | referenced table | referenced columns | on update | on delete |
        // definition
        expect(facts).toEqual({
          'public.membership_plans.membership_plans_price_check':
            'check | 3 | null | null | null | null | CHECK ((monthly_price >= (0)::numeric))',
          'public.passes.passes_visits_left_check':
            'check | 5 | null | null | null | null | CHECK ((visits_left >= 0))',
          'public.classes.classes_limit_check':
            'check | 6 | null | null | null | null | CHECK (("limit" > 0))',
          'public.routes.routes_grade_check':
            'check | 5 | null | null | null | null | CHECK ((char_length((grade)::text) > 0))'
        });
        // Each as the check's stored expression | whether the key has an index behind it
        expect<unknown>(stored).toEqual(
          onServer(connection, {
            'public.membership_plans.membership_plans_price_check': `${PRICE_STORED} | none`,
            'public.passes.passes_visits_left_check': `${VISITS_LEFT_STORED} | none`,
            'public.classes.classes_limit_check': `${LIMIT_POSITIVE_STORED} | none`,
            'public.routes.routes_grade_check': `${GRADE_STORED} | none`
          })
        );
      });

      test('reads Drizzle’s unique index as an index and its unique constraints as none', async () => {
        const { connection } = await databaseWith('drizzle', 'base.sql');
        const names = [
          'public.passes.passes_code_unique_idx',
          'public.members.members_email_unique',
          'public.gear.gear_serial_unique'
        ];

        const facts = factsOf(await snapshotOf(connection), names, indexFact);

        // Each as unique | method | columns | definition; a unique constraint's index is none here
        expect(facts).toEqual({
          'public.passes.passes_code_unique_idx':
            'true | btree | 4 | CREATE UNIQUE INDEX passes_code_unique_idx ON public.passes USING btree (code)',
          'public.members.members_email_unique': 'missing',
          'public.gear.gear_serial_unique': 'missing'
        });
      });

      test('reads indexes: single, composite, descending, partial, expression, gin and hash', async () => {
        const { connection } = await databaseWith('drizzle', 'base.sql');
        const names = [
          'public.members.members_plan_id_idx',
          'public.members.members_last_name_first_name_idx',
          'public.passes.passes_valid_until_idx',
          'public.members.members_active_idx',
          'public.members.members_email_lower_idx',
          'public.members.members_interests_idx',
          'public.members.members_phone_idx',
          'billing.invoices.invoices_member_id_idx'
        ];

        const facts = factsOf(await snapshotOf(connection), names, indexFact);

        // Each as unique | method | columns (0 for an expression) | definition
        expect(facts).toEqual({
          'public.members.members_plan_id_idx':
            'false | btree | 9 | CREATE INDEX members_plan_id_idx ON public.members USING btree (plan_id)',
          'public.members.members_last_name_first_name_idx':
            'false | btree | 4,3 | CREATE INDEX members_last_name_first_name_idx ON public.members USING btree (last_name, first_name)',
          'public.passes.passes_valid_until_idx':
            'false | btree | 7 | CREATE INDEX passes_valid_until_idx ON public.passes USING btree (valid_until DESC NULLS LAST)',
          'public.members.members_active_idx':
            'false | btree | 4 | CREATE INDEX members_active_idx ON public.members USING btree (last_name) WHERE (deleted_at IS NULL)',
          'public.members.members_email_lower_idx':
            'false | btree | 0 | CREATE INDEX members_email_lower_idx ON public.members USING btree (lower(email))',
          'public.members.members_interests_idx':
            'false | gin | 14 | CREATE INDEX members_interests_idx ON public.members USING gin (interests)',
          'public.members.members_phone_idx':
            'false | hash | 12 | CREATE INDEX members_phone_idx ON public.members USING hash (phone)',
          'billing.invoices.invoices_member_id_idx':
            'false | btree | 2 | CREATE INDEX invoices_member_id_idx ON billing.invoices USING btree (member_id)'
        });
      });

      test('reads what an index carries besides its key, and its stored forms', async () => {
        const { connection } = await databaseWith('drizzle', 'base.sql');
        const snapshot = await snapshotOf(connection);
        const names = [
          'public.members.members_active_idx',
          'public.members.members_email_lower_idx',
          'public.members.members_plan_id_idx',
          'public.visits.visits_member_id_pass_id_unique_idx',
          'public.gear.gear_name_include_idx'
        ];

        const flags = factsOf(snapshot, names, indexFlagsFact);
        const stored = factsOf(snapshot, names, storedIndexFact);

        // Each as the included columns (none print as nothing) | whether nulls count as alike
        expect(flags).toEqual({
          'public.members.members_active_idx': ' | false',
          'public.members.members_email_lower_idx': ' | false',
          'public.members.members_plan_id_idx': ' | false',
          'public.visits.visits_member_id_pass_id_unique_idx': ' | true',
          'public.gear.gear_name_include_idx': '3 | false'
        });
        // Each as expressions | WHERE condition, both stored; null for an index with neither
        expect<unknown>(stored).toEqual(
          onServer(connection, {
            'public.members.members_active_idx': `null | ${ACTIVE_PREDICATE_STORED}`,
            'public.members.members_email_lower_idx': `${EMAIL_LOWER_STORED} | null`,
            'public.members.members_plan_id_idx': 'null | null',
            'public.visits.visits_member_id_pass_id_unique_idx': 'null | null',
            'public.gear.gear_name_include_idx': 'null | null'
          })
        );
      });

      test('reads the seven enum types, in both schemas, with their labels in order', async () => {
        const { connection } = await databaseWith('drizzle', 'base.sql');

        const labels = enumLabels(await snapshotOf(connection));

        expect(labels).toEqual({
          'billing.invoice_status': ['open', 'paid', 'void'],
          'public.gear_condition': ['new', 'good', 'worn'],
          'public.member_level': ['beginner', 'intermediate', 'advanced'],
          'public.pass_kind': ['single', 'ten_visit', 'monthly'],
          'public.rental_state': ['out', 'returned', 'lost'],
          'public.route_status': ['active', 'stripped', 'project'],
          'public.wall_kind': ['boulder', 'lead', 'top_rope']
        });
      });
    });

    describe('a database read twice', () => {
      test('shows no change after the migration', async () => {
        const { connection } = await databaseWith('drizzle', 'base.sql', 'migration.sql');

        const first = await snapshotOf(connection);
        const second = await snapshotOf(connection);

        expect(diffSnapshots(first, second, { sameDatabase: true })).toEqual([]);
      });
    });

    describe('two databases made from the same SQL', () => {
      test('show no difference after the migration', async () => {
        const one = await databaseWith('drizzle', 'base.sql', 'migration.sql');
        const other = await databaseWith('drizzle', 'base.sql', 'migration.sql');

        const changes = changesAcross(
          await snapshotOf(one.connection),
          await snapshotOf(other.connection)
        );

        expect(changes).toEqual([]);
      });
    });

    describe('the migration', () => {
      test('is told exactly, by PostgreSQL’s ids, in the database it ran in', async () => {
        const { connection, sql } = await databaseWith('drizzle', 'base.sql');
        const before = await snapshotOf(connection);
        await sql.query(stackSql('drizzle', 'migration.sql'));
        const after = await snapshotOf(connection);

        const changes = diffSnapshots(before, after, { sameDatabase: true });

        // Typed as unknown so the expected list may hold matchers where a field is an oid
        expect<unknown>(changes).toEqual(onServer(connection, MIGRATION_BY_IDS));
      });

      test('is told by name across a database at the base and one with the migration run', async () => {
        const base = await databaseWith('drizzle', 'base.sql');
        const migrated = await databaseWith('drizzle', 'base.sql', 'migration.sql');

        // What differs in each change is held by `compare.integration.spec.ts`, one part at a time
        const changes = withoutDifferences(
          changesAcross(await snapshotOf(base.connection), await snapshotOf(migrated.connection))
        );

        expect<unknown>(changes).toEqual(onServer(base.connection, MIGRATION_BY_NAME));
      });
    });

    describe('labels put in another order in an enum type', () => {
      test('are told as reordered across two databases, as PostgreSQL cannot reorder them', async () => {
        const base = await databaseWith('drizzle', 'base.sql');
        const original = stackSql('drizzle', 'base.sql');
        const reordered = original.replace(
          `ENUM('beginner', 'intermediate', 'advanced')`,
          `ENUM('beginner', 'advanced', 'intermediate')`
        );
        const other = await freshDatabase();
        await other.sql.query(reordered);

        const changes = changesAcross(
          await snapshotOf(base.connection),
          await snapshotOf(other.connection)
        );

        // The replacement found the labels, or the two databases would be alike
        expect(reordered).not.toBe(original);
        expect(changes).toEqual([
          {
            type: 'enum-labels-reordered',
            enumType: { namespace: 'public', name: 'member_level' },
            labels: {
              before: ['beginner', 'intermediate', 'advanced'],
              after: ['beginner', 'advanced', 'intermediate']
            }
          }
        ]);
      });
    });
  },
  { versions: 'every' }
);

// The snapshot against the catalog's own listing, on every major
describePostgres(
  'the Drizzle stack, against the catalog',
  () => {
    describe('the base', () => {
      test('holds every table, column, constraint, index and enum the catalog holds', async () => {
        const { connection, sql } = await databaseWith('drizzle', 'base.sql');

        const listing = listingOf(await snapshotOf(connection));

        expect(listing).toEqual(await catalogListing(sql, ['drizzle.__drizzle_migrations']));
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
            'public.ascents',
            'public.class_bookings',
            'public.class_checkins',
            'public.classes',
            'public.gear',
            'public.gear_rentals',
            'public.members',
            'public.membership_plans',
            'public.passes',
            'public.route_setters',
            'public.routes',
            'public.visits',
            'public.walls'
          ],
          columns: 97,
          constraints: 42,
          indexes: 16,
          enums: 7
        });
      });
    });

    describe('after the migration', () => {
      test('holds every table, column, constraint, index and enum the catalog holds', async () => {
        const { connection, sql } = await databaseWith('drizzle', 'base.sql', 'migration.sql');

        const listing = listingOf(await snapshotOf(connection));

        expect(listing).toEqual(await catalogListing(sql, ['drizzle.__drizzle_migrations']));
        expect({
          tables: listing.tables.length,
          columns: listing.columns.length,
          constraints: listing.constraints.length,
          indexes: listing.indexes.length,
          enums: listing.enums.length
        }).toEqual({ tables: 15, columns: 97, constraints: 42, indexes: 16, enums: 7 });
      });
    });
  },
  { versions: 'every' }
);
