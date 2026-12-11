// The Django stack: a museum's schema written as `manage.py sqlmigrate` prints it
// (src/test/stacks/django/base.sql), and a pull request's migration on it (migration.sql), read as
// snapshots from the run's PostgreSQL and compared: what the snapshot holds of the schema, that
// the same database or the same SQL shows no difference, and what the migration did, told by
// PostgreSQL's ids in one database and by name across two

import { describe, expect, test } from 'bun:test';

import { describePostgres } from '@bfloo/test-harness';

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

// The table public.museum_artifact
const ARTIFACT = { namespace: 'public', name: 'museum_artifact' };
// The table public.museum_maker, which the migration renames
const MAKER = { namespace: 'public', name: 'museum_maker' };
// The table public.museum_artist, the later name of museum_maker
const ARTIST = { namespace: 'public', name: 'museum_artist' };
// The table public.museum_maker_collections, which the migration renames with its model
const MAKER_COLLECTIONS = { namespace: 'public', name: 'museum_maker_collections' };
// The table public.museum_artist_collections, the later name of museum_maker_collections
const ARTIST_COLLECTIONS = { namespace: 'public', name: 'museum_artist_collections' };
// The table public.museum_collection
const COLLECTION = { namespace: 'public', name: 'museum_collection' };
// The table public.museum_donation, which the migration renames
const DONATION = { namespace: 'public', name: 'museum_donation' };
// The table public.museum_gift, the later name of museum_donation
const GIFT = { namespace: 'public', name: 'museum_gift' };
// The table public.museum_donor
const DONOR = { namespace: 'public', name: 'museum_donor' };
// The table public.museum_exhibition
const EXHIBITION = { namespace: 'public', name: 'museum_exhibition' };
// The table public.museum_gallery, which the migration adds
const GALLERY = { namespace: 'public', name: 'museum_gallery' };
// The table public.museum_inspection, which the migration drops
const INSPECTION = { namespace: 'public', name: 'museum_inspection' };
// The table public.museum_institution
const INSTITUTION = { namespace: 'public', name: 'museum_institution' };
// The table public.museum_insurance
const INSURANCE = { namespace: 'public', name: 'museum_insurance' };
// The table public.museum_loan
const LOAN = { namespace: 'public', name: 'museum_loan' };
// The table public.storage_location, the one with db_table set
const STORAGE_LOCATION = { namespace: 'public', name: 'storage_location' };

// The stored form of the check `copies >= 0` (a PositiveIntegerField) on museum_artifact, which
// holds no oid of a user-made object and no byte of 128 or more (as of 2026-11-12, PostgreSQL 16)
const COPIES_CHECK_STORED =
  '{OPEXPR :opno 525 :opfuncid 150 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 8 :vartype 23 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 8 } {CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false  :constvalue 4 [ 0 0 0 0 0 0 0 0 ]}) }';

// The stored form of the check `weight_kg >= 0` on museum_artifact
const WEIGHT_CHECK_STORED =
  '{OPEXPR :opno 1757 :opfuncid 1721 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 9 :vartype 1700 :vartypmod 655366 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 9 } {FUNCEXPR :funcid 1740 :funcresulttype 1700 :funcretset false :funcvariadic false :funcformat 2 :funccollid 0 :inputcollid 0 :args ({CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false  :constvalue 4 [ 0 0 0 0 0 0 0 0 ]}) }) }';

// The stored form of the check `width_cm > 0` on museum_artifact
const WIDTH_CHECK_STORED =
  '{OPEXPR :opno 674 :opfuncid 297 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 10 :vartype 701 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 10 } {FUNCEXPR :funcid 316 :funcresulttype 701 :funcretset false :funcvariadic false :funcformat 2 :funccollid 0 :inputcollid 0 :args ({CONST :consttype 23 :consttypmod -1 :constcollid 0 :constlen 4 :constbyval true :constisnull false  :constvalue 4 [ 0 0 0 0 0 0 0 0 ]}) }) }';

// The stored form of the check `ends_at > starts_at` on museum_exhibition, as the base has it
const ENDS_AFTER_STORED =
  '{OPEXPR :opno 1324 :opfuncid 1157 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 4 :vartype 1184 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 4 } {VAR :varno 1 :varattno 3 :vartype 1184 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 3 }) }';

// The stored form of the check `ends_at >= starts_at`, as the migration writes it
const ENDS_AT_OR_AFTER_STORED =
  '{OPEXPR :opno 1325 :opfuncid 1156 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 4 :vartype 1184 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 4 } {VAR :varno 1 :varattno 3 :vartype 1184 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 3 }) }';

// The stored form of the check `died_on >= born_on` on museum_maker
const DIED_AFTER_BORN_STORED =
  '{OPEXPR :opno 1098 :opfuncid 1090 :opresulttype 16 :opretset false :opcollid 0 :inputcollid 0 :args ({VAR :varno 1 :varattno 5 :vartype 1082 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 5 } {VAR :varno 1 :varattno 4 :vartype 1082 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 4 }) }';

// The stored WHERE condition `is_on_display` of the index artifact_display_idx
const DISPLAY_PREDICATE_STORED =
  '{VAR :varno 1 :varattno 15 :vartype 16 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 15 }';

// The stored WHERE condition `NOT returned` of the unique index museum_loan_one_open_loan
const OPEN_LOAN_PREDICATE_STORED =
  '{BOOLEXPR :boolop not :args ({VAR :varno 1 :varattno 4 :vartype 16 :vartypmod -1 :varcollid 0 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 4 }) }';

// The stored expression `upper(title)` of the index artifact_upper_title_idx, as the base has it
const UPPER_TITLE_STORED =
  '({FUNCEXPR :funcid 871 :funcresulttype 25 :funcretset false :funcvariadic false :funcformat 0 :funccollid 100 :inputcollid 100 :args ({RELABELTYPE :arg {VAR :varno 1 :varattno 3 :vartype 1043 :vartypmod 204 :varcollid 100 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 3 } :resulttype 25 :resulttypmod -1 :resultcollid 100 :relabelformat 2 }) })';

// The same expression once the migration made the column `title` a varchar(300)
const UPPER_TITLE_LONGER_STORED = UPPER_TITLE_STORED.replace(':vartypmod 204', ':vartypmod 304');

// The unique index artifact_maker_year_once, printed alike in both databases
const MAKER_YEAR_ONCE = wholeIndex({
  name: 'artifact_maker_year_once',
  definition:
    'CREATE UNIQUE INDEX artifact_maker_year_once ON public.museum_artifact USING btree (maker_id, year_made) NULLS NOT DISTINCT',
  unique: true,
  columns: [21, 7],
  nullsNotDistinct: true
});

// The index artifact_year_incl, printed alike in both databases
const YEAR_INCLUDING = wholeIndex({
  name: 'artifact_year_incl',
  definition:
    'CREATE INDEX artifact_year_incl ON public.museum_artifact USING btree (year_made) INCLUDE (collection_id)',
  unique: false,
  columns: [7],
  includes: [20]
});

// The stored expression `lower(name)` of the unique index museum_maker_name_lower_uniq
const LOWER_NAME_STORED =
  '({FUNCEXPR :funcid 870 :funcresulttype 25 :funcretset false :funcvariadic false :funcformat 0 :funccollid 100 :inputcollid 100 :args ({RELABELTYPE :arg {VAR :varno 1 :varattno 2 :vartype 1043 :vartypmod 204 :varcollid 100 :varnullingrels (b) :varlevelsup 0 :varnosyn 1 :varattnosyn 2 } :resulttype 25 :resulttypmod -1 :resultcollid 100 :relabelformat 2 }) })';

/**
 * Builds a foreign key as Django makes it: deferrable and initially deferred, with no action on
 * update or delete.
 *
 * @param key - The key's name, printed definition, columns and the table it points at.
 * @param key.name - The constraint's name.
 * @param key.definition - The definition as PostgreSQL prints it.
 * @param key.columns - The key's columns, by attnum.
 * @param key.to - The referenced table.
 * @param key.toColumns - The referenced columns, by attnum.
 * @returns The whole foreign key, as `wholeForeignKey` builds it.
 */
function djangoKey(key: {
  name: string;
  definition: string;
  columns: number[];
  to: { namespace: string; name: string };
  toColumns: number[];
}) {
  return wholeForeignKey({
    ...key,
    onUpdate: 'no action',
    onDelete: 'no action',
    deferrable: true,
    deferred: true
  });
}

