// The Rails stack: a public library's schema written as Active Record's migrations write it
// (src/test/stacks/rails/base.sql), and a pull request's migration on it (migration.sql), read as
// snapshots from the run's PostgreSQL and compared: what the snapshot holds of the schema, that
// the same database or the same SQL shows no difference, and what the migration did, told by
// PostgreSQL's ids in one database and by name across two

import { describe, expect, test } from 'bun:test';

import { describePostgres } from '@bfloo/test-harness';

import type { SnapshotTable } from '../snapshot/types.ts';
import { onServer, parsedForms } from '../test/node-trees.fixtures.ts';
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
  wholeIndex
} from '../test/stacks.fixtures.ts';
import { changesAcross, withoutDifferences } from './across.fixtures.ts';
import { diffSnapshots } from './compare.ts';

// The table public.authors
const AUTHORS = { namespace: 'public', name: 'authors' };
// The table public.books
const BOOKS = { namespace: 'public', name: 'books' };
// The table public.books_subjects, which the migration adds
const BOOKS_SUBJECTS = { namespace: 'public', name: 'books_subjects' };
// The table public.branches
const BRANCHES = { namespace: 'public', name: 'branches' };
// The table public.copies
const COPIES = { namespace: 'public', name: 'copies' };
// The table public.events
const EVENTS = { namespace: 'public', name: 'events' };
// The table public.fines
const FINES = { namespace: 'public', name: 'fines' };
// The table public.holds
const HOLDS = { namespace: 'public', name: 'holds' };
// The table public.loans
const LOANS = { namespace: 'public', name: 'loans' };
// The table public.members, which the migration renames
const MEMBERS = { namespace: 'public', name: 'members' };
// The table public.patrons, the later name of members
const PATRONS = { namespace: 'public', name: 'patrons' };
// The table public.notices, which the migration moves to the archive schema
const NOTICES = { namespace: 'public', name: 'notices' };
// The table archive.notices, where the migration moves it
const ARCHIVE_NOTICES = { namespace: 'archive', name: 'notices' };
// The table archive.retired_copies, which the migration drops
const RETIRED_COPIES = { namespace: 'archive', name: 'retired_copies' };
// The table public.reservations, which the migration adds
const RESERVATIONS = { namespace: 'public', name: 'reservations' };
// The table public.sign_ups
const SIGN_UPS = { namespace: 'public', name: 'sign_ups' };
// The table public.subjects
const SUBJECTS = { namespace: 'public', name: 'subjects' };

// The stored form of the check `renewals >= 0` on public.loans, which holds no oid of a user-made
// object and whose every byte is below 128 (as of 2026-11-12, PostgreSQL 16)
const RENEWALS_CHECK_STORED =
  '{OPEXPR :opno 525 :opfuncid 150 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 8 :vartype 23 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 8 } {CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false  :constvalue 4 [ 0 0 0 0 0 0 0 0 ]}) }';

// The stored form of the check `amount >= 0` on public.fines, on the same terms
const AMOUNT_CHECK_STORED =
  '{OPEXPR :opno 1757 :opfuncid 1721 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 4 :vartype 1700 :vartypmod 655366 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 4 } {FUNCEXPR :funcid 1740 :funcresulttype 1700 :funcretset false :funcvariadic false :funcformat 2 :funccollid 0 :inputcollid 0 :args ({CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false  :constvalue 4 [ 0 0 0 0 0 0 0 0 ]}) }) }';

// The stored form of the check `price >= 0` on public.books, on the same terms
const PRICE_CHECK_STORED =
  '{OPEXPR :opno 1757 :opfuncid 1721 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 7 :vartype 1700 :vartypmod 655366 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 7 } {FUNCEXPR :funcid 1740 :funcresulttype 1700 :funcretset false :funcvariadic false :funcformat 2 :funccollid 0 :inputcollid 0 :args ({CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false  :constvalue 4 [ 0 0 0 0 0 0 0 0 ]}) }) }';

// The stored form of the check `capacity > 0` on public.events, on the same terms
const CAPACITY_CHECK_STORED =
  '{OPEXPR :opno 521 :opfuncid 147 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 7 :vartype 23 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 7 } {CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false  :constvalue 4 [ 0 0 0 0 0 0 0 0 ]}) }';

// The stored form of the default `'en'` of the column public.books.language: bytes below 128, and
// no oid of a user-made object
const LANGUAGE_DEFAULT_STORED =
  '{CONST :consttype 1043 :consttypmod -1 :constcollid 100 :constlen -1 :constbyval false :constisnull false  :constvalue 6 [ 24 0 0 0 101 110 ]}';

// The stored generation expression of public.books.title_lower at the base, `lower(title)`: bytes
// below 128, and no oid of a user-made object
const TITLE_LOWER_STORED =
  '{RELABELTYPE :arg {FUNCEXPR :funcid 870 :funcresulttype 25 :funcretset false :funcvariadic false :funcformat 0 :funccollid 100 :inputcollid 100 :args ({RELABELTYPE :arg {VAR :varno 1 :varattno 2 :vartype 1043 :vartypmod -1 :varcollid 100 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 2 } :resulttype 25 :resulttypmod -1 :resultcollid 100 :relabelformat 2 }) } :resulttype 1043 :resulttypmod -1 :resultcollid 100 :relabelformat 2 }';

// The stored generation expression of public.books.title_lower after the migration,
// `lower(btrim(title))`, on the same terms
const TITLE_LOWER_TRIMMED_STORED =
  '{RELABELTYPE :arg {FUNCEXPR :funcid 870 :funcresulttype 25 :funcretset false :funcvariadic false :funcformat 0 :funccollid 100 :inputcollid 100 :args ({FUNCEXPR :funcid 885 :funcresulttype 25 :funcretset false :funcvariadic false :funcformat 0 :funccollid 100 :inputcollid 100 :args ({RELABELTYPE :arg {VAR :varno 1 :varattno 2 :vartype 1043 :vartypmod -1 :varcollid 100 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 2 } :resulttype 25 :resulttypmod -1 :resultcollid 100 :relabelformat 2 }) }) } :resulttype 1043 :resulttypmod -1 :resultcollid 100 :relabelformat 2 }';

// The stored condition of index_books_on_isbn at the base, `isbn IS NOT NULL`, on the same terms
const ISBN_PRESENT_STORED =
  '{NULLTEST :arg {VAR :varno 1 :varattno 3 :vartype 1043 :vartypmod 17 :varcollid 100 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 3 } :nulltesttype 1 :argisrow false }';

// The stored condition of index_books_on_isbn after the migration, `isbn IS NOT NULL AND isbn <>
// ''`: the empty text holds the byte 16, below 128
const ISBN_NOT_EMPTY_STORED =
  '{BOOLEXPR :boolop and :args ({NULLTEST :arg {VAR :varno 1 :varattno 3 :vartype 1043 :vartypmod 17 :varcollid 100 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 3 } :nulltesttype 1 :argisrow false } {OPEXPR :opno 531 :opfuncid 157 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 100 :args ({RELABELTYPE :arg {VAR :varno 1 :varattno 3 :vartype 1043 :vartypmod 17 :varcollid 100 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 3 } :resulttype 25 :resulttypmod -1 :resultcollid 100 :relabelformat 2 } {CONST :consttype 25 :consttypmod -1 :constcollid 100 :constlen -1 :constbyval false :constisnull false  :constvalue 4 [ 16 0 0 0 ]}) }) }';

// The stored forms below are structures, as `parsedForms` makes them of the strings the snapshot
// keeps, and each matcher stands for what a run's database decides or what only the shape is
// pinned of: the id of an object the stack made, or the node of a column's variable. The snapshot
// reads each byte modulo 256, as PostgreSQL prints it signed on x86-64 and unsigned on arm64 (as
// of 2026-12-10)

// The variable of a column, whichever column and major
const COLUMN_VARIABLE = expect.objectContaining({ tag: 'VAR' });

// The integer constant 1000 as a constant of the type 23 holds it: the byte 232 and the byte 3,
// then the six that fill the datum
const THOUSAND = expect.objectContaining({
  tag: 'CONST',
  fields: expect.objectContaining({
    consttype: 23,
    constvalue: [232, 3, 0, 0, 0, 0, 0, 0]
  })
});

