// The words of the three steps `bfloo gate` adds to the checklist it shares with `bfloo review`:
// the target checked first, its structure read, and the rows its findings name counted last

import type { StepWords } from '../../pipeline/checklist.ts';

/**
 * The words of the first step, which reaches the target before anything slow runs.
 *
 * @param environment - The environment whose database is the target.
 * @returns The words while it runs, when it is done and when it failed.
 */
export function checkingStep(environment: string): StepWords {
  return {
    running: `Checking ${environment}…`,
    done: `Checked ${environment}`,
    failed: `Could not check ${environment}`
  };
}

/**
 * The words of the step that reads the target's structure, after the replay.
 *
 * @param environment - The environment whose database is the target.
 * @returns The words while it runs, when it is done and when it failed.
 */
export function readingStep(environment: string): StepWords {
  return {
    running: `Reading ${environment}…`,
    done: `Read ${environment}`,
    failed: `Could not read ${environment}`
  };
}

/**
 * The words of the step that counts the rows the findings name in the target, the last of the
 * checklist (as of 2026-12-10).
 *
 * @param environment - The environment whose database is the target.
 * @returns The words while it runs, when it is done and when it failed.
 */
export function countingStep(environment: string): StepWords {
  return {
    running: `Counting rows in ${environment}…`,
    done: `Counted rows in ${environment}`,
    failed: `Could not count rows in ${environment}`
  };
}
