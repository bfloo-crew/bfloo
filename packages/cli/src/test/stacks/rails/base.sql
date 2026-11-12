-- Test only: the database a pull request's base has, for the public library that
-- diff/stack-rails.integration.spec.ts reads. Written for bfloo's tests in Active Record's style
-- (the SQL its migrations send, not the pg_dump form of db/structure.sql); it copies no project's
-- schema (as of 2026-11-12). A line marked `by hand:` is what Active Record itself would not write
-- and a team adds in a migration.

-- enable_extension
CREATE EXTENSION IF NOT EXISTS "citext";
CREATE EXTENSION IF NOT EXISTS "btree_gist";

-- by hand: a schema for retired records
CREATE SCHEMA "archive";

-- create_enum
CREATE TYPE "loan_status" AS ENUM ('active', 'returned', 'lost');
CREATE TYPE "copy_condition" AS ENUM ('new', 'good', 'worn', 'lost');
CREATE TYPE "hold_state" AS ENUM ('pending', 'ready', 'expired', 'cancelled');

-- create_table
CREATE TABLE "branches" ("id" bigserial primary key, "name" character varying NOT NULL, "code" character varying(8) NOT NULL, "opened_on" date, "opens_at" time, "created_at" timestamp(6) NOT NULL, "updated_at" timestamp(6) NOT NULL);

CREATE TABLE "members" ("id" bigserial primary key, "email" character varying NOT NULL, "card_number" character varying(20) NOT NULL, "full_name" character varying NOT NULL, "sort_name" character varying COLLATE "C", "handle" citext, "birth_date" date, "verified" boolean DEFAULT FALSE NOT NULL, "preferences" jsonb DEFAULT '{}' NOT NULL, "interests" character varying[] DEFAULT '{}', "last_seen_ip" inet, "branch_id" bigint, "created_at" timestamp(6) NOT NULL, "updated_at" timestamp(6) NOT NULL);

CREATE TABLE "authors" ("id" uuid DEFAULT gen_random_uuid() PRIMARY KEY, "name" character varying NOT NULL, "bio" text, "born_year" smallint, "created_at" timestamp(6) NOT NULL, "updated_at" timestamp(6) NOT NULL);

CREATE TABLE "books" ("id" bigserial primary key, "title" character varying NOT NULL, "isbn" character varying(13), "summary" text, "pages" integer, "rating" float, "price" decimal(10,2), "published_at" timestamptz, "tags" character varying[] DEFAULT '{}', "shelf_numbers" integer[], "title_lower" character varying GENERATED ALWAYS AS (lower(title)) STORED, "created_at" timestamp(6) NOT NULL, "updated_at" timestamp(6) NOT NULL);

-- create_join_table
CREATE TABLE "authors_books" ("author_id" uuid NOT NULL, "book_id" bigint NOT NULL);

CREATE TABLE "copies" ("id" bigserial primary key, "book_id" bigint NOT NULL, "branch_id" bigint, "barcode" character varying NOT NULL, "condition" "copy_condition" DEFAULT 'good' NOT NULL, "acquired_on" date, "loan_days" integer, "created_at" timestamp(6) NOT NULL, "updated_at" timestamp(6) NOT NULL);

CREATE TABLE "loans" ("id" bigserial primary key, "member_id" bigint NOT NULL, "copy_id" bigint NOT NULL, "status" "loan_status" DEFAULT 'active' NOT NULL, "loaned_at" timestamptz NOT NULL, "due_on" date NOT NULL, "returned_at" timestamp(6), "renewals" integer DEFAULT 0 NOT NULL, "created_at" timestamp(6) NOT NULL, "updated_at" timestamp(6) NOT NULL);

CREATE TABLE "holds" ("id" bigserial primary key, "member_id" bigint NOT NULL, "book_id" bigint, "state" "hold_state" DEFAULT 'pending' NOT NULL, "placed_at" timestamp(6) NOT NULL, "queue_position" smallint, "created_at" timestamp(6) NOT NULL, "updated_at" timestamp(6) NOT NULL);

