// Test only: the PostgreSQL version of the run's server, which the command integration specs of
// `bfloo review` and `bfloo gate` (commands/review/command.integration.spec.ts,
// commands/gate/command.integration.spec.ts) check a report says exactly and otherwise keep out of
// their expected texts, so a newer build of the pinned image (a new minor) breaks none of them;
// and why the tests of those two that read the catalog wait to run on every major

import { readServer } from '@bfloo/database/connection/session';
import { settingsOf } from '@bfloo/database/test/postgres.fixtures';
import type { DatabaseConnection } from '@bfloo/test-harness';

/**
 * Why the command specs that read the catalog run on PostgreSQL 16 only
 * (`describePostgres(…, { versions: 'every', waits })`): the CLI refuses any server but 16
 * (`SUPPORTED_VERSIONS`) until bfloo#69 widens it, which removes this `waits` from each suite that
 * gives it (as of 2026-11-25).
 */
export const CLI_VERSION_WAIT =
  'TODO(postgres-versions): the CLI accepts only PostgreSQL 16 until it reads 15 to 18';

/** What stands in a text for the version of the run's server, once masked: `<version>`. */
export const MASKED_VERSION = '<version>';

// The version a report names: after `PostgreSQL ` in the footer's line and the comment's sentence,
// the digits of a major and a minor
const REPORTED_VERSION = /(Replayed on PostgreSQL )\d+\.\d+/g;

// The version a record holds, in its JSON
const RECORDED_VERSION = /("postgres_version":\s*")\d+\.\d+(")/g;

/**
 * Masks the version of the run's server in a text, so an expected text need not know it: the
 * footer's `Replayed on PostgreSQL 16.15.` and the comment's sentence become `Replayed on
 * PostgreSQL <version>.`, and a record's `"postgres_version":"16.15"` is `"postgres_version":
 * "<version>"`.
 *
 * @param text - What a run printed or wrote.
 * @returns The text with the version masked.
 */
export function maskedVersion(text: string): string {
  return text
    .replace(REPORTED_VERSION, `$1${MASKED_VERSION}`)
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
