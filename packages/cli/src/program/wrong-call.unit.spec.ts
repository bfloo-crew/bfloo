// `wrongCall`, `callOf` and `optionsHelp`: a wrong call as one error block for each problem, the
// next step said once at the end, and as a `--json` document's problems, exit code 2 either way

import { describe, expect, test } from 'bun:test';

import { asCommand, say } from '@bfloo/words';

import { render } from '../output/terminal.ts';
import { callOf, optionsHelp, wrongCall } from './wrong-call.ts';

// Two options left out, as `bfloo gate` says them: a summary and a field each, a message each
const MISSING = {
  summary: say`${asCommand('bfloo gate')} needs 2 more options`,
  fields: [
    { label: '--env <name>', value: ['The environment in the config'] },
    { label: '--migrate <command>', value: ['The command that runs your migrations'] }
  ],
  messages: [
    '--env is needed: The environment in the config',
    '--migrate is needed: The command that runs your migrations'
  ]
};

// A value out of range, as a problem of its own
const LIMIT = { summary: say`${asCommand('--time-limit')} must be a whole number of minutes` };

describe('callOf', () => {
  test.each([
    { command: undefined, call: 'bfloo' },
    { command: 'review', call: 'bfloo review' }
  ])('names the call of $command as $call', ({ command, call }) => {
    expect(callOf(command)).toBe(call);
  });
});

describe('optionsHelp', () => {
  test.each([
    { command: undefined, text: 'bfloo --help lists every option.' },
    { command: 'gate', text: 'bfloo gate --help lists every option.' }
  ])('says where the options of $command are listed', ({ command, text }) => {
    expect(render([optionsHelp(command)], 0)).toBe(`${text}\n`);
    expect(optionsHelp(command)[0]).toEqual({
      text: `${callOf(command)} --help`,
      style: 'command'
    });
  });
});

describe('wrongCall', () => {
  test('draws one problem as an error on stderr, its next step last, with exit code 2', () => {
    const outcome = wrongCall([MISSING], optionsHelp('gate'));

    expect({ ...outcome, stderr: render(outcome.stderr, 0) }).toEqual({
      exitCode: 2,
      stdout: [],
      stderr: [
        '✗ bfloo gate needs 2 more options',
        '',
        '  --env <name>          The environment in the config',
        '  --migrate <command>   The command that runs your migrations',
        '',
        '  Next: bfloo gate --help lists every option.',
        ''
      ].join('\n')
    });
  });

  test('draws each problem as a block of its own, the next step said once, after the last', () => {
    const outcome = wrongCall([MISSING, LIMIT], optionsHelp('gate'));

    expect(render(outcome.stderr, 0)).toBe(
      [
        '✗ bfloo gate needs 2 more options',
        '',
        '  --env <name>          The environment in the config',
        '  --migrate <command>   The command that runs your migrations',
        '',
        '✗ --time-limit must be a whole number of minutes',
        '',
        '  Next: bfloo gate --help lists every option.',
        ''
      ].join('\n')
    );
  });

  test('closes a problem with the page it links, under the next step, and adds it to its --json message', () => {
    const linked = {
      ...LIMIT,
      see: { see: 'See every config option:', url: 'https://x.test/c.md' }
    };

    const text = wrongCall([linked], optionsHelp('gate'));
    const json = wrongCall([linked], optionsHelp('gate'), 'json');

    expect(render(text.stderr, 0)).toBe(
      [
        '✗ --time-limit must be a whole number of minutes',
        '',
        '  Next: bfloo gate --help lists every option.',
        '  See every config option: https://x.test/c.md',
        ''
      ].join('\n')
    );
    expect(render(json.stdout, 0)).toBe(
      `${JSON.stringify({
        problems: [
          {
            kind: 'invalid_option',
            message:
              '--time-limit must be a whole number of minutes. See every config option: https://x.test/c.md'
          }
        ]
      })}\n`
    );
  });

  test('says each message of a problem as a --json problem of its own, on stdout', () => {
    const outcome = wrongCall([MISSING, LIMIT], optionsHelp('gate'), 'json');

    expect({ ...outcome, stdout: render(outcome.stdout, 0) }).toEqual({
      exitCode: 2,
      stdout: `${JSON.stringify({
        problems: [
          { kind: 'invalid_option', message: MISSING.messages[0] },
          { kind: 'invalid_option', message: MISSING.messages[1] },
          { kind: 'invalid_option', message: '--time-limit must be a whole number of minutes.' }
        ]
      })}\n`,
      stderr: []
    });
  });
});