// The migration told by PostgreSQL's ids, in the diff's order (the enum types first, then by the
// later name of the table); a table renamed keeps its columns, constraints and indexes, an index
// dropped and made again as it was is no change, a constraint dropped and added again as the same
// rule is one `constraint-made-again`, and an index or a constraint made again under its name with
// other words is one change that holds it before and after
const MIGRATION_BY_IDS = [
  {
    type: 'enum-label-added',
    enumType: { namespace: 'public', name: 'artifact_status' },
    label: 'deaccessioned',
    index: 3,
    precededBy: 'on_loan'
  },
  {
    type: 'enum-added',
    enumType: { namespace: 'public', name: 'loan_purpose' },
    labels: ['exhibition', 'research', 'conservation']
  },
  {
    type: 'column-changed',
    table: ARTIFACT,
    column: { name: 'title' },
    fields: { type: { before: 'character varying(200)', after: 'character varying(300)' } },
    notNull: true
  },
  {
    type: 'column-changed',
    table: ARTIFACT,
    column: { name: 'title_sort' },
    fields: { collation: { before: 'public.museum_c', after: '"POSIX"' } }
  },
  {
    type: 'column-changed',
    table: ARTIFACT,
    column: { name: 'year_made' },
    fields: { type: { before: 'smallint', after: 'integer' } },
    notNull: false
  },
  {
    type: 'column-changed',
    table: ARTIFACT,
    column: { name: 'weight_kg' },
    fields: { notNull: { before: false, after: true } }
  },
  {
    type: 'column-removed',
    table: ARTIFACT,
    column: wholeColumn({
      attnum: 18,
      name: 'checksum',
      type: 'bytea',
      notNull: false,
      typeOid: 17,
      collationOid: 0
    })
  },
  { type: 'column-added', table: ARTIFACT, column: wholeTextColumn(23, 'provenance', false) },
  {
    type: 'column-added',
    table: ARTIFACT,
    column: wholeColumn({
      attnum: 24,
      name: 'insurance_class',
      type: 'character varying(10)',
      notNull: true,
      typeOid: 1043,
      collationOid: 100,
      typeModifier: 14
    })
  },
  {
    type: 'constraint-removed',
    table: ARTIFACT,
    constraint: djangoKey({
      name: 'museum_artifact_collection_id_0f4d6a92_fk_museum_collection_id',
      definition:
        'FOREIGN KEY (collection_id) REFERENCES public.museum_collection(id) DEFERRABLE INITIALLY DEFERRED',
      columns: [20],
      to: COLLECTION,
      toColumns: [1]
    })
  },
  {
    type: 'constraint-added',
    table: ARTIFACT,
    constraint: djangoKey({
      name: 'museum_artifact_collection_id_0f4d6a92_fk_museum_gallery_id',
      definition:
        'FOREIGN KEY (collection_id) REFERENCES public.museum_gallery(id) DEFERRABLE INITIALLY DEFERRED',
      columns: [20],
      to: GALLERY,
      toColumns: [1]
    })
  },
  {
    type: 'constraint-removed',
    table: ARTIFACT,
    constraint: wholeConstraint({
      name: 'museum_artifact_copies_check',
      kind: 'check',
      definition: 'CHECK ((copies >= 0))',
      columns: [8],
      checkStored: COPIES_CHECK_STORED
    })
  },
  // Django's generated name holds the table it points at, so the key made again after the
  // table's rename has another name and is the same rule: one constraint made again, at its later
  // name, which checked its rows again
  {
    type: 'constraint-made-again',
    table: ARTIFACT,
    before: djangoKey({
      name: 'museum_artifact_maker_id_a37b5e18_fk_museum_maker_id',
      definition:
        'FOREIGN KEY (maker_id) REFERENCES public.museum_maker(id) DEFERRABLE INITIALLY DEFERRED',
      columns: [21],
      to: MAKER,
      toColumns: [1]
    }),
    after: djangoKey({
      name: 'museum_artifact_maker_id_a37b5e18_fk_museum_artist_id',
      definition:
        'FOREIGN KEY (maker_id) REFERENCES public.museum_artist(id) DEFERRABLE INITIALLY DEFERRED',
      columns: [21],
      to: ARTIST,
      toColumns: [1]
    })
  },
  {
    type: 'constraint-removed',
    table: ARTIFACT,
    constraint: wholeConstraint({
      name: 'museum_artifact_weight_nonneg',
      kind: 'check',
      definition: 'CHECK ((weight_kg >= (0)::numeric))',
      columns: [9],
      checkStored: WEIGHT_CHECK_STORED
    })
  },
  {
    type: 'constraint-added',
    table: ARTIFACT,
    constraint: wholeConstraint({
      name: 'museum_artifact_width_positive',
      kind: 'check',
      definition: 'CHECK ((width_cm > (0)::double precision))',
      columns: [10],
      checkStored: WIDTH_CHECK_STORED
    })
  },
  {
    type: 'index-changed',
    table: ARTIFACT,
    before: wholeIndex({
      name: 'artifact_display_idx',
      definition:
        'CREATE INDEX artifact_display_idx ON public.museum_artifact USING btree (title) WHERE is_on_display',
      unique: false,
      columns: [3],
      predicateStored: DISPLAY_PREDICATE_STORED
    }),
    after: wholeIndex({
      name: 'artifact_display_idx',
      definition:
        'CREATE INDEX artifact_display_idx ON public.museum_artifact USING btree (title, created_at) WHERE is_on_display',
      unique: false,
      columns: [3, 14],
      predicateStored: DISPLAY_PREDICATE_STORED
    }),
    fields: ['columns']
  },
  {
    type: 'index-added',
    table: ARTIFACT,
    index: wholeIndex({
      name: 'artifact_maker_year_idx',
      definition:
        'CREATE INDEX artifact_maker_year_idx ON public.museum_artifact USING btree (maker_id, year_made)',
      unique: false,
      columns: [21, 7]
    })
  },
  {
    type: 'index-renamed',
    table: ARTIFACT,
    oid: OID,
    before: 'artifact_tags_gin',
    after: 'artifact_tags_idx'
  },
  {
    type: 'index-removed',
    table: ARTIFACT,
    index: wholeIndex({
      name: 'artifact_title_idx',
      definition: 'CREATE INDEX artifact_title_idx ON public.museum_artifact USING btree (title)',
      unique: false,
      columns: [3]
    })
  },
  { type: 'table-renamed', before: MAKER, after: ARTIST },
  {
    type: 'index-removed',
    table: ARTIST,
    index: wholeIndex({
      name: 'museum_maker_slug_4c8e1d37',
      definition:
        'CREATE INDEX museum_maker_slug_4c8e1d37 ON public.museum_maker USING btree (slug)',
      unique: false,
      columns: [6]
    })
  },
  {
    type: 'index-removed',
    table: ARTIST,
    index: wholeIndex({
      name: 'museum_maker_slug_4c8e1d37_like',
      definition:
        'CREATE INDEX museum_maker_slug_4c8e1d37_like ON public.museum_maker USING btree (slug varchar_pattern_ops)',
      unique: false,
      columns: [6]
    })
  },
  { type: 'table-renamed', before: MAKER_COLLECTIONS, after: ARTIST_COLLECTIONS },
  {
    type: 'column-renamed',
    table: ARTIST_COLLECTIONS,
    attnum: 2,
    before: 'maker_id',
    after: 'artist_id'
  },
  {
    type: 'constraint-made-again',
    table: ARTIST_COLLECTIONS,
    before: djangoKey({
      name: 'museum_maker_collections_maker_id_5b7d9e03_fk_museum_maker_id',
      definition:
        'FOREIGN KEY (maker_id) REFERENCES public.museum_maker(id) DEFERRABLE INITIALLY DEFERRED',
      columns: [2],
      to: MAKER,
      toColumns: [1]
    }),
    after: djangoKey({
      name: 'museum_artist_collec_artist_id_c3f8b1a5_fk_museum_ar',
      definition:
        'FOREIGN KEY (artist_id) REFERENCES public.museum_artist(id) DEFERRABLE INITIALLY DEFERRED',
      columns: [2],
      to: ARTIST,
      toColumns: [1]
    })
  },
  {
    type: 'constraint-made-again',
    table: COLLECTION,
    before: djangoKey({
      name: 'museum_collection_curator_id_91a6f0b4_fk_museum_maker_id',
      definition:
        'FOREIGN KEY (curator_id) REFERENCES public.museum_maker(id) DEFERRABLE INITIALLY DEFERRED',
      columns: [9],
      to: MAKER,
      toColumns: [1]
    }),
    after: djangoKey({
      name: 'museum_collection_curator_id_91a6f0b4_fk_museum_artist_id',
      definition:
        'FOREIGN KEY (curator_id) REFERENCES public.museum_artist(id) DEFERRABLE INITIALLY DEFERRED',
      columns: [9],
      to: ARTIST,
      toColumns: [1]
    })
  },
  {
    type: 'constraint-removed',
    table: COLLECTION,
    constraint: wholeConstraint({
      name: 'museum_collection_unique_name_in_parent',
      kind: 'unique',
      definition: 'UNIQUE (parent_id, name)',
      columns: [8, 2]
    })
  },
  {
    type: 'column-changed',
    table: DONOR,
    column: { name: 'id' },
    fields: {
      default: { before: "nextval('public.museum_donor_id_seq'::regclass)", after: null },
      identity: { before: null, after: 'by default' }
    }
  },
  {
    type: 'column-renamed',
    table: EXHIBITION,
    attnum: 6,
    before: 'curator_email',
    after: 'contact_email'
  },
  {
    type: 'column-added',
    table: EXHIBITION,
    column: wholeColumn({
      attnum: 8,
      name: 'gallery_id',
      type: 'bigint',
      notNull: false,
      typeOid: 20,
      collationOid: 0
    })
  },
  {
    type: 'constraint-changed',
    table: EXHIBITION,
    before: wholeConstraint({
      name: 'museum_exhibition_ends_after_starts',
      kind: 'check',
      definition: 'CHECK ((ends_at > starts_at))',
      columns: [4, 3],
      checkStored: ENDS_AFTER_STORED
    }),
    after: wholeConstraint({
      name: 'museum_exhibition_ends_after_starts',
      kind: 'check',
      definition: 'CHECK ((ends_at >= starts_at))',
      columns: [4, 3],
      checkStored: ENDS_AT_OR_AFTER_STORED
    }),
    fields: ['check']
  },
  {
    type: 'constraint-added',
    table: EXHIBITION,
    constraint: djangoKey({
      name: 'museum_exhibition_gallery_id_8d1c4f27_fk_museum_gallery_id',
      definition:
        'FOREIGN KEY (gallery_id) REFERENCES public.museum_gallery(id) DEFERRABLE INITIALLY DEFERRED',
      columns: [8],
      to: GALLERY,
      toColumns: [1]
    })
  },
  {
    type: 'constraint-added',
    table: EXHIBITION,
    constraint: wholeConstraint({
      name: 'museum_exhibition_title_9e2a7c14_uniq',
      kind: 'unique',
      definition: 'UNIQUE (title)',
      columns: [2]
    })
  },
  {
    type: 'index-added',
    table: EXHIBITION,
    index: wholeIndex({
      name: 'museum_exhibition_gallery_id_8d1c4f27',
      definition:
        'CREATE INDEX museum_exhibition_gallery_id_8d1c4f27 ON public.museum_exhibition USING btree (gallery_id)',
      unique: false,
      columns: [8]
    })
  },
  {
    type: 'index-added',
    table: EXHIBITION,
    index: wholeIndex({
      name: 'museum_exhibition_title_9e2a7c14_like',
      definition:
        'CREATE INDEX museum_exhibition_title_9e2a7c14_like ON public.museum_exhibition USING btree (title varchar_pattern_ops)',
      unique: false,
      columns: [2]
    })
  },
  { type: 'table-added', table: GALLERY, tableKind: 'table' },
  { type: 'table-renamed', before: DONATION, after: GIFT },
  {
    type: 'constraint-added',
    table: GIFT,
    constraint: wholeConstraint({
      name: 'museum_donation_artifact_id_donated_on_4e9b2d68_uniq',
      kind: 'unique',
      definition: 'UNIQUE (artifact_id, donated_on)',
      columns: [5, 2]
    })
  },
  {
    type: 'constraint-removed',
    table: GIFT,
    constraint: wholeConstraint({
      name: 'museum_donation_donor_id_artifact_id_c5a3e917_uniq',
      kind: 'unique',
      definition: 'UNIQUE (donor_id, artifact_id)',
      columns: [4, 5]
    })
  },
  { type: 'table-removed', table: INSPECTION, tableKind: 'table' },
  {
    type: 'constraint-added',
    table: INSTITUTION,
    constraint: wholeConstraint({
      name: 'museum_institution_unique_name_code',
      kind: 'unique',
      definition: 'UNIQUE (name, code)',
      columns: [3, 2]
    })
  },
  {
    type: 'index-added',
    table: INSTITUTION,
    index: wholeIndex({
      name: 'museum_institution_name_3d5b8f60',
      definition:
        'CREATE INDEX museum_institution_name_3d5b8f60 ON public.museum_institution USING btree (name)',
      unique: false,
      columns: [3]
    })
  },
  {
    type: 'index-added',
    table: INSTITUTION,
    index: wholeIndex({
      name: 'museum_institution_name_3d5b8f60_like',
      definition:
        'CREATE INDEX museum_institution_name_3d5b8f60_like ON public.museum_institution USING btree (name varchar_pattern_ops)',
      unique: false,
      columns: [3]
    })
  },
  {
    type: 'constraint-added',
    table: INSURANCE,
    constraint: wholeConstraint({
      name: 'museum_insurance_artifact_id_0c5e8b71_uniq',
      kind: 'unique',
      definition: 'UNIQUE (artifact_id)',
      columns: [1]
    })
  },
  {
    type: 'constraint-removed',
    table: INSURANCE,
    constraint: wholeConstraint({
      name: 'museum_insurance_pkey',
      kind: 'primary-key',
      definition: 'PRIMARY KEY (artifact_id)',
      columns: [1]
    })
  },
  {
    type: 'constraint-added',
    table: INSURANCE,
    constraint: wholeConstraint({
      name: 'museum_insurance_policy_no_5a8d3e91_pk',
      kind: 'primary-key',
      definition: 'PRIMARY KEY (policy_no)',
      columns: [2]
    })
  },
  {
    type: 'index-added',
    table: INSURANCE,
    index: wholeIndex({
      name: 'museum_insurance_policy_no_5a8d3e91_like',
      definition:
        'CREATE INDEX museum_insurance_policy_no_5a8d3e91_like ON public.museum_insurance USING btree (policy_no varchar_pattern_ops)',
      unique: false,
      columns: [2]
    })
  },
  {
    type: 'column-changed',
    table: LOAN,
    column: { name: 'insured_value' },
    fields: { notNull: { before: true, after: false } }
  },
  {
    type: 'column-added',
    table: LOAN,
    column: wholeColumn({
      attnum: 9,
      name: 'purpose',
      type: 'public.loan_purpose',
      notNull: true,
      typeOid: OID,
      collationOid: 0
    })
  },
  // By hand in the migration: a foreign key dropped and added again as it was, which checked its
  // rows again all the same
  {
    type: 'constraint-made-again',
    table: LOAN,
    before: djangoKey({
      name: 'museum_loan_artifact_id_93d2a7f5_fk_museum_artifact_id',
      definition:
        'FOREIGN KEY (artifact_id) REFERENCES public.museum_artifact(id) DEFERRABLE INITIALLY DEFERRED',
      columns: [6],
      to: ARTIFACT,
      toColumns: [1]
    }),
    after: djangoKey({
      name: 'museum_loan_artifact_id_93d2a7f5_fk_museum_artifact_id',
      definition:
        'FOREIGN KEY (artifact_id) REFERENCES public.museum_artifact(id) DEFERRABLE INITIALLY DEFERRED',
      columns: [6],
      to: ARTIFACT,
      toColumns: [1]
    })
  },
  {
    type: 'index-added',
    table: LOAN,
    index: wholeIndex({
      name: 'loan_insurer_due_once',
      definition:
        'CREATE UNIQUE INDEX loan_insurer_due_once ON public.museum_loan USING btree (insurer_id, due_on) NULLS NOT DISTINCT',
      unique: true,
      columns: [8, 3],
      nullsNotDistinct: true
    })
  },
  {
    type: 'index-changed',
    table: LOAN,
    before: wholeIndex({
      name: 'museum_loan_one_open_loan',
      definition:
        'CREATE UNIQUE INDEX museum_loan_one_open_loan ON public.museum_loan USING btree (artifact_id) WHERE (NOT returned)',
      unique: true,
      columns: [6],
      predicateStored: OPEN_LOAN_PREDICATE_STORED
    }),
    after: wholeIndex({
      name: 'museum_loan_one_open_loan',
      definition:
        'CREATE UNIQUE INDEX museum_loan_one_open_loan ON public.museum_loan USING btree (artifact_id, institution_id) WHERE (NOT returned)',
      unique: true,
      columns: [6, 7],
      predicateStored: OPEN_LOAN_PREDICATE_STORED
    }),
    fields: ['columns']
  },
  {
    type: 'constraint-removed',
    table: STORAGE_LOCATION,
    constraint: wholeConstraint({
      name: 'storage_location_code_key',
      kind: 'unique',
      definition: 'UNIQUE (code)',
      columns: [2]
    })
  },
  {
    type: 'index-removed',
    table: STORAGE_LOCATION,
    index: wholeIndex({
      name: 'storage_location_code_6a0b3f58_like',
      definition:
        'CREATE INDEX storage_location_code_6a0b3f58_like ON public.storage_location USING btree (code varchar_pattern_ops)',
      unique: false,
      columns: [2]
    })
  }
];

