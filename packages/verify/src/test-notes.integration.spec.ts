// The test script's notes on verify's Tests line: the file a run is given and read back, removed
// afterwards, the variable's name shared with the harness, and the notes put on the line

import { describe, expect, test } from 'bun:test';
import { appendFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';

import {
  CONTAINER_LANE,
  COUNT_ONLY_VARIABLE,
  laneLineOf,
  laneOfPass,
  NOTES_VARIABLE,
  PRIMARY_MAJOR,
  PROGRESS_FAILURE_LOG,
  PROGRESS_FILE,
  PROGRESS_FILES,
  PROGRESS_LANE,
  PROGRESS_TEST,
  PROGRESS_VARIABLE,
  QUICK_LANE
} from '@bfloo/test-harness';

import {
  TEST_CONTAINER_LANE,
  TEST_COUNT_ONLY_VARIABLE,
  TEST_NOTES_VARIABLE,
  TEST_PROGRESS_FAILURE_LOG,
  TEST_PROGRESS_FILE,
  TEST_PROGRESS_FILES,
  TEST_PROGRESS_LANE,
  TEST_PROGRESS_TEST,
  TEST_PROGRESS_VARIABLE,
  TEST_QUICK_LANE,
  withNotes,
  withTestNotes
} from './test-notes.ts';
import { LANE_LINE } from './trim.ts';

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

  test('names the progress variable as the test harness reads it', () => {
    expect(TEST_PROGRESS_VARIABLE).toBe(PROGRESS_VARIABLE);
  });

  test('names the count only variable as the test harness reads it', () => {
    expect(TEST_COUNT_ONLY_VARIABLE).toBe(COUNT_ONLY_VARIABLE);
  });

  // A drift check: the words of the progress lines are the ones the harness writes
  test('words the progress lines as the test harness writes them', () => {
    expect([
      TEST_PROGRESS_TEST,
      TEST_PROGRESS_FILE,
      TEST_PROGRESS_FILES,
      TEST_PROGRESS_FAILURE_LOG,
      TEST_PROGRESS_LANE
    ]).toEqual([PROGRESS_TEST, PROGRESS_FILE, PROGRESS_FILES, PROGRESS_FAILURE_LOG, PROGRESS_LANE]);
  });

  // A drift check: the names of the lanes are the ones the harness says as a lane starts
  test('names the lanes as the test harness does', () => {
    expect([TEST_QUICK_LANE, TEST_CONTAINER_LANE]).toEqual([QUICK_LANE, CONTAINER_LANE]);
  });

  // The matcher trim.ts tells a lane's line by must take every line the harness says
  test.each([
    [QUICK_LANE, PRIMARY_MAJOR, 1, 'one at a time'],
    [QUICK_LANE, PRIMARY_MAJOR, 127, '8 workers'],
    [QUICK_LANE, 18, 2, '4 workers'],
    [CONTAINER_LANE, PRIMARY_MAJOR, 1, 'one at a time'],
    [CONTAINER_LANE, 17, 3, 'one at a time']
  ] as const)('tells the line of the %s of PostgreSQL %d, %d files', (lane, major, files, how) => {
    expect(LANE_LINE.test(laneLineOf(laneOfPass(lane, major), files, how))).toBe(true);
  });

  test('tells no other line of the output for a lane’s line', () => {
    expect(LANE_LINE.test('Quick lane, PostgreSQL 18: failed to start')).toBe(false);
    expect(LANE_LINE.test('src/a.unit.spec.ts:')).toBe(false);
  });

  test('gives the run a progress file of its own beside the notes', async () => {
    const { result } = await withTestNotes(async (env) => env[TEST_PROGRESS_VARIABLE]);

    expect(result?.endsWith('progress.txt')).toBe(true);
  });
});

// A check's outcome as verify's checklist holds it
type Outcome = { passed: boolean; detail: string };

// A passed outcome and a failed one, which the notes go on alike, and the line each ends with
const OUTCOMES: { outcome: Outcome; state: string; line: string }[] = [
  { outcome: { passed: true, detail: '' }, state: 'passed', line: 'first note; second note' },
  {
    outcome: { passed: false, detail: '2 problems' },
    state: 'failed',
    line: '2 problems; first note; second note'
  }
];

describe('withNotes', () => {
  test.each(OUTCOMES)('puts the notes on the line of a check that $state', ({ outcome, line }) => {
    expect(withNotes(outcome, ['first note', 'second note'])).toEqual({
      ...outcome,
      detail: line
    });
  });

  test('puts the notes after the words the line has, when it has any', () => {
    expect(withNotes({ passed: true, detail: '3,176 passed' }, ['1 suite skipped'])).toEqual({
      passed: true,
      detail: '3,176 passed; 1 suite skipped'
    });
  });

  test('shows a note’s control characters as spaces, so that none starts a command', () => {
    expect(withNotes({ passed: true, detail: '3 passed' }, ['skipped x\r::error::y'])).toEqual({
      passed: true,
      detail: '3 passed; skipped x ::error::y'
    });
  });

  test('leaves the line alone when nothing was noted', () => {
    expect(withNotes({ passed: true, detail: '1.4.3' }, [])).toEqual({
      passed: true,
      detail: '1.4.3'
    });
  });
});
