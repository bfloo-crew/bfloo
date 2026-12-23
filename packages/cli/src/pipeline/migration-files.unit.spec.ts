// `isMigrationFile`: which paths of a commit's tree are migration files, for the tools the manual
// names and for the paths that only look like one (as of 2026-12-04); and `runsOnce`: which of them
// a database runs once and remembers, by the number in the name (as of 2026-12-23)

import { describe, expect, test } from 'bun:test';

import { isMigrationFile, runsOnce } from './migration-files.ts';

// Paths that are migration files, by the tool that writes them
const COUNT: readonly (readonly [string, string])[] = [
  ['Drizzle', 'drizzle/0000_first.sql'],
  ['Drizzle’s journal', 'drizzle/meta/_journal.json'],
  ['Prisma', 'prisma/migrations/20260101000000_init/migration.sql'],
  ['Prisma’s lock file', 'prisma/migrations/migration_lock.toml'],
  ['dbmate', 'db/migrations/20260101000000_init.sql'],
  ['golang-migrate', 'migrations/000001_init.up.sql'],
  ['Rails', 'db/migrate/20260101000000_create_users.rb'],
  ['Django', 'app/migrations/0001_initial.py'],
  ['Alembic', 'alembic/versions/ae1027a6acf_init.py'],
  ['Flyway', 'sql/V1__init.sql'],
  ['Liquibase', 'src/main/resources/db/changelog/db.changelog-master.xml'],
  ['a .sql file anywhere', 'schema.sql'],
  ['a path in another case', 'DB/Migrations/001_Init.SQL'],
  ['a folder in another case', 'Db/Migrate/Create_Users.rb'],
  ['a folder with the word inside its name', 'db/all-migrations-here/one.txt']
];

// Paths that are not
const DO_NOT_COUNT: readonly (readonly [string, string])[] = [
  ['a placeholder in a migrations folder', 'db/migrations/.gitkeep'],
  ['any file that starts with a dot in one', 'migrations/.hidden.sql'],
  ['Django’s package marker', 'app/migrations/__init__.py'],
  ['a file named for migrating', 'src/migrate.ts'],
  ['a file named for migrations', 'src/migrations.ts'],
  ['a readme', 'README.md'],
  ['a file in an ordinary folder', 'src/db/client.ts'],
  ['a file named for a changelog', 'CHANGELOG.md'],
  ['a file named for Drizzle', 'drizzle.config.ts']
];

describe('isMigrationFile', () => {
  test.each(COUNT)('counts %s: %s', (_, path) => {
    expect(isMigrationFile(path)).toBe(true);
  });

  test.each(DO_NOT_COUNT)('does not count %s: %s', (_, path) => {
    expect(isMigrationFile(path)).toBe(false);
  });
});

// Migrations that run once, by the tool that names them so
const RUN_ONCE: readonly (readonly [string, string])[] = [
  ['dbmate', 'db/migrations/20260105120000_drop_phone.sql'],
  ['Drizzle', 'drizzle/0001_dark_phoenix.sql'],
  ['Prisma', 'prisma/migrations/20260105120000_drop_phone/migration.sql'],
  ['Rails', 'db/migrate/20260105120000_drop_phone.rb'],
  ['Django', 'shop/migrations/0002_drop_phone.py'],
  ['golang-migrate', 'migrations/000002_drop_phone.up.sql'],
  ['goose', 'db/migrations/00002_drop_phone.sql'],
  ['Knex', 'migrations/20260105120000_drop_phone.js'],
  ['Flyway', 'src/main/resources/db/migration/V2__drop_phone.sql'],
  ['Flyway, a small v', 'db/migration/v2.1__drop_phone.sql'],
  ['Ecto', 'priv/repo/migrations/20260105120000_drop_phone.exs'],
  ['Supabase', 'supabase/migrations/20260105120000_drop_phone.sql'],
  ['a path in another case', 'DB/Migrations/20260105_X/MIGRATION.SQL'],
  ['a numbered .sql file at the root', '001_init.sql']
];

// Paths that are not: written again on every change, run again as they change, or never run
const NOT_ONCE: readonly (readonly [string, string])[] = [
  ['dbmate’s schema', 'db/schema.sql'],
  ['Rails’ schema', 'db/structure.sql'],
  ['Drizzle’s journal', 'drizzle/meta/_journal.json'],
  ['Drizzle’s snapshot', 'drizzle/meta/0001_snapshot.json'],
  ['Prisma’s lock file', 'prisma/migrations/migration_lock.toml'],
  ['Prisma’s way back', 'prisma/migrations/20260105120000_drop_phone/down.sql'],
  ['golang-migrate’s way back', 'migrations/000002_drop_phone.down.sql'],
  ['Flyway’s repeatable', 'db/migration/R__views.sql'],
  ['Flyway’s undo', 'db/migration/U2__drop_phone.sql'],
  ['a seed file', 'supabase/seed.sql'],
  ['a migration.sql in a folder with no number', 'db/migrations/init/migration.sql'],
  ['a file with no number in a numbered folder', 'migrations/001/notes.txt'],
  ['a numbered file in an ordinary folder', 'docs/2026-plan.md'],
  ['Alembic, whose names are hashes', 'alembic/versions/ae1027a6acf_init.py'],
  ['Liquibase’s changelog', 'db/changelog/db.changelog-master.xml']
];

describe('runsOnce', () => {
  test.each(RUN_ONCE)('counts %s: %s', (_, path) => {
    expect(runsOnce(path)).toBe(true);
  });

  test.each(NOT_ONCE)('does not count %s: %s', (_, path) => {
    expect(runsOnce(path)).toBe(false);
  });
});
