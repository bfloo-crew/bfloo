// One end of the direction line of `bfloo review` and `bfloo gate`: a name and the commit it is at,
// the commit shown once when the name is that commit's hash

import { namesCommit, shortCommit } from '../lib/git.ts';
import type { Place } from '../output/direction.ts';

/**
 * A ref and its commit as an end of a direction line: the name it was asked for by and the short
 * hash, `main 6d062a8`; the short hash alone when the name is that hash, typed short or in full
 * (a deploy pipeline usually gives `--deployed` a hash), as `commitWords` says the next step (as
 * of 2026-11-23). A name that names no commit, as an environment's, is the name alone.
 *
 * @param name - The ref as the person gave it, or the head's name as the report names it.
 * @param commit - The commit's full hash; left out for a name that is no commit's.
 * @returns The end of the direction.
 */
export function placeOf(name: string, commit?: string): Place {
  // 1. A name that is no commit's
  if (commit === undefined) {
    return { name };
  }

  // 2. The commit's short hash, which a name that is that hash would only say twice
  const short = shortCommit(commit);
  return namesCommit(name, commit) ? { name: short } : { name, commit: short };
}
