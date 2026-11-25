// The lines a report adds about the config's part in the replay's PostgreSQL major, each with the
// link to the page that tells every config option (as of 2026-11-25): the warning of a config a
// review passed over, and the note of a key a gate did not follow. The footer places them

import { CONFIG_DOCS } from '../config/constants.ts';
import { urlLink } from '../output/links.ts';
import { mark } from '../output/spans.ts';
import type { Line } from '../output/types.ts';
import { configProblemsWords, type GateMajorNote, gateMajorNoteWords } from './scope-words.ts';

/**
 * The warning of a review that passed over a config with problems, to stand where the submodules'
 * warning does: `⚠ bfloo/config.yaml has problems, so it was not read: run bfloo to see them.` and
 * the link to the page that tells every config option.
 *
 * @returns The line.
 */
export function configProblemsLine(): Line {
  return [mark('warn'), ' ', ...configProblemsWords(), ' ', urlLink(CONFIG_DOCS)];
}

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