// The stored form of the check `amount < 1000` (NOT VALID) on public.fines: numeric's `<` (the
// operator 1754) over the column and the constant 1000 made a numeric by the function 1740
const AMOUNT_LIMIT_EXPRESSION_STORED = expect.objectContaining({
  tag: 'OPEXPR',
  fields: expect.objectContaining({
    opno: 1754,
    args: [
      COLUMN_VARIABLE,
      expect.objectContaining({
        tag: 'FUNCEXPR',
        fields: expect.objectContaining({ funcid: 1740, args: [THOUSAND] })
      })
    ]
  })
});

// The stored form of the default nextval of a bigserial id (the function 1574) on the sequence's
// oid as a regclass constant (the type 2205), which differs from one run's database to the next
const SERIAL_DEFAULT_STORED = expect.objectContaining({
  tag: 'FUNCEXPR',
  fields: expect.objectContaining({
    funcid: 1574,
    args: [
      expect.objectContaining({
        tag: 'CONST',
        fields: expect.objectContaining({ consttype: 2205, constvalue: expect.any(Array) })
      })
    ]
  })
});

// The stored form of the default of an enum column: a constant of the enum type that holds the
// label's oid, both of which differ from one run's database to the next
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

/**
 * Says a column's stored default and stored generation expression, for `factsOf`: what
 * `columnFact` leaves out (as of 2026-11-12 no shared helper says it).
 *
 * @param table - The column's table.
 * @param item - The column's name.
 * @returns `default as stored | generation expression as stored`, `null` for none; `undefined` for
 *   no such column.
 */
function storedColumnFact(table: SnapshotTable, item: string) {
  const c = table.columns.find((column) => column.name === item);
  return c && `${c.defaultStored} | ${c.generatedStored}`;
}

