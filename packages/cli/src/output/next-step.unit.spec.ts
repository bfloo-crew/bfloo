// `nextStep` and `nextSteps`: the line that says what to do, and the numbered list of commands and
// other steps, as a pipe and a terminal show them

import { describe, expect, test } from 'bun:test';

import { asCommand, asPath, asVariable } from '@bfloo/words';

import { nextStep, nextSteps } from './next-step.ts';
import { render } from './terminal.ts';

describe('nextStep', () => {
  test('is `Next: ` and the words', () => {
    expect(render([nextStep(['fix the danger'])], 0)).toBe('Next: fix the danger\n');
  });

  test('shows a command in the words bold, and the rest plain, in 16 colours', () => {
    const line = nextStep(['run ', asCommand('bfloo env')]);

    expect(render([line], 16)).toBe('Next: run \x1b[1mbfloo env\x1b[22m\n');
  });

  test('moves a command to the next line whole, the words under their start', () => {
    const line = nextStep(['run ', asCommand('bfloo gate --help'), ' now']);

    expect(render([line], 0, 20)).toBe('Next: run\n      bfloo gate --help\n      now\n');
  });
});

describe('nextSteps', () => {
  test('numbers the commands, padded so what each does lines up', () => {
    const lines = nextSteps([
      { command: 'bfloo env', meaning: ['where each variable comes from'] },
      { command: 'bfloo ping', meaning: ['connect, read-only'] }
    ]);

    expect(render(lines, 0)).toBe(
      'Next\n1. bfloo env    where each variable comes from\n2. bfloo ping   connect, read-only\n'
    );
  });

  test('shows the word Next and the commands bold, in 16 colours', () => {
    const lines = nextSteps([{ command: 'bfloo env', meaning: ['x'] }]);

    expect(render(lines, 16)).toBe('\x1b[1mNext\x1b[22m\n1. \x1b[1mbfloo env\x1b[22m   x\n');
  });

  test('carries a meaning that wraps on under itself', () => {
    const lines = nextSteps([{ command: 'bfloo env', meaning: ['one two three'] }]);

    expect(render(lines, 0, 22)).toBe('Next\n1. bfloo env   one two\n               three\n');
  });

  test('pads the numbers past nine steps, so the commands line up', () => {
    const steps = Array.from({ length: 10 }, (_, index) => ({
      command: `c${index}`,
      meaning: ['x']
    }));

    expect(render(nextSteps(steps), 0).split('\n').slice(1, 3)).toEqual([
      '1.  c0   x',
      '2.  c1   x'
    ]);
  });

  test('pads a command by the columns a terminal draws, a wide character two', () => {
    const lines = nextSteps([
      { command: '表', meaning: ['a'] },
      { command: 'bb', meaning: ['b'] }
    ]);

    expect(render(lines, 0)).toBe('Next\n1. 表   a\n2. bb   b\n');
  });

  test('numbers a step that is no command among the others, its line to copy under it, never wrapped', () => {
    const lines = nextSteps([
      { action: ['Add ', asVariable('URL'), ' to .env:'], copy: ['URL=postgres://user@host/db'] },
      { command: 'bfloo ping', meaning: ['connect'] }
    ]);

    expect(render(lines, 0, 12)).toBe(
      'Next\n1. Add URL\n   to .env:\n   URL=postgres://user@host/db\n2. bfloo ping   connect\n'
    );
  });

  test('numbers a step that is no command alone, with no line to copy', () => {
    expect(render(nextSteps([{ action: ['Make .env readable'] }]), 0)).toBe(
      'Next\n1. Make .env readable\n'
    );
  });

  test('puts the heading given in the place of the word Next', () => {
    const lines = nextSteps(
      [{ command: 'bfloo env', meaning: ['x'] }],
      ['Next, in ', asPath('apps/api'), ':']
    );

    expect(render(lines, 0)).toBe('Next, in apps/api:\n1. bfloo env   x\n');
  });

  test('is no lines for no steps', () => {
    expect(nextSteps([])).toEqual([]);
  });
});
