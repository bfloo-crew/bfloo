// Test only: a small migration tool standing in for a team's own (Prisma, Rails, plain SQL), for
// the specs that replay a pull request (replay/replay.integration.spec.ts and
// commands/review/command.integration.spec.ts), run with bun by its absolute path in a
// checkout: `bun migrator.fixtures.ts [variable]`. When $WHERE names a file, the tool first appends
// the folder it runs in to it, so a spec can look for what a replay left behind. A migration that
// fails is rolled back, and the tool ends with exit code 1 and bun's error dump, then the line
// `failed <file>: <PostgreSQL's error code>`

import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';

// The variable the database's address is read from: the first argument, or DATABASE_URL
const variable = process.argv[2] ?? 'DATABASE_URL';

// The database's address, which the tool can't run without
const url = process.env[variable];
if (url === undefined) {
  throw new Error(`${variable} is not set`);
}

// The folder it runs in, recorded where $WHERE says
const where = process.env.WHERE;
if (where !== undefined) {
  appendFileSync(where, `${process.cwd()}\n`);
}

// The migrations folder of the folder it runs in
const folder = join(process.cwd(), 'migrations');

// The .sql files of migrations/, in name order
const files = readdirSync(folder)
  .filter((name) => name.endsWith('.sql'))
  .sort();

// The connection, and the table that records what was applied (a name Rails, golang-migrate,
// dbmate and Ecto each give theirs)
const client = new Client({ connectionString: url });
try {
  await client.connect();
  await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY)');
  const applied = await client.query<{ version: string }>('SELECT version FROM schema_migrations');
  const done = new Set(applied.rows.map((row) => row.version));

  // Each migration not yet applied, in one transaction with its record
  for (const name of files.filter((file) => !done.has(file))) {
    await client.query('BEGIN');
    try {
      await client.query(readFileSync(join(folder, name), 'utf8'));
      await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [name]);
      await client.query('COMMIT');
    } catch (error) {
      // The migration undone, and the run ended with an error; as it ends, one line of our own
      // names the migration and PostgreSQL's code for what failed, after bun's error dump
      await client.query('ROLLBACK');
      const code = error instanceof Error && 'code' in error ? String(error.code) : 'unknown';
      process.on('exit', () => console.error(`failed ${name}: ${code}`));
      throw new Error(`${name} failed`, { cause: error });
    }
    console.log(`applied ${name}`);
  }
} finally {
  await client.end();
}