// The migration told by PostgreSQL's ids, in the diff's order (the enum changes first, then by
// the later name of the table, a removed table by its earlier one); a table moved, renamed or
// added keeps its own parts out of the list, a column renamed is told from one dropped and
// added, a constraint dropped and added again as the same rule is one `constraint-made-again`, and
// a constraint or an index dropped and made again under its name with other words is one change
// that holds it before and after (a generated column made again is a removal and an addition, as
// PostgreSQL changes none in place); a collation and a foreign key's deferrability are changed in
// place and told as fields. Nothing is told for the index dropped and made again unchanged, the
// default set to the value it has, the index of copies.barcode that its type change rebuilt, or the
// column holds.state moved to the made-again enum type
const MIGRATION_BY_IDS = [
  {
    type: 'enum-renamed',
    before: { namespace: 'public', name: 'copy_condition' },
    after: { namespace: 'public', name: 'copy_state' }
  },
  {
    type: 'enum-label-renamed',
    enumType: { namespace: 'public', name: 'copy_state' },
    oid: OID,
    before: 'worn',
    after: 'poor'
  },
  {
    type: 'enum-label-removed',
    enumType: { namespace: 'public', name: 'hold_state' },
    label: 'expired',
    index: 2
  },
  {
    type: 'enum-label-added',
    enumType: { namespace: 'public', name: 'loan_status' },
    label: 'overdue',
    index: 1,
    precededBy: 'active'
  },
  {
    type: 'enum-added',
    enumType: { namespace: 'public', name: 'reservation_status' },
    labels: ['requested', 'confirmed', 'cancelled']
  },
  { type: 'table-moved', before: NOTICES, after: ARCHIVE_NOTICES },
  { type: 'table-removed', table: RETIRED_COPIES, tableKind: 'table' },
  { type: 'column-renamed', table: AUTHORS, attnum: 2, before: 'name', after: 'full_name' },
  {
    type: 'index-renamed',
    table: AUTHORS,
    oid: OID,
    before: 'index_authors_on_name',
    after: 'index_authors_on_full_name'
  },
  {
    type: 'column-changed',
    table: BOOKS,
    column: { name: 'pages' },
    fields: { type: { before: 'integer', after: 'bigint' } },
    notNull: false
  },
  {
    type: 'column-removed',
    table: BOOKS,
    column: wholeColumn({
      attnum: 6,
      name: 'rating',
      type: 'double precision',
      notNull: false,
      typeOid: 701,
      collationOid: 0
    })
  },
  {
    type: 'column-removed',
    table: BOOKS,
    column: wholeColumn({
      attnum: 11,
      name: 'title_lower',
      type: 'character varying',
      notNull: false,
      typeOid: 1043,
      collationOid: 100,
      generated: 'lower((title)::text)',
      generatedStored: TITLE_LOWER_STORED
    })
  },
  {
    type: 'column-added',
    table: BOOKS,
    column: wholeColumn({
      attnum: 14,
      name: 'language',
      type: 'character varying',
      notNull: true,
      default: `'en'::character varying`,
      typeOid: 1043,
      collationOid: 100,
      defaultStored: LANGUAGE_DEFAULT_STORED
    })
  },
  {
    type: 'column-added',
    table: BOOKS,
    column: wholeColumn({
      attnum: 15,
      name: 'title_lower',
      type: 'character varying',
      notNull: false,
      typeOid: 1043,
      collationOid: 100,
      generated: 'lower(btrim((title)::text))',
      generatedStored: TITLE_LOWER_TRIMMED_STORED
    })
  },
  {
    type: 'constraint-added',
    table: BOOKS,
    constraint: wholeConstraint({
      name: 'chk_rails_0a1b2c3d4e',
      kind: 'check',
      definition: 'CHECK ((price >= (0)::numeric))',
      columns: [7],
      checkStored: PRICE_CHECK_STORED
    })
  },
  {
    type: 'index-changed',
    table: BOOKS,
    before: wholeIndex({
      name: 'index_books_on_isbn',
      definition:
        'CREATE UNIQUE INDEX index_books_on_isbn ON public.books USING btree (isbn) WHERE (isbn IS NOT NULL)',
      unique: true,
      columns: [3],
      predicateStored: ISBN_PRESENT_STORED
    }),
    after: wholeIndex({
      name: 'index_books_on_isbn',
      definition:
        "CREATE UNIQUE INDEX index_books_on_isbn ON public.books USING btree (isbn) WHERE ((isbn IS NOT NULL) AND ((isbn)::text <> ''::text))",
      unique: true,
      columns: [3],
      predicateStored: ISBN_NOT_EMPTY_STORED
    }),
    fields: ['predicate']
  },
  {
    type: 'index-removed',
    table: BOOKS,
    index: wholeIndex({
      name: 'index_books_on_title',
      definition:
        'CREATE INDEX index_books_on_title ON public.books USING btree (title varchar_pattern_ops)',
      unique: false,
      columns: [2]
    })
  },
  { type: 'table-added', table: BOOKS_SUBJECTS, tableKind: 'table' },
  {
    type: 'column-changed',
    table: BRANCHES,
    column: { name: 'opened_on' },
    fields: { notNull: { before: false, after: true } }
  },
  {
    type: 'column-added',
    table: BRANCHES,
    column: wholeColumn({
      attnum: 8,
      name: 'phone',
      type: 'character varying',
      notNull: false,
      typeOid: 1043,
      collationOid: 100
    })
  },
  {
    type: 'column-removed',
    table: COPIES,
    column: wholeColumn({
      attnum: 3,
      name: 'branch_id',
      type: 'bigint',
      notNull: false,
      typeOid: 20,
      collationOid: 0
    })
  },
  {
    type: 'column-changed',
    table: COPIES,
    column: { name: 'barcode' },
    fields: { type: { before: 'character varying', after: 'character varying(32)' } },
    notNull: true
  },
  {
    type: 'column-changed',
    table: COPIES,
    column: { name: 'loan_days' },
    fields: { default: { before: null, after: '21' } }
  },
  // By hand in the migration: a foreign key dropped and added again as it was, which checked its
  // rows again all the same
  {
    type: 'constraint-made-again',
    table: COPIES,
    before: wholeForeignKey({
      name: 'fk_rails_2b3c4d5e6f',
      definition: 'FOREIGN KEY (book_id) REFERENCES public.books(id)',
      columns: [2],
      to: BOOKS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action'
    }),
    after: wholeForeignKey({
      name: 'fk_rails_2b3c4d5e6f',
      definition: 'FOREIGN KEY (book_id) REFERENCES public.books(id)',
      columns: [2],
      to: BOOKS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action'
    })
  },
  {
    type: 'constraint-removed',
    table: COPIES,
    constraint: wholeForeignKey({
      name: 'fk_rails_3c4d5e6f70',
      definition: 'FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON DELETE SET NULL',
      columns: [3],
      to: BRANCHES,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'set null'
    })
  },
  {
    type: 'index-renamed',
    table: COPIES,
    oid: OID,
    before: 'index_copies_on_book_id',
    after: 'index_copies_on_book'
  },
  {
    type: 'index-removed',
    table: COPIES,
    index: wholeIndex({
      name: 'index_copies_on_branch_id',
      definition: 'CREATE INDEX index_copies_on_branch_id ON public.copies USING btree (branch_id)',
      unique: false,
      columns: [3]
    })
  },
  {
    type: 'column-changed',
    table: EVENTS,
    column: { name: 'capacity' },
    fields: { notNull: { before: true, after: false } }
  },
  {
    type: 'constraint-added',
    table: EVENTS,
    constraint: wholeConstraint({
      name: 'events_capacity_positive',
      kind: 'check',
      definition: 'CHECK ((capacity > 0))',
      columns: [7],
      checkStored: CAPACITY_CHECK_STORED
    })
  },
  {
    type: 'constraint-added',
    table: EVENTS,
    constraint: wholeForeignKey({
      name: 'fk_rails_9a8b7c6d5e',
      definition: 'FOREIGN KEY (host_id) REFERENCES public.patrons(id)',
      columns: [3],
      to: PATRONS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action'
    })
  },
  {
    type: 'column-changed',
    table: FINES,
    column: { name: 'amount' },
    fields: { default: { before: '0.0', after: null } }
  },
  {
    type: 'constraint-changed',
    table: FINES,
    before: wholeConstraint({
      name: 'chk_rails_5d7b1c9e02',
      kind: 'check',
      definition: 'CHECK ((amount < (1000)::numeric)) NOT VALID',
      columns: [4],
      validated: false,
      checkStored: AMOUNT_LIMIT_EXPRESSION_STORED
    }),
    after: wholeConstraint({
      name: 'chk_rails_5d7b1c9e02',
      kind: 'check',
      definition: 'CHECK ((amount < (1000)::numeric))',
      columns: [4],
      checkStored: AMOUNT_LIMIT_EXPRESSION_STORED
    }),
    fields: ['validated']
  },
  {
    type: 'constraint-changed',
    table: FINES,
    before: wholeForeignKey({
      name: 'fk_rails_708192a3b4',
      definition: 'FOREIGN KEY (loan_id) REFERENCES public.loans(id) NOT VALID',
      columns: [2],
      to: LOANS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action',
      validated: false
    }),
    after: wholeForeignKey({
      name: 'fk_rails_708192a3b4',
      definition: 'FOREIGN KEY (loan_id) REFERENCES public.loans(id)',
      columns: [2],
      to: LOANS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action'
    }),
    fields: ['validated']
  },
  {
    type: 'constraint-changed',
    table: HOLDS,
    before: wholeForeignKey({
      name: 'fk_rails_5e6f708192',
      definition: 'FOREIGN KEY (member_id) REFERENCES public.members(id) ON DELETE CASCADE',
      columns: [2],
      to: MEMBERS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'cascade'
    }),
    after: wholeForeignKey({
      name: 'fk_rails_5e6f708192',
      definition: 'FOREIGN KEY (member_id) REFERENCES public.patrons(id) ON DELETE RESTRICT',
      columns: [2],
      to: PATRONS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'restrict'
    }),
    fields: ['onDelete']
  },
  {
    type: 'index-added',
    table: HOLDS,
    index: wholeIndex({
      name: 'index_holds_on_state',
      definition: 'CREATE INDEX index_holds_on_state ON public.holds USING btree (state)',
      unique: false,
      columns: [4]
    })
  },
  {
    type: 'column-changed',
    table: LOANS,
    column: { name: 'renewals' },
    fields: { default: { before: '0', after: '1' } }
  },
  {
    type: 'column-added',
    table: LOANS,
    column: wholeColumn({
      attnum: 11,
      name: 'branch_id',
      type: 'bigint',
      notNull: false,
      typeOid: 20,
      collationOid: 0
    })
  },
  {
    type: 'constraint-removed',
    table: LOANS,
    constraint: wholeConstraint({
      name: 'chk_rails_b1c4e8f2a0',
      kind: 'check',
      definition: 'CHECK ((renewals >= 0))',
      columns: [8],
      checkStored: RENEWALS_CHECK_STORED
    })
  },
  {
    type: 'constraint-added',
    table: LOANS,
    constraint: wholeForeignKey({
      name: 'fk_rails_f1e2d3c4b5',
      definition: 'FOREIGN KEY (branch_id) REFERENCES public.branches(id)',
      columns: [11],
      to: BRANCHES,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action'
    })
  },
  {
    type: 'index-added',
    table: LOANS,
    index: wholeIndex({
      name: 'index_loans_on_branch_id',
      definition: 'CREATE INDEX index_loans_on_branch_id ON public.loans USING btree (branch_id)',
      unique: false,
      columns: [11]
    })
  },
  {
    type: 'index-changed',
    table: LOANS,
    before: wholeIndex({
      name: 'index_loans_on_copy_id',
      definition:
        'CREATE INDEX index_loans_on_copy_id ON public.loans USING btree (copy_id) INCLUDE (due_on)',
      unique: false,
      columns: [3],
      includes: [6]
    }),
    after: wholeIndex({
      name: 'index_loans_on_copy_id',
      definition:
        'CREATE INDEX index_loans_on_copy_id ON public.loans USING btree (copy_id) INCLUDE (due_on, status)',
      unique: false,
      columns: [3],
      includes: [6, 4]
    }),
    fields: ['includes']
  },
  {
    type: 'index-changed',
    table: LOANS,
    before: wholeIndex({
      name: 'index_loans_on_member_id_and_status',
      definition:
        'CREATE INDEX index_loans_on_member_id_and_status ON public.loans USING btree (member_id, status)',
      unique: false,
      columns: [2, 4]
    }),
    after: wholeIndex({
      name: 'index_loans_on_member_id_and_status',
      definition:
        'CREATE INDEX index_loans_on_member_id_and_status ON public.loans USING btree (member_id, status, due_on)',
      unique: false,
      columns: [2, 4, 6]
    }),
    fields: ['columns']
  },
  { type: 'table-renamed', before: MEMBERS, after: PATRONS },
  {
    type: 'column-changed',
    table: PATRONS,
    column: { name: 'sort_name' },
    fields: { collation: { before: '"C"', after: '"POSIX"' } }
  },
  {
    type: 'constraint-renamed',
    table: PATRONS,
    oid: OID,
    before: 'members_pkey',
    after: 'patrons_pkey'
  },
  {
    type: 'index-renamed',
    table: PATRONS,
    oid: OID,
    before: 'index_members_on_card_number',
    after: 'index_patrons_on_card_number'
  },
  {
    type: 'index-renamed',
    table: PATRONS,
    oid: OID,
    before: 'index_members_on_email',
    after: 'index_patrons_on_email'
  },
  { type: 'table-added', table: RESERVATIONS, tableKind: 'table' },
  {
    type: 'constraint-changed',
    table: SIGN_UPS,
    before: wholeForeignKey({
      name: 'fk_rails_a3b4c5d6e7',
      definition:
        'FOREIGN KEY (event_id) REFERENCES public.events(id) DEFERRABLE INITIALLY DEFERRED',
      columns: [1],
      to: EVENTS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action',
      deferrable: true,
      deferred: true
    }),
    after: wholeForeignKey({
      name: 'fk_rails_a3b4c5d6e7',
      definition: 'FOREIGN KEY (event_id) REFERENCES public.events(id)',
      columns: [1],
      to: EVENTS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action'
    }),
    fields: ['deferrable', 'deferred']
  },
  {
    type: 'constraint-removed',
    table: SIGN_UPS,
    constraint: wholeForeignKey({
      name: 'fk_rails_b4c5d6e7f8',
      definition: 'FOREIGN KEY (member_id) REFERENCES public.members(id)',
      columns: [2],
      to: MEMBERS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action'
    })
  },
  {
    type: 'constraint-changed',
    table: SIGN_UPS,
    before: wholeConstraint({
      name: 'sign_ups_pkey',
      kind: 'primary-key',
      definition: 'PRIMARY KEY (event_id, member_id)',
      columns: [1, 2]
    }),
    after: wholeConstraint({
      name: 'sign_ups_pkey',
      kind: 'primary-key',
      definition: 'PRIMARY KEY (event_id, member_id, registered_at)',
      columns: [1, 2, 3]
    }),
    fields: ['columns']
  },
  {
    type: 'index-added',
    table: SUBJECTS,
    index: wholeIndex({
      name: 'index_subjects_on_name',
      definition:
        'CREATE UNIQUE INDEX index_subjects_on_name ON public.subjects USING btree (name)',
      unique: true,
      columns: [2]
    })
  }
];