CREATE TABLE "fines" ("id" bigserial primary key, "loan_id" bigint, "member_card" character varying(20) NOT NULL, "amount" decimal(10,2) DEFAULT 0.0 NOT NULL, "paid" boolean DEFAULT FALSE NOT NULL, "assessed_on" date NOT NULL, "created_at" timestamp(6) NOT NULL, "updated_at" timestamp(6) NOT NULL);

CREATE TABLE "events" ("id" bigserial primary key, "branch_id" bigint NOT NULL, "host_id" bigint, "title" character varying NOT NULL, "starts_at" timestamp(6) NOT NULL, "ends_at" timestamp(6) NOT NULL, "capacity" integer NOT NULL, "metadata" jsonb DEFAULT '{}' NOT NULL, "subject_type" character varying, "subject_id" bigint, "created_at" timestamp(6) NOT NULL, "updated_at" timestamp(6) NOT NULL);

-- create_table with a composite primary key (Rails 7.1)
CREATE TABLE "sign_ups" ("event_id" bigint NOT NULL, "member_id" bigint NOT NULL, "registered_at" timestamp(6) NOT NULL, PRIMARY KEY ("event_id", "member_id"));

CREATE TABLE "subjects" ("id" bigserial primary key, "name" character varying NOT NULL, "parent_id" bigint, "created_at" timestamp(6) NOT NULL, "updated_at" timestamp(6) NOT NULL);

CREATE TABLE "notices" ("id" bigserial primary key, "member_id" bigint NOT NULL, "body" text NOT NULL, "sent_at" timestamp(6), "created_at" timestamp(6) NOT NULL, "updated_at" timestamp(6) NOT NULL);

-- by hand: a table in the other schema
CREATE TABLE "archive"."retired_copies" ("id" bigserial primary key, "barcode" character varying NOT NULL, "retired_on" date NOT NULL, "branch_id" bigint);

-- what Active Record creates itself when it first runs
CREATE TABLE "schema_migrations" ("version" character varying NOT NULL PRIMARY KEY);
CREATE TABLE "ar_internal_metadata" ("key" character varying NOT NULL PRIMARY KEY, "value" character varying, "created_at" timestamp(6) NOT NULL, "updated_at" timestamp(6) NOT NULL);

-- add_index
CREATE UNIQUE INDEX "index_branches_on_code" ON "branches" ("code");
CREATE UNIQUE INDEX "index_members_on_email" ON "members" ("email");
CREATE UNIQUE INDEX "index_members_on_card_number" ON "members" ("card_number");
-- by hand: an index on an expression takes a name
CREATE INDEX "index_members_on_lower_email" ON "members" (lower(email));
CREATE INDEX "index_authors_on_name" ON "authors" ("name");
CREATE UNIQUE INDEX "index_books_on_isbn" ON "books" ("isbn") WHERE (isbn IS NOT NULL);
CREATE INDEX "index_books_on_title" ON "books" ("title" varchar_pattern_ops);
CREATE INDEX "index_authors_books_on_author_id_and_book_id" ON "authors_books" ("author_id", "book_id");
CREATE UNIQUE INDEX "index_copies_on_barcode" ON "copies" ("barcode");
CREATE INDEX "index_copies_on_book_id" ON "copies" ("book_id");
CREATE INDEX "index_copies_on_branch_id" ON "copies" ("branch_id");
CREATE INDEX "index_loans_on_member_id_and_status" ON "loans" ("member_id", "status");
CREATE INDEX "index_loans_on_loaned_at" ON "loans" ("loaned_at" DESC);
CREATE INDEX "index_loans_on_copy_id" ON "loans" ("copy_id") INCLUDE ("due_on");
CREATE INDEX "index_events_on_branch_id" ON "events" ("branch_id");
CREATE INDEX "index_events_on_host_id" ON "events" ("host_id");
CREATE INDEX "index_events_on_metadata" ON "events" USING gin ("metadata");
CREATE INDEX "index_events_on_subject_type_and_subject_id" ON "events" ("subject_type", "subject_id");
CREATE INDEX "index_subjects_on_parent_id" ON "subjects" ("parent_id");
CREATE INDEX "index_notices_on_member_id" ON "notices" ("member_id");
CREATE INDEX "index_retired_copies_on_branch_id" ON "archive"."retired_copies" ("branch_id");

