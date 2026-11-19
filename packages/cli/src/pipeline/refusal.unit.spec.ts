// `refusal`: each problem as text on stderr and as a JSON document on stdout, with the code given,
// a problem that holds line breaks, and the marked words kept

import { describe, expect, test } from 'bun:test';

import { asVariable, say } from '@bfloo/words';

import { render } from '../output/terminal.ts';
import { refusal } from './refusal.ts';

describe('refusal', () => {
  const problems = [say`${asVariable('X')} isn't set.`, say`Another one.`];

  test('says each problem on stderr as text, with exit code 4 when no code is given', () => {
    const outcome = refusal('no_database', problems, 'text');

    expect(outcome.exitCode).toBe(4);
    expect(outcome.stdout).toEqual([]);
    expect(render(outcome.stderr, 0)).toBe("X isn't set.\nAnother one.\n");
  });

  test('says a run that could not be made with exit code 4 in a JSON document too', () => {
    const outcome = refusal('no_database', problems, 'json');

    expect(outcome.exitCode).toBe(4);
    expect(outcome.stderr).toEqual([]);
  });

  test('says a problem that holds line breaks a line each, with no escaped break', () => {
    const outcome = refusal(
      'replay_failed',
      [say`It failed.\nThe end of its output:\n   severity: "ERROR"`, say`Another one.`],
      'text'
    );

    expect(outcome.stderr).toHaveLength(4);
    expect(render(outcome.stderr, 0)).toBe(
      'It failed.\nThe end of its output:\n   severity: "ERROR"\nAnother one.\n'
    );
    expect(render(outcome.stderr, 0)).not.toContain('\\u000a');
  });

  test('keeps the marked words of a problem that holds line breaks', () => {
    const outcome = refusal('replay_failed', [say`See ${asVariable('X')}.\nThen stop.`], 'text');

    expect(outcome.stderr).toEqual([
      ['See ', { text: 'X', style: 'variable' }, '.'],
      ['Then stop.']
    ]);
  });

  test('keeps the line breaks of a problem in a JSON document', () => {
    const outcome = refusal('replay_failed', [say`One.\nTwo.`], 'json');

    expect(render(outcome.stdout, 0)).toBe(
      `${JSON.stringify({ problems: [{ kind: 'replay_failed', message: 'One.\nTwo.' }] })}\n`
    );
  });

  test('says each problem in a JSON document on stdout, with its kind', () => {
    const outcome = refusal('invalid_option', problems, 'json', 2);

    expect(outcome.exitCode).toBe(2);
    expect(outcome.stderr).toEqual([]);
    expect(render(outcome.stdout, 0)).toBe(
      `${JSON.stringify({
        problems: [
          { kind: 'invalid_option', message: "X isn't set." },
          { kind: 'invalid_option', message: 'Another one.' }
        ]
      })}\n`
    );
  });
});