// The same migration told by name, across a database at the base and another that has the
// migration run: a rename or a move can only be said as a removal and an addition, a type renamed
// is a type removed and added with the column that uses it changed, and a foreign key or a primary
// key kept under its name with other words is a change of its definition. The sign-ups' primary
// key, the foreign keys that point at patrons and the rebuilt indexes (also those rebuilt with
// other included columns or another condition) are told by their printed words alone, and the
// column patrons.sort_name, whose collation changed, is not told as the table is a new name
const MIGRATION_BY_NAME = [
  {
    type: 'enum-removed',
    enumType: { namespace: 'public', name: 'copy_condition' },
    labels: ['new', 'good', 'worn', 'lost']
  },
  {
    type: 'enum-added',
    enumType: { namespace: 'public', name: 'copy_state' },
    labels: ['new', 'good', 'poor', 'lost']
  },
  {
    type: 'enum-label-removed',
    enumType: { namespace: 'public', name: 'hold_state' },
    label: 'expired',
    index: 2
  },
  {
    type: 'enum-label-added',
    enumType: { namespace: 'public', name: 'loan_status' },
    label: 'overdue',
    index: 1,
    precededBy: 'active'
  },
  {
    type: 'enum-added',
    enumType: { namespace: 'public', name: 'reservation_status' },
    labels: ['requested', 'confirmed', 'cancelled']
  },
  { type: 'table-added', table: ARCHIVE_NOTICES, tableKind: 'table' },
  { type: 'table-removed', table: RETIRED_COPIES, tableKind: 'table' },
  {
    type: 'column-added',
    table: AUTHORS,
    column: wholeColumn({
      attnum: 2,
      name: 'full_name',
      type: 'character varying',
      notNull: true,
      typeOid: 1043,
      collationOid: 100
    })
  },
  {
    type: 'column-removed',
    table: AUTHORS,
    column: wholeColumn({
      attnum: 2,
      name: 'name',
      type: 'character varying',
      notNull: true,
      typeOid: 1043,
      collationOid: 100
    })
  },
  {
    type: 'index-added',
    table: AUTHORS,
    index: wholeIndex({
      name: 'index_authors_on_full_name',
      definition:
        'CREATE INDEX index_authors_on_full_name ON public.authors USING btree (full_name)',
      unique: false,
      columns: [2]
    })
  },
  {
    type: 'index-removed',
    table: AUTHORS,
    index: wholeIndex({
      name: 'index_authors_on_name',
      definition: 'CREATE INDEX index_authors_on_name ON public.authors USING btree (name)',
      unique: false,
      columns: [2]
    })
  },
  {
    type: 'column-changed',
    table: BOOKS,
    column: { name: 'pages' },
    fields: { type: { before: 'integer', after: 'bigint' } },
    notNull: false
  },
  {
    type: 'column-removed',
    table: BOOKS,
    column: wholeColumn({
      attnum: 6,
      name: 'rating',
      type: 'double precision',
      notNull: false,
      typeOid: 701,
      collationOid: 0
    })
  },
  {
    type: 'column-added',
    table: BOOKS,
    column: wholeColumn({
      attnum: 14,
      name: 'language',
      type: 'character varying',
      notNull: true,
      default: `'en'::character varying`,
      typeOid: 1043,
      collationOid: 100,
      defaultStored: LANGUAGE_DEFAULT_STORED
    })
  },
  {
    type: 'column-changed',
    table: BOOKS,
    column: { name: 'title_lower' },
    fields: {
      generated: { before: 'lower((title)::text)', after: 'lower(btrim((title)::text))' }
    },
    generation: { kind: 'stored', expression: 'lower(btrim((title)::text))', notNull: false }
  },
  {
    type: 'constraint-added',
    table: BOOKS,
    constraint: wholeConstraint({
      name: 'chk_rails_0a1b2c3d4e',
      kind: 'check',
      definition: 'CHECK ((price >= (0)::numeric))',
      columns: [7],
      checkStored: PRICE_CHECK_STORED
    })
  },
  {
    type: 'index-changed',
    table: BOOKS,
    before: wholeIndex({
      name: 'index_books_on_isbn',
      definition:
        'CREATE UNIQUE INDEX index_books_on_isbn ON public.books USING btree (isbn) WHERE (isbn IS NOT NULL)',
      unique: true,
      columns: [3],
      predicateStored: ISBN_PRESENT_STORED
    }),
    after: wholeIndex({
      name: 'index_books_on_isbn',
      definition:
        "CREATE UNIQUE INDEX index_books_on_isbn ON public.books USING btree (isbn) WHERE ((isbn IS NOT NULL) AND ((isbn)::text <> ''::text))",
      unique: true,
      columns: [3],
      predicateStored: ISBN_NOT_EMPTY_STORED
    }),
    fields: ['definition']
  },
  {
    type: 'index-removed',
    table: BOOKS,
    index: wholeIndex({
      name: 'index_books_on_title',
      definition:
        'CREATE INDEX index_books_on_title ON public.books USING btree (title varchar_pattern_ops)',
      unique: false,
      columns: [2]
    })
  },
  { type: 'table-added', table: BOOKS_SUBJECTS, tableKind: 'table' },
  {
    type: 'column-changed',
    table: BRANCHES,
    column: { name: 'opened_on' },
    fields: { notNull: { before: false, after: true } }
  },
  {
    type: 'column-added',
    table: BRANCHES,
    column: wholeColumn({
      attnum: 8,
      name: 'phone',
      type: 'character varying',
      notNull: false,
      typeOid: 1043,
      collationOid: 100
    })
  },
  {
    type: 'column-removed',
    table: COPIES,
    column: wholeColumn({
      attnum: 3,
      name: 'branch_id',
      type: 'bigint',
      notNull: false,
      typeOid: 20,
      collationOid: 0
    })
  },
  {
    type: 'column-changed',
    table: COPIES,
    column: { name: 'barcode' },
    fields: { type: { before: 'character varying', after: 'character varying(32)' } },
    notNull: true
  },
  {
    type: 'column-changed',
    table: COPIES,
    column: { name: 'condition' },
    fields: {
      type: { before: 'public.copy_condition', after: 'public.copy_state' },
      default: {
        before: `'good'::public.copy_condition`,
        after: `'good'::public.copy_state`
      }
    },
    notNull: true
  },
  {
    type: 'column-changed',
    table: COPIES,
    column: { name: 'loan_days' },
    fields: { default: { before: null, after: '21' } }
  },
  {
    type: 'constraint-removed',
    table: COPIES,
    constraint: wholeForeignKey({
      name: 'fk_rails_3c4d5e6f70',
      definition: 'FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON DELETE SET NULL',
      columns: [3],
      to: BRANCHES,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'set null'
    })
  },
  {
    type: 'index-added',
    table: COPIES,
    index: wholeIndex({
      name: 'index_copies_on_book',
      definition: 'CREATE INDEX index_copies_on_book ON public.copies USING btree (book_id)',
      unique: false,
      columns: [2]
    })
  },
  {
    type: 'index-removed',
    table: COPIES,
    index: wholeIndex({
      name: 'index_copies_on_book_id',
      definition: 'CREATE INDEX index_copies_on_book_id ON public.copies USING btree (book_id)',
      unique: false,
      columns: [2]
    })
  },
  {
    type: 'index-removed',
    table: COPIES,
    index: wholeIndex({
      name: 'index_copies_on_branch_id',
      definition: 'CREATE INDEX index_copies_on_branch_id ON public.copies USING btree (branch_id)',
      unique: false,
      columns: [3]
    })
  },
  {
    type: 'column-changed',
    table: EVENTS,
    column: { name: 'capacity' },
    fields: { notNull: { before: true, after: false } }
  },
  {
    type: 'constraint-added',
    table: EVENTS,
    constraint: wholeConstraint({
      name: 'events_capacity_positive',
      kind: 'check',
      definition: 'CHECK ((capacity > 0))',
      columns: [7],
      checkStored: CAPACITY_CHECK_STORED
    })
  },
  {
    type: 'constraint-added',
    table: EVENTS,
    constraint: wholeForeignKey({
      name: 'fk_rails_9a8b7c6d5e',
      definition: 'FOREIGN KEY (host_id) REFERENCES public.patrons(id)',
      columns: [3],
      to: PATRONS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action'
    })
  },
  {
    type: 'column-changed',
    table: FINES,
    column: { name: 'amount' },
    fields: { default: { before: '0.0', after: null } }
  },
  {
    type: 'constraint-changed',
    table: FINES,
    before: wholeConstraint({
      name: 'chk_rails_5d7b1c9e02',
      kind: 'check',
      definition: 'CHECK ((amount < (1000)::numeric)) NOT VALID',
      columns: [4],
      validated: false,
      checkStored: AMOUNT_LIMIT_EXPRESSION_STORED
    }),
    after: wholeConstraint({
      name: 'chk_rails_5d7b1c9e02',
      kind: 'check',
      definition: 'CHECK ((amount < (1000)::numeric))',
      columns: [4],
      checkStored: AMOUNT_LIMIT_EXPRESSION_STORED
    }),
    fields: ['validated']
  },
  {
    type: 'constraint-changed',
    table: FINES,
    before: wholeForeignKey({
      name: 'fk_rails_708192a3b4',
      definition: 'FOREIGN KEY (loan_id) REFERENCES public.loans(id) NOT VALID',
      columns: [2],
      to: LOANS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action',
      validated: false
    }),
    after: wholeForeignKey({
      name: 'fk_rails_708192a3b4',
      definition: 'FOREIGN KEY (loan_id) REFERENCES public.loans(id)',
      columns: [2],
      to: LOANS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action'
    }),
    fields: ['validated']
  },
  {
    type: 'constraint-changed',
    table: FINES,
    before: wholeForeignKey({
      name: 'fk_rails_8192a3b4c5',
      definition: 'FOREIGN KEY (member_card) REFERENCES public.members(card_number)',
      columns: [3],
      to: MEMBERS,
      toColumns: [3],
      onUpdate: 'no action',
      onDelete: 'no action'
    }),
    after: wholeForeignKey({
      name: 'fk_rails_8192a3b4c5',
      definition: 'FOREIGN KEY (member_card) REFERENCES public.patrons(card_number)',
      columns: [3],
      to: PATRONS,
      toColumns: [3],
      onUpdate: 'no action',
      onDelete: 'no action'
    }),
    fields: ['definition']
  },
  {
    type: 'constraint-changed',
    table: HOLDS,
    before: wholeForeignKey({
      name: 'fk_rails_5e6f708192',
      definition: 'FOREIGN KEY (member_id) REFERENCES public.members(id) ON DELETE CASCADE',
      columns: [2],
      to: MEMBERS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'cascade'
    }),
    after: wholeForeignKey({
      name: 'fk_rails_5e6f708192',
      definition: 'FOREIGN KEY (member_id) REFERENCES public.patrons(id) ON DELETE RESTRICT',
      columns: [2],
      to: PATRONS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'restrict'
    }),
    fields: ['definition']
  },
  {
    type: 'index-added',
    table: HOLDS,
    index: wholeIndex({
      name: 'index_holds_on_state',
      definition: 'CREATE INDEX index_holds_on_state ON public.holds USING btree (state)',
      unique: false,
      columns: [4]
    })
  },
  {
    type: 'column-changed',
    table: LOANS,
    column: { name: 'renewals' },
    fields: { default: { before: '0', after: '1' } }
  },
  {
    type: 'column-added',
    table: LOANS,
    column: wholeColumn({
      attnum: 11,
      name: 'branch_id',
      type: 'bigint',
      notNull: false,
      typeOid: 20,
      collationOid: 0
    })
  },
  {
    type: 'constraint-removed',
    table: LOANS,
    constraint: wholeConstraint({
      name: 'chk_rails_b1c4e8f2a0',
      kind: 'check',
      definition: 'CHECK ((renewals >= 0))',
      columns: [8],
      checkStored: RENEWALS_CHECK_STORED
    })
  },
  {
    type: 'constraint-changed',
    table: LOANS,
    before: wholeForeignKey({
      name: 'fk_rails_3d0c2a9f1b',
      definition: 'FOREIGN KEY (member_id) REFERENCES public.members(id)',
      columns: [2],
      to: MEMBERS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action'
    }),
    after: wholeForeignKey({
      name: 'fk_rails_3d0c2a9f1b',
      definition: 'FOREIGN KEY (member_id) REFERENCES public.patrons(id)',
      columns: [2],
      to: PATRONS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action'
    }),
    fields: ['definition']
  },
  {
    type: 'constraint-added',
    table: LOANS,
    constraint: wholeForeignKey({
      name: 'fk_rails_f1e2d3c4b5',
      definition: 'FOREIGN KEY (branch_id) REFERENCES public.branches(id)',
      columns: [11],
      to: BRANCHES,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action'
    })
  },
  {
    type: 'index-added',
    table: LOANS,
    index: wholeIndex({
      name: 'index_loans_on_branch_id',
      definition: 'CREATE INDEX index_loans_on_branch_id ON public.loans USING btree (branch_id)',
      unique: false,
      columns: [11]
    })
  },
  {
    type: 'index-changed',
    table: LOANS,
    before: wholeIndex({
      name: 'index_loans_on_copy_id',
      definition:
        'CREATE INDEX index_loans_on_copy_id ON public.loans USING btree (copy_id) INCLUDE (due_on)',
      unique: false,
      columns: [3],
      includes: [6]
    }),
    after: wholeIndex({
      name: 'index_loans_on_copy_id',
      definition:
        'CREATE INDEX index_loans_on_copy_id ON public.loans USING btree (copy_id) INCLUDE (due_on, status)',
      unique: false,
      columns: [3],
      includes: [6, 4]
    }),
    fields: ['definition']
  },
  {
    type: 'index-changed',
    table: LOANS,
    before: wholeIndex({
      name: 'index_loans_on_member_id_and_status',
      definition:
        'CREATE INDEX index_loans_on_member_id_and_status ON public.loans USING btree (member_id, status)',
      unique: false,
      columns: [2, 4]
    }),
    after: wholeIndex({
      name: 'index_loans_on_member_id_and_status',
      definition:
        'CREATE INDEX index_loans_on_member_id_and_status ON public.loans USING btree (member_id, status, due_on)',
      unique: false,
      columns: [2, 4, 6]
    }),
    fields: ['definition']
  },
  { type: 'table-removed', table: MEMBERS, tableKind: 'table' },
  { type: 'table-removed', table: NOTICES, tableKind: 'table' },
  { type: 'table-added', table: PATRONS, tableKind: 'table' },
  { type: 'table-added', table: RESERVATIONS, tableKind: 'table' },
  {
    type: 'constraint-changed',
    table: SIGN_UPS,
    before: wholeForeignKey({
      name: 'fk_rails_a3b4c5d6e7',
      definition:
        'FOREIGN KEY (event_id) REFERENCES public.events(id) DEFERRABLE INITIALLY DEFERRED',
      columns: [1],
      to: EVENTS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action',
      deferrable: true,
      deferred: true
    }),
    after: wholeForeignKey({
      name: 'fk_rails_a3b4c5d6e7',
      definition: 'FOREIGN KEY (event_id) REFERENCES public.events(id)',
      columns: [1],
      to: EVENTS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action'
    }),
    fields: ['deferrable', 'deferred']
  },
  {
    type: 'constraint-removed',
    table: SIGN_UPS,
    constraint: wholeForeignKey({
      name: 'fk_rails_b4c5d6e7f8',
      definition: 'FOREIGN KEY (member_id) REFERENCES public.members(id)',
      columns: [2],
      to: MEMBERS,
      toColumns: [1],
      onUpdate: 'no action',
      onDelete: 'no action'
    })
  },
  {
    type: 'constraint-changed',
    table: SIGN_UPS,
    before: wholeConstraint({
      name: 'sign_ups_pkey',
      kind: 'primary-key',
      definition: 'PRIMARY KEY (event_id, member_id)',
      columns: [1, 2]
    }),
    after: wholeConstraint({
      name: 'sign_ups_pkey',
      kind: 'primary-key',
      definition: 'PRIMARY KEY (event_id, member_id, registered_at)',
      columns: [1, 2, 3]
    }),
    fields: ['definition']
  },
  {
    type: 'index-added',
    table: SUBJECTS,
    index: wholeIndex({
      name: 'index_subjects_on_name',
      definition:
        'CREATE UNIQUE INDEX index_subjects_on_name ON public.subjects USING btree (name)',
      unique: true,
      columns: [2]
    })
  }
];

