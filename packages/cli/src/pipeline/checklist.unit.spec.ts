// `checklistOf` and `stepped`: the checklist a run shows on stderr starts for the text format only,
// transient and kept as a checklist, and each step ends as done, or as failed when its work gives a
// problem

import { describe, expect, test } from 'bun:test';

import { say } from '@bfloo/words';

import { recordedProgress } from '../test/progress.fixtures.ts';
import { checklistOf, stepped, type StepWords } from './checklist.ts';

// The words of a step
const WORDS: StepWords = { running: 'Doing it…', done: 'Did it', failed: 'Could not do it' };

describe('checklistOf', () => {
  test('starts a transient progress kept as a checklist for the text format', () => {
    const shown = recordedProgress();

    checklistOf('text', shown.start);

    expect(shown.events).toEqual(['start transient checklist']);
  });

  test('starts none for --json, whose output is for a program', () => {
    const shown = recordedProgress();

    expect(checklistOf('json', shown.start)).toBeUndefined();
    expect(shown.events).toEqual([]);
  });

  test('starts none where the context gives no progress, as in a spec', () => {
    expect(checklistOf('text', undefined)).toBeUndefined();
  });
});

describe('stepped', () => {
  test('shows the step while it runs and ends it as done with what the work gave', async () => {
    const shown = recordedProgress();
    const checklist = checklistOf('text', shown.start);

    const result = await stepped(checklist, WORDS, async () => ({ value: 1 }));

    expect(result).toEqual({ value: 1 });
    expect(shown.events).toEqual(['start transient checklist', 'task Doing it…', 'succeed Did it']);
  });

  test('ends the step as failed when the work gives a problem, and gives the problem back', async () => {
    const shown = recordedProgress();
    const checklist = checklistOf('text', shown.start);
    const problem = { problem: say`It broke.` };

    const result = await stepped(checklist, WORDS, async () => problem);

    expect(result).toBe(problem);
    expect(shown.events.slice(-2)).toEqual(['task Doing it…', 'fail Could not do it']);
  });

  test('runs the work all the same with no checklist', async () => {
    const result = await stepped(undefined, WORDS, async () => ({ value: 2 }));

    expect(result).toEqual({ value: 2 });
  });
});
