// The database a started throwaway is replayed in: the image's own, or one in the target's encoding

import { closeConnection } from '@bfloo/database/connection/close';
import { explain, type Failure } from '@bfloo/database/connection/explain';
import { openConnection } from '@bfloo/database/connection/open';
import type { Settings } from '@bfloo/database/connection/settings';

/**
 * Makes a database in an encoding on the server the settings reach, and says how to reach it:
 * `CREATE DATABASE <name> TEMPLATE template0 LOCALE_PROVIDER libc ENCODING '<encoding>'
 * LC_COLLATE 'C' LC_CTYPE 'C'`.
 *
 * - **`template0`**, because `template1`, which a database is made from unless told otherwise,
 *   is in the image's encoding, and the server refuses another encoding than its template's;
 *   `template0` is the one template that may be copied into any encoding.
 * - **`LOCALE_PROVIDER libc`**, because a database takes its template's provider, and an image
 *   whose `template0` uses ICU (SQL_ASCII is refused) or the builtin provider (every encoding but
 *   UTF8 is refused) would refuse the encodings that libc takes.
 * - **The locale `C`**, the one a single-byte encoding is accepted with: the locale of an
 *   image's `postgres` database, `en_US.utf8`, belongs to UTF8 alone. A collation is compared by
 *   its name across two databases, so the replay's locale is no drift of its own.
 *
 * @param settings - How the server is reached, on a database to run the statement in, as a role
 * that may create databases.
 * @param name - The new database's name, quoted as an identifier.
 * @param encoding - Its encoding as PostgreSQL names it (`server_encoding`), such as `LATIN1`,
 * escaped as a literal.
 * @returns The settings of the new database: the same server, role and limits, its name in place
 * of the database the statement ran in; or why it could not be made, in the server's own words
 * (`explain`): a role that may not create a database, a name taken, an encoding the server does
 * not have.
 */
export async function makeDatabase(
  settings: Settings,
  name: string,
  encoding: string
): Promise<{ settings: Settings } | { problem: Failure }> {
  // 1. The connection, or why it couldn't be opened
  const opened = await openConnection(settings);
  if ('problem' in opened) {
    return opened;
  }
  const { client } = opened;

  // 2. The statement run on its own, as a database can't be made inside a transaction block, and
  // the connection ended either way. The connection is open, so a failure is what the server
  // answered (`explain` is told it is `reading`), not a connection that couldn't be made
  try {
    await client.query(
      `CREATE DATABASE ${client.escapeIdentifier(name)} TEMPLATE template0 LOCALE_PROVIDER libc ENCODING ${client.escapeLiteral(encoding)} LC_COLLATE 'C' LC_CTYPE 'C'`
    );
  } catch (error) {
    return { problem: explain(error, settings, 'reading') };
  } finally {
    await closeConnection(client);
  }

  // 3. The new database's own settings
  return { settings: { ...settings, database: name } };
}

/**
 * Chooses the database a started throwaway is replayed in: the image's own when it is in the
 * encoding the target is in, and else one made in that encoding (`makeDatabase`), whichever the
 * two encodings are (as of 2026-12-11): a UTF8 target is not replayed in an image database in
 * LATIN1. The choice is by what the server reports of the image's database, never by what an
 * image is taken to be.
 *
 * @param settings - How the image's own database is reached.
 * @param found - The encoding that database is in, as the server reports it (`server_encoding`).
 * @param wanted - The encoding the replay's database must be in.
 * @param name - The name of the database to make, when one is made.
 * @returns The settings of the database the replay runs in: `settings` as given, or those of the
 * database made; or why it could not be made, in the server's own words (`makeDatabase`).
 */
export async function replayDatabaseOf(
  settings: Settings,
  found: string,
  wanted: string,
  name: string
): Promise<{ settings: Settings } | { problem: Failure }> {
  // 1. The image's own database, when it is what is wanted
  if (found === wanted) {
    return { settings };
  }

  // 2. Any other: a database of its own, in the encoding wanted
  return makeDatabase(settings, name, wanted);
}
