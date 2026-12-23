// Whether a replay's problem is a command of the start commit that ended with an exit code: the one
// case where the start commit may hold no migrations yet, so the only one a replay and its caller
// ask about (as of 2026-12-23)

import type { CommandProblem, EndedByExit, ReplayProblem } from './types.ts';

/**
 * Tells whether a replay's problem is the install or the migrate command ending with an exit code
 * at the start commit: the one case where the start commit may hold no migrations yet (as of
 * 2026-12-04), so the only one that asks for it. A command that ran past its time limit, was ended
 * by a signal or was stopped because the run was interrupted never is: its failure says nothing of
 * the commit's files.
 *
 * @param problem - Why the replay stopped.
 * @returns `true` for a `command` problem at `base` that ended with an exit code, `false` for
 * any other.
 */
export function failedAtStartWithExit(
  problem: ReplayProblem
): problem is CommandProblem & { at: 'base'; ended: EndedByExit } {
  return problem.found === 'command' && problem.at === 'base' && problem.ended.found === 'exit';
}
