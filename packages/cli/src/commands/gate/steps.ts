// The words of the two steps `bfloo gate` adds to the checklist it shares with `bfloo review`: the
// target checked first, and its structure read last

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
 * The words of the last step, which reads the target's structure.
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
