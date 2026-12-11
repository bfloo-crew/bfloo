// Test only: reads the snapshot of every schema a test's database has, for the specs of the
// snapshot, the diff and the findings, whose tests make schemas of their own and compare them all
// (as of 2026-11-28). The CLI itself never reads every schema: a run reads the schemas its config
// lists (`readSnapshot`).

import { explain, type Failure } from '@bfloo/database/connection/explain';
import { openConnection } from '@bfloo/database/connection/open';
import { readOnly } from '@bfloo/database/connection/session';
import type { Settings } from '@bfloo/database/connection/settings';

import { BFLOO_NAMESPACE } from '../snapshot/constants.ts';
import { readSchemasIn, readSnapshotIn } from '../snapshot/read.ts';
import type { Snapshot } from '../snapshot/types.ts';

/**
 * Reads the snapshot of a database in every schema it has, with bfloo's own namespace beside
 * them so its tables are listed as left out. The schemas are read first, in the same read-only
 * transaction as the snapshot, so the two see one moment.
 *
 * @param settings - How the database is reached.
 * @param display - Whether to read the display print of each table's definitions too, as the gate
 * reads a target (`readSnapshot`'s `display`); `false` by default.
 * @returns The snapshot; or why it couldn't be read, in a person's words.
 */
export async function readSnapshotOfEverySchema(
  settings: Settings,
  display = false
): Promise<{ snapshot: Snapshot } | { problem: Failure }> {
  // 1. The connection, or why it couldn't be opened
  const opened = await openConnection(settings);
  if ('problem' in opened) {
    return opened;
  }
  const { client } = opened;

  try {
    // 2. The schemas the database has, then the snapshot of them in one transaction
    const snapshot = await readOnly(
      client,
      async (session) => {
        const schemas = await readSchemasIn(session);
        return readSnapshotIn(session, [...schemas, BFLOO_NAMESPACE], display ? { display } : {});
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