// The same migration told by name, across a database at the base and another that has the
// migration run: a table renamed is one removed and one added, a column renamed likewise, an index
// renamed likewise, and a check or an index kept under its name with other words is a change of
// its definition; a primary key moved to another column takes a new name (Django's `_pk` name),
// so it is a removal and an addition
const MIGRATION_BY_NAME = [
  {
    type: 'enum-label-added',
    enumType: { namespace: 'public', name: 'artifact_status' },
    label: 'deaccessioned',
    index: 3,
    precededBy: 'on_loan'
  },
  {
    type: 'enum-added',
    enumType: { namespace: 'public', name: 'loan_purpose' },
    labels: ['exhibition', 'research', 'conservation']
  },
  {
    type: 'column-changed',
    table: ARTIFACT,
    column: { name: 'title' },
    fields: { type: { before: 'character varying(200)', after: 'character varying(300)' } },
    notNull: true
  },
  {
    type: 'column-changed',
    table: ARTIFACT,
    column: { name: 'title_sort' },
    fields: { collation: { before: 'public.museum_c', after: '"POSIX"' } }
  },
  {
    type: 'column-changed',
    table: ARTIFACT,
    column: { name: 'year_made' },
    fields: { type: { before: 'smallint', after: 'integer' } },
    notNull: false
  },
  {
    type: 'column-changed',
    table: ARTIFACT,
    column: { name: 'weight_kg' },
    fields: { notNull: { before: false, after: true } }
  },
  {
    type: 'column-removed',
    table: ARTIFACT,
    column: wholeColumn({
      attnum: 18,
      name: 'checksum',
      type: 'bytea',
      notNull: false,
      typeOid: 17,
      collationOid: 0
    })
  },
  { type: 'column-added', table: ARTIFACT, column: wholeTextColumn(23, 'provenance', false) },
  {
    type: 'column-added',
    table: ARTIFACT,
    column: wholeColumn({
      attnum: 24,
      name: 'insurance_class',
      type: 'character varying(10)',
      notNull: true,
      typeOid: 1043,
      collationOid: 100,
      typeModifier: 14
    })
  },
  {
    type: 'constraint-removed',
    table: ARTIFACT,
    constraint: djangoKey({
      name: 'museum_artifact_collection_id_0f4d6a92_fk_museum_collection_id',
      definition:
        'FOREIGN KEY (collection_id) REFERENCES public.museum_collection(id) DEFERRABLE INITIALLY DEFERRED',
      columns: [20],
      to: COLLECTION,
      toColumns: [1]
    })
  },
  {
    type: 'constraint-added',
    table: ARTIFACT,
    constraint: djangoKey({
      name: 'museum_artifact_collection_id_0f4d6a92_fk_museum_gallery_id',
      definition:
        'FOREIGN KEY (collection_id) REFERENCES public.museum_gallery(id) DEFERRABLE INITIALLY DEFERRED',
      columns: [20],
      to: GALLERY,
      toColumns: [1]
    })
  },
  {
    type: 'constraint-removed',
    table: ARTIFACT,
    constraint: wholeConstraint({
      name: 'museum_artifact_copies_check',
      kind: 'check',
      definition: 'CHECK ((copies >= 0))',
      columns: [8],
      checkStored: COPIES_CHECK_STORED
    })
  },
  {
    type: 'constraint-added',
    table: ARTIFACT,
    constraint: djangoKey({
      name: 'museum_artifact_maker_id_a37b5e18_fk_museum_artist_id',
      definition:
        'FOREIGN KEY (maker_id) REFERENCES public.museum_artist(id) DEFERRABLE INITIALLY DEFERRED',
      columns: [21],
      to: ARTIST,
      toColumns: [1]
    })
  },
  {
    type: 'constraint-removed',
    table: ARTIFACT,
    constraint: djangoKey({
      name: 'museum_artifact_maker_id_a37b5e18_fk_museum_maker_id',
      definition:
        'FOREIGN KEY (maker_id) REFERENCES public.museum_maker(id) DEFERRABLE INITIALLY DEFERRED',
      columns: [21],
      to: MAKER,
      toColumns: [1]
    })
  },
  {
    type: 'constraint-removed',
    table: ARTIFACT,
    constraint: wholeConstraint({
      name: 'museum_artifact_weight_nonneg',
      kind: 'check',
      definition: 'CHECK ((weight_kg >= (0)::numeric))',
      columns: [9],
      checkStored: WEIGHT_CHECK_STORED
    })
  },
  {
    type: 'constraint-added',
    table: ARTIFACT,
    constraint: wholeConstraint({
      name: 'museum_artifact_width_positive',
      kind: 'check',
      definition: 'CHECK ((width_cm > (0)::double precision))',
      columns: [10],
      checkStored: WIDTH_CHECK_STORED
    })
  },
  {
    type: 'index-changed',
    table: ARTIFACT,
    before: wholeIndex({
      name: 'artifact_display_idx',
      definition:
        'CREATE INDEX artifact_display_idx ON public.museum_artifact USING btree (title) WHERE is_on_display',
      unique: false,
      columns: [3],
      predicateStored: DISPLAY_PREDICATE_STORED
    }),
    after: wholeIndex({
      name: 'artifact_display_idx',
      definition:
        'CREATE INDEX artifact_display_idx ON public.museum_artifact USING btree (title, created_at) WHERE is_on_display',
      unique: false,
      columns: [3, 14],
      predicateStored: DISPLAY_PREDICATE_STORED
    }),
    fields: ['definition']
  },
  {
    type: 'index-added',
    table: ARTIFACT,
    index: wholeIndex({
      name: 'artifact_maker_year_idx',
      definition:
        'CREATE INDEX artifact_maker_year_idx ON public.museum_artifact USING btree (maker_id, year_made)',
      unique: false,
      columns: [21, 7]
    })
  },
  // The unique index over `maker_id` and `year_made`, printed as it was: the column `year_made`
  // went from smallint to integer, so the index is made over another operator class
  {
    type: 'index-changed',
    table: ARTIFACT,
    before: MAKER_YEAR_ONCE,
    after: MAKER_YEAR_ONCE,
    fields: ['definition']
  },
  {
    type: 'index-removed',
    table: ARTIFACT,
    index: wholeIndex({
      name: 'artifact_tags_gin',
      definition: 'CREATE INDEX artifact_tags_gin ON public.museum_artifact USING gin (tags)',
      unique: false,
      columns: [16],
      method: 'gin'
    })
  },
  {
    type: 'index-added',
    table: ARTIFACT,
    index: wholeIndex({
      name: 'artifact_tags_idx',
      definition: 'CREATE INDEX artifact_tags_idx ON public.museum_artifact USING gin (tags)',
      unique: false,
      columns: [16],
      method: 'gin'
    })
  },
  {
    type: 'index-removed',
    table: ARTIFACT,
    index: wholeIndex({
      name: 'artifact_title_idx',
      definition: 'CREATE INDEX artifact_title_idx ON public.museum_artifact USING btree (title)',
      unique: false,
      columns: [3]
    })
  },
  // The expression index over `upper(title)` and the one that includes `collection_id`, printed
  // as they were: the stored expression holds the column's new length, and `year_made` went from
  // smallint to integer
  {
    type: 'index-changed',
    table: ARTIFACT,
    before: wholeIndex({
      name: 'artifact_upper_title_idx',
      definition:
        'CREATE INDEX artifact_upper_title_idx ON public.museum_artifact USING btree (upper((title)::text))',
      unique: false,
      columns: [0],
      expressionsStored: UPPER_TITLE_STORED
    }),
    after: wholeIndex({
      name: 'artifact_upper_title_idx',
      definition:
        'CREATE INDEX artifact_upper_title_idx ON public.museum_artifact USING btree (upper((title)::text))',
      unique: false,
      columns: [0],
      expressionsStored: UPPER_TITLE_LONGER_STORED
    }),
    fields: ['definition']
  },
  {
    type: 'index-changed',
    table: ARTIFACT,
    before: YEAR_INCLUDING,
    after: YEAR_INCLUDING,
    fields: ['definition']
  },
  { type: 'table-added', table: ARTIST, tableKind: 'table' },
  { type: 'table-added', table: ARTIST_COLLECTIONS, tableKind: 'table' },
  {
    type: 'constraint-added',
    table: COLLECTION,
    constraint: djangoKey({
      name: 'museum_collection_curator_id_91a6f0b4_fk_museum_artist_id',
      definition:
        'FOREIGN KEY (curator_id) REFERENCES public.museum_artist(id) DEFERRABLE INITIALLY DEFERRED',
      columns: [9],
      to: ARTIST,
      toColumns: [1]
    })
  },
  {
    type: 'constraint-removed',
    table: COLLECTION,
    constraint: djangoKey({
      name: 'museum_collection_curator_id_91a6f0b4_fk_museum_maker_id',
      definition:
        'FOREIGN KEY (curator_id) REFERENCES public.museum_maker(id) DEFERRABLE INITIALLY DEFERRED',
      columns: [9],
      to: MAKER,
      toColumns: [1]
    })
  },
  {
    type: 'constraint-removed',
    table: COLLECTION,
    constraint: wholeConstraint({
      name: 'museum_collection_unique_name_in_parent',
      kind: 'unique',
      definition: 'UNIQUE (parent_id, name)',
      columns: [8, 2]
    })
  },
  { type: 'table-removed', table: DONATION, tableKind: 'table' },
  {
    type: 'column-changed',
    table: DONOR,
    column: { name: 'id' },
    fields: {
      default: { before: "nextval('public.museum_donor_id_seq'::regclass)", after: null },
      identity: { before: null, after: 'by default' }
    }
  },
  {
    type: 'column-added',
    table: EXHIBITION,
    column: wholeColumn({
      attnum: 6,
      name: 'contact_email',
      type: 'character varying(254)',
      notNull: true,
      typeOid: 1043,
      collationOid: 100,
      typeModifier: 258
    })
  },
  {
    type: 'column-removed',
    table: EXHIBITION,
    column: wholeColumn({
      attnum: 6,
      name: 'curator_email',
      type: 'character varying(254)',
      notNull: true,
      typeOid: 1043,
      collationOid: 100,
      typeModifier: 258
    })
  },
  {
    type: 'column-added',
    table: EXHIBITION,
    column: wholeColumn({
      attnum: 8,
      name: 'gallery_id',
      type: 'bigint',
      notNull: false,
      typeOid: 20,
      collationOid: 0
    })
  },
  {
    type: 'constraint-changed',
    table: EXHIBITION,
    before: wholeConstraint({
      name: 'museum_exhibition_ends_after_starts',
      kind: 'check',
      definition: 'CHECK ((ends_at > starts_at))',
      columns: [4, 3],
      checkStored: ENDS_AFTER_STORED
    }),
    after: wholeConstraint({
      name: 'museum_exhibition_ends_after_starts',
      kind: 'check',
      definition: 'CHECK ((ends_at >= starts_at))',
      columns: [4, 3],
      checkStored: ENDS_AT_OR_AFTER_STORED
    }),
    fields: ['definition']
  },
  {
    type: 'constraint-added',
    table: EXHIBITION,
    constraint: djangoKey({
      name: 'museum_exhibition_gallery_id_8d1c4f27_fk_museum_gallery_id',
      definition:
        'FOREIGN KEY (gallery_id) REFERENCES public.museum_gallery(id) DEFERRABLE INITIALLY DEFERRED',
      columns: [8],
      to: GALLERY,
      toColumns: [1]
    })
  },
  {
    type: 'constraint-added',
    table: EXHIBITION,
    constraint: wholeConstraint({
      name: 'museum_exhibition_title_9e2a7c14_uniq',
      kind: 'unique',
      definition: 'UNIQUE (title)',
      columns: [2]
    })
  },
  {
    type: 'index-added',
    table: EXHIBITION,
    index: wholeIndex({
      name: 'museum_exhibition_gallery_id_8d1c4f27',
      definition:
        'CREATE INDEX museum_exhibition_gallery_id_8d1c4f27 ON public.museum_exhibition USING btree (gallery_id)',
      unique: false,
      columns: [8]
    })
  },
  {
    type: 'index-added',
    table: EXHIBITION,
    index: wholeIndex({
      name: 'museum_exhibition_title_9e2a7c14_like',
      definition:
        'CREATE INDEX museum_exhibition_title_9e2a7c14_like ON public.museum_exhibition USING btree (title varchar_pattern_ops)',
      unique: false,
      columns: [2]
    })
  },
  { type: 'table-added', table: GALLERY, tableKind: 'table' },
  { type: 'table-added', table: GIFT, tableKind: 'table' },
  { type: 'table-removed', table: INSPECTION, tableKind: 'table' },
  {
    type: 'constraint-added',
    table: INSTITUTION,
    constraint: wholeConstraint({
      name: 'museum_institution_unique_name_code',
      kind: 'unique',
      definition: 'UNIQUE (name, code)',
      columns: [3, 2]
    })
  },
  {
    type: 'index-added',
    table: INSTITUTION,
    index: wholeIndex({
      name: 'museum_institution_name_3d5b8f60',
      definition:
        'CREATE INDEX museum_institution_name_3d5b8f60 ON public.museum_institution USING btree (name)',
      unique: false,
      columns: [3]
    })
  },
  {
    type: 'index-added',
    table: INSTITUTION,
    index: wholeIndex({
      name: 'museum_institution_name_3d5b8f60_like',
      definition:
        'CREATE INDEX museum_institution_name_3d5b8f60_like ON public.museum_institution USING btree (name varchar_pattern_ops)',
      unique: false,
      columns: [3]
    })
  },
  {
    type: 'constraint-added',
    table: INSURANCE,
    constraint: wholeConstraint({
      name: 'museum_insurance_artifact_id_0c5e8b71_uniq',
      kind: 'unique',
      definition: 'UNIQUE (artifact_id)',
      columns: [1]
    })
  },
  {
    type: 'constraint-removed',
    table: INSURANCE,
    constraint: wholeConstraint({
      name: 'museum_insurance_pkey',
      kind: 'primary-key',
      definition: 'PRIMARY KEY (artifact_id)',
      columns: [1]
    })
  },
  {
    type: 'constraint-added',
    table: INSURANCE,
    constraint: wholeConstraint({
      name: 'museum_insurance_policy_no_5a8d3e91_pk',
      kind: 'primary-key',
      definition: 'PRIMARY KEY (policy_no)',
      columns: [2]
    })
  },
  {
    type: 'index-added',
    table: INSURANCE,
    index: wholeIndex({
      name: 'museum_insurance_policy_no_5a8d3e91_like',
      definition:
        'CREATE INDEX museum_insurance_policy_no_5a8d3e91_like ON public.museum_insurance USING btree (policy_no varchar_pattern_ops)',
      unique: false,
      columns: [2]
    })
  },
  {
    type: 'column-changed',
    table: LOAN,
    column: { name: 'insured_value' },
    fields: { notNull: { before: true, after: false } }
  },
  {
    type: 'column-added',
    table: LOAN,
    column: wholeColumn({
      attnum: 9,
      name: 'purpose',
      type: 'public.loan_purpose',
      notNull: true,
      typeOid: OID,
      collationOid: 0
    })
  },
  {
    type: 'index-added',
    table: LOAN,
    index: wholeIndex({
      name: 'loan_insurer_due_once',
      definition:
        'CREATE UNIQUE INDEX loan_insurer_due_once ON public.museum_loan USING btree (insurer_id, due_on) NULLS NOT DISTINCT',
      unique: true,
      columns: [8, 3],
      nullsNotDistinct: true
    })
  },
  {
    type: 'index-changed',
    table: LOAN,
    before: wholeIndex({
      name: 'museum_loan_one_open_loan',
      definition:
        'CREATE UNIQUE INDEX museum_loan_one_open_loan ON public.museum_loan USING btree (artifact_id) WHERE (NOT returned)',
      unique: true,
      columns: [6],
      predicateStored: OPEN_LOAN_PREDICATE_STORED
    }),
    after: wholeIndex({
      name: 'museum_loan_one_open_loan',
      definition:
        'CREATE UNIQUE INDEX museum_loan_one_open_loan ON public.museum_loan USING btree (artifact_id, institution_id) WHERE (NOT returned)',
      unique: true,
      columns: [6, 7],
      predicateStored: OPEN_LOAN_PREDICATE_STORED
    }),
    fields: ['definition']
  },
  { type: 'table-removed', table: MAKER, tableKind: 'table' },
  { type: 'table-removed', table: MAKER_COLLECTIONS, tableKind: 'table' },
  {
    type: 'constraint-removed',
    table: STORAGE_LOCATION,
    constraint: wholeConstraint({
      name: 'storage_location_code_key',
      kind: 'unique',
      definition: 'UNIQUE (code)',
      columns: [2]
    })
  },
  {
    type: 'index-removed',
    table: STORAGE_LOCATION,
    index: wholeIndex({
      name: 'storage_location_code_6a0b3f58_like',
      definition:
        'CREATE INDEX storage_location_code_6a0b3f58_like ON public.storage_location USING btree (code varchar_pattern_ops)',
      unique: false,
      columns: [2]
    })
  }
];