describePostgres(
  'the Rails stack',
  () => {
    describe('the snapshot of the base', () => {
      test('reads the columns Active Record writes as PostgreSQL holds them', async () => {
        const { connection } = await databaseWith('rails', 'base.sql');
        const snapshot = await snapshotOf(connection);
        const names = [
          'public.members.id',
          'public.authors.id',
          'archive.retired_copies.id',
          'public.sign_ups.event_id',
          'public.members.created_at',
          'public.branches.code',
          'public.members.card_number',
          'public.authors.bio',
          'public.loans.renewals',
          'public.books.pages',
          'public.authors.born_year',
          'public.books.price',
          'public.fines.amount',
          'public.books.published_at',
          'public.books.rating',
          'public.members.verified',
          'public.branches.opened_on',
          'public.branches.opens_at',
          'public.loans.loaned_at',
          'public.members.preferences',
          'public.members.interests',
          'public.books.tags',
          'public.books.shelf_numbers',
          'public.members.handle',
          'public.members.last_seen_ip',
          'public.copies.condition',
          'public.loans.status',
          'public.books.title_lower',
          'public.members.sort_name'
        ];

        const facts = factsOf(snapshot, names, columnFact);

        // Each as type | notNull | default | identity | generated | collation
        expect(facts).toEqual({
          'public.members.id': `bigint | true | nextval('public.members_id_seq'::regclass) | null | null | null`,
          'public.authors.id': 'uuid | true | gen_random_uuid() | null | null | null',
          'archive.retired_copies.id': `bigint | true | nextval('archive.retired_copies_id_seq'::regclass) | null | null | null`,
          'public.sign_ups.event_id': 'bigint | true | null | null | null | null',
          'public.members.created_at':
            'timestamp(6) without time zone | true | null | null | null | null',
          'public.branches.code': 'character varying(8) | true | null | null | null | null',
          'public.members.card_number': 'character varying(20) | true | null | null | null | null',
          'public.authors.bio': 'text | false | null | null | null | null',
          'public.loans.renewals': 'integer | true | 0 | null | null | null',
          'public.books.pages': 'integer | false | null | null | null | null',
          'public.authors.born_year': 'smallint | false | null | null | null | null',
          'public.books.price': 'numeric(10,2) | false | null | null | null | null',
          'public.fines.amount': 'numeric(10,2) | true | 0.0 | null | null | null',
          'public.books.published_at':
            'timestamp with time zone | false | null | null | null | null',
          'public.books.rating': 'double precision | false | null | null | null | null',
          'public.members.verified': 'boolean | true | false | null | null | null',
          'public.branches.opened_on': 'date | false | null | null | null | null',
          'public.branches.opens_at': 'time without time zone | false | null | null | null | null',
          'public.loans.loaned_at': 'timestamp with time zone | true | null | null | null | null',
          'public.members.preferences': `jsonb | true | '{}'::jsonb | null | null | null`,
          'public.members.interests': `character varying[] | false | '{}'::character varying[] | null | null | null`,
          'public.books.tags': `character varying[] | false | '{}'::character varying[] | null | null | null`,
          'public.books.shelf_numbers': 'integer[] | false | null | null | null | null',
          'public.members.handle': 'public.citext | false | null | null | null | null',
          'public.members.last_seen_ip': 'inet | false | null | null | null | null',
          'public.copies.condition': `public.copy_condition | true | 'good'::public.copy_condition | null | null | null`,
          'public.loans.status': `public.loan_status | true | 'active'::public.loan_status | null | null | null`,
          'public.books.title_lower':
            'character varying | false | null | null | lower((title)::text) | null',
          'public.members.sort_name': 'character varying | false | null | null | null | "C"'
        });
      });

      test('reads the stored form of a default and of a generated column', async () => {
        const { connection } = await databaseWith('rails', 'base.sql');
        const names = [
          'public.members.id',
          'public.members.verified',
          'public.members.interests',
          'public.copies.condition',
          'public.books.title_lower',
          'public.books.pages'
        ];

        const facts = factsOf(await snapshotOf(connection), names, storedColumnFact);

        // Each as the default | the generation expression, both stored; null for none. The forms
        // of both sides are parsed, so a string joined by a bar is the array of its parts and a
        // form that holds an oid is matched by its structure
        expect<unknown>(parsedForms(facts)).toEqual(
          parsedForms(
            onServer(connection, {
              'public.members.id': [SERIAL_DEFAULT_STORED, 'null'],
              'public.members.verified':
                '{CONST :consttype 16 :consttypmod -1 :constcollid 0 :constlen 1 :constbyval true :constisnull false  :constvalue 1 [ 0 0 0 0 0 0 0 0 ]} | null',
              'public.members.interests':
                '{CONST :consttype 1015 :consttypmod -1 :constcollid 100 :constlen -1 :constbyval false :constisnull false  :constvalue 16 [ 64 0 0 0 0 0 0 0 0 0 0 0 19 4 0 0 ]} | null',
              'public.copies.condition': [ENUM_DEFAULT_STORED, 'null'],
              'public.books.title_lower':
                'null | {RELABELTYPE :arg {FUNCEXPR :funcid 870 :funcresulttype 25 :funcretset false :funcvariadic false :funcformat 0 :funccollid 100 :inputcollid 100 :args ({RELABELTYPE :arg {VAR :varno 1 :varattno 2 :vartype 1043 :vartypmod -1 :varcollid 100 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 2 } :resulttype 25 :resulttypmod -1 :resultcollid 100 :relabelformat 2 }) } :resulttype 1043 :resulttypmod -1 :resultcollid 100 :relabelformat 2 }',
              'public.books.pages': 'null | null'
            })
          )
        );
      });

      test('reads a join table with no id and no key', async () => {
        const { connection } = await databaseWith('rails', 'base.sql');
        const snapshot = await snapshotOf(connection);

        const columns = factsOf(
          snapshot,
          [
            'public.authors_books.id',
            'public.authors_books.author_id',
            'public.authors_books.book_id'
          ],
          columnFact
        );
        const table = snapshot.tables.find(
          (candidate) => candidate.namespace === 'public' && candidate.name === 'authors_books'
        );

        expect(columns).toEqual({
          'public.authors_books.id': 'missing',
          'public.authors_books.author_id': 'uuid | true | null | null | null | null',
          'public.authors_books.book_id': 'bigint | true | null | null | null | null'
        });
        expect(table?.constraints).toEqual([]);
      });

      test('reads primary keys, a composite one, a unique and an exclusion constraint', async () => {
        const { connection } = await databaseWith('rails', 'base.sql');
        const names = [
          'public.members.members_pkey',
          'public.authors.authors_pkey',
          'public.sign_ups.sign_ups_pkey',
          'public.holds.uniq_rails_7a4d1e9c33',
          'public.events.events_no_overlap'
        ];

        const facts = factsOf(await snapshotOf(connection), names, constraintFact);

        // Each as kind | columns (0 for an expression) | referenced table | referenced columns | on
        // update | on delete | definition
        expect(facts).toEqual({
          'public.members.members_pkey':
            'primary-key | 1 | null | null | null | null | PRIMARY KEY (id)',
          'public.authors.authors_pkey':
            'primary-key | 1 | null | null | null | null | PRIMARY KEY (id)',
          'public.sign_ups.sign_ups_pkey':
            'primary-key | 1,2 | null | null | null | null | PRIMARY KEY (event_id, member_id)',
          'public.holds.uniq_rails_7a4d1e9c33':
            'unique | 2,3 | null | null | null | null | UNIQUE (member_id, book_id) DEFERRABLE INITIALLY DEFERRED',
          'public.events.events_no_overlap':
            'exclusion | 2,0 | null | null | null | null | EXCLUDE USING gist (branch_id WITH =, tsrange(starts_at, ends_at) WITH &&)'
        });
      });

      test('reads each foreign key Active Record adds, the self-reference and the other schema', async () => {
        const { connection } = await databaseWith('rails', 'base.sql');
        const names = [
          'public.loans.fk_rails_3d0c2a9f1b',
          'public.holds.fk_rails_5e6f708192',
          'public.holds.fk_rails_6f70819203',
          'public.subjects.fk_rails_c5d6e7f809',
          'public.fines.fk_rails_8192a3b4c5',
          'public.fines.fk_rails_708192a3b4',
          'public.sign_ups.fk_rails_a3b4c5d6e7',
          'archive.retired_copies.fk_rails_e7f8091a2b'
        ];

        const facts = factsOf(await snapshotOf(connection), names, constraintFact);

        // Each as kind | columns | referenced table | referenced columns | on update | on delete |
        // definition
        expect(facts).toEqual({
          'public.loans.fk_rails_3d0c2a9f1b':
            'foreign-key | 2 | public.members | 1 | no action | no action | FOREIGN KEY (member_id) REFERENCES public.members(id)',
          'public.holds.fk_rails_5e6f708192':
            'foreign-key | 2 | public.members | 1 | no action | cascade | FOREIGN KEY (member_id) REFERENCES public.members(id) ON DELETE CASCADE',
          'public.holds.fk_rails_6f70819203':
            'foreign-key | 3 | public.books | 1 | no action | set null | FOREIGN KEY (book_id) REFERENCES public.books(id) ON DELETE SET NULL',
          'public.subjects.fk_rails_c5d6e7f809':
            'foreign-key | 3 | public.subjects | 1 | no action | no action | FOREIGN KEY (parent_id) REFERENCES public.subjects(id)',
          'public.fines.fk_rails_8192a3b4c5':
            'foreign-key | 3 | public.members | 3 | no action | no action | FOREIGN KEY (member_card) REFERENCES public.members(card_number)',
          'public.fines.fk_rails_708192a3b4':
            'foreign-key | 2 | public.loans | 1 | no action | no action | FOREIGN KEY (loan_id) REFERENCES public.loans(id) NOT VALID',
          'public.sign_ups.fk_rails_a3b4c5d6e7':
            'foreign-key | 1 | public.events | 1 | no action | no action | FOREIGN KEY (event_id) REFERENCES public.events(id) DEFERRABLE INITIALLY DEFERRED',
          'archive.retired_copies.fk_rails_e7f8091a2b':
            'foreign-key | 4 | public.branches | 1 | no action | no action | FOREIGN KEY (branch_id) REFERENCES public.branches(id)'
        });
      });

      test('reads whether a constraint is deferrable, deferred and validated', async () => {
        const { connection } = await databaseWith('rails', 'base.sql');
        const names = [
          'public.holds.uniq_rails_7a4d1e9c33',
          'public.sign_ups.fk_rails_a3b4c5d6e7',
          'public.fines.fk_rails_708192a3b4',
          'public.fines.chk_rails_5d7b1c9e02',
          'public.holds.fk_rails_5e6f708192',
          'public.members.members_pkey',
          'public.events.events_no_overlap'
        ];

        const facts = factsOf(await snapshotOf(connection), names, constraintFlagsFact);

        // Each as deferrable | deferred | validated | match (null unless a foreign key)
        expect(facts).toEqual({
          'public.holds.uniq_rails_7a4d1e9c33': 'true | true | true | null',
          'public.sign_ups.fk_rails_a3b4c5d6e7': 'true | true | true | simple',
          'public.fines.fk_rails_708192a3b4': 'false | false | false | simple',
          'public.fines.chk_rails_5d7b1c9e02': 'false | false | false | null',
          'public.holds.fk_rails_5e6f708192': 'false | false | true | simple',
          'public.members.members_pkey': 'false | false | true | null',
          'public.events.events_no_overlap': 'false | false | true | null'
        });
      });

      test('reads the checks: the hashed name, the given name and the one not validated', async () => {
        const { connection } = await databaseWith('rails', 'base.sql');
        const names = [
          'public.loans.chk_rails_b1c4e8f2a0',
          'public.fines.fines_amount_nonnegative',
          'public.fines.chk_rails_5d7b1c9e02'
        ];

        const facts = factsOf(await snapshotOf(connection), names, constraintFact);

        // Each as kind | columns | referenced table | referenced columns | on update | on delete |
        // definition
        expect(facts).toEqual({
          'public.loans.chk_rails_b1c4e8f2a0':
            'check | 8 | null | null | null | null | CHECK ((renewals >= 0))',
          'public.fines.fines_amount_nonnegative':
            'check | 4 | null | null | null | null | CHECK ((amount >= (0)::numeric))',
          'public.fines.chk_rails_5d7b1c9e02':
            'check | 4 | null | null | null | null | CHECK ((amount < (1000)::numeric)) NOT VALID'
        });
      });

      test('reads unique, composite, join-table and polymorphic indexes as PostgreSQL holds them', async () => {
        const { connection } = await databaseWith('rails', 'base.sql');
        const names = [
          'public.members.index_members_on_email',
          'public.copies.index_copies_on_barcode',
          'public.loans.index_loans_on_member_id_and_status',
          'public.authors_books.index_authors_books_on_author_id_and_book_id',
          'public.events.index_events_on_subject_type_and_subject_id'
        ];

        const facts = factsOf(await snapshotOf(connection), names, indexFact);

        // Each as unique | method | columns | definition
        expect(facts).toEqual({
          'public.members.index_members_on_email':
            'true | btree | 2 | CREATE UNIQUE INDEX index_members_on_email ON public.members USING btree (email)',
          'public.copies.index_copies_on_barcode':
            'true | btree | 4 | CREATE UNIQUE INDEX index_copies_on_barcode ON public.copies USING btree (barcode)',
          'public.loans.index_loans_on_member_id_and_status':
            'false | btree | 2,4 | CREATE INDEX index_loans_on_member_id_and_status ON public.loans USING btree (member_id, status)',
          'public.authors_books.index_authors_books_on_author_id_and_book_id':
            'false | btree | 1,2 | CREATE INDEX index_authors_books_on_author_id_and_book_id ON public.authors_books USING btree (author_id, book_id)',
          'public.events.index_events_on_subject_type_and_subject_id':
            'false | btree | 9,10 | CREATE INDEX index_events_on_subject_type_and_subject_id ON public.events USING btree (subject_type, subject_id)'
        });
      });

      test('reads indexes: partial, on an expression, ordered, with an operator class, gin', async () => {
        const { connection } = await databaseWith('rails', 'base.sql');
        const names = [
          'public.books.index_books_on_isbn',
          'public.members.index_members_on_lower_email',
          'public.loans.index_loans_on_loaned_at',
          'public.books.index_books_on_title',
          'public.events.index_events_on_metadata',
          'public.loans.index_loans_on_copy_id'
        ];

        const facts = factsOf(await snapshotOf(connection), names, indexFact);

        // Each as unique | method | columns (0 for an expression) | definition
        expect(facts).toEqual({
          'public.books.index_books_on_isbn':
            'true | btree | 3 | CREATE UNIQUE INDEX index_books_on_isbn ON public.books USING btree (isbn) WHERE (isbn IS NOT NULL)',
          'public.members.index_members_on_lower_email':
            'false | btree | 0 | CREATE INDEX index_members_on_lower_email ON public.members USING btree (lower((email)::text))',
          'public.loans.index_loans_on_loaned_at':
            'false | btree | 5 | CREATE INDEX index_loans_on_loaned_at ON public.loans USING btree (loaned_at DESC)',
          'public.books.index_books_on_title':
            'false | btree | 2 | CREATE INDEX index_books_on_title ON public.books USING btree (title varchar_pattern_ops)',
          'public.events.index_events_on_metadata':
            'false | gin | 8 | CREATE INDEX index_events_on_metadata ON public.events USING gin (metadata)',
          'public.loans.index_loans_on_copy_id':
            'false | btree | 3 | CREATE INDEX index_loans_on_copy_id ON public.loans USING btree (copy_id) INCLUDE (due_on)'
        });
      });

      test('reads the columns an index includes and whether it treats nulls as distinct', async () => {
        const { connection } = await databaseWith('rails', 'base.sql');
        const names = [
          'public.loans.index_loans_on_copy_id',
          'public.loans.index_loans_on_member_id_and_status',
          'public.books.index_books_on_isbn'
        ];

        const facts = factsOf(await snapshotOf(connection), names, indexFlagsFact);

        // Each as the included columns (none is empty) | nulls not distinct
        expect(facts).toEqual({
          'public.loans.index_loans_on_copy_id': '6 | false',
          'public.loans.index_loans_on_member_id_and_status': ' | false',
          'public.books.index_books_on_isbn': ' | false'
        });
      });

      test('reads the stored form of an index’s expression and condition', async () => {
        const { connection } = await databaseWith('rails', 'base.sql');
        const names = [
          'public.books.index_books_on_isbn',
          'public.members.index_members_on_lower_email',
          'public.loans.index_loans_on_member_id_and_status'
        ];

        const facts = factsOf(await snapshotOf(connection), names, storedIndexFact);

        // Each as expressions | WHERE condition, both stored; null for an index with neither
        expect<unknown>(facts).toEqual(
          onServer(connection, {
            'public.books.index_books_on_isbn':
              'null | {NULLTEST :arg {VAR :varno 1 :varattno 3 :vartype 1043 :vartypmod 17 :varcollid 100 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 3 } :nulltesttype 1 :argisrow false }',
            'public.members.index_members_on_lower_email':
              '({FUNCEXPR :funcid 870 :funcresulttype 25 :funcretset false :funcvariadic false :funcformat 0 :funccollid 100 :inputcollid 100 :args ({RELABELTYPE :arg {VAR :varno 1 :varattno 2 :vartype 1043 :vartypmod -1 :varcollid 100 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 2 } :resulttype 25 :resulttypmod -1 :resultcollid 100 :relabelformat 2 }) }) | null',
            'public.loans.index_loans_on_member_id_and_status': 'null | null'
          })
        );
      });

      test('reads the stored form of a check and the index behind a key', async () => {
        const { connection } = await databaseWith('rails', 'base.sql');
        const names = [
          'public.loans.chk_rails_b1c4e8f2a0',
          'public.fines.fines_amount_nonnegative',
          'public.fines.chk_rails_5d7b1c9e02',
          'public.holds.uniq_rails_7a4d1e9c33',
          'public.events.events_no_overlap',
          'public.members.members_pkey',
          'public.loans.fk_rails_3d0c2a9f1b'
        ];

        const facts = factsOf(await snapshotOf(connection), names, storedConstraintFact);

        // Each as the check's stored expression | whether the constraint has an index behind it;
        // the forms of both sides are parsed, as for the stored defaults above
        expect<unknown>(parsedForms(facts)).toEqual(
          parsedForms(
            onServer(connection, {
              'public.loans.chk_rails_b1c4e8f2a0': `${RENEWALS_CHECK_STORED} | none`,
              'public.fines.fines_amount_nonnegative': `${AMOUNT_CHECK_STORED} | none`,
              'public.fines.chk_rails_5d7b1c9e02': [AMOUNT_LIMIT_EXPRESSION_STORED, 'none'],
              'public.holds.uniq_rails_7a4d1e9c33': 'null | an index',
              'public.events.events_no_overlap': 'null | an index',
              'public.members.members_pkey': 'null | an index',
              'public.loans.fk_rails_3d0c2a9f1b': 'null | none'
            })
          )
        );
      });

      test('reads the three enum types Active Record makes, with their labels in order', async () => {
        const { connection } = await databaseWith('rails', 'base.sql');

        const labels = enumLabels(await snapshotOf(connection));

        expect(labels).toEqual({
          'public.copy_condition': ['new', 'good', 'worn', 'lost'],
          'public.hold_state': ['pending', 'ready', 'expired', 'cancelled'],
          'public.loan_status': ['active', 'returned', 'lost']
        });
      });
    });

    describe('the snapshot after the migration', () => {
      test('reads what the migration adds as PostgreSQL holds it', async () => {
        const { connection } = await databaseWith('rails', 'base.sql', 'migration.sql');
        const snapshot = await snapshotOf(connection);

        const columns = factsOf(
          snapshot,
          [
            'public.reservations.status',
            'public.patrons.id',
            'public.books.language',
            'archive.notices.id',
            'public.holds.state'
          ],
          columnFact
        );
        const stored = factsOf(snapshot, ['public.reservations.status'], storedColumnFact);

        expect(columns).toEqual({
          'public.reservations.status': `public.reservation_status | true | 'requested'::public.reservation_status | null | null | null`,
          'public.patrons.id': `bigint | true | nextval('public.patrons_id_seq'::regclass) | null | null | null`,
          'public.books.language': `character varying | true | 'en'::character varying | null | null | null`,
          'archive.notices.id': `bigint | true | nextval('archive.notices_id_seq'::regclass) | null | null | null`,
          'public.holds.state': `public.hold_state | true | 'pending'::public.hold_state | null | null | null`
        });
        expect<unknown>(parsedForms(stored)).toEqual({
          'public.reservations.status': [ENUM_DEFAULT_STORED, 'null']
        });
      });
    });

    describe('a database read twice', () => {
      test('shows no change after the migration', async () => {
        const { connection } = await databaseWith('rails', 'base.sql', 'migration.sql');

        const first = await snapshotOf(connection);
        const second = await snapshotOf(connection);

        expect(diffSnapshots(first, second, { sameDatabase: true })).toEqual([]);
      });
    });

    describe('two databases made from the same SQL', () => {
      test('show no difference after the migration', async () => {
        const one = await databaseWith('rails', 'base.sql', 'migration.sql');
        const other = await databaseWith('rails', 'base.sql', 'migration.sql');

        const changes = changesAcross(
          await snapshotOf(one.connection),
          await snapshotOf(other.connection)
        );

        expect(changes).toEqual([]);
      });
    });

    describe('the migration', () => {
      test('is told exactly, by PostgreSQL’s ids, in the database it ran in', async () => {
        const { connection, sql } = await databaseWith('rails', 'base.sql');
        const before = await snapshotOf(connection);
        await sql.query(stackSql('rails', 'migration.sql'));
        const after = await snapshotOf(connection);

        const changes = diffSnapshots(before, after, { sameDatabase: true });

        // Typed as unknown so the expected list may hold matchers where a field is an oid; the
        // stored forms of both are parsed, so a form that holds an oid is matched by its structure
        expect<unknown>(parsedForms(changes)).toEqual(
          parsedForms(onServer(connection, MIGRATION_BY_IDS))
        );
        expect(changes).toHaveLength(52);
      });

      test('is told by name across a database at the base and one with the migration run', async () => {
        const base = await databaseWith('rails', 'base.sql');
        const migrated = await databaseWith('rails', 'base.sql', 'migration.sql');

        // What differs in each change is held by `compare.integration.spec.ts`, one part at a time
        const changes = withoutDifferences(
          changesAcross(await snapshotOf(base.connection), await snapshotOf(migrated.connection))
        );

        expect<unknown>(parsedForms(changes)).toEqual(
          parsedForms(onServer(base.connection, MIGRATION_BY_NAME))
        );
        expect(changes).toHaveLength(54);
      });
    });
  },
  { versions: 'every' }
);

