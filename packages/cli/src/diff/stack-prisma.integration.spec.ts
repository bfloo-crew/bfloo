// The Prisma stack: a veterinary clinic's schema written as Prisma Migrate writes it
// (src/test/stacks/prisma/base.sql), and a pull request's migration on it (migration.sql), read
// as snapshots from the run's PostgreSQL and compared: what the snapshot holds of the schema,
// that the same database or the same SQL shows no difference, and what the migration did, told by
// PostgreSQL's ids in one database and by name across two

import { describe, expect, test } from 'bun:test';

import { describePostgres, freshDatabase } from '@bfloo/test-harness';

import { onServer, parsedForms } from '../test/node-trees.fixtures.ts';
import {
  catalogListing,
  columnFact,
  constraintFact,
  databaseWith,
  enumLabels,
  factsOf,
  indexFact,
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

// The table public.Coupon, as a change names it
const COUPON = { namespace: 'public', name: 'Coupon' };
// The table billing.Coupon, where the migration moves it
const BILLING_COUPON = { namespace: 'billing', name: 'Coupon' };
// The table billing.Invoice
const INVOICE = { namespace: 'billing', name: 'Invoice' };
// The table billing.Payment
const PAYMENT = { namespace: 'billing', name: 'Payment' };
// The table public.Appointment
const APPOINTMENT = { namespace: 'public', name: 'Appointment' };
// The table public.Owner, which the migration renames
const OWNER = { namespace: 'public', name: 'Owner' };
// The table public.Client, the later name of Owner
const CLIENT = { namespace: 'public', name: 'Client' };
// The table public.Clinic
const CLINIC = { namespace: 'public', name: 'Clinic' };
// The table public.Note, which the migration drops
const NOTE = { namespace: 'public', name: 'Note' };
// The table public.Pet
const PET = { namespace: 'public', name: 'Pet' };
// The table public.Prescription
const PRESCRIPTION = { namespace: 'public', name: 'Prescription' };
// The table public.Staff
const STAFF = { namespace: 'public', name: 'Staff' };
// The table public.Treatment
const TREATMENT = { namespace: 'public', name: 'Treatment' };
// The table public.Vaccination, which the migration adds
const VACCINATION = { namespace: 'public', name: 'Vaccination' };
// The table public.supply_item, the one mapped to a snake_case name
const SUPPLY_ITEM = { namespace: 'public', name: 'supply_item' };

// The stored form of the default `'CARD'` of the enum column billing.Payment.method, as the
// structure `parsedForms` makes of it: a constant of the enum type that holds the label's oid, both
// of which differ from one run's database to the next, so a matcher stands for each. The snapshot
// reads each byte modulo 256, as PostgreSQL prints it signed on x86-64 and unsigned on arm64 (as of
// 2026-12-10)
const ENUM_DEFAULT_STORED = expect.objectContaining({
  tag: 'CONST',
  fields: {
    consttype: expect.any(Number),
    consttypmod: '-1',
    constcollid: 0,
    constlen: '4',
    constvalue: expect.any(Array),
    constisnull: 'false',
    constbyval: 'true'
  }
});

// The stored form of the check "basePrice" >= 0 on public.Treatment, which holds no oid of a
// user-made object (as of 2026-11-12, PostgreSQL 16)
const BASE_PRICE_CHECK_STORED =
  '{OPEXPR :opno 1757 :opfuncid 1721 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 4 :vartype 1700 :vartypmod 655366 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 4 } {FUNCEXPR :funcid 1740 :funcresulttype 1700 :funcretset false :funcvariadic false :funcformat 2 :funccollid 0 :inputcollid 0 :args ({CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false  :constvalue 4 [ 0 0 0 0 0 0 0 0 ]}) }) }';

// The migration told by PostgreSQL's ids, in the diff's order (by the later name of the table,
// the enum changes first); a table moved, renamed or added keeps its own parts out of the list,
// a constraint dropped and added again as the same rule is one `constraint-made-again`, and a
// constraint or an index dropped and made again under its name with other words is one change that
// holds it before and after, with an oid each
const MIGRATION_BY_IDS = [
  {
    type: 'enum-renamed',
    before: { namespace: 'public', name: 'Allergen' },
    after: { namespace: 'public', name: 'Allergy' }
  },
  {
    type: 'enum-label-renamed',
    enumType: { namespace: 'public', name: 'Allergy' },
    oid: OID,
    before: 'Flea bite',
    after: 'Flea bites'
  },
  {
    type: 'enum-label-added',
    enumType: { namespace: 'public', name: 'AppointmentStatus' },
    label: 'NO_SHOW',
    index: 4,
    precededBy: 'CANCELLED'
  },
  {
    type: 'enum-added',
    enumType: { namespace: 'public', name: 'PaymentMethod' },
    labels: ['CASH', 'CARD', 'TRANSFER']
  },
  {
    type: 'enum-label-removed',
    enumType: { namespace: 'public', name: 'StaffRole' },
    label: 'RECEPTIONIST',
    index: 2
  },
  { type: 'table-moved', before: COUPON, after: BILLING_COUPON },
  {
    type: 'constraint-removed',
    table: INVOICE,
    constraint: wholeForeignKey({
      name: 'Invoice_appointmentId_fkey',
      definition:
        'FOREIGN KEY ("appointmentId") REFERENCES public."Appointment"(id) ON UPDATE CASCADE ON DELETE SET NULL',
      columns: [3],
      to: APPOINTMENT,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'set null'
    })
  },
  {
    type: 'column-added',
    table: PAYMENT,
    column: wholeColumn({
      attnum: 6,
      name: 'method',
      type: 'public."PaymentMethod"',
      notNull: true,
      default: `'CARD'::public."PaymentMethod"`,
      typeOid: OID,
      collationOid: 0,
      defaultStored: ENUM_DEFAULT_STORED
    })
  },
  {
    type: 'column-changed',
    table: APPOINTMENT,
    column: { name: 'durationMinutes' },
    fields: { type: { before: 'integer', after: 'bigint' } },
    notNull: true
  },
  // By hand in the migration: a foreign key dropped and added again as it was, which checked its
  // rows again all the same
  {
    type: 'constraint-made-again',
    table: APPOINTMENT,
    before: wholeForeignKey({
      name: 'Appointment_petId_fkey',
      definition:
        'FOREIGN KEY ("petId") REFERENCES public."Pet"(id) ON UPDATE CASCADE ON DELETE CASCADE',
      columns: [2],
      to: PET,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'cascade'
    }),
    after: wholeForeignKey({
      name: 'Appointment_petId_fkey',
      definition:
        'FOREIGN KEY ("petId") REFERENCES public."Pet"(id) ON UPDATE CASCADE ON DELETE CASCADE',
      columns: [2],
      to: PET,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'cascade'
    })
  },
  {
    type: 'index-removed',
    table: APPOINTMENT,
    index: wholeIndex({
      name: 'Appointment_petId_idx',
      definition:
        'CREATE INDEX "Appointment_petId_idx" ON public."Appointment" USING btree ("petId")',
      unique: false,
      columns: [2]
    })
  },
  { type: 'table-renamed', before: OWNER, after: CLIENT },
  { type: 'column-renamed', table: CLINIC, attnum: 4, before: 'openedOn', after: 'foundedOn' },
  {
    type: 'column-added',
    table: CLINIC,
    column: wholeTextColumn(7, 'phone', false)
  },
  {
    type: 'index-added',
    table: CLINIC,
    index: wholeIndex({
      name: 'Clinic_name_key',
      definition: 'CREATE UNIQUE INDEX "Clinic_name_key" ON public."Clinic" USING btree (name)',
      unique: true,
      columns: [2]
    })
  },
  { type: 'table-removed', table: NOTE, tableKind: 'table' },
  {
    type: 'column-changed',
    table: PET,
    column: { name: 'weightKg' },
    fields: { notNull: { before: false, after: true } }
  },
  {
    type: 'column-removed',
    table: PET,
    column: wholeColumn({
      attnum: 11,
      name: 'photo',
      type: 'bytea',
      notNull: false,
      typeOid: 17,
      collationOid: 0
    })
  },
  {
    type: 'constraint-changed',
    table: PET,
    before: wholeForeignKey({
      name: 'Pet_clinicId_fkey',
      definition:
        'FOREIGN KEY ("clinicId") REFERENCES public."Clinic"(id) ON UPDATE CASCADE ON DELETE RESTRICT',
      columns: [3],
      to: CLINIC,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'restrict'
    }),
    after: wholeForeignKey({
      name: 'Pet_clinicId_fkey',
      definition:
        'FOREIGN KEY ("clinicId") REFERENCES public."Clinic"(id) ON UPDATE CASCADE ON DELETE CASCADE',
      columns: [3],
      to: CLINIC,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'cascade'
    }),
    fields: ['onDelete']
  },
  {
    type: 'index-changed',
    table: PET,
    before: wholeIndex({
      name: 'Pet_ownerId_name_idx',
      definition:
        'CREATE INDEX "Pet_ownerId_name_idx" ON public."Pet" USING btree ("ownerId", name)',
      unique: false,
      columns: [2, 5]
    }),
    after: wholeIndex({
      name: 'Pet_ownerId_name_idx',
      definition:
        'CREATE INDEX "Pet_ownerId_name_idx" ON public."Pet" USING btree ("ownerId", species)',
      unique: false,
      columns: [2, 6]
    }),
    fields: ['columns']
  },
  {
    type: 'index-added',
    table: PET,
    index: wholeIndex({
      name: 'Pet_species_idx',
      definition: 'CREATE INDEX "Pet_species_idx" ON public."Pet" USING btree (species)',
      unique: false,
      columns: [6]
    })
  },
  {
    type: 'column-changed',
    table: PRESCRIPTION,
    column: { name: 'drug' },
    fields: { notNull: { before: true, after: false } }
  },
  {
    type: 'column-changed',
    table: PRESCRIPTION,
    column: { name: 'refills' },
    fields: { default: { before: '0', after: '1' } }
  },
  {
    type: 'constraint-added',
    table: PRESCRIPTION,
    constraint: wholeForeignKey({
      name: 'Prescription_treatmentId_fkey',
      definition:
        'FOREIGN KEY ("treatmentId") REFERENCES public."Treatment"(id) ON UPDATE CASCADE ON DELETE RESTRICT',
      columns: [3],
      to: TREATMENT,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'restrict'
    })
  },
  {
    type: 'column-changed',
    table: STAFF,
    column: { name: 'hourlyRate' },
    fields: { default: { before: null, after: '0' } }
  },
  {
    type: 'column-changed',
    table: STAFF,
    column: { name: 'order' },
    fields: { default: { before: '0', after: null } }
  },
  {
    type: 'constraint-renamed',
    table: STAFF,
    oid: OID,
    before: 'Staff_clinicId_fkey',
    after: 'Staff_clinic_fkey'
  },
  { type: 'column-removed', table: TREATMENT, column: wholeTextColumn(3, 'title', true) },
  { type: 'column-added', table: TREATMENT, column: wholeTextColumn(6, 'name', true) },
  {
    type: 'constraint-added',
    table: TREATMENT,
    constraint: {
      oid: OID,
      name: 'Treatment_basePrice_positive_check',
      kind: 'check',
      definition: 'CHECK (("basePrice" >= (0)::numeric))',
      columns: [4],
      columnNames: ['basePrice'],
      deferrable: false,
      deferred: false,
      validated: true,
      enforced: true,
      references: null,
      checkStored: BASE_PRICE_CHECK_STORED,
      noInherit: false,
      backingIndexOid: null,
      backingStored: null
    }
  },
  {
    type: 'index-renamed',
    table: TREATMENT,
    oid: OID,
    before: 'Treatment_code_key',
    after: 'Treatment_sku_key'
  },
  { type: 'table-added', table: VACCINATION, tableKind: 'table' },
  {
    type: 'constraint-changed',
    table: SUPPLY_ITEM,
    before: wholeConstraint({
      name: 'supply_item_pkey',
      kind: 'primary-key',
      definition: 'PRIMARY KEY (id)',
      columns: [1]
    }),
    after: wholeConstraint({
      name: 'supply_item_pkey',
      kind: 'primary-key',
      definition: 'PRIMARY KEY ("clinicId", id)',
      columns: [2, 1]
    }),
    fields: ['columns']
  }
];

// The same migration told by name, across a database at the base and another that has the
// migration run: a rename can only be said as a removal and an addition, but a foreign key kept
// under its name with other words, a primary key included, is a change of its definition
const MIGRATION_BY_NAME = [
  {
    type: 'enum-removed',
    enumType: { namespace: 'public', name: 'Allergen' },
    labels: ['Pollen', 'Beef', 'Flea bite', 'Chicken & rice']
  },
  {
    type: 'enum-added',
    enumType: { namespace: 'public', name: 'Allergy' },
    labels: ['Pollen', 'Beef', 'Flea bites', 'Chicken & rice']
  },
  {
    type: 'enum-label-added',
    enumType: { namespace: 'public', name: 'AppointmentStatus' },
    label: 'NO_SHOW',
    index: 4,
    precededBy: 'CANCELLED'
  },
  {
    type: 'enum-added',
    enumType: { namespace: 'public', name: 'PaymentMethod' },
    labels: ['CASH', 'CARD', 'TRANSFER']
  },
  {
    type: 'enum-label-removed',
    enumType: { namespace: 'public', name: 'StaffRole' },
    label: 'RECEPTIONIST',
    index: 2
  },
  { type: 'table-added', table: BILLING_COUPON, tableKind: 'table' },
  {
    type: 'constraint-removed',
    table: INVOICE,
    constraint: wholeForeignKey({
      name: 'Invoice_appointmentId_fkey',
      definition:
        'FOREIGN KEY ("appointmentId") REFERENCES public."Appointment"(id) ON UPDATE CASCADE ON DELETE SET NULL',
      columns: [3],
      to: APPOINTMENT,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'set null'
    })
  },
  {
    type: 'constraint-changed',
    table: INVOICE,
    before: wholeForeignKey({
      name: 'Invoice_ownerId_fkey',
      definition:
        'FOREIGN KEY ("ownerId") REFERENCES public."Owner"(id) ON UPDATE CASCADE ON DELETE RESTRICT',
      columns: [2],
      to: OWNER,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'restrict'
    }),
    after: wholeForeignKey({
      name: 'Invoice_ownerId_fkey',
      definition:
        'FOREIGN KEY ("ownerId") REFERENCES public."Client"(id) ON UPDATE CASCADE ON DELETE RESTRICT',
      columns: [2],
      to: CLIENT,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'restrict'
    }),
    fields: ['definition']
  },
  {
    type: 'column-added',
    table: PAYMENT,
    column: wholeColumn({
      attnum: 6,
      name: 'method',
      type: 'public."PaymentMethod"',
      notNull: true,
      default: `'CARD'::public."PaymentMethod"`,
      typeOid: OID,
      collationOid: 0,
      defaultStored: ENUM_DEFAULT_STORED
    })
  },
  {
    type: 'constraint-changed',
    table: PAYMENT,
    before: wholeForeignKey({
      name: 'Payment_ownerId_fkey',
      definition:
        'FOREIGN KEY ("ownerId") REFERENCES public."Owner"(id) ON UPDATE CASCADE ON DELETE RESTRICT',
      columns: [3],
      to: OWNER,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'restrict'
    }),
    after: wholeForeignKey({
      name: 'Payment_ownerId_fkey',
      definition:
        'FOREIGN KEY ("ownerId") REFERENCES public."Client"(id) ON UPDATE CASCADE ON DELETE RESTRICT',
      columns: [3],
      to: CLIENT,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'restrict'
    }),
    fields: ['definition']
  },
  {
    type: 'column-changed',
    table: APPOINTMENT,
    column: { name: 'durationMinutes' },
    fields: { type: { before: 'integer', after: 'bigint' } },
    notNull: true
  },
  {
    type: 'index-removed',
    table: APPOINTMENT,
    index: wholeIndex({
      name: 'Appointment_petId_idx',
      definition:
        'CREATE INDEX "Appointment_petId_idx" ON public."Appointment" USING btree ("petId")',
      unique: false,
      columns: [2]
    })
  },
  { type: 'table-added', table: CLIENT, tableKind: 'table' },
  {
    type: 'column-added',
    table: CLINIC,
    column: wholeColumn({
      attnum: 4,
      name: 'foundedOn',
      type: 'date',
      notNull: true,
      typeOid: 1082,
      collationOid: 0
    })
  },
  {
    type: 'column-removed',
    table: CLINIC,
    column: wholeColumn({
      attnum: 4,
      name: 'openedOn',
      type: 'date',
      notNull: true,
      typeOid: 1082,
      collationOid: 0
    })
  },
  { type: 'column-added', table: CLINIC, column: wholeTextColumn(7, 'phone', false) },
  {
    type: 'index-added',
    table: CLINIC,
    index: wholeIndex({
      name: 'Clinic_name_key',
      definition: 'CREATE UNIQUE INDEX "Clinic_name_key" ON public."Clinic" USING btree (name)',
      unique: true,
      columns: [2]
    })
  },
  { type: 'table-removed', table: COUPON, tableKind: 'table' },
  { type: 'table-removed', table: NOTE, tableKind: 'table' },
  { type: 'table-removed', table: OWNER, tableKind: 'table' },
  {
    type: 'column-changed',
    table: PET,
    column: { name: 'allergies' },
    fields: {
      type: { before: 'public."Allergen"[]', after: 'public."Allergy"[]' },
      default: {
        before: 'ARRAY[]::public."Allergen"[]',
        after: 'ARRAY[]::public."Allergy"[]'
      }
    },
    notNull: false
  },
  {
    type: 'column-changed',
    table: PET,
    column: { name: 'weightKg' },
    fields: { notNull: { before: false, after: true } }
  },
  {
    type: 'column-removed',
    table: PET,
    column: wholeColumn({
      attnum: 11,
      name: 'photo',
      type: 'bytea',
      notNull: false,
      typeOid: 17,
      collationOid: 0
    })
  },
  {
    type: 'constraint-changed',
    table: PET,
    before: wholeForeignKey({
      name: 'Pet_clinicId_fkey',
      definition:
        'FOREIGN KEY ("clinicId") REFERENCES public."Clinic"(id) ON UPDATE CASCADE ON DELETE RESTRICT',
      columns: [3],
      to: CLINIC,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'restrict'
    }),
    after: wholeForeignKey({
      name: 'Pet_clinicId_fkey',
      definition:
        'FOREIGN KEY ("clinicId") REFERENCES public."Clinic"(id) ON UPDATE CASCADE ON DELETE CASCADE',
      columns: [3],
      to: CLINIC,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'cascade'
    }),
    fields: ['definition']
  },
  {
    type: 'constraint-changed',
    table: PET,
    before: wholeForeignKey({
      name: 'Pet_ownerId_fkey',
      definition:
        'FOREIGN KEY ("ownerId") REFERENCES public."Owner"(id) ON UPDATE CASCADE ON DELETE RESTRICT',
      columns: [2],
      to: OWNER,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'restrict'
    }),
    after: wholeForeignKey({
      name: 'Pet_ownerId_fkey',
      definition:
        'FOREIGN KEY ("ownerId") REFERENCES public."Client"(id) ON UPDATE CASCADE ON DELETE RESTRICT',
      columns: [2],
      to: CLIENT,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'restrict'
    }),
    fields: ['definition']
  },
  {
    type: 'index-changed',
    table: PET,
    before: wholeIndex({
      name: 'Pet_ownerId_name_idx',
      definition:
        'CREATE INDEX "Pet_ownerId_name_idx" ON public."Pet" USING btree ("ownerId", name)',
      unique: false,
      columns: [2, 5]
    }),
    after: wholeIndex({
      name: 'Pet_ownerId_name_idx',
      definition:
        'CREATE INDEX "Pet_ownerId_name_idx" ON public."Pet" USING btree ("ownerId", species)',
      unique: false,
      columns: [2, 6]
    }),
    fields: ['definition']
  },
  {
    type: 'index-added',
    table: PET,
    index: wholeIndex({
      name: 'Pet_species_idx',
      definition: 'CREATE INDEX "Pet_species_idx" ON public."Pet" USING btree (species)',
      unique: false,
      columns: [6]
    })
  },
  {
    type: 'column-changed',
    table: PRESCRIPTION,
    column: { name: 'drug' },
    fields: { notNull: { before: true, after: false } }
  },
  {
    type: 'column-changed',
    table: PRESCRIPTION,
    column: { name: 'refills' },
    fields: { default: { before: '0', after: '1' } }
  },
  {
    type: 'constraint-added',
    table: PRESCRIPTION,
    constraint: wholeForeignKey({
      name: 'Prescription_treatmentId_fkey',
      definition:
        'FOREIGN KEY ("treatmentId") REFERENCES public."Treatment"(id) ON UPDATE CASCADE ON DELETE RESTRICT',
      columns: [3],
      to: TREATMENT,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'restrict'
    })
  },
  {
    type: 'column-changed',
    table: STAFF,
    column: { name: 'hourlyRate' },
    fields: { default: { before: null, after: '0' } }
  },
  {
    type: 'column-changed',
    table: STAFF,
    column: { name: 'order' },
    fields: { default: { before: '0', after: null } }
  },
  {
    type: 'constraint-removed',
    table: STAFF,
    constraint: wholeForeignKey({
      name: 'Staff_clinicId_fkey',
      definition:
        'FOREIGN KEY ("clinicId") REFERENCES public."Clinic"(id) ON UPDATE CASCADE ON DELETE RESTRICT',
      columns: [2],
      to: CLINIC,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'restrict'
    })
  },
  {
    type: 'constraint-added',
    table: STAFF,
    constraint: wholeForeignKey({
      name: 'Staff_clinic_fkey',
      definition:
        'FOREIGN KEY ("clinicId") REFERENCES public."Clinic"(id) ON UPDATE CASCADE ON DELETE RESTRICT',
      columns: [2],
      to: CLINIC,
      toColumns: [1],
      onUpdate: 'cascade',
      onDelete: 'restrict'
    })
  },
  { type: 'column-removed', table: TREATMENT, column: wholeTextColumn(3, 'title', true) },
  { type: 'column-added', table: TREATMENT, column: wholeTextColumn(6, 'name', true) },
  {
    type: 'constraint-added',
    table: TREATMENT,
    constraint: {
      oid: OID,
      name: 'Treatment_basePrice_positive_check',
      kind: 'check',
      definition: 'CHECK (("basePrice" >= (0)::numeric))',
      columns: [4],
      columnNames: ['basePrice'],
      deferrable: false,
      deferred: false,
      validated: true,
      enforced: true,
      references: null,
      checkStored: BASE_PRICE_CHECK_STORED,
      noInherit: false,
      backingIndexOid: null,
      backingStored: null
    }
  },
  {
    type: 'index-removed',
    table: TREATMENT,
    index: wholeIndex({
      name: 'Treatment_code_key',
      definition:
        'CREATE UNIQUE INDEX "Treatment_code_key" ON public."Treatment" USING btree (code)',
      unique: true,
      columns: [2]
    })
  },
  {
    type: 'index-added',
    table: TREATMENT,
    index: wholeIndex({
      name: 'Treatment_sku_key',
      definition:
        'CREATE UNIQUE INDEX "Treatment_sku_key" ON public."Treatment" USING btree (code)',
      unique: true,
      columns: [2]
    })
  },
  { type: 'table-added', table: VACCINATION, tableKind: 'table' },
  {
    type: 'constraint-changed',
    table: SUPPLY_ITEM,
    before: wholeConstraint({
      name: 'supply_item_pkey',
      kind: 'primary-key',
      definition: 'PRIMARY KEY (id)',
      columns: [1]
    }),
    after: wholeConstraint({
      name: 'supply_item_pkey',
      kind: 'primary-key',
      definition: 'PRIMARY KEY ("clinicId", id)',
      columns: [2, 1]
    }),
    fields: ['definition']
  }
];

describePostgres(
  'the Prisma stack',
  () => {
    describe('the snapshot of the base', () => {
      test('reads columns as PostgreSQL holds them', async () => {
        const { connection } = await databaseWith('prisma', 'base.sql');
        const snapshot = await snapshotOf(connection);
        const names = [
          'public.Pet.id',
          'public.Staff.id',
          'public.Owner.id',
          'public.Clinic.createdAt',
          'public.Clinic.updatedAt',
          'public.Appointment.startsAt',
          'public.Clinic.openedOn',
          'public.Staff.active',
          'public.Staff.order',
          'public.supply_item.stockCount',
          'public.Pet.weightKg',
          'public.Treatment.taxRate',
          'public.Treatment.basePrice',
          'public.Owner.phone',
          'public.Staff.languages',
          'public.Owner.preferences',
          'public.Pet.photo',
          'public.Staff.email',
          'public.Staff.role',
          'public.Pet.allergies',
          'public.supply_item.clinicId',
          'billing.Invoice.number'
        ];

        const facts = factsOf(snapshot, names, columnFact);

        // Each as type | notNull | default | identity | generated | collation
        expect(facts).toEqual({
          'public.Pet.id': 'text | true | null | null | null | null',
          'public.Staff.id': `integer | true | nextval('public."Staff_id_seq"'::regclass) | null | null | null`,
          'public.Owner.id': 'uuid | true | gen_random_uuid() | null | null | null',
          'public.Clinic.createdAt':
            'timestamp(3) without time zone | true | CURRENT_TIMESTAMP | null | null | null',
          'public.Clinic.updatedAt':
            'timestamp(3) without time zone | true | null | null | null | null',
          'public.Appointment.startsAt':
            'timestamp(6) with time zone | true | null | null | null | null',
          'public.Clinic.openedOn': 'date | true | null | null | null | null',
          'public.Staff.active': 'boolean | true | false | null | null | null',
          'public.Staff.order': 'integer | true | 0 | null | null | null',
          'public.supply_item.stockCount': 'bigint | true | 0 | null | null | null',
          'public.Pet.weightKg': 'double precision | false | null | null | null | null',
          'public.Treatment.taxRate': 'numeric(65,30) | true | 0 | null | null | null',
          'public.Treatment.basePrice': 'numeric(10,2) | true | null | null | null | null',
          'public.Owner.phone': 'character varying(32) | false | null | null | null | null',
          'public.Staff.languages': 'text[] | false | ARRAY[]::text[] | null | null | null',
          'public.Owner.preferences': `jsonb | true | '{}'::jsonb | null | null | null`,
          'public.Pet.photo': 'bytea | false | null | null | null | null',
          'public.Staff.email': 'public.citext | true | null | null | null | null',
          'public.Staff.role': `public."StaffRole" | true | 'VET'::public."StaffRole" | null | null | null`,
          'public.Pet.allergies':
            'public."Allergen"[] | false | ARRAY[]::public."Allergen"[] | null | null | null',
          'public.supply_item.clinicId': 'text | true | null | null | null | null',
          'billing.Invoice.number': 'integer | true | null | null | null | null'
        });
      });

      test('reads primary keys, the composite one included, and the check', async () => {
        const { connection } = await databaseWith('prisma', 'base.sql');
        const names = [
          'public.Pet.Pet_pkey',
          'public.Staff.Staff_pkey',
          'public.Owner.Owner_pkey',
          'public.AppointmentTreatment.AppointmentTreatment_pkey',
          'public._PetToTag._PetToTag_AB_pkey',
          'public.Appointment.Appointment_endsAt_after_startsAt_check'
        ];

        const facts = factsOf(await snapshotOf(connection), names, constraintFact);

        // Each as kind | columns | referenced table | referenced columns | on update | on delete |
        // definition
        expect(facts).toEqual({
          'public.Pet.Pet_pkey': 'primary-key | 1 | null | null | null | null | PRIMARY KEY (id)',
          'public.Staff.Staff_pkey':
            'primary-key | 1 | null | null | null | null | PRIMARY KEY (id)',
          'public.Owner.Owner_pkey':
            'primary-key | 1 | null | null | null | null | PRIMARY KEY (id)',
          'public.AppointmentTreatment.AppointmentTreatment_pkey':
            'primary-key | 1,2 | null | null | null | null | PRIMARY KEY ("appointmentId", "treatmentId")',
          'public._PetToTag._PetToTag_AB_pkey':
            'primary-key | 1,2 | null | null | null | null | PRIMARY KEY ("A", "B")',
          'public.Appointment.Appointment_endsAt_after_startsAt_check':
            'check | 5,4 | null | null | null | null | CHECK (("endsAt" > "startsAt"))'
        });
      });

      test('reads Prisma’s uniques as unique indexes, single and composite', async () => {
        const { connection } = await databaseWith('prisma', 'base.sql');
        const names = [
          'public.Clinic.Clinic_slug_key',
          'public.Staff.Staff_clinicId_name_key',
          'billing.Invoice.Invoice_number_key'
        ];

        const facts = factsOf(await snapshotOf(connection), names, indexFact);

        // Each as unique | method | columns | definition
        expect(facts).toEqual({
          'public.Clinic.Clinic_slug_key':
            'true | btree | 3 | CREATE UNIQUE INDEX "Clinic_slug_key" ON public."Clinic" USING btree (slug)',
          'public.Staff.Staff_clinicId_name_key':
            'true | btree | 2,4 | CREATE UNIQUE INDEX "Staff_clinicId_name_key" ON public."Staff" USING btree ("clinicId", name)',
          'billing.Invoice.Invoice_number_key':
            'true | btree | 4 | CREATE UNIQUE INDEX "Invoice_number_key" ON billing."Invoice" USING btree (number)'
        });
      });

      test('reads each action of a foreign key, the self-reference and the composite one', async () => {
        const { connection } = await databaseWith('prisma', 'base.sql');
        const names = [
          'public.Pet.Pet_ownerId_fkey',
          'public.Pet.Pet_motherId_fkey',
          'public.Appointment.Appointment_petId_fkey',
          'public.Prescription.Prescription_appointmentId_treatmentId_fkey',
          'billing.Invoice.Invoice_appointmentId_fkey',
          'billing.Payment.Payment_invoiceId_fkey',
          'public._PetToTag._PetToTag_B_fkey'
        ];

        const facts = factsOf(await snapshotOf(connection), names, constraintFact);

        // Each as kind | columns | referenced table | referenced columns | on update | on delete |
        // definition
        expect(facts).toEqual({
          'public.Pet.Pet_ownerId_fkey':
            'foreign-key | 2 | public.Owner | 1 | cascade | restrict | FOREIGN KEY ("ownerId") REFERENCES public."Owner"(id) ON UPDATE CASCADE ON DELETE RESTRICT',
          'public.Pet.Pet_motherId_fkey':
            'foreign-key | 4 | public.Pet | 1 | cascade | set null | FOREIGN KEY ("motherId") REFERENCES public."Pet"(id) ON UPDATE CASCADE ON DELETE SET NULL',
          'public.Appointment.Appointment_petId_fkey':
            'foreign-key | 2 | public.Pet | 1 | cascade | cascade | FOREIGN KEY ("petId") REFERENCES public."Pet"(id) ON UPDATE CASCADE ON DELETE CASCADE',
          'public.Prescription.Prescription_appointmentId_treatmentId_fkey':
            'foreign-key | 2,3 | public.AppointmentTreatment | 1,2 | cascade | restrict | FOREIGN KEY ("appointmentId", "treatmentId") REFERENCES public."AppointmentTreatment"("appointmentId", "treatmentId") ON UPDATE CASCADE ON DELETE RESTRICT',
          'billing.Invoice.Invoice_appointmentId_fkey':
            'foreign-key | 3 | public.Appointment | 1 | cascade | set null | FOREIGN KEY ("appointmentId") REFERENCES public."Appointment"(id) ON UPDATE CASCADE ON DELETE SET NULL',
          'billing.Payment.Payment_invoiceId_fkey':
            'foreign-key | 2 | billing.Invoice | 1 | cascade | cascade | FOREIGN KEY ("invoiceId") REFERENCES billing."Invoice"(id) ON UPDATE CASCADE ON DELETE CASCADE',
          'public._PetToTag._PetToTag_B_fkey':
            'foreign-key | 2 | public.Tag | 1 | cascade | cascade | FOREIGN KEY ("B") REFERENCES public."Tag"(id) ON UPDATE CASCADE ON DELETE CASCADE'
        });
      });

      test('reads indexes: descending, trigram, partial, on an expression, many-to-many', async () => {
        const { connection } = await databaseWith('prisma', 'base.sql');
        const names = [
          'public.Staff.Staff_clinicId_role_idx',
          'public.Pet.Pet_createdAt_idx',
          'public.Owner.Owner_fullName_trgm_idx',
          'public.Owner.Owner_phone_active_idx',
          'public.Owner.Owner_email_lower_idx',
          'public._PetToTag._PetToTag_B_index'
        ];

        const facts = factsOf(await snapshotOf(connection), names, indexFact);

        // Each as unique | method | columns (0 for an expression) | definition
        expect(facts).toEqual({
          'public.Staff.Staff_clinicId_role_idx':
            'false | btree | 2,5 | CREATE INDEX "Staff_clinicId_role_idx" ON public."Staff" USING btree ("clinicId", role)',
          'public.Pet.Pet_createdAt_idx':
            'false | btree | 12 | CREATE INDEX "Pet_createdAt_idx" ON public."Pet" USING btree ("createdAt" DESC)',
          'public.Owner.Owner_fullName_trgm_idx':
            'false | gin | 3 | CREATE INDEX "Owner_fullName_trgm_idx" ON public."Owner" USING gin ("fullName" public.gin_trgm_ops)',
          'public.Owner.Owner_phone_active_idx':
            'false | btree | 4 | CREATE INDEX "Owner_phone_active_idx" ON public."Owner" USING btree (phone) WHERE ("deletedAt" IS NULL)',
          'public.Owner.Owner_email_lower_idx':
            'false | btree | 0 | CREATE INDEX "Owner_email_lower_idx" ON public."Owner" USING btree (lower(email))',
          'public._PetToTag._PetToTag_B_index':
            'false | btree | 2 | CREATE INDEX "_PetToTag_B_index" ON public."_PetToTag" USING btree ("B")'
        });
      });

      test('reads the stored form of an index’s expression and condition', async () => {
        const { connection } = await databaseWith('prisma', 'base.sql');
        const names = [
          'public.Owner.Owner_phone_active_idx',
          'public.Owner.Owner_email_lower_idx',
          'public.Staff.Staff_clinicId_role_idx'
        ];

        const facts = factsOf(await snapshotOf(connection), names, storedIndexFact);

        // Each as expressions | WHERE condition, both stored; null for an index with neither
        expect<unknown>(facts).toEqual(
          onServer(connection, {
            'public.Owner.Owner_phone_active_idx':
              'null | {NULLTEST :arg {VAR :varno 1 :varattno 6 :vartype 1114 :vartypmod 3 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 6 } :nulltesttype 0 :argisrow false }',
            'public.Owner.Owner_email_lower_idx':
              '({FUNCEXPR :funcid 870 :funcresulttype 25 :funcretset false :funcvariadic false :funcformat 0 :funccollid 100 :inputcollid 100 :args ({VAR :varno 1 :varattno 2 :vartype 25 :vartypmod -1 :varcollid 100 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 2 }) }) | null',
            'public.Staff.Staff_clinicId_role_idx': 'null | null'
          })
        );
      });

      test('reads the stored form of a check and the index behind a key', async () => {
        const { connection } = await databaseWith('prisma', 'base.sql');
        const names = [
          'public.Appointment.Appointment_endsAt_after_startsAt_check',
          'public.Pet.Pet_pkey',
          'public.Pet.Pet_ownerId_fkey'
        ];

        const facts = factsOf(await snapshotOf(connection), names, storedConstraintFact);

        // Each as the check's stored expression | whether the key has an index behind it
        expect<unknown>(facts).toEqual(
          onServer(connection, {
            'public.Appointment.Appointment_endsAt_after_startsAt_check':
              '{OPEXPR :opno 1324 :opfuncid 1157 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 5 :vartype 1184 :vartypmod 6 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 5 } {VAR :varno 1 :varattno 4 :vartype 1184 :vartypmod 6 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 4 }) } | none',
            'public.Pet.Pet_pkey': 'null | an index',
            'public.Pet.Pet_ownerId_fkey': 'null | none'
          })
        );
      });

      test('reads the four enum types with their labels in order', async () => {
        const { connection } = await databaseWith('prisma', 'base.sql');

        const labels = enumLabels(await snapshotOf(connection));

        expect(labels).toEqual({
          'public.Allergen': ['Pollen', 'Beef', 'Flea bite', 'Chicken & rice'],
          'public.AppointmentStatus': ['BOOKED', 'CHECKED_IN', 'DONE', 'CANCELLED'],
          'public.Species': ['DOG', 'CAT', 'BIRD', 'REPTILE'],
          'public.StaffRole': ['VET', 'NURSE', 'RECEPTIONIST']
        });
      });
    });

    describe('a database read twice', () => {
      test('shows no change after the migration', async () => {
        const { connection } = await databaseWith('prisma', 'base.sql', 'migration.sql');

        const first = await snapshotOf(connection);
        const second = await snapshotOf(connection);

        expect(diffSnapshots(first, second, { sameDatabase: true })).toEqual([]);
      });
    });

    describe('two databases made from the same SQL', () => {
      test('show no difference after the migration', async () => {
        const one = await databaseWith('prisma', 'base.sql', 'migration.sql');
        const other = await databaseWith('prisma', 'base.sql', 'migration.sql');

        const changes = changesAcross(
          await snapshotOf(one.connection),
          await snapshotOf(other.connection)
        );

        expect(changes).toEqual([]);
      });
    });

    describe('the migration', () => {
      test('is told exactly, by PostgreSQL’s ids, in the database it ran in', async () => {
        const { connection, sql } = await databaseWith('prisma', 'base.sql');
        const before = await snapshotOf(connection);
        await sql.query(stackSql('prisma', 'migration.sql'));
        const after = await snapshotOf(connection);

        const changes = diffSnapshots(before, after, { sameDatabase: true });

        // Typed as unknown so the expected list may hold matchers where a field is an oid; the
        // stored forms of both are parsed, so a form that holds an oid is matched by its structure
        expect<unknown>(parsedForms(changes)).toEqual(
          parsedForms(onServer(connection, MIGRATION_BY_IDS))
        );
      });

      test('is told by name across a database at the base and one with the migration run', async () => {
        const base = await databaseWith('prisma', 'base.sql');
        const migrated = await databaseWith('prisma', 'base.sql', 'migration.sql');

        // What differs in each change is held by `compare.integration.spec.ts`, one part at a time
        const changes = withoutDifferences(
          changesAcross(await snapshotOf(base.connection), await snapshotOf(migrated.connection))
        );

        expect<unknown>(parsedForms(changes)).toEqual(
          parsedForms(onServer(base.connection, MIGRATION_BY_NAME))
        );
      });
    });

    describe('a label left out of an enum type', () => {
      test('is told as removed across two databases, as PostgreSQL cannot drop one in place', async () => {
        const base = await databaseWith('prisma', 'base.sql');
        const original = stackSql('prisma', 'base.sql');
        const without = original.replace("'Pollen', 'Beef', ", "'Pollen', ");
        const other = await freshDatabase();
        await other.sql.query(without);

        const changes = changesAcross(
          await snapshotOf(base.connection),
          await snapshotOf(other.connection)
        );

        // The replacement found the label, or the two databases would be alike
        expect(without).not.toBe(original);
        expect(changes).toEqual([
          {
            type: 'enum-label-removed',
            enumType: { namespace: 'public', name: 'Allergen' },
            label: 'Beef',
            index: 1
          }
        ]);
      });
    });
  },
  { versions: 'every' }
);

// The snapshot against the catalog's own listing, on every major
describePostgres(
  'the Prisma stack, against the catalog',
  () => {
    describe('the base', () => {
      test('holds every table, column, constraint, index and enum the catalog holds', async () => {
        const { connection, sql } = await databaseWith('prisma', 'base.sql');

        const listing = listingOf(await snapshotOf(connection));

        expect(listing).toEqual(await catalogListing(sql, ['public._prisma_migrations']));
        expect({
          tables: listing.tables,
          columns: listing.columns.length,
          constraints: listing.constraints.length,
          indexes: listing.indexes.length,
          enums: listing.enums.length
        }).toEqual({
          tables: [
            'billing.Invoice',
            'billing.Payment',
            'public.Appointment',
            'public.AppointmentTreatment',
            'public.Clinic',
            'public.Coupon',
            'public.Note',
            'public.Owner',
            'public.Pet',
            'public.Prescription',
            'public.Staff',
            'public.Tag',
            'public.Treatment',
            'public._PetToTag',
            'public.supply_item'
          ],
          columns: 82,
          constraints: 33,
          indexes: 20,
          enums: 4
        });
      });
    });

    describe('after the migration', () => {
      test('holds every table, column, constraint, index and enum the catalog holds', async () => {
        const { connection, sql } = await databaseWith('prisma', 'base.sql', 'migration.sql');

        const listing = listingOf(await snapshotOf(connection));

        expect(listing).toEqual(await catalogListing(sql, ['public._prisma_migrations']));
        expect({
          tables: listing.tables.length,
          columns: listing.columns.length,
          constraints: listing.constraints.length,
          indexes: listing.indexes.length,
          enums: listing.enums.length
        }).toEqual({ tables: 15, columns: 84, constraints: 34, indexes: 20, enums: 5 });
      });
    });
  },
  { versions: 'every' }
);
