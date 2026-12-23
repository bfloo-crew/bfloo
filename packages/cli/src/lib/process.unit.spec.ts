// `isRunning`: this process is there, a process that has ended is not, and so are ids no process
// can have; `processPlace`: the same code for every process of this place, nothing of the machine
// in it, and none where the system doesn't say; `ownMark` and `ownSweeper`: what this process is
// marked with and judges by; and `isOver`: each case in which a run is taken for over or is not
// (as of 2026-12-23)

import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

import { isOver, isRunning, ownMark, ownSweeper, processPlace, type Sweeper } from './process.ts';

describe('isRunning', () => {
  test('says the process that runs the check is there', () => {
    expect(isRunning(process.pid)).toBe(true);
  });

  test('says a process of another user is there (pid 1 answers EPERM to a user that is not root)', () => {
    expect(isRunning(1)).toBe(true);
  });

  test('says a process that has ended is gone', () => {
    const ended = Bun.spawnSync([process.execPath, '-e', '']).pid;

    expect(isRunning(ended)).toBe(false);
  });

  test('says an id no process can have is gone', () => {
    expect(isRunning(2 ** 31 - 1)).toBe(false);
  });
});

describe('processPlace', () => {
  test('gives twelve hexadecimal digits, the same each time', () => {
    const [first, second] = [processPlace(), processPlace()];

    expect(first).toMatch(/^[0-9a-f]{12}$/);
    expect(second).toBe(first);
  });

  test('gives a process this one starts the same place', () => {
    const file = JSON.stringify(join(import.meta.dirname, 'process.ts'));
    const child = spawnSync(
      process.execPath,
      ['-e', `console.log((await import(${file})).processPlace())`],
      { encoding: 'utf8' }
    );

    expect(child.stdout.trim()).toBe(processPlace() ?? 'no place');
  });

  test.each([process.platform === 'linux' ? 'darwin' : 'linux', 'win32', 'freebsd'])(
    'gives none when asked as %s here, where nothing says it',
    (system) => {
      expect(processPlace(system)).toBeUndefined();
    }
  );
});

describe('ownMark', () => {
  test("holds this process's place and id, and the end it is given", () => {
    expect(ownMark(1234)).toEqual({
      place: processPlace() ?? 'no place',
      processId: process.pid,
      until: 1234
    });
  });

  test('makes up a place, another each time, where none can be told', () => {
    const [first, second] = [ownMark(1234, () => undefined), ownMark(1234, () => undefined)];

    expect(first.place).toMatch(/^unknown[0-9a-f]{12}$/);
    expect(second.place).not.toBe(first.place);
  });
});

describe('ownSweeper', () => {
  test('judges by this place, the time now and the processes of this machine', () => {
    const before = Date.now();
    const sweeper = ownSweeper();

    expect(sweeper.place).toBe(processPlace());
    expect(sweeper.now).toBeGreaterThanOrEqual(before);
    expect(sweeper.now).toBeLessThanOrEqual(Date.now());
    expect(sweeper.isRunning(process.pid)).toBe(true);
    expect(sweeper.isRunning(2 ** 31 - 1)).toBe(false);
  });
});

describe('isOver', () => {
  // A sweep in the place `here`, at the moment 1000, that sees the process 7 alone
  const HERE: Sweeper = { place: 'here', now: 1000, isRunning: (id) => id === 7 };

  test.each([
    { of: 'a run here that still goes', place: 'here', processId: 7, until: 2000, over: false },
    {
      of: 'a run here whose process is gone',
      place: 'here',
      processId: 8,
      until: 2000,
      over: true
    },
    { of: 'a run elsewhere, in time', place: 'there', processId: 8, until: 2000, over: false },
    {
      of: 'a run elsewhere at its last moment',
      place: 'there',
      processId: 8,
      until: 1000,
      over: false
    },
    { of: 'a run elsewhere, out of time', place: 'there', processId: 8, until: 999, over: true },
    { of: 'an id here given to another since', place: 'here', processId: 7, until: 999, over: true }
  ])('says $over of $of', ({ place, processId, until, over }) => {
    expect(isOver({ place, processId, until }, HERE)).toBe(over);
  });

  test("goes by the time alone when the sweep can't tell its own place", () => {
    const nowhere: Sweeper = { ...HERE, place: undefined };

    expect(isOver({ place: 'here', processId: 8, until: 2000 }, nowhere)).toBe(false);
    expect(isOver({ place: 'here', processId: 8, until: 999 }, nowhere)).toBe(true);
  });
});