// The snapshot against the catalog's own listing, on every major
describePostgres(
  'the Rails stack, against the catalog',
  () => {
    describe('the base', () => {
      test('holds every table, column, constraint, index and enum the catalog holds', async () => {
        const { connection, sql } = await databaseWith('rails', 'base.sql');

        const listing = listingOf(await snapshotOf(connection));

        expect(listing).toEqual(
          await catalogListing(sql, ['public.schema_migrations', 'public.ar_internal_metadata'])
        );
        expect({
          tables: listing.tables,
          columns: listing.columns.length,
          constraints: listing.constraints.length,
          indexes: listing.indexes.length,
          enums: listing.enums.length
        }).toEqual({
          tables: [
            'archive.retired_copies',
            'public.authors',
            'public.authors_books',
            'public.books',
            'public.branches',
            'public.copies',
            'public.events',
            'public.fines',
            'public.holds',
            'public.loans',
            'public.members',
            'public.notices',
            'public.sign_ups',
            'public.subjects'
          ],
          columns: 107,
          constraints: 33,
          indexes: 21,
          enums: 3
        });
      });
    });

    describe('after the migration', () => {
      test('holds every table, column, constraint, index and enum the catalog holds', async () => {
        const { connection, sql } = await databaseWith('rails', 'base.sql', 'migration.sql');

        const listing = listingOf(await snapshotOf(connection));

        expect(listing).toEqual(
          await catalogListing(sql, ['public.schema_migrations', 'public.ar_internal_metadata'])
        );
        expect({
          tables: listing.tables.length,
          columns: listing.columns.length,
          constraints: listing.constraints.length,
          indexes: listing.indexes.length,
          enums: listing.enums.length
        }).toEqual({ tables: 15, columns: 112, constraints: 34, indexes: 22, enums: 4 });
      });
    });
  },
  { versions: 'every' }
);
