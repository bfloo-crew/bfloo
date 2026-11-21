// What `bfloo review` and `bfloo gate` find before they replay: the git repository the folder is in,
// the throwaway database's settings from its variable (when one is given), the commit each ref names and the point
// where the head branched off the base. Each gives a value or a problem (`RunProblem`), built here
// where the cause is found

import type { Settings } from '@bfloo/database/connection/settings';
import { asCommand, asName, asPath, asVariable, say } from '@bfloo/words';

import { commitOf, currentBranchOf, gitRoot, isShallow, mergeBaseOf } from '../lib/git.ts';
import { connectionSettings } from '../variables/connection-settings.ts';
import { DATABASE_VARIABLE } from './constants.ts';
import type { RunProblem } from './types.ts';

// What to do when the history may be cut short: a shallow clone lacks the history before its
// newest commit, which CI's checkout leaves out unless it is told to fetch it all
const FETCH_ALL = say`in CI, fetch the full history (${asCommand('actions/checkout')} with ${asCommand('fetch-depth: 0')}).`;

// What to do when a ref names no commit in a repository that has its whole history: look for the
// right name
const LOOK_FOR_REF = say`${asCommand('git branch -a')} lists the branches, ${asCommand('git log')} the commits.`;

/**
 * The problem of a run that needs git where there is none on the PATH. Also the replay's, when
 * git goes missing between the two.
 *
 * @returns The problem.
 */
export function noGitProblem(): RunProblem {
  return {
    what: say`git could not be run`,
    fields: [{ label: 'why', value: say`there is no ${asCommand('git')} on the PATH` }],
    next: say`install git.`
  };
}

/**
 * The problem of a ref that names no commit in the repository. What to do depends on why: a
 * shallow clone lacks the history, so CI fetches all of it; any other repository has the name
 * wrong, and git lists the names.
 *
 * @param ref - The ref, as typed.
 * @param option - The option it was given in, such as `--base`; left out: not known.
 * @param shallow - Whether the repository is a shallow clone.
 * @returns The problem.
 */
export function unknownRefProblem(
  ref: string,
  option: string | undefined,
  shallow: boolean
): RunProblem {
  return {
    what: say`${asName(ref)} names no commit here`,
    fields: [
      { label: 'ref', value: [ref] },
      ...(option === undefined ? [] : [{ label: 'option', value: [asCommand(option)] }])
    ],
    next: shallow ? FETCH_ALL : LOOK_FOR_REF
  };
}

/**
 * Finds the git repository the folder is in.
 *
 * @param cwd - The folder the run is in.
 * @param shell - The process's environment, which git runs with.
 * @returns The repository's root; or why there is none, as a problem built from what git answered.
 */
export function repositoryOf(
  cwd: string,
  shell: Readonly<Record<string, string | undefined>>
): { root: string } | { problem: RunProblem } {
  // 1. What git says of the folder
  const repository = gitRoot(cwd, shell);
  if (repository.found === 'root') {
    return { root: repository.root };
  }

  // 2. Why there is no repository: git missing, the folder in none (said as bfloo is run from
  // it: `.`), or git unable to say
  if (repository.found === 'no_git') {
    return { problem: noGitProblem() };
  }
  if (repository.found === 'outside') {
    return {
      problem: {
        what: say`this folder is in no git repository`,
        fields: [{ label: 'folder', value: [asPath('.')] }],
        next: say`run it inside the repository of the migrations.`
      }
    };
  }
  // A `.git` file that points to a folder that is gone (a worktree whose repository was removed):
  // git says `not a git repository: (null)`, which says nothing, so it is said as what it is
  if (repository.message.endsWith('(null)')) {
    return {
      problem: {
        what: say`the ${asPath('.git')} here points to a folder that does not exist`,
        fields: [{ label: 'folder', value: [asPath('.')] }],
        next: say`fix or remove the ${asPath('.git')} file here.`
      }
    };
  }
  return {
    problem: {
      what: say`git could not say which repository this folder is in`,
      fields: [
        { label: 'folder', value: [asPath('.')] },
        // git's own words, when it said any
        ...(repository.message === '' ? [] : [{ label: 'why', value: [repository.message] }])
      ],
      next: say`run it inside the repository of the migrations.`
    }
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
 * address is given; or what is wrong with the variable, as a problem that never holds its value.
 */
export function throwawayOf(
  shell: Readonly<Record<string, string | undefined>>,
  cwd: string
): { url: string; settings: Settings } | { start: true } | { problem: RunProblem } {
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
    const unverified = made.unverified === true;
    return {
      problem: {
        what: say`the address of the throwaway database is not usable`,
        fields: [
          { label: 'variable', value: [asVariable(DATABASE_VARIABLE)] },
          {
            label: 'why',
            value: unverified
              ? say`it asks for TLS that checks nothing on another machine's server`
              : made.problem
          }
        ],
        next: unverified
          ? say`use sslmode=verify-full, or a database on localhost.`
          : say`fix the address in ${asVariable(DATABASE_VARIABLE)}, or leave it unset for bfloo to start a throwaway PostgreSQL with Docker.`
      }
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
 * @returns Both commits' full hashes; or the problem of the ref that names no commit: its next
 * step is the fix for a shallow clone only when the repository is one.
 */
export function commitsOf(
  root: string,
  base: string,
  head: string,
  shell: Readonly<Record<string, string | undefined>>
): { baseCommit: string; headCommit: string } | { problem: RunProblem } {
  const commits: string[] = [];
  for (const [ref, option] of [
    [base, '--base'],
    [head, '--head']
  ] as const) {
    const commit = commitOf(root, ref, shell);
    if (commit === undefined) {
      return { problem: unknownRefProblem(ref, option, isShallow(root, shell)) };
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
 * @returns The merge base's full hash; or the problem that the two share no commit the repository
 * holds, its next step the fix for a shallow clone only when the repository is one.
 */
export function branchPointOf(
  root: string,
  refs: { base: string; head: string },
  commits: { baseCommit: string; headCommit: string },
  shell: Readonly<Record<string, string | undefined>>
): { mergeBase: string } | { problem: RunProblem } {
  const mergeBase = mergeBaseOf(root, commits.baseCommit, commits.headCommit, shell);
  if (mergeBase === undefined) {
    return {
      problem: {
        what: say`${asName(refs.base)} and ${asName(refs.head)} share no commit here`,
        fields: [
          { label: 'base', value: [refs.base] },
          { label: 'head', value: [refs.head] }
        ],
        next: isShallow(root, shell)
          ? FETCH_ALL
          : say`check that ${asName(refs.head)} was made from ${asName(refs.base)}.`
      }
    };
  }
  return { mergeBase };
}