-- add_foreign_key
ALTER TABLE "members" ADD CONSTRAINT "fk_rails_1a2b3c4d5e" FOREIGN KEY ("branch_id") REFERENCES "branches" ("id");
ALTER TABLE "copies" ADD CONSTRAINT "fk_rails_2b3c4d5e6f" FOREIGN KEY ("book_id") REFERENCES "books" ("id");
ALTER TABLE "copies" ADD CONSTRAINT "fk_rails_3c4d5e6f70" FOREIGN KEY ("branch_id") REFERENCES "branches" ("id") ON DELETE SET NULL;
ALTER TABLE "loans" ADD CONSTRAINT "fk_rails_3d0c2a9f1b" FOREIGN KEY ("member_id") REFERENCES "members" ("id");
ALTER TABLE "loans" ADD CONSTRAINT "fk_rails_4d5e6f7081" FOREIGN KEY ("copy_id") REFERENCES "copies" ("id");
ALTER TABLE "holds" ADD CONSTRAINT "fk_rails_5e6f708192" FOREIGN KEY ("member_id") REFERENCES "members" ("id") ON DELETE CASCADE;
ALTER TABLE "holds" ADD CONSTRAINT "fk_rails_6f70819203" FOREIGN KEY ("book_id") REFERENCES "books" ("id") ON DELETE SET NULL;
-- add_foreign_key with validate: false
ALTER TABLE "fines" ADD CONSTRAINT "fk_rails_708192a3b4" FOREIGN KEY ("loan_id") REFERENCES "loans" ("id") NOT VALID;
-- add_foreign_key with primary_key: "card_number"
ALTER TABLE "fines" ADD CONSTRAINT "fk_rails_8192a3b4c5" FOREIGN KEY ("member_card") REFERENCES "members" ("card_number");
ALTER TABLE "events" ADD CONSTRAINT "fk_rails_92a3b4c5d6" FOREIGN KEY ("branch_id") REFERENCES "branches" ("id");
-- add_foreign_key with deferrable: :deferred
ALTER TABLE "sign_ups" ADD CONSTRAINT "fk_rails_a3b4c5d6e7" FOREIGN KEY ("event_id") REFERENCES "events" ("id") DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "sign_ups" ADD CONSTRAINT "fk_rails_b4c5d6e7f8" FOREIGN KEY ("member_id") REFERENCES "members" ("id");
-- add_foreign_key to its own table
ALTER TABLE "subjects" ADD CONSTRAINT "fk_rails_c5d6e7f809" FOREIGN KEY ("parent_id") REFERENCES "subjects" ("id");
ALTER TABLE "notices" ADD CONSTRAINT "fk_rails_d6e7f8091a" FOREIGN KEY ("member_id") REFERENCES "members" ("id");
ALTER TABLE "archive"."retired_copies" ADD CONSTRAINT "fk_rails_e7f8091a2b" FOREIGN KEY ("branch_id") REFERENCES "branches" ("id");

-- add_check_constraint
ALTER TABLE "loans" ADD CONSTRAINT "chk_rails_b1c4e8f2a0" CHECK (renewals >= 0);
ALTER TABLE "fines" ADD CONSTRAINT "fines_amount_nonnegative" CHECK (amount >= 0);
-- add_check_constraint with validate: false
ALTER TABLE "fines" ADD CONSTRAINT "chk_rails_5d7b1c9e02" CHECK (amount < 1000) NOT VALID;

-- add_unique_constraint (Rails 7.1)
ALTER TABLE "holds" ADD CONSTRAINT "uniq_rails_7a4d1e9c33" UNIQUE ("member_id", "book_id") DEFERRABLE INITIALLY DEFERRED;

-- add_exclusion_constraint (Rails 7.1)
ALTER TABLE "events" ADD CONSTRAINT "events_no_overlap" EXCLUDE USING gist (branch_id WITH =, tsrange(starts_at, ends_at) WITH &&);
