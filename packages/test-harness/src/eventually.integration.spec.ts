// `eventually` against real time: the first pass returned, an async check waited for, the last
// failure thrown when time is up, and the deadline kept while a test fakes the date

import { describe, expect, setSystemTime, test } from 'bun:test';

import { eventually } from './eventually.ts';

describe('eventually', () => {
  test('returns what the check returns, the first time it passes', async () => {
    let tries = 0;

    const value = await eventually(
      () => {
        tries += 1;

        expect(tries).toBe(3);

        return 'ready';
      },
      { interval: 1 }
    );

    expect({ value, tries }).toEqual({ value: 'ready', tries: 3 });
  });

  test('waits for an async check', async () => {
    let tries = 0;

    const value = await eventually(
      async () => {
        tries += 1;

        expect(tries).toBe(3);

        return 'ready';
      },
      { interval: 1 }
    );

    expect({ value, tries }).toEqual({ value: 'ready', tries: 3 });
  });

  test("fails with the check's last failure once its time is up", async () => {
    let tries = 0;

    const failure = await eventually(
      () => {
        tries += 1;
        throw new Error(`try ${tries}`);
      },
      { timeout: 50, interval: 10 }
    ).catch((error: unknown) => error);

    expect(failure).toEqual(new Error(`try ${tries}`));
  });

  test('ends on time while the test fakes the date', async () => {
    setSystemTime(new Date('2000-01-01T00:00:00Z'));

    const waited = eventually(
      () => {
        throw new Error('still starting');
      },
      { timeout: 50, interval: 10 }
    );

    await expect(waited).rejects.toThrow(new Error('still starting'));
  });
});
