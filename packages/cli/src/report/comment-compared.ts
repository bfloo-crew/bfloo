// The compared line of the pull request comment: what was compared with what, each side named as
// the pull request names it and linked to GitHub when the repository's address is known (as of
// 2026-11-30)

import { shortCommit } from '../lib/git.ts';
import { inlineCode } from '../review/inline-code.ts';
import type { ReviewRecord } from '../review/types.ts';
import { iconMarkdown } from './comment-images.ts';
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
   * The repository's address on its host, `https://github.com/Bfloo-App/bfloo` (`REPOSITORY_URL`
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

// One side of the comparison: the branch's name or, when none was given, the commit's short hash,
// in a code span, linked to the branch or the full commit when the repository is known
function sideMarkdown(
  branch: string | undefined,
  commit: string,
  repository: string | undefined
): string {
  // 1. The words: the branch as given, else the commit as git shows it
  const shown = inlineCode(branch === undefined ? shortCommit(commit) : branch);
  if (repository === undefined || !REPOSITORY_URL.test(repository)) return shown;

  // 2. The link: to the branch, or to the whole commit
  const url =
    branch === undefined
      ? `${repository}/commit/${encodeURIComponent(commit)}`
      : branchUrl(repository, branch);
  return `[${shown}](${url})`;
}

/**
 * Writes the compared line: the small `compared` icon, then `Compared <head> with <base>`, each
 * name in a code span. A name is the branch when the run was given it, else the commit as seven
 * characters (the base's is the merge base, where the head branched off), and a link to GitHub
 * when the repository's address is given: to the branch, or to the whole commit.
 *
 * @param record - The review record, whose revisions hold the two commits.
 * @param names - The branches and the repository's address, ({@link ComparedNames}).
 * @param version - The CLI's version, which decides the ref the icon is read at.
 * @returns The line.
 */
export function comparedMarkdown(
  record: Pick<ReviewRecord, 'head' | 'base'>,
  names: ComparedNames,
  version: string
): string {
  const head = sideMarkdown(names.headBranch, record.head.commit, names.repositoryUrl);
  const base = sideMarkdown(names.baseBranch, record.base.commit, names.repositoryUrl);
  return `${iconMarkdown('compared.svg', version)} Compared ${head} with ${base}`;
}
