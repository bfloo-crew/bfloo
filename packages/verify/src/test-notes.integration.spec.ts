// The test script's notes on verify's Tests line: the file a run is given and read back, removed
// afterwards, the variable's name shared with the harness, and the notes put on the line

import { describe, expect, test } from 'bun:test';
import { appendFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';

import { NOTES_VARIABLE } from '@bfloo/test-harness';

import { TEST_NOTES_VARIABLE, withNotes, withTestNotes } from './test-notes.ts';

// The notes file a run was given
function notesFile(env: Record<string, string>): string {
  const file = env[TEST_NOTES_VARIABLE];
  if (file === undefined) {
    throw new Error(`The run was given no ${TEST_NOTES_VARIABLE}.`);
  }
  return file;
}

describe('withTestNotes', () => {
  test('reads back the lines the run noted, in order', async () => {
    const { result, notes } = await withTestNotes(async (env) => {
      appendFileSync(notesFile(env), 'first\nsecond\n');
      return 'ran';
    });

    expect({ result, notes }).toEqual({ result: 'ran', notes: ['first', 'second'] });
  });

  test('reads no notes from a run that noted nothing', async () => {
    const { notes } = await withTestNotes(async () => 'ran');

    expect(notes).toEqual([]);
  });

  test('removes the notes once read', async () => {
    let file = '';

    await withTestNotes(async (env) => {
      file = notesFile(env);
      appendFileSync(file, 'noted\n');
    });

    expect(existsSync(dirname(file))).toBe(false);
  });

  test('removes the notes when the run throws, and passes the error on', async () => {
    let file = '';

    const run = withTestNotes(async (env) => {
      file = notesFile(env);
      appendFileSync(file, 'noted\n');
      throw new Error('the run broke');
    });

    await expect(run).rejects.toThrow(new Error('the run broke'));
    expect(existsSync(dirname(file))).toBe(false);
  });

  // A drift check: the name verify sets is the one the test script reads
  test('names the variable as the test harness reads it', () => {
    expect(TEST_NOTES_VARIABLE).toBe(NOTES_VARIABLE);
  });
});

// A check's outcome as verify's checklist holds it
type Outcome = { passed: boolean; detail: string };

// A passed outcome and a failed one, which the notes take the place of alike
const OUTCOMES: { outcome: Outcome; state: string }[] = [
  { outcome: { passed: true, detail: '' }, state: 'passed' },
  { outcome: { passed: false, detail: '2 problems' }, state: 'failed' }
];

describe('withNotes', () => {
  test.each(OUTCOMES)('puts the notes on the line of a check that $state', ({ outcome }) => {
    expect(withNotes(outcome, ['first note', 'second note'])).toEqual({
      ...outcome,
      detail: 'first note; second note'
    });
  });

  test('leaves the line alone when nothing was noted', () => {
    expect(withNotes({ passed: true, detail: '1.4.3' }, [])).toEqual({
      passed: true,
      detail: '1.4.3'
    });
  });
});
