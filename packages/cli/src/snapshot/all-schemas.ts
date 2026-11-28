// Transitional: the snapshot of every schema a database has, until the config says which to compare
// (as of 2026-11-28)
// TODO(snapshot): the config's list of schemas replaces this file in the next commit of #70: every
// caller then passes `readSnapshot` its database's list, and this file is deleted.

import { explain, type Failure } from '@bfloo/database/connection/explain';
import { openConnection } from '@bfloo/database/connection/open';
import { readOnly } from '@bfloo/database/connection/session';
import type { Settings } from '@bfloo/database/connection/settings';

import { BFLOO_NAMESPACE } from './constants.ts';
import { readSchemasIn, readSnapshotIn } from './read.ts';
import type { Snapshot } from './types.ts';

/**
 * Reads the snapshot of a database in every schema it has: what `readSnapshot` read before it took
 * a list, so no output changes in the commit that adds the list (as of 2026-11-28). The schemas
 * the database has (`readSchemasIn`) are read first, in the same read-only transaction as the
 * snapshot, so the two see one moment; bfloo's own namespace is added to them, as it was read
 * before (its tables are listed as left out, which the replay's check for an empty database
 * counts). Transitional, so its costs are kept: the schemas are read twice (once here, once for
 * `Snapshot.schemas`), and the references query runs although, every schema being compared, it can
 * answer nothing; the config's list of schemas replaces it in the next commit of #70 (as of
 * 2026-11-28).
 *
 * @param settings - How the database is reached (`connectionSettings`).
 * @returns The snapshot; or why it couldn't be read, in a person's words (`explain`: a
 * {@link Failure}).
 */
export async function readSnapshotOfAllSchemas(
  settings: Settings
): Promise<{ snapshot: Snapshot } | { problem: Failure }> {
  // 1. The connection, or why it couldn't be opened
  const opened = await openConnection(settings);
  if ('problem' in opened) {
    return opened;
  }
  const { client } = opened;

  try {
    // 2. The schemas the database has, then the snapshot of them and bfloo's own, in one
    // transaction
    const snapshot = await readOnly(
      client,
      async (session) => {
        const schemas = await readSchemasIn(session);
        return readSnapshotIn(session, [...schemas, BFLOO_NAMESPACE]);
      },
      settings.limits.query
    );
    return { snapshot };
  } catch (error) {
    // 3. A failure said in words; the connection is ended either way, below
    return { problem: explain(error, settings, 'reading') };
  } finally {
    await client.end().catch(() => {});
  }
}