describePostgres(
  'the Django stack',
  () => {
    describe('the snapshot of the base', () => {
      test('reads the ids: bigint and integer identities, serial, uuid, one-to-one', async () => {
        const { connection } = await databaseWith('django', 'base.sql');
        const names = [
          'public.museum_artifact.id',
          'public.museum_maker.id',
          'public.museum_donor.id',
          'public.storage_location.id',
          'public.museum_insurance.artifact_id'
        ];

        const facts = factsOf(await snapshotOf(connection), names, columnFact);

        // Each as type | notNull | default | identity | generated | collation
        expect(facts).toEqual({
          'public.museum_artifact.id': 'bigint | true | null | by default | null | null',
          'public.museum_maker.id': 'integer | true | null | by default | null | null',
          'public.museum_donor.id': `integer | true | nextval('public.museum_donor_id_seq'::regclass) | null | null | null`,
          'public.storage_location.id': 'uuid | true | null | null | null | null',
          'public.museum_insurance.artifact_id': 'bigint | true | null | null | null | null'
        });
      });

      test('reads the field types: Django’s defaults carry no database default', async () => {
        const { connection } = await databaseWith('django', 'base.sql');
        const names = [
          'public.museum_artifact.title',
          'public.museum_artifact.description',
          'public.museum_artifact.copies',
          'public.museum_artifact.year_made',
          'public.museum_inspection.grade',
          'public.museum_artifact.weight_kg',
          'public.museum_artifact.width_cm',
          'public.museum_artifact.acquired_on',
          'public.museum_artifact.created_at',
          'public.museum_artifact.is_on_display',
          'public.storage_location.opens_at',
          'public.storage_location.max_stay',
          'public.museum_artifact.location_id',
          'public.museum_artifact.attributes',
          'public.museum_artifact.origin_ip',
          'public.museum_artifact.checksum',
          'public.museum_maker.email',
          'public.museum_maker.slug',
          'public.museum_loan.insurer_id',
          'public.museum_collection.sort_order'
        ];

        const facts = factsOf(await snapshotOf(connection), names, columnFact);

        // Each as type | notNull | default | identity | generated | collation
        expect(facts).toEqual({
          'public.museum_artifact.title':
            'character varying(200) | true | null | null | null | null',
          'public.museum_artifact.description': 'text | true | null | null | null | null',
          'public.museum_artifact.copies': 'integer | true | null | null | null | null',
          'public.museum_artifact.year_made': 'smallint | false | null | null | null | null',
          'public.museum_inspection.grade': 'smallint | true | null | null | null | null',
          'public.museum_artifact.weight_kg': 'numeric(10,2) | false | null | null | null | null',
          'public.museum_artifact.width_cm': 'double precision | true | null | null | null | null',
          'public.museum_artifact.acquired_on': 'date | true | null | null | null | null',
          'public.museum_artifact.created_at':
            'timestamp with time zone | true | null | null | null | null',
          'public.museum_artifact.is_on_display': 'boolean | true | null | null | null | null',
          'public.storage_location.opens_at':
            'time without time zone | false | null | null | null | null',
          'public.storage_location.max_stay': 'interval | false | null | null | null | null',
          'public.museum_artifact.location_id': 'uuid | false | null | null | null | null',
          'public.museum_artifact.attributes': 'jsonb | true | null | null | null | null',
          'public.museum_artifact.origin_ip': 'inet | false | null | null | null | null',
          'public.museum_artifact.checksum': 'bytea | false | null | null | null | null',
          'public.museum_maker.email': 'character varying(254) | true | null | null | null | null',
          'public.museum_maker.slug': 'character varying(50) | true | null | null | null | null',
          'public.museum_loan.insurer_id': 'bigint | false | null | null | null | null',
          'public.museum_collection.sort_order': 'integer | true | null | null | null | null'
        });
      });

      test('reads an array, citext, a collation, a generated column, an enum and a default', async () => {
        const { connection } = await databaseWith('django', 'base.sql');
        const names = [
          'public.museum_artifact.tags',
          'public.museum_donor.email',
          'public.museum_artifact.title_sort',
          'public.museum_artifact.area_cm2',
          'public.museum_artifact.status',
          'public.museum_donor.gift_count'
        ];

        const facts = factsOf(await snapshotOf(connection), names, columnFact);

        // Each as type | notNull | default | identity | generated | collation
        expect(facts).toEqual({
          'public.museum_artifact.tags':
            'character varying(50)[] | true | null | null | null | null',
          'public.museum_donor.email': 'public.citext | true | null | null | null | null',
          'public.museum_artifact.title_sort':
            'character varying(200) | true | null | null | null | public.museum_c',
          'public.museum_artifact.area_cm2':
            'double precision | false | null | null | (width_cm * height_cm) | null',
          'public.museum_artifact.status':
            'public.artifact_status | true | null | null | null | null',
          'public.museum_donor.gift_count': 'integer | true | 0 | null | null | null'
        });
      });

      test('reads primary keys, inline uniques, unique_together and the many-to-many uniques', async () => {
        const { connection } = await databaseWith('django', 'base.sql');
        const names = [
          'public.museum_artifact.museum_artifact_pkey',
          'public.museum_insurance.museum_insurance_pkey',
          'public.storage_location.storage_location_pkey',
          'public.museum_artifact.museum_artifact_accession_no_key',
          'public.museum_donor.museum_donor_email_key',
          'public.museum_artifact.museum_artifact_collection_id_title_b6d1f3a8_uniq',
          'public.museum_maker_collections.museum_maker_collections_maker_id_collection_id_8f2a6c19_uniq',
          'public.museum_exhibition_works.museum_exhibition_works_exhibition_id_artifact_id_2e6c9a41_uniq',
          'public.django_content_type.django_content_type_app_label_model_76bd3d3b_uniq'
        ];

        const facts = factsOf(await snapshotOf(connection), names, constraintFact);

        // Each as kind | columns | referenced table | referenced columns | on update | on delete |
        // definition
        expect(facts).toEqual({
          'public.museum_artifact.museum_artifact_pkey':
            'primary-key | 1 | null | null | null | null | PRIMARY KEY (id)',
          'public.museum_insurance.museum_insurance_pkey':
            'primary-key | 1 | null | null | null | null | PRIMARY KEY (artifact_id)',
          'public.storage_location.storage_location_pkey':
            'primary-key | 1 | null | null | null | null | PRIMARY KEY (id)',
          'public.museum_artifact.museum_artifact_accession_no_key':
            'unique | 2 | null | null | null | null | UNIQUE (accession_no)',
          'public.museum_donor.museum_donor_email_key':
            'unique | 3 | null | null | null | null | UNIQUE (email)',
          'public.museum_artifact.museum_artifact_collection_id_title_b6d1f3a8_uniq':
            'unique | 20,3 | null | null | null | null | UNIQUE (collection_id, title)',
          'public.museum_maker_collections.museum_maker_collections_maker_id_collection_id_8f2a6c19_uniq':
            'unique | 2,3 | null | null | null | null | UNIQUE (maker_id, collection_id)',
          'public.museum_exhibition_works.museum_exhibition_works_exhibition_id_artifact_id_2e6c9a41_uniq':
            'unique | 2,3 | null | null | null | null | UNIQUE (exhibition_id, artifact_id)',
          'public.django_content_type.django_content_type_app_label_model_76bd3d3b_uniq':
            'unique | 2,3 | null | null | null | null | UNIQUE (app_label, model)'
        });
      });

      test('reads UniqueConstraint: named, deferrable, nulls not distinct, with a condition, on an expression', async () => {
        const { connection } = await databaseWith('django', 'base.sql');
        const snapshot = await snapshotOf(connection);
        const constraints = [
          'public.museum_collection.museum_collection_unique_name_in_parent',
          'public.museum_loan.museum_loan_one_loan_per_day',
          'public.museum_artifact.museum_artifact_unique_maker_title'
        ];
        const indexes = [
          'public.museum_loan.museum_loan_one_open_loan',
          'public.museum_maker.museum_maker_name_lower_uniq'
        ];

        const constraintFacts = factsOf(snapshot, constraints, constraintFact);
        const flags = factsOf(snapshot, constraints, constraintFlagsFact);
        const indexFacts = factsOf(snapshot, indexes, indexFact);

        // Constraints as kind | columns | referenced table | referenced columns | on update |
        // on delete | definition
        expect(constraintFacts).toEqual({
          'public.museum_collection.museum_collection_unique_name_in_parent':
            'unique | 8,2 | null | null | null | null | UNIQUE (parent_id, name)',
          'public.museum_loan.museum_loan_one_loan_per_day':
            'unique | 6,2 | null | null | null | null | UNIQUE (artifact_id, lent_on) DEFERRABLE INITIALLY DEFERRED',
          'public.museum_artifact.museum_artifact_unique_maker_title':
            'unique | 21,3 | null | null | null | null | UNIQUE NULLS NOT DISTINCT (maker_id, title)'
        });
        // Each as deferrable | deferred | validated | match
        expect(flags).toEqual({
          'public.museum_collection.museum_collection_unique_name_in_parent':
            'false | false | true | null',
          'public.museum_loan.museum_loan_one_loan_per_day': 'true | true | true | null',
          'public.museum_artifact.museum_artifact_unique_maker_title': 'false | false | true | null'
        });
        // Indexes as unique | method | columns (0 for an expression) | definition
        expect(indexFacts).toEqual({
          'public.museum_loan.museum_loan_one_open_loan':
            'true | btree | 6 | CREATE UNIQUE INDEX museum_loan_one_open_loan ON public.museum_loan USING btree (artifact_id) WHERE (NOT returned)',
          'public.museum_maker.museum_maker_name_lower_uniq':
            'true | btree | 0 | CREATE UNIQUE INDEX museum_maker_name_lower_uniq ON public.museum_maker USING btree (lower((name)::text))'
        });
      });

      test('reads a unique index that treats nulls as equal, which is no constraint', async () => {
        const { connection } = await databaseWith('django', 'base.sql');
        const snapshot = await snapshotOf(connection);
        const names = ['public.museum_artifact.artifact_maker_year_once'];

        const facts = factsOf(snapshot, names, indexFact);
        const flags = factsOf(snapshot, names, indexFlagsFact);
        const listing = listingOf(snapshot);

        // Unique | method | columns | definition
        expect(facts).toEqual({
          'public.museum_artifact.artifact_maker_year_once':
            'true | btree | 21,7 | CREATE UNIQUE INDEX artifact_maker_year_once ON public.museum_artifact USING btree (maker_id, year_made) NULLS NOT DISTINCT'
        });
        // Included columns | nulls not distinct
        expect(flags).toEqual({ 'public.museum_artifact.artifact_maker_year_once': ' | true' });
        // A unique index made on its own has no constraint
        expect(listing.constraints).not.toContain(
          'public.museum_artifact.artifact_maker_year_once unique'
        );
      });

      test('reads foreign keys: all deferrable, the self-reference, to_field, a long name, another schema', async () => {
        const { connection } = await databaseWith('django', 'base.sql');
        const snapshot = await snapshotOf(connection);
        const names = [
          'public.museum_collection.museum_collection_parent_id_7d3e8c52_fk_museum_collection_id',
          'public.museum_artifact.museum_artifact_collection_id_0f4d6a92_fk_museum_collection_id',
          'public.museum_artifact.museum_artifact_location_id_5c9e2d74_fk_storage_location_id',
          'public.museum_loan.museum_loan_institution_id_1b8e4c60_fk_museum_institution_code',
          'public.museum_insurance.museum_insurance_artifact_id_0c5e8b71_fk_museum_artifact_id',
          'public.museum_maker_collections.museum_maker_collect_collection_id_d4e5f6a7_fk_museum_co',
          'archive.artifact_log.artifact_log_artifact_id_9a4d6e02_fk_museum_artifact_id'
        ];

        const facts = factsOf(snapshot, names, constraintFact);
        const flags = factsOf(snapshot, names, constraintFlagsFact);

        // Each as kind | columns | referenced table | referenced columns | on update | on delete |
        // definition
        expect(facts).toEqual({
          'public.museum_collection.museum_collection_parent_id_7d3e8c52_fk_museum_collection_id':
            'foreign-key | 8 | public.museum_collection | 1 | no action | no action | FOREIGN KEY (parent_id) REFERENCES public.museum_collection(id) DEFERRABLE INITIALLY DEFERRED',
          'public.museum_artifact.museum_artifact_collection_id_0f4d6a92_fk_museum_collection_id':
            'foreign-key | 20 | public.museum_collection | 1 | no action | no action | FOREIGN KEY (collection_id) REFERENCES public.museum_collection(id) DEFERRABLE INITIALLY DEFERRED',
          'public.museum_artifact.museum_artifact_location_id_5c9e2d74_fk_storage_location_id':
            'foreign-key | 22 | public.storage_location | 1 | no action | no action | FOREIGN KEY (location_id) REFERENCES public.storage_location(id) DEFERRABLE INITIALLY DEFERRED',
          'public.museum_loan.museum_loan_institution_id_1b8e4c60_fk_museum_institution_code':
            'foreign-key | 7 | public.museum_institution | 2 | no action | no action | FOREIGN KEY (institution_id) REFERENCES public.museum_institution(code) DEFERRABLE INITIALLY DEFERRED',
          'public.museum_insurance.museum_insurance_artifact_id_0c5e8b71_fk_museum_artifact_id':
            'foreign-key | 1 | public.museum_artifact | 1 | no action | no action | FOREIGN KEY (artifact_id) REFERENCES public.museum_artifact(id) DEFERRABLE INITIALLY DEFERRED',
          'public.museum_maker_collections.museum_maker_collect_collection_id_d4e5f6a7_fk_museum_co':
            'foreign-key | 3 | public.museum_collection | 1 | no action | no action | FOREIGN KEY (collection_id) REFERENCES public.museum_collection(id) DEFERRABLE INITIALLY DEFERRED',
          'archive.artifact_log.artifact_log_artifact_id_9a4d6e02_fk_museum_artifact_id':
            'foreign-key | 4 | public.museum_artifact | 1 | no action | no action | FOREIGN KEY (artifact_id) REFERENCES public.museum_artifact(id) DEFERRABLE INITIALLY DEFERRED'
        });
        // Each as deferrable | deferred | validated | match
        expect(flags).toEqual({
          'public.museum_collection.museum_collection_parent_id_7d3e8c52_fk_museum_collection_id':
            'true | true | true | simple',
          'public.museum_artifact.museum_artifact_collection_id_0f4d6a92_fk_museum_collection_id':
            'true | true | true | simple',
          'public.museum_artifact.museum_artifact_location_id_5c9e2d74_fk_storage_location_id':
            'true | true | true | simple',
          'public.museum_loan.museum_loan_institution_id_1b8e4c60_fk_museum_institution_code':
            'true | true | true | simple',
          'public.museum_insurance.museum_insurance_artifact_id_0c5e8b71_fk_museum_artifact_id':
            'true | true | true | simple',
          'public.museum_maker_collections.museum_maker_collect_collection_id_d4e5f6a7_fk_museum_co':
            'true | true | true | simple',
          'archive.artifact_log.artifact_log_artifact_id_9a4d6e02_fk_museum_artifact_id':
            'true | true | true | simple'
        });
      });

      test('holds no constraint for the foreign key made with db_constraint = False', async () => {
        const { connection } = await databaseWith('django', 'base.sql');

        const listing = listingOf(await snapshotOf(connection));

        // The loan's insurer_id has its index (museum_loan_insurer_id_6f0a2b94) and no constraint
        expect(
          listing.constraints.filter((name) => name.startsWith('public.museum_loan.'))
        ).toEqual([
          'public.museum_loan.museum_loan_artifact_id_93d2a7f5_fk_museum_artifact_id foreign-key',
          'public.museum_loan.museum_loan_institution_id_1b8e4c60_fk_museum_institution_code foreign-key',
          'public.museum_loan.museum_loan_one_loan_per_day unique',
          'public.museum_loan.museum_loan_pkey primary-key'
        ]);
      });

      test('reads checks (one column, two columns, PositiveIntegerField) and the exclusion constraint', async () => {
        const { connection } = await databaseWith('django', 'base.sql');
        const names = [
          'public.museum_artifact.museum_artifact_copies_check',
          'public.museum_maker.museum_maker_rank_check',
          'public.museum_artifact.museum_artifact_weight_nonneg',
          'public.museum_maker.museum_maker_died_after_born',
          'public.museum_exhibition.museum_exhibition_ends_after_starts',
          'public.museum_exhibition.museum_exhibition_no_room_overlap'
        ];

        const facts = factsOf(await snapshotOf(connection), names, constraintFact);

        // Each as kind | columns | referenced table | referenced columns | on update | on delete |
        // definition
        expect(facts).toEqual({
          'public.museum_artifact.museum_artifact_copies_check':
            'check | 8 | null | null | null | null | CHECK ((copies >= 0))',
          'public.museum_maker.museum_maker_rank_check':
            'check | 7 | null | null | null | null | CHECK ((rank >= 0))',
          'public.museum_artifact.museum_artifact_weight_nonneg':
            'check | 9 | null | null | null | null | CHECK ((weight_kg >= (0)::numeric))',
          'public.museum_maker.museum_maker_died_after_born':
            'check | 5,4 | null | null | null | null | CHECK ((died_on >= born_on))',
          'public.museum_exhibition.museum_exhibition_ends_after_starts':
            'check | 4,3 | null | null | null | null | CHECK ((ends_at > starts_at))',
          'public.museum_exhibition.museum_exhibition_no_room_overlap':
            "exclusion | 5,0 | null | null | null | null | EXCLUDE USING gist (room_number WITH =, tstzrange(starts_at, ends_at, '[)'::text) WITH &&)"
        });
      });

      test('reads the stored form of a check and the index behind a key or an exclusion', async () => {
        const { connection } = await databaseWith('django', 'base.sql');
        const names = [
          'public.museum_artifact.museum_artifact_copies_check',
          'public.museum_artifact.museum_artifact_weight_nonneg',
          'public.museum_maker.museum_maker_died_after_born',
          'public.museum_exhibition.museum_exhibition_ends_after_starts',
          'public.museum_exhibition.museum_exhibition_no_room_overlap',
          'public.museum_artifact.museum_artifact_pkey',
          'public.museum_artifact.museum_artifact_collection_id_0f4d6a92_fk_museum_collection_id'
        ];

        const facts = factsOf(await snapshotOf(connection), names, storedConstraintFact);

        // Each as the check's stored expression | whether the key has an index behind it
        expect<unknown>(facts).toEqual(
          onServer(connection, {
            'public.museum_artifact.museum_artifact_copies_check': `${COPIES_CHECK_STORED} | none`,
            'public.museum_artifact.museum_artifact_weight_nonneg': `${WEIGHT_CHECK_STORED} | none`,
            'public.museum_maker.museum_maker_died_after_born': `${DIED_AFTER_BORN_STORED} | none`,
            'public.museum_exhibition.museum_exhibition_ends_after_starts': `${ENDS_AFTER_STORED} | none`,
            'public.museum_exhibition.museum_exhibition_no_room_overlap': 'null | an index',
            'public.museum_artifact.museum_artifact_pkey': 'null | an index',
            'public.museum_artifact.museum_artifact_collection_id_0f4d6a92_fk_museum_collection_id':
              'null | none'
          })
        );
      });

      test('reads Meta.indexes: named, descending, partial, on an expression, gin, opclasses, include', async () => {
        const { connection } = await databaseWith('django', 'base.sql');
        const snapshot = await snapshotOf(connection);
        const names = [
          'public.museum_artifact.artifact_title_idx',
          'public.museum_artifact.artifact_coll_created_idx',
          'public.museum_artifact.artifact_display_idx',
          'public.museum_artifact.artifact_upper_title_idx',
          'public.museum_artifact.artifact_tags_gin',
          'public.museum_artifact.artifact_title_trgm',
          'public.museum_artifact.artifact_title_pattern',
          'public.museum_artifact.artifact_year_incl'
        ];

        const facts = factsOf(snapshot, names, indexFact);
        const flags = factsOf(snapshot, names, indexFlagsFact);

        // Each as unique | method | columns (0 for an expression) | definition
        expect(facts).toEqual({
          'public.museum_artifact.artifact_title_idx':
            'false | btree | 3 | CREATE INDEX artifact_title_idx ON public.museum_artifact USING btree (title)',
          'public.museum_artifact.artifact_coll_created_idx':
            'false | btree | 20,14 | CREATE INDEX artifact_coll_created_idx ON public.museum_artifact USING btree (collection_id, created_at DESC)',
          'public.museum_artifact.artifact_display_idx':
            'false | btree | 3 | CREATE INDEX artifact_display_idx ON public.museum_artifact USING btree (title) WHERE is_on_display',
          'public.museum_artifact.artifact_upper_title_idx':
            'false | btree | 0 | CREATE INDEX artifact_upper_title_idx ON public.museum_artifact USING btree (upper((title)::text))',
          'public.museum_artifact.artifact_tags_gin':
            'false | gin | 16 | CREATE INDEX artifact_tags_gin ON public.museum_artifact USING gin (tags)',
          'public.museum_artifact.artifact_title_trgm':
            'false | gin | 3 | CREATE INDEX artifact_title_trgm ON public.museum_artifact USING gin (title public.gin_trgm_ops)',
          'public.museum_artifact.artifact_title_pattern':
            'false | btree | 3 | CREATE INDEX artifact_title_pattern ON public.museum_artifact USING btree (title varchar_pattern_ops)',
          'public.museum_artifact.artifact_year_incl':
            'false | btree | 7 | CREATE INDEX artifact_year_incl ON public.museum_artifact USING btree (year_made) INCLUDE (collection_id)'
        });
        // Each as the included columns | nulls not distinct
        expect(flags).toEqual({
          'public.museum_artifact.artifact_title_idx': ' | false',
          'public.museum_artifact.artifact_coll_created_idx': ' | false',
          'public.museum_artifact.artifact_display_idx': ' | false',
          'public.museum_artifact.artifact_upper_title_idx': ' | false',
          'public.museum_artifact.artifact_tags_gin': ' | false',
          'public.museum_artifact.artifact_title_trgm': ' | false',
          'public.museum_artifact.artifact_title_pattern': ' | false',
          'public.museum_artifact.artifact_year_incl': '20 | false'
        });
      });

      test('reads the stored form of an index’s expression and condition', async () => {
        const { connection } = await databaseWith('django', 'base.sql');
        const names = [
          'public.museum_artifact.artifact_display_idx',
          'public.museum_artifact.artifact_upper_title_idx',
          'public.museum_maker.museum_maker_name_lower_uniq',
          'public.museum_loan.museum_loan_one_open_loan',
          'public.museum_artifact.artifact_title_idx'
        ];

        const facts = factsOf(await snapshotOf(connection), names, storedIndexFact);

        // Each as expressions | WHERE condition, both stored; null for an index with neither
        expect<unknown>(facts).toEqual(
          onServer(connection, {
            'public.museum_artifact.artifact_display_idx': `null | ${DISPLAY_PREDICATE_STORED}`,
            'public.museum_artifact.artifact_upper_title_idx': `${UPPER_TITLE_STORED} | null`,
            'public.museum_maker.museum_maker_name_lower_uniq': `${LOWER_NAME_STORED} | null`,
            'public.museum_loan.museum_loan_one_open_loan': `null | ${OPEN_LOAN_PREDICATE_STORED}`,
            'public.museum_artifact.artifact_title_idx': 'null | null'
          })
        );
      });

      test('reads the index of a foreign key and the _like twin of an indexed or unique varchar', async () => {
        const { connection } = await databaseWith('django', 'base.sql');
        const names = [
          'public.museum_artifact.museum_artifact_maker_id_a37b5e18',
          'public.museum_maker.museum_maker_slug_4c8e1d37',
          'public.museum_maker.museum_maker_slug_4c8e1d37_like',
          'public.museum_collection.museum_collection_slug_2b9f4a1c_like',
          'public.museum_loan.museum_loan_institution_id_1b8e4c60_like',
          'public.museum_loan.museum_loan_insurer_id_6f0a2b94',
          'archive.artifact_log.artifact_log_artifact_id_9a4d6e02'
        ];

        const facts = factsOf(await snapshotOf(connection), names, indexFact);

        // Each as unique | method | columns | definition
        expect(facts).toEqual({
          'public.museum_artifact.museum_artifact_maker_id_a37b5e18':
            'false | btree | 21 | CREATE INDEX museum_artifact_maker_id_a37b5e18 ON public.museum_artifact USING btree (maker_id)',
          'public.museum_maker.museum_maker_slug_4c8e1d37':
            'false | btree | 6 | CREATE INDEX museum_maker_slug_4c8e1d37 ON public.museum_maker USING btree (slug)',
          'public.museum_maker.museum_maker_slug_4c8e1d37_like':
            'false | btree | 6 | CREATE INDEX museum_maker_slug_4c8e1d37_like ON public.museum_maker USING btree (slug varchar_pattern_ops)',
          'public.museum_collection.museum_collection_slug_2b9f4a1c_like':
            'false | btree | 3 | CREATE INDEX museum_collection_slug_2b9f4a1c_like ON public.museum_collection USING btree (slug varchar_pattern_ops)',
          'public.museum_loan.museum_loan_institution_id_1b8e4c60_like':
            'false | btree | 7 | CREATE INDEX museum_loan_institution_id_1b8e4c60_like ON public.museum_loan USING btree (institution_id varchar_pattern_ops)',
          'public.museum_loan.museum_loan_insurer_id_6f0a2b94':
            'false | btree | 8 | CREATE INDEX museum_loan_insurer_id_6f0a2b94 ON public.museum_loan USING btree (insurer_id)',
          'archive.artifact_log.artifact_log_artifact_id_9a4d6e02':
            'false | btree | 4 | CREATE INDEX artifact_log_artifact_id_9a4d6e02 ON archive.artifact_log USING btree (artifact_id)'
        });
      });

      test('reads the enum type with its labels in order', async () => {
        const { connection } = await databaseWith('django', 'base.sql');

        const labels = enumLabels(await snapshotOf(connection));

        expect(labels).toEqual({
          'public.artifact_status': ['on_display', 'in_storage', 'on_loan']
        });
      });
    });

    describe('a database read twice', () => {
      test('shows no change after the migration', async () => {
        const { connection } = await databaseWith('django', 'base.sql', 'migration.sql');

        const first = await snapshotOf(connection);
        const second = await snapshotOf(connection);

        expect(diffSnapshots(first, second, { sameDatabase: true })).toEqual([]);
      });
    });

    describe('two databases made from the same SQL', () => {
      test('show no difference after the migration', async () => {
        const one = await databaseWith('django', 'base.sql', 'migration.sql');
        const other = await databaseWith('django', 'base.sql', 'migration.sql');

        const changes = changesAcross(
          await snapshotOf(one.connection),
          await snapshotOf(other.connection)
        );

        expect(changes).toEqual([]);
      });
    });

    describe('the migration', () => {
      test('is told exactly, by PostgreSQL’s ids, in the database it ran in', async () => {
        const { connection, sql } = await databaseWith('django', 'base.sql');
        const before = await snapshotOf(connection);
        await sql.query(stackSql('django', 'migration.sql'));
        const after = await snapshotOf(connection);

        const changes = diffSnapshots(before, after, { sameDatabase: true });

        // Typed as unknown so the expected list may hold matchers where a field is an oid
        expect<unknown>(changes).toEqual(onServer(connection, MIGRATION_BY_IDS));
      });

      test('is told by name across a database at the base and one with the migration run', async () => {
        const base = await databaseWith('django', 'base.sql');
        const migrated = await databaseWith('django', 'base.sql', 'migration.sql');

        // What differs in each change is held by `compare.integration.spec.ts`, one part at a time
        const changes = withoutDifferences(
          changesAcross(await snapshotOf(base.connection), await snapshotOf(migrated.connection))
        );

        expect<unknown>(changes).toEqual(onServer(base.connection, MIGRATION_BY_NAME));
      });
    });
  },
  { versions: 'every' }
);

