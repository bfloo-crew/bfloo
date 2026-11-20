// `verdictLine`: the first line of a report, as it reads in a pipe, in colour, and wrapped

import { describe, expect, test } from 'bun:test';

import { asCommand } from '@bfloo/words';

import { render } from './terminal.ts';
import { verdictLine } from './verdict.ts';

describe('verdictLine', () => {
  test('reads `bfloo <command> · word · sentence` in a pipe, so grep finds the verdict', () => {
    const line = verdictLine('review', { label: 'failed', tone: 'red' }, [
      '1 danger blocks this pull request'
    ]);

    expect(render([line], 0)).toBe('bfloo review · failed · 1 danger blocks this pull request\n');
  });

  test('shows the command bold and the word as a red badge in 16 colours', () => {
    const line = verdictLine('review', { label: 'failed', tone: 'red' }, ['1 danger']);

    expect(render([line], 16)).toBe(
      '\x1b[1mbfloo review\x1b[22m \x1b[1m\x1b[37m\x1b[41m failed \x1b[49m\x1b[39m\x1b[22m 1 danger\n'
    );
  });

  test.each([
    { tone: 'green', badge: '\x1b[1m\x1b[30m\x1b[42m done \x1b[49m\x1b[39m\x1b[22m' },
    { tone: 'yellow', badge: '\x1b[1m\x1b[30m\x1b[43m done \x1b[49m\x1b[39m\x1b[22m' }
  ] as const)('gives a $tone label its own badge', ({ tone, badge }) => {
    const line = verdictLine('init', { label: 'done', tone }, ['x']);

    expect(render([line], 16)).toBe(`\x1b[1mbfloo init\x1b[22m ${badge} x\n`);
  });

  test('keeps marked words in the sentence, a command whole', () => {
    const line = verdictLine('gate', { label: 'blocked', tone: 'red' }, [
      'run ',
      asCommand('bfloo gate --help')
    ]);

    expect(render([line], 0)).toBe('bfloo gate · blocked · run bfloo gate --help\n');
    expect(render([line], 0, 38)).toBe('bfloo gate · blocked · run\nbfloo gate --help\n');
  });

  test('never breaks the label, which moves to the next line whole', () => {
    const line = verdictLine('ping', { label: '1 failed', tone: 'red' }, ['2 of 3 reached']);

    expect(render([line], 0, 17)).toBe('bfloo ping\n· 1 failed · 2 of\n3 reached\n');
  });
});
