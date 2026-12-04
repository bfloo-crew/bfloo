// `isMigrationFile`: which paths of a commit's tree are migration files, for the tools the manual
// names and for the paths that only look like one (as of 2026-12-04)

import { describe, expect, test } from 'bun:test';

import { isMigrationFile } from './migration-files.ts';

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