// The snapshot against the catalog's own listing, on every major
describePostgres(
  'the Django stack, against the catalog',
  () => {
    describe('the base', () => {
      test('holds every table, column, constraint, index and enum the catalog holds', async () => {
        const { connection, sql } = await databaseWith('django', 'base.sql');

        const listing = listingOf(await snapshotOf(connection));

        expect(listing).toEqual(await catalogListing(sql, ['public.django_migrations']));
        expect({
          tables: listing.tables,
          columns: listing.columns.length,
          constraints: listing.constraints.length,
          indexes: listing.indexes.length,
          enums: listing.enums.length
        }).toEqual({
          tables: [
            'archive.artifact_log',
            'public.django_content_type',
            'public.museum_artifact',
            'public.museum_collection',
            'public.museum_donation',
            'public.museum_donor',
            'public.museum_exhibition',
            'public.museum_exhibition_works',
            'public.museum_inspection',
            'public.museum_institution',
            'public.museum_insurance',
            'public.museum_loan',
            'public.museum_maker',
            'public.museum_maker_collections',
            'public.storage_location'
          ],
          columns: 98,
          constraints: 52,
          indexes: 34,
          enums: 1
        });
      });
    });

    describe('after the migration', () => {
      test('holds every table, column, constraint, index and enum the catalog holds', async () => {
        const { connection, sql } = await databaseWith('django', 'base.sql', 'migration.sql');

        const listing = listingOf(await snapshotOf(connection));

        expect(listing).toEqual(await catalogListing(sql, ['public.django_migrations']));
        expect({
          tables: listing.tables.length,
          columns: listing.columns.length,
          constraints: listing.constraints.length,
          indexes: listing.indexes.length,
          enums: listing.enums.length
        }).toEqual({ tables: 15, columns: 98, constraints: 51, indexes: 36, enums: 2 });
      });
    });
  },
  { versions: 'every' }
);
