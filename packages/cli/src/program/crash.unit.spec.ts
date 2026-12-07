// `crashed`: what a run that throws ends with, as an error: bfloo crashed and the message's first
// line, the version, the rest of the message and the stack kept whole under a heading, and what to
// do, exit code 3

import { describe, expect, test } from 'bun:test';

import { render } from '../output/terminal.ts';
import { VERSION } from '../version/version.ts';
import { crashed } from './crash.ts';

// What every crash ends with, whatever it threw
const NEXT =
  '  Next: This is a bug in bfloo: please report it, with the command you ran and the lines above.';

// An error with the message and the stack given, as a thrown one carries them
function thrown(message: string, stack: string): Error {
  return Object.assign(new Error(message), { stack });
}

describe('crashed', () => {
  test('says bfloo crashed, the version, the stack, and what to do, with exit code 3', () => {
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
        "✗ bfloo crashed: Cannot read properties of undefined (reading 'name')",
        '',
        `  version   ${VERSION}`,
        '',
        '  Details',
        '  │     at renderEnv (report.ts:40:7)',
        '  │     at run (command.ts:45:18)',
        '',
        NEXT,
        ''
      ].join('\n')
    });
  });

  test('keeps a message of several lines: the first in the summary, the rest in the stack block', () => {
    const error = thrown(
      'first line\nsecond line',
      'Error: first line\nsecond line\n    at f (a.ts:1:1)'
    );

    expect(render(crashed(error).stderr, 0)).toBe(
      [
        '✗ bfloo crashed: first line',
        '',
        `  version   ${VERSION}`,
        '',
        '  Details',
        '  │ second line',
        '  │     at f (a.ts:1:1)',
        '',
        NEXT,
        ''
      ].join('\n')
    );
  });

  test('keeps every stack line whole on a narrow terminal, for the report', () => {
    const error = thrown('boom', 'Error: boom\n    at renderEnv (packages/cli/src/report.ts:40:7)');

    expect(render(crashed(error).stderr, 0, 30).split('\n')).toContain(
      '  │     at renderEnv (packages/cli/src/report.ts:40:7)'
    );
  });

  test('keeps every line of a long stack, none counted out', () => {
    const frames = Array.from({ length: 40 }, (_, at) => `    at frame${at} (a.ts:${at}:1)`);
    const error = thrown('boom', ['Error: boom', ...frames].join('\n'));

    const shown = render(crashed(error).stderr, 0).split('\n');

    expect(shown.filter((line) => line.startsWith('  │ '))).toHaveLength(40);
    expect(shown.join('\n')).not.toContain('earlier');
  });

  test('says what was thrown when it is no Error, with no stack block', () => {
    expect(render(crashed('a string thrown').stderr, 0)).toBe(
      ['✗ bfloo crashed: a string thrown', '', `  version   ${VERSION}`, '', NEXT, ''].join('\n')
    );
  });

  test('says bfloo crashed with no colon when the message is empty', () => {
    expect(render(crashed(new Error('')).stderr, 0).split('\n')[0]).toBe('✗ bfloo crashed');
  });

  test('marks bfloo as a command in the summary and the next step', () => {
    const [first] = crashed('x').stderr;

    expect(first).toContainEqual({ text: 'bfloo', style: 'command' });
  });
});
