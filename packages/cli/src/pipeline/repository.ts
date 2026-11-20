// What `bfloo review` and `bfloo gate` find before they replay: the git repository the folder is in,
// the throwaway database's settings from its variable (when one is given), the commit each ref names and the point
// where the head branched off the base. Each gives a value or a problem in a person's words

import type { Settings } from '@bfloo/database/connection/settings';
import { asCommand, asPath, asVariable, say, type Words } from '@bfloo/words';

import { commitOf, currentBranchOf, gitRoot, mergeBaseOf } from '../lib/git.ts';
import { connectionSettings } from '../variables/connection-settings.ts';
import { DATABASE_VARIABLE } from './constants.ts';

// The hint that follows a ref or a merge base that can't be found: the history may be cut short
const FETCH_ALL = say`A shallow clone lacks the history before its newest commit: in CI, fetch the full history (${asCommand('actions/checkout')} with fetch-depth: 0).`;

/**
 * Finds the git repository the folder is in.
 *
 * @param cwd - The folder the run is in.
 * @param shell - The process's environment, which git runs with.
 * @param command - The command asking, as a person types it after `bfloo`, for the message.
 * @returns The repository's root; or why there is none, said by what git answered.
 */
export function repositoryOf(
  cwd: string,
  shell: Readonly<Record<string, string | undefined>>,
  command: string
): { root: string } | { problem: Words } {
  // 1. What git says of the folder
  const repository = gitRoot(cwd, shell);
  if (repository.found === 'root') {
    return { root: repository.root };
  }

  // 2. Why there is no repository, in words
  return {
    problem:
      repository.found === 'no_git'
        ? say`The ${command} needs git, and there is no ${asCommand('git')} on the PATH.`
        : repository.found === 'outside'
          ? say`${asCommand(`bfloo ${command}`)} runs inside a git repository, and ${asPath(cwd)} is in none.`
          : say`git couldn't say which repository ${asPath(cwd)} is in: ${repository.message}`
  };
}

/**
 * Reads the throwaway database's address from its variable and makes its settings as the config's
 * `url` connections are made: its TLS rules apply. A variable that is not set, or is empty, is not
 * a problem: bfloo then starts a database of its own with Docker (`startThrowaway`).
 *
 * @param shell - The process's environment.
 * @param cwd - The folder the run is in, that a certificate authority's file is found from.
 * @returns The address as text, which the team's tool is given, and the settings; `start` when no
 * address is given; or what is wrong with the variable, never its value.
 */
export function throwawayOf(
  shell: Readonly<Record<string, string | undefined>>,
  cwd: string
): { url: string; settings: Settings } | { start: true } | { problem: Words } {
  // 1. No address: the database is to be started
  const url = shell[DATABASE_VARIABLE];
  if (url === undefined || url === '') {
    return { start: true };
  }

  // 2. Its settings
  const made = connectionSettings(
    { url: { env: DATABASE_VARIABLE } },
    new Map([[DATABASE_VARIABLE, url]]),
    cwd
  );
  if ('problem' in made) {
    // The refusal of unchecked TLS tells of the config's key, which this database has none of
    return {
      problem:
        made.unverified === true
          ? say`${asVariable(DATABASE_VARIABLE)} asks for TLS that checks nothing on another machine's server: use sslmode=verify-full, or a database on localhost.`
          : made.problem
    };
  }
  return { url, settings: made.settings };
}

/**
 * Finds the commit each side names.
 *
 * @param root - The repository's root.
 * @param base - The base ref, as typed.
 * @param head - The head ref, as typed.
 * @param shell - The process's environment, which git runs with.
 * @returns Both commits' full hashes; or the ref that names no commit, with the hint for a
 * shallow clone.
 */
export function commitsOf(
  root: string,
  base: string,
  head: string,
  shell: Readonly<Record<string, string | undefined>>
): { baseCommit: string; headCommit: string } | { problem: Words } {
  const commits: string[] = [];
  for (const ref of [base, head]) {
    const commit = commitOf(root, ref, shell);
    if (commit === undefined) {
      return { problem: say`'${ref}' names no commit in this repository. ${FETCH_ALL}` };
    }
    commits.push(commit);
  }
  const [baseCommit = '', headCommit = ''] = commits;
  return { baseCommit, headCommit };
}

/**
 * The name a head is shown by: the ref as typed, except `HEAD`, which is the current branch's name
 * when `HEAD` is on a branch (a person who left `--head` out reads their own branch, not `HEAD`).
 * Only the shown name: the record keeps the ref as typed.
 *
 * @param root - The repository's root.
 * @param head - The head ref, as typed.
 * @param shell - The process's environment, which git runs with.
 * @returns The branch's name for `HEAD` on a branch; otherwise the ref as typed (`HEAD` when
 * detached).
 */
export function headNameOf(
  root: string,
  head: string,
  shell: Readonly<Record<string, string | undefined>>
): string {
  return head === 'HEAD' ? (currentBranchOf(root, shell) ?? head) : head;
}

/**
 * Finds where the head branched off the base.
 *
 * @param root - The repository's root.
 * @param refs - The two refs as typed, for the message.
 * @param refs.base - The base ref.
 * @param refs.head - The head ref.
 * @param commits - The two commits ({@link commitsOf}).
 * @param commits.baseCommit - The base's commit.
 * @param commits.headCommit - The head's commit.
 * @param shell - The process's environment, which git runs with.
 * @returns The merge base's full hash; or that the two share no commit the repository holds.
 */
export function branchPointOf(
  root: string,
  refs: { base: string; head: string },
  commits: { baseCommit: string; headCommit: string },
  shell: Readonly<Record<string, string | undefined>>
): { mergeBase: string } | { problem: Words } {
  const mergeBase = mergeBaseOf(root, commits.baseCommit, commits.headCommit, shell);
  if (mergeBase === undefined) {
    return {
      problem: say`'${refs.base}' and '${refs.head}' share no commit this repository holds, so there is no point where the head branched off. ${FETCH_ALL}`
    };
  }
  return { mergeBase };
}
