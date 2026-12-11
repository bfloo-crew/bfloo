// `checkingStep`, `readingStep` and `countingStep`: the words of the three steps `bfloo gate` adds
// to the checklist, naming the environment as the config does

import { describe, expect, test } from 'bun:test';

import { checkingStep, countingStep, readingStep } from './steps.ts';

describe('checkingStep', () => {
  test('says the target is being checked, then that it was, or could not be', () => {
    expect(checkingStep('production')).toEqual({
      running: 'Checking production…',
      done: 'Checked production',
      failed: 'Could not check production'
    });
  });

  test('names the environment as it is given', () => {
    expect(checkingStep('eu-west').done).toBe('Checked eu-west');
  });
});

describe('readingStep', () => {
  test('says the target is being read, then that it was, or could not be', () => {
    expect(readingStep('production')).toEqual({
      running: 'Reading production…',
      done: 'Read production',
      failed: 'Could not read production'
    });
  });

  test('names the environment as it is given', () => {
    expect(readingStep('staging').running).toBe('Reading staging…');
  });
});

describe('countingStep', () => {
  test('says the rows are being counted, then that they were, or could not be', () => {
    expect(countingStep('production')).toEqual({
      running: 'Counting rows in production…',
      done: 'Counted rows in production',
      failed: 'Could not count rows in production'
    });
  });

  test('names the environment as it is given', () => {
    expect(countingStep('staging').done).toBe('Counted rows in staging');
  });
});
