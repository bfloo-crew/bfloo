// Test only: the PostgreSQL version of the run's server, which the command integration specs of
// `bfloo review` and `bfloo gate` (commands/review/command.integration.spec.ts,
// commands/gate/command.integration.spec.ts) check a report says exactly and otherwise keep out of
// their expected texts, so a newer build of the pinned image (a new minor) breaks none of them

import { readServer } from '@bfloo/database/connection/session';
import { settingsOf } from '@bfloo/database/test/postgres.fixtures';
import type { DatabaseConnection } from '@bfloo/test-harness';

/** What stands in a text for the version of the run's server, once masked: `<version>`. */
export const MASKED_VERSION = '<version>';

// The version a report names: after `PostgreSQL ` in the footer's line, the digits of a major and a
// minor
const REPORTED_VERSION = /(Replayed on PostgreSQL )\d+\.\d+/g;

// The version the comment names (as of 2026-11-30): in the closed line of what was checked, after
// `on `, and as the first line of how the review was run, after `- `
const COMMENT_VERSION = /(<summary>What was checked: .*, on PostgreSQL |^- PostgreSQL )\d+\.\d+/gm;

// The version a record holds, in its JSON
const RECORDED_VERSION = /("engine_version":\s*")\d+\.\d+(")/g;

/**
 * Masks the version of the run's server in a text, so an expected text need not know it: the
 * footer's `Replayed on PostgreSQL 16.15.` becomes `Replayed on PostgreSQL <version>.`, the
 * comment's `on PostgreSQL 16.15` (the closed line of what was checked) and its line `- PostgreSQL
 * 16.15, …` of how the review was run the same, and a record's `"engine_version":"16.15"` is
 * `"engine_version": "<version>"`.
 *
 * @param text - What a run printed or wrote.
 * @returns The text with the version masked.
 */
export function maskedVersion(text: string): string {
  return text
    .replace(REPORTED_VERSION, `$1${MASKED_VERSION}`)
    .replace(COMMENT_VERSION, `$1${MASKED_VERSION}`)
    .replace(RECORDED_VERSION, `$1${MASKED_VERSION}$2`);
}

/**
 * Asks the run's server its version as a report names it.
 *
 * @param connection - A database of the run's server (`freshDatabase`).
 * @returns The version, such as `16.15`.
 * @throws {Error} When the server can't be asked: a bug of the test's setup.
 */
export async function versionOf(connection: DatabaseConnection): Promise<string> {
  const read = await readServer(settingsOf(connection));
  if ('problem' in read) throw new Error('The run’s server could not be asked its version.');
  return read.server.version;
}
