// `isRunning`: this process is there, a process that has ended is not, and so are ids no process
// can have

import { describe, expect, test } from 'bun:test';

import { isRunning } from './process.ts';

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
