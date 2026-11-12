-- Test only: the pull request's migration, run on base.sql as one multi-statement query (Active
-- Record runs each statement on its own inside one transaction; the test sends the file as one
-- query). Written for bfloo's tests in Active Record's style; a line marked `by hand:` is what a
-- team adds to what Active Record would write (as of 2026-11-12).

-- create_enum, add_enum_value, rename_enum, rename_enum_value
CREATE TYPE "reservation_status" AS ENUM ('requested', 'confirmed', 'cancelled');
ALTER TYPE "loan_status" ADD VALUE 'overdue' AFTER 'active';
ALTER TYPE "copy_condition" RENAME TO "copy_state";
ALTER TYPE "copy_state" RENAME VALUE 'worn' TO 'poor';

-- by hand: a label removed (PostgreSQL cannot drop one in place): a new type takes the column and
-- the old name
CREATE TYPE "hold_state_new" AS ENUM ('pending', 'ready', 'cancelled');
ALTER TABLE "holds" ALTER COLUMN "state" DROP DEFAULT;
ALTER TABLE "holds" ALTER COLUMN "state" TYPE "hold_state_new" USING ("state"::text::"hold_state_new");
ALTER TYPE "hold_state" RENAME TO "hold_state_old";
ALTER TYPE "hold_state_new" RENAME TO "hold_state";
DROP TYPE "hold_state_old";
ALTER TABLE "holds" ALTER COLUMN "state" SET DEFAULT 'pending';

-- create_table
CREATE TABLE "reservations" ("id" bigserial primary key, "event_id" bigint NOT NULL, "room" character varying NOT NULL, "status" "reservation_status" DEFAULT 'requested' NOT NULL, "created_at" timestamp(6) NOT NULL, "updated_at" timestamp(6) NOT NULL);
CREATE INDEX "index_reservations_on_event_id" ON "reservations" ("event_id");
ALTER TABLE "reservations" ADD CONSTRAINT "fk_rails_e5f6a7b8c9" FOREIGN KEY ("event_id") REFERENCES "events" ("id");

-- create_join_table
CREATE TABLE "books_subjects" ("book_id" bigint NOT NULL, "subject_id" bigint NOT NULL);

-- drop_table
DROP TABLE "archive"."retired_copies";

-- rename_column, and the index Active Record renames after it
ALTER TABLE "authors" RENAME COLUMN "name" TO "full_name";
ALTER INDEX "index_authors_on_name" RENAME TO "index_authors_on_full_name";

-- rename_table, and what Active Record renames after it: the id sequence, the primary key's index
-- (and so its constraint) and the indexes named after the table
ALTER TABLE "members" RENAME TO "patrons";
ALTER SEQUENCE "members_id_seq" RENAME TO "patrons_id_seq";
ALTER INDEX "members_pkey" RENAME TO "patrons_pkey";
ALTER INDEX "index_members_on_email" RENAME TO "index_patrons_on_email";
ALTER INDEX "index_members_on_card_number" RENAME TO "index_patrons_on_card_number";

-- rename_index
ALTER INDEX "index_copies_on_book_id" RENAME TO "index_copies_on_book";

-- add_column, and with a default that is not null
ALTER TABLE "branches" ADD "phone" character varying;
ALTER TABLE "books" ADD "language" character varying DEFAULT 'en' NOT NULL;

-- remove_column
ALTER TABLE "books" DROP COLUMN "rating";

-- change_column to another type
ALTER TABLE "books" ALTER COLUMN "pages" TYPE bigint USING pages::bigint;
ALTER TABLE "copies" ALTER COLUMN "barcode" TYPE character varying(32);

-- change_column_null, both ways
ALTER TABLE "branches" ALTER COLUMN "opened_on" SET NOT NULL;
ALTER TABLE "events" ALTER COLUMN "capacity" DROP NOT NULL;

-- change_column_default: to a value, to another, to nil
ALTER TABLE "copies" ALTER COLUMN "loan_days" SET DEFAULT 21;
ALTER TABLE "loans" ALTER COLUMN "renewals" SET DEFAULT 1;
ALTER TABLE "fines" ALTER COLUMN "amount" DROP DEFAULT;
-- change_column_default to the value it already has
ALTER TABLE "patrons" ALTER COLUMN "verified" SET DEFAULT FALSE;

