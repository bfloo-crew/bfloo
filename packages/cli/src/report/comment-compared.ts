// The compared line of the pull request comment: what was compared with what, each side named as
// the pull request names it and linked to GitHub when the repository's address is known (as of
// 2026-11-30)

import { shortCommit } from '../lib/git.ts';
import { inlineCode } from '../review/inline-code.ts';
import { iconMarkdown } from './comment-images.ts';
import { type CommentPlace, NO_PLACE, placeMarkdown } from './comment-place.ts';
import { REPOSITORY_URL } from './constants.ts';

/**
 * What the comment's compared line is told beyond the record (as of 2026-11-30): the names of the
 * pull request's two branches, which the record does not hold (it holds the refs as typed, which
 * for the Action are two commits), and the address of the repository, which the links need. Each
 * is left out when the run was not given it.
 */
export interface ComparedNames {
  /** The pull request's head branch, `feat/orders`; left out: the head's commit is shown. */
  headBranch?: string;
  /** The pull request's base branch, `main`; left out: the base's commit is shown. */
  baseBranch?: string;
  /**
   * The repository's address on its host, `https://github.com/bfloo-crew/bfloo` (`REPOSITORY_URL`
   * holds its shape); left out: no name is a link.
   */
  repositoryUrl?: string;
}

// One segment of a branch's name as a link's address holds it: encoded, and with the characters
// `encodeURIComponent` leaves that can end a Markdown link (`)`) or that git allows in a name
// written as their codes too, so no name can end the link early
function segmentUrl(segment: string): string {
  return encodeURIComponent(segment).replace(
    /[()!'*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

// The address of a branch on the repository's host: each segment of its name encoded, the slashes
// between them kept
function branchUrl(repository: string, branch: string): string {
  return `${repository}/tree/${branch.split('/').map(segmentUrl).join('/')}`;
}

/**
 * Writes a commit as the comment names it: its short hash in a code span, linked to the whole
 * commit on the repository's host when the address is known and has the shape the comment links
 * from.
 *
 * @param commit - The commit's full hash.
 * @param repository - The repository's address (`REPOSITORY_URL`); left out: no link.
 * @returns The Markdown, such as `` [`f1e6839`](https://github.com/o/r/commit/f1e68…) ``.
 */
export function commitMarkdown(commit: string, repository: string | undefined): string {
  const shown = inlineCode(shortCommit(commit));
  if (repository === undefined || !REPOSITORY_URL.test(repository)) return shown;
  return `[${shown}](${repository}/commit/${encodeURIComponent(commit)})`;
}

/**
 * Writes a file of the repository as the comment names it: its path in a code span, linked to the
 * file at a commit on the repository's host when the address is known and has the shape the
 * comment links from.
 *
 * @param path - The file's path from the repository's root, with `/`.
 * @param commit - The commit the link points at, the full hash.
 * @param repository - The repository's address (`REPOSITORY_URL`); left out: no link.
 * @returns The Markdown, such as `` [`bfloo/config.yaml`](https://github.com/o/r/blob/f1e68…/bfloo/config.yaml) ``.
 */
export function fileMarkdown(path: string, commit: string, repository: string | undefined): string {
  const shown = inlineCode(path);
  if (repository === undefined || !REPOSITORY_URL.test(repository)) return shown;
  return `[${shown}](${repository}/blob/${encodeURIComponent(commit)}/${path.split('/').map(segmentUrl).join('/')})`;
}

// One side of the comparison: the branch's name or, when none was given, the commit's short hash,
// in a code span, linked to the branch or the full commit when the repository is known
function sideMarkdown(
  branch: string | undefined,
  commit: string,
  repository: string | undefined
): string {
  // 1. The commit as git shows it, when no branch was given
  if (branch === undefined) return commitMarkdown(commit, repository);

  // 2. The branch as given, linked when the repository is known
  const shown = inlineCode(branch);
  if (repository === undefined || !REPOSITORY_URL.test(repository)) return shown;
  return `[${shown}](${branchUrl(repository, branch)})`;
}

/**
 * Writes the compared line: the small `compared` icon, then `Compared <head> with <base>`, each
 * name in a code span. A name is the branch when the run was given it, else the commit as seven
 * characters (the base's is the merge base, where the head branched off), and a link to GitHub
 * when the repository's address is given: to the branch, or to the whole commit. The line ends with
 * the database and the folder the comment is about, where there is one (`placeMarkdown`).
 *
 * @param record - The review record, or any value whose `head` and `base` hold the two commits
 * (a review that could not run has no record, as of 2026-11-30).
 * @param names - The branches and the repository's address, ({@link ComparedNames}).
 * @param version - The CLI's version, which decides the ref the icon is read at.
 * @param place - The database and the folder the comment is about ({@link CommentPlace}); left out:
 * neither.
 * @returns The line.
 */
export function comparedMarkdown(
  record: { head: { commit: string }; base: { commit: string } },
  names: ComparedNames,
  version: string,
  place: CommentPlace = NO_PLACE
): string {
  const head = sideMarkdown(names.headBranch, record.head.commit, names.repositoryUrl);
  const base = sideMarkdown(names.baseBranch, record.base.commit, names.repositoryUrl);
  return `${iconMarkdown('compared.svg', version)} Compared ${head} with ${base}${placeMarkdown(place)}`;
}
