// `failedAtStartWithExit`: true only for the install or the migrate command of the start commit
// ending with an exit code, never for a command ended another way, one of the head, or a problem
// that is no command's (as of 2026-12-23)

import { describe, expect, test } from 'bun:test';

import { failedAtStartWithExit } from './failed-at-start.ts';
import type { CommandProblem, Ended, ReplayProblem } from './types.ts';

// A command's problem at a side, ended as given, for the step given
function commandAt(
  at: 'base' | 'head',
  ended: Ended,
  step: 'install' | 'migrate' = 'migrate'
): CommandProblem {
  return { found: 'command', step, at, ref: 'a'.repeat(40), command: 'run', ended, output: '' };
}

describe('failedAtStartWithExit', () => {
  test('is true for the migrate command and for the install command ended by an exit code at the start commit', () => {
    expect(failedAtStartWithExit(commandAt('base', { found: 'exit', code: 3 }))).toBe(true);
    expect(failedAtStartWithExit(commandAt('base', { found: 'exit', code: 5 }, 'install'))).toBe(
      true
    );
  });

  test('is false for a command of the start commit that a signal ended', () => {
    expect(failedAtStartWithExit(commandAt('base', { found: 'signal', signal: 'SIGKILL' }))).toBe(
      false
    );
  });

  test('is false for a command of the start commit that ran past its time limit', () => {
    expect(failedAtStartWithExit(commandAt('base', { found: 'timed_out', limit: 1000 }))).toBe(
      false
    );
  });

  test('is false for a command of the start commit stopped by an interrupt', () => {
    expect(failedAtStartWithExit(commandAt('base', { found: 'interrupted' }))).toBe(false);
  });

  test('is false for a command of the head, whatever its ending', () => {
    expect(failedAtStartWithExit(commandAt('head', { found: 'exit', code: 3 }))).toBe(false);
  });

  test('is false for a problem that is no command’s', () => {
    const stopped: ReplayProblem = { found: 'stopped' };

    expect(failedAtStartWithExit(stopped)).toBe(false);
  });
});
