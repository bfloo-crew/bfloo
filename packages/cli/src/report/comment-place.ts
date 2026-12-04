// What a pull request comment is about, where one pull request can have several (as of 2026-12-04):
// the database the run named and the project's folder in the repository. The comment says them
// after what was compared, and its own link to "Not checked" holds them, as two comments on one
// page must not share an anchor

import { inlineCode } from '../review/inline-code.ts';
import { NOT_CHECKED_ANCHOR } from './constants.ts';

/** The database and the project a comment is about. */
export interface CommentPlace {
  /** The database the run named, by its name in the config (`--db`); `null` when it named none. */
  database: string | null;
  /** The project's folder from the repository's root, `apps/api`; empty for the root itself. */
  folder: string;
}

/** The place of a run that named no database, for a project at the repository's root. */
export const NO_PLACE: CommentPlace = { database: null, folder: '' };

// A name as a part of an anchor: its letters and digits kept, every other character written as its
// code between underscores, so two names never give the same part, and a `-` only parts them
function anchorPart(name: string): string {
  return [...name]
    .map((character) =>
      /^[A-Za-z0-9]$/.test(character) ? character : `_${character.codePointAt(0)?.toString(16)}_`
    )
    .join('');
}

/**
 * Says what a comment is about, to follow what was compared: `` for the database `billing` ``,
 * `` in `apps/api` ``, or both, the database first; each starts with a space.
 *
 * @param place - The database and the folder ({@link CommentPlace}).
 * @returns The words as Markdown; empty for a project at the repository's root whose run named no
 * database.
 */
export function placeMarkdown(place: CommentPlace): string {
  const database = place.database === null ? '' : ` for the database ${inlineCode(place.database)}`;
  const folder = place.folder === '' ? '' : ` in ${inlineCode(place.folder)}`;
  return `${database}${folder}`;
}

/**
 * Names the anchor before "Not checked" in a comment: `NOT_CHECKED_ANCHOR`, and for a comment about
 * a folder or a database the two after it, so the link of one comment never opens another's list.
 *
 * @param place - The database and the folder ({@link CommentPlace}).
 * @returns The anchor's name, such as `bfloo-not-checked-dir-apps_2f_api-database-billing`, without
 * the `user-content-` GitHub puts before it.
 */
export function notCheckedAnchor(place: CommentPlace): string {
  const folder = place.folder === '' ? '' : `-dir-${anchorPart(place.folder)}`;
  const database = place.database === null ? '' : `-database-${anchorPart(place.database)}`;
  return `${NOT_CHECKED_ANCHOR}${folder}${database}`;
}
