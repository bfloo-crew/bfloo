// Test only: a script a migrate command runs after the test migrator, to write down who the
// database lets it be: the role of the address it was given and whether that role is a superuser,
// to the file $ROLE as `<role> <t or f>` (commands/review/supabase.docker.spec.ts), run with bun by
// its absolute path: `bun role.fixtures.ts`

import { writeFileSync } from 'node:fs';
import { Client } from 'pg';

// The file the answer goes to
const file = process.env.ROLE;

// The database's address
const url = process.env.DATABASE_URL;

// The script can't run without either
if (file === undefined || url === undefined) {
  throw new Error('ROLE and DATABASE_URL must be set');
}

// The role the address logs in as, and whether PostgreSQL counts it a superuser
const client = new Client({ connectionString: url });
try {
  await client.connect();
  const asked = await client.query<{ role: string; superuser: boolean }>(
    'SELECT current_user AS role, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS superuser'
  );
  const row = asked.rows[0];
  writeFileSync(file, `${row?.role} ${row?.superuser === true ? 't' : 'f'}\n`);
} finally {
  await client.end();
}
