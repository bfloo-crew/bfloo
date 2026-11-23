// Whether a process of this machine is still there: the one check every sweep of what an earlier,
// interrupted run left behind (its containers, its git worktrees) asks, as of 2026-11-23

import { kill } from 'node:process';

/**
 * Says whether a process with an id runs on this machine. `kill` with signal 0 checks without
 * sending anything; a process of another user's answers `EPERM`, and is running all the same.
 *
 * @param processId - The process's id.
 * @returns `true` when the process exists; `false` when it is gone.
 */
export function isRunning(processId: number): boolean {
  try {
    kill(processId, 0);
    return true;
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
}
