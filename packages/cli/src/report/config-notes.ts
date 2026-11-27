// The line a report adds about the config's part in the replay's PostgreSQL major, with the link to
// the page that tells every config option (as of 2026-11-27): the note of a key a gate did not
// follow. The footer places it

import { CONFIG_DOCS } from '../config/constants.ts';
import { urlLink } from '../output/links.ts';
import { mark } from '../output/spans.ts';
import type { Line } from '../output/types.ts';
import { type GateMajorNote, gateMajorNoteWords } from './scope-words.ts';

/**
 * The note of a gate whose target's database has a `postgres_version` that differs from the major
 * the target runs, to stand under the footer: `• bfloo/config.yaml says PostgreSQL 17 for main;
 * production runs 16, which the gate replayed on.` and the link to the config's page.
 *
 * @param note - What the config says and the target runs ({@link GateMajorNote}).
 * @returns The line.
 */
export function gateMajorNoteLine(note: GateMajorNote): Line {
  return [mark('note'), ' ', ...gateMajorNoteWords(note), ' ', urlLink(CONFIG_DOCS)];
}
