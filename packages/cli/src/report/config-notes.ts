// The lines a report adds about the config, with the link to the page that tells every config
// option (as of 2026-11-27): the note of a key a gate did not follow, the note of an image a
// given database made unused (as of 2026-11-28), and the lines of a schema the config lists that
// no database has. The footer places the first two last; `bfloo review` and `bfloo gate` place
// the third under the Schemas block

import { MANUAL_PAGES } from '../manual/constants.ts';
import { manualPage } from '../manual/page.ts';
import { hung } from '../output/layout.ts';
import { urlLink } from '../output/links.ts';
import { mark } from '../output/spans.ts';
import type { Line } from '../output/types.ts';
import {
  type GateMajorNote,
  gateMajorNoteWords,
  type ImageNotUsedNote,
  imageNotUsedWords,
  schemaTypoWords
} from './scope-words.ts';

// How far the config's link is moved in under the words of the line above it: past a mark and its
// space
const LINK_INDENT = 2;

// The page that tells every config option, in the manual of the record's own version (as of
// 2026-12-07), which each note of this file ends with
function configPage(version: string): string {
  return manualPage(version, MANUAL_PAGES.config);
}

/**
 * The note of a gate whose target's database has a `version` that differs from the major
 * the target runs, to stand under the footer: `• bfloo/config.yaml says PostgreSQL 17 for main;
 * production runs 16, which the gate replayed on.` and the link to the config's page.
 *
 * @param note - What the config says and the target runs ({@link GateMajorNote}).
 * @param version - The version of bfloo that made the record, whose manual the link opens
 * (`GateRecord.bflooVersion`).
 * @returns The line.
 */
export function gateMajorNoteLine(note: GateMajorNote, version: string): Line {
  return [mark('note'), ' ', ...gateMajorNoteWords(note), ' ', urlLink(configPage(version))];
}

/**
 * The note of a run that replayed on the database given in `BFLOO_REPLAY_DATABASE_URL` while the
 * config names an image for the databases it replays, to end the footer (as of 2026-11-28): `•
 * bfloo/config.yaml names the image supabase/postgres:17.12.0.002 for main; the run used the
 * database given in BFLOO_REPLAY_DATABASE_URL, so the image was not used.` and the link to the
 * config's page.
 *
 * @param note - The image and the databases that name it ({@link ImageNotUsedNote}).
 * @param version - The version of bfloo that made the record, whose manual the link opens
 * (`ReviewRecord.bflooVersion`).
 * @returns The line.
 */
export function imageNotUsedLine(note: ImageNotUsedNote, version: string): Line {
  return [mark('note'), ' ', ...imageNotUsedWords(note), ' ', urlLink(configPage(version))];
}

/**
 * The lines of the schemas the config lists that none of the databases a run read has, to stand
 * under the Schemas block (as of 2026-11-28): a warning line for each (`⚠ 'pubic' is in
 * bfloo/config.yaml but in none of the databases: check its spelling.`), then the link to the
 * config's page once, under them. They are outside the counts and leave the verdict as it is.
 *
 * @param notFound - The listed schemas that no database has (`RecordSchemas.notFound`).
 * @param version - The version of bfloo that made the record, whose manual the link opens
 * (`ReviewRecord.bflooVersion`).
 * @returns The lines; none when every listed schema is in a database.
 */
export function schemaTypoLines(notFound: readonly string[], version: string): Line[] {
  // 1. Nothing to say when every listed schema is somewhere
  if (notFound.length === 0) return [];

  // 2. A warning for each, then the link to the page that tells the config under them
  return [
    ...notFound.map((name) => hung([mark('warn'), ' '], schemaTypoWords(name))),
    [' '.repeat(LINK_INDENT), urlLink(configPage(version))]
  ];
}
