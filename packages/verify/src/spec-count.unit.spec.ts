// The count of spec files held to the run: which packages differ and how it is said, and that a
// package that never announced its real run is left out of a run that failed, and not of one that
// passed

import { describe, expect, test } from 'bun:test';

import { countDisagreements, countProblem } from './spec-count.ts';

// A map of files by the packages' names
const files = (entries: Record<string, number>) => new Map(Object.entries(entries));

describe('countDisagreements', () => {
  test('says nothing when every package ran what was counted', () => {
    expect(
      countDisagreements(
        files({ '@bfloo/cli': 203, '@bfloo/words': 4 }),
        files({ '@bfloo/cli': 203, '@bfloo/words': 4 }),
        true
      )
    ).toEqual([]);
  });

  test('says a line for each package whose run differs, the numbers lined up', () => {
    const lines = countDisagreements(
      files({ '@bfloo/cli': 203, '@bfloo/words': 4, '@bfloo/terminal': 14 }),
      files({ '@bfloo/words': 3, '@bfloo/cli': 205, '@bfloo/terminal': 14 }),
      true
    );

    expect(lines).toEqual([
      '@bfloo/cli     203 counted, 205 run',
      '@bfloo/words   4 counted, 3 run'
    ]);
  });

  test('says nothing for a package counted at 0 that announced 0, a part with nothing to run', () => {
    expect(
      countDisagreements(
        files({ '@bfloo/cli': 203, '@bfloo/words': 0 }),
        files({ '@bfloo/cli': 203, '@bfloo/words': 0 }),
        true
      )
    ).toEqual([]);
  });

  test('says a package counted at 0 that announced nothing, in a run that passed', () => {
    expect(countDisagreements(files({ '@bfloo/words': 0 }), files({}), true)).toEqual([
      '@bfloo/words   0 counted, none announced'
    ]);
  });

  test('leaves out a package counted that never announced a run that failed', () => {
    expect(
      countDisagreements(
        files({ '@bfloo/cli': 203, '@bfloo/words': 4 }),
        files({ '@bfloo/words': 4 }),
        false
      )
    ).toEqual([]);
  });

  test('says a package counted that never announced a run that passed', () => {
    expect(
      countDisagreements(
        files({ '@bfloo/cli': 203, '@bfloo/words': 4 }),
        files({ '@bfloo/words': 4 }),
        true
      )
    ).toEqual(['@bfloo/cli   203 counted, none announced']);
  });

  test('says a package that announced a run it was not counted for, as none counted', () => {
    expect(countDisagreements(files({}), files({ '@bfloo/cli': 5 }), false)).toEqual([
      '@bfloo/cli   0 counted, 5 run'
    ]);
  });
});

describe('countProblem', () => {
  test('finds none when the count was made and agrees', () => {
    expect(
      countProblem({ files: files({ '@bfloo/cli': 3 }) }, files({ '@bfloo/cli': 3 }), true)
    ).toBeUndefined();
  });

  test('says the count differs, with a line for each package', () => {
    const problem = countProblem(
      { files: files({ '@bfloo/cli': 203 }) },
      files({ '@bfloo/cli': 205 }),
      true
    );

    expect(problem?.words).toBe('count differs');
    expect(problem?.report).toBe(
      'The count of spec files and the run disagree (a spec file or Docker changed between them, or the harness broke):\n  @bfloo/cli   203 counted, 205 run'
    );
    expect(problem?.addendum).toBe(problem?.report ?? '');
  });

  test('says the count could not be made, with its reason and its last lines', () => {
    const problem = countProblem(
      {
        files: files({}),
        failure: { reason: 'its run exited with code 1', lines: ['error: no spec files', 'exit'] }
      },
      files({ '@bfloo/cli': 5 }),
      true
    );

    expect(problem?.words).toBe('count failed');
    expect(problem?.report).toBe(
      "The count of spec files could not be made, so the progress shown was not the run's: its run exited with code 1\n  error: no spec files\n  exit"
    );
    expect(problem?.addendum).toBe(
      'The count of spec files failed too: its run exited with code 1'
    );
  });

  test('compares a count that could not be made with nothing', () => {
    const problem = countProblem(
      { files: files({ '@bfloo/cli': 1 }), failure: { reason: 'x', lines: [] } },
      files({ '@bfloo/cli': 2 }),
      true
    );

    expect(problem?.words).toBe('count failed');
  });
});
