// `crashed`: what a run that throws ends with, its message first in a sentence, the stack after,
// exit code 3

import { describe, expect, test } from 'bun:test';

import { render } from '../output/terminal.ts';
import { crashed } from './crash.ts';

// An error with the message and the stack given, as a thrown one carries them
function thrown(message: string, stack: string): Error {
  return Object.assign(new Error(message), { stack });
}

describe('crashed', () => {
  test('says bfloo crashed and what to do, then the stack, with exit code 3', () => {
    const error = thrown(
      "Cannot read properties of undefined (reading 'name')",
      "TypeError: Cannot read properties of undefined (reading 'name')\n" +
        '    at renderEnv (report.ts:40:7)\n' +
        '    at run (command.ts:45:18)\n'
    );

    const outcome = crashed(error);

    expect({ ...outcome, stderr: render(outcome.stderr, 0) }).toEqual({
      exitCode: 3,
      stdout: [],
      stderr: [
        "bfloo crashed: Cannot read properties of undefined (reading 'name').",
        'This is a bug in bfloo: please report it, with the command you ran.',
        '    at renderEnv (report.ts:40:7)',
        '    at run (command.ts:45:18)',
        ''
      ].join('\n')
    });
  });

  test('keeps a message of several lines, its lines out of the stack', () => {
    const error = thrown(
      'first line\nsecond line',
      'Error: first line\nsecond line\n    at f (a.ts:1:1)'
    );

    expect(render(crashed(error).stderr, 0)).toBe(
      [
        'bfloo crashed: first line.',
        'second line',
        'This is a bug in bfloo: please report it, with the command you ran.',
        '    at f (a.ts:1:1)',
        ''
      ].join('\n')
    );
  });

  test('keeps each stack line whole on a narrow terminal, for the report', () => {
    const error = thrown('boom', 'Error: boom\n    at renderEnv (packages/cli/src/report.ts:40:7)');

    expect(render(crashed(error).stderr, 0, 30).split('\n').at(-2)).toBe(
      '    at renderEnv (packages/cli/src/report.ts:40:7)'
    );
  });

  test('says what was thrown when it is no Error, with no stack', () => {
    expect(render(crashed('a string thrown').stderr, 0)).toBe(
      'bfloo crashed: a string thrown.\n' +
        'This is a bug in bfloo: please report it, with the command you ran.\n'
    );
  });
});
