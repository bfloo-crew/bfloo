// Test only: a stand-in for a team's migrate command that succeeds and leaves its database refusing
// connections, for the replay's specs (replay/replay.integration.spec.ts), run with bun by its
// absolute path: `bun lock-out.fixtures.ts`. It reads the server's own database address from
// $ADMIN_URL and the database to lock from $LOCKED_DATABASE

import { Client } from 'pg';

// The server's own database address, which the tool can't run without
const admin = process.env.ADMIN_URL;

// The database to lock, which the tool can't run without
const locked = process.env.LOCKED_DATABASE;
if (admin === undefined || locked === undefined) {
  throw new Error('ADMIN_URL and LOCKED_DATABASE must be set');
}

// A database can't be altered from inside itself, so it is done from the server's own database
const client = new Client({ connectionString: admin });
try {
  await client.connect();
  await client.query(`ALTER DATABASE "${locked}" ALLOW_CONNECTIONS false`);
} finally {
  await client.end();
}