-- add_reference
ALTER TABLE "loans" ADD "branch_id" bigint;
CREATE INDEX "index_loans_on_branch_id" ON "loans" ("branch_id");
ALTER TABLE "loans" ADD CONSTRAINT "fk_rails_f1e2d3c4b5" FOREIGN KEY ("branch_id") REFERENCES "branches" ("id");

-- remove_reference (the column takes its index with it)
ALTER TABLE "copies" DROP CONSTRAINT "fk_rails_3c4d5e6f70";
ALTER TABLE "copies" DROP COLUMN "branch_id";

-- add_foreign_key
ALTER TABLE "events" ADD CONSTRAINT "fk_rails_9a8b7c6d5e" FOREIGN KEY ("host_id") REFERENCES "patrons" ("id");

-- remove_foreign_key
ALTER TABLE "sign_ups" DROP CONSTRAINT "fk_rails_b4c5d6e7f8";

-- remove_foreign_key and add_foreign_key with another on_delete
ALTER TABLE "holds" DROP CONSTRAINT "fk_rails_5e6f708192";
ALTER TABLE "holds" ADD CONSTRAINT "fk_rails_5e6f708192" FOREIGN KEY ("member_id") REFERENCES "patrons" ("id") ON DELETE RESTRICT;

-- remove_foreign_key and add_foreign_key again, unchanged
ALTER TABLE "copies" DROP CONSTRAINT "fk_rails_2b3c4d5e6f";
ALTER TABLE "copies" ADD CONSTRAINT "fk_rails_2b3c4d5e6f" FOREIGN KEY ("book_id") REFERENCES "books" ("id");

-- validate_foreign_key
ALTER TABLE "fines" VALIDATE CONSTRAINT "fk_rails_708192a3b4";

-- add_check_constraint, and one with a name
ALTER TABLE "books" ADD CONSTRAINT "chk_rails_0a1b2c3d4e" CHECK (price >= 0);
ALTER TABLE "events" ADD CONSTRAINT "events_capacity_positive" CHECK (capacity > 0);

-- remove_check_constraint
ALTER TABLE "loans" DROP CONSTRAINT "chk_rails_b1c4e8f2a0";

-- validate_check_constraint
ALTER TABLE "fines" VALIDATE CONSTRAINT "chk_rails_5d7b1c9e02";

-- add_index, remove_index, a unique index
CREATE INDEX "index_holds_on_state" ON "holds" ("state");
DROP INDEX "index_books_on_title";
CREATE UNIQUE INDEX "index_subjects_on_name" ON "subjects" ("name");

-- remove_index and add_index again under its name with other columns
DROP INDEX "index_loans_on_member_id_and_status";
CREATE INDEX "index_loans_on_member_id_and_status" ON "loans" ("member_id", "status", "due_on");

-- remove_index and add_index again, unchanged
DROP INDEX "index_loans_on_loaned_at";
CREATE INDEX "index_loans_on_loaned_at" ON "loans" ("loaned_at" DESC);

-- by hand: a primary key changed
ALTER TABLE "sign_ups" DROP CONSTRAINT "sign_ups_pkey";
ALTER TABLE "sign_ups" ADD PRIMARY KEY ("event_id", "member_id", "registered_at");

-- by hand: a table moved to the other schema
ALTER TABLE "notices" SET SCHEMA "archive";

-- by hand: a foreign key made not deferrable (Active Record has no change for it)
ALTER TABLE "sign_ups" ALTER CONSTRAINT "fk_rails_a3b4c5d6e7" NOT DEFERRABLE;

-- by hand: a column given another collation
ALTER TABLE "patrons" ALTER COLUMN "sort_name" TYPE character varying COLLATE "POSIX";

-- by hand: a generated column made again with another expression (PostgreSQL 16 cannot change one)
ALTER TABLE "books" DROP COLUMN "title_lower";
ALTER TABLE "books" ADD "title_lower" character varying GENERATED ALWAYS AS (lower(btrim(title))) STORED;

-- remove_index and add_index again under its name with other included columns
DROP INDEX "index_loans_on_copy_id";
CREATE INDEX "index_loans_on_copy_id" ON "loans" ("copy_id") INCLUDE ("due_on", "status");

-- remove_index and add_index again under its name with another condition
DROP INDEX "index_books_on_isbn";
CREATE UNIQUE INDEX "index_books_on_isbn" ON "books" ("isbn") WHERE (isbn IS NOT NULL AND isbn <> '');
