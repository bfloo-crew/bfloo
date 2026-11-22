// What a stream can show: colour, on a terminal the person hasn't turned it off for and on any
// stream they forced it on for, and 256 colours where the terminal or FORCE_COLOR says so; motion,
// on any terminal that moves its cursor outside CI, never forced; links, on a terminal in colour;
// and questions, only with a person at a terminal on both ends, outside CI

import { describe, expect, test } from 'bun:test';

import {
  coloursOf,
  wantsColour,
  wantsLinks,
  wantsMotion,
  wantsQuestions,
  widthOf
} from './capabilities.ts';

describe('wantsColour', () => {
  test('colours a terminal', () => {
    expect(wantsColour({ isTTY: true, env: { TERM: 'xterm-256color' } })).toBe(true);
  });

  test('colours a terminal whose NO_COLOR is empty', () => {
    expect(wantsColour({ isTTY: true, env: { NO_COLOR: '' } })).toBe(true);
  });

  test.each([
    { stream: 'a pipe', isTTY: false, env: {} },
    { stream: 'a pipe with NO_COLOR empty', isTTY: false, env: { NO_COLOR: '' } },
    { stream: 'a terminal with NO_COLOR set', isTTY: true, env: { NO_COLOR: '1' } },
    { stream: 'a terminal with NO_COLOR set to 0', isTTY: true, env: { NO_COLOR: '0' } },
    { stream: 'a pipe with NO_COLOR set', isTTY: false, env: { NO_COLOR: '1' } },
    { stream: 'a terminal with TERM=dumb', isTTY: true, env: { TERM: 'dumb' } }
  ])('leaves $stream plain', ({ isTTY, env }) => {
    expect(wantsColour({ isTTY, env })).toBe(false);
  });

  // Every row of the forcing rules: NO_COLOR first, then FORCE_COLOR off, then forcing on
  test.each([
    { rule: 'NO_COLOR beats FORCE_COLOR', isTTY: false, env: { NO_COLOR: '1', FORCE_COLOR: '1' } },
    {
      rule: 'NO_COLOR beats CLICOLOR_FORCE',
      isTTY: false,
      env: { NO_COLOR: '1', CLICOLOR_FORCE: '1' }
    },
    {
      rule: 'NO_COLOR beats forcing on a terminal',
      isTTY: true,
      env: { NO_COLOR: 'x', FORCE_COLOR: '3' }
    },
    { rule: 'FORCE_COLOR=0 on a terminal', isTTY: true, env: { FORCE_COLOR: '0' } },
    { rule: 'FORCE_COLOR=false on a terminal', isTTY: true, env: { FORCE_COLOR: 'false' } },
    {
      rule: 'FORCE_COLOR=0 beats CLICOLOR_FORCE',
      isTTY: false,
      env: { FORCE_COLOR: '0', CLICOLOR_FORCE: '1' }
    },
    {
      rule: 'CLICOLOR_FORCE=0 forces nothing on a pipe',
      isTTY: false,
      env: { CLICOLOR_FORCE: '0' }
    },
    { rule: 'CLICOLOR_FORCE empty forces nothing', isTTY: false, env: { CLICOLOR_FORCE: '' } },
    { rule: 'FORCE_COLOR empty forces nothing', isTTY: false, env: { FORCE_COLOR: '' } }
  ])('leaves it plain: $rule', ({ isTTY, env }) => {
    expect(wantsColour({ isTTY, env })).toBe(false);
  });

  test.each([
    { rule: 'FORCE_COLOR=1 into a pipe', isTTY: false, env: { FORCE_COLOR: '1' } },
    { rule: 'FORCE_COLOR=true into a pipe', isTTY: false, env: { FORCE_COLOR: 'true' } },
    { rule: 'FORCE_COLOR=3 into a pipe', isTTY: false, env: { FORCE_COLOR: '3' } },
    { rule: 'CLICOLOR_FORCE=1 into a pipe', isTTY: false, env: { CLICOLOR_FORCE: '1' } },
    { rule: 'CLICOLOR_FORCE=yes into a pipe', isTTY: false, env: { CLICOLOR_FORCE: 'yes' } },
    { rule: 'forcing beats TERM=dumb', isTTY: false, env: { FORCE_COLOR: '1', TERM: 'dumb' } },
    {
      rule: 'CLICOLOR_FORCE=0 with FORCE_COLOR=1',
      isTTY: false,
      env: { CLICOLOR_FORCE: '0', FORCE_COLOR: '1' }
    },
    { rule: 'FORCE_COLOR=1 on a terminal', isTTY: true, env: { FORCE_COLOR: '1' } },
    {
      rule: 'CLICOLOR_FORCE=0 on a terminal changes nothing',
      isTTY: true,
      env: { CLICOLOR_FORCE: '0' }
    }
  ])('colours it: $rule', ({ isTTY, env }) => {
    expect(wantsColour({ isTTY, env })).toBe(true);
  });
});

// Which terminals get 256 hangs on the runtime's `getColorDepth` too (as of 2026-10-20, Bun 1.4.3)
describe('coloursOf', () => {
  test.each([
    { terminal: 'TERM=xterm-256color', env: { TERM: 'xterm-256color' } },
    { terminal: 'TERM=screen-256color, as over ssh from tmux', env: { TERM: 'screen-256color' } },
    { terminal: 'TERM=tmux-256color', env: { TERM: 'tmux-256color' } },
    { terminal: 'COLORTERM=truecolor', env: { COLORTERM: 'truecolor' } },
    { terminal: 'TERM_PROGRAM=Apple_Terminal', env: { TERM_PROGRAM: 'Apple_Terminal' } },
    { terminal: 'NO_COLOR empty', env: { TERM: 'xterm-256color', NO_COLOR: '' } }
  ])('gives 256 for a terminal that shows them: $terminal', ({ env }) => {
    expect(coloursOf({ isTTY: true, env })).toBe(256);
  });

  test.each([
    { terminal: 'TERM=xterm', env: { TERM: 'xterm' } },
    { terminal: 'TERM=linux', env: { TERM: 'linux' } },
    { terminal: 'no TERM', env: {} }
  ])('gives 16 for a terminal that may show no more: $terminal', ({ env }) => {
    expect(coloursOf({ isTTY: true, env })).toBe(16);
  });

  test.each([
    {
      case: 'FORCE_COLOR=0 turns it off',
      isTTY: true,
      env: { TERM: 'xterm-256color', FORCE_COLOR: '0' },
      colours: 0
    },
    {
      case: 'FORCE_COLOR=false turns it off',
      isTTY: true,
      env: { FORCE_COLOR: 'false' },
      colours: 0
    },
    {
      case: 'FORCE_COLOR=1 on a 256 terminal',
      isTTY: true,
      env: { TERM: 'xterm-256color', FORCE_COLOR: '1' },
      colours: 256
    },
    {
      case: 'FORCE_COLOR=1 on a 16 terminal',
      isTTY: true,
      env: { TERM: 'xterm', FORCE_COLOR: '1' },
      colours: 16
    },
    {
      case: 'FORCE_COLOR=2 asks for 256',
      isTTY: true,
      env: { TERM: 'xterm', FORCE_COLOR: '2' },
      colours: 256
    },
    {
      case: 'FORCE_COLOR=3 asks for 256',
      isTTY: true,
      env: { TERM: 'xterm', FORCE_COLOR: '3' },
      colours: 256
    },
    { case: 'FORCE_COLOR=1 into a pipe', isTTY: false, env: { FORCE_COLOR: '1' }, colours: 16 },
    { case: 'FORCE_COLOR=3 into a pipe', isTTY: false, env: { FORCE_COLOR: '3' }, colours: 256 },
    {
      case: 'CLICOLOR_FORCE=1 into a pipe',
      isTTY: false,
      env: { CLICOLOR_FORCE: '1' },
      colours: 16
    },
    {
      case: 'CLICOLOR_FORCE=1, TERM says 256, into a pipe',
      isTTY: false,
      env: { CLICOLOR_FORCE: '1', TERM: 'xterm-256color' },
      colours: 256
    },
    {
      case: 'CLICOLOR_FORCE=1, COLORTERM says truecolor, into a pipe',
      isTTY: false,
      env: { CLICOLOR_FORCE: '1', COLORTERM: 'truecolor' },
      colours: 256
    },
    {
      case: 'CLICOLOR_FORCE=0 into a pipe',
      isTTY: false,
      env: { CLICOLOR_FORCE: '0', TERM: 'xterm-256color' },
      colours: 0
    },
    {
      case: 'NO_COLOR with FORCE_COLOR=3',
      isTTY: false,
      env: { NO_COLOR: '1', FORCE_COLOR: '3' },
      colours: 0
    }
  ])('gives $colours for $case', ({ isTTY, env, colours }) => {
    expect(coloursOf({ isTTY, env })).toBe(colours);
  });

  test.each([
    { stream: 'a pipe', isTTY: false, env: { TERM: 'xterm-256color' } },
    { stream: 'a terminal with NO_COLOR set', isTTY: true, env: { NO_COLOR: '1' } },
    { stream: 'a terminal with TERM=dumb', isTTY: true, env: { TERM: 'dumb' } }
  ])('gives none for $stream', ({ isTTY, env }) => {
    expect(coloursOf({ isTTY, env })).toBe(0);
  });
});

describe('wantsMotion', () => {
  test.each([
    { stream: 'a terminal', isTTY: true, env: { TERM: 'xterm-256color' } },
    { stream: 'a terminal with NO_COLOR set', isTTY: true, env: { NO_COLOR: '1' } }
  ])('moves on $stream', ({ isTTY, env }) => {
    expect(wantsMotion({ isTTY, env })).toBe(true);
  });

  test.each([
    { stream: 'a pipe', isTTY: false, env: {} },
    { stream: 'a terminal with TERM=dumb', isTTY: true, env: { TERM: 'dumb' } },
    { stream: 'a pipe with colour forced', isTTY: false, env: { FORCE_COLOR: '1' } },
    { stream: 'a pipe with CLICOLOR_FORCE', isTTY: false, env: { CLICOLOR_FORCE: '1' } },
    { stream: 'a terminal in CI (CI=true)', isTTY: true, env: { CI: 'true' } },
    { stream: 'a terminal in CI (CI=1)', isTTY: true, env: { CI: '1' } }
  ])('keeps $stream still', ({ isTTY, env }) => {
    expect(wantsMotion({ isTTY, env })).toBe(false);
  });

  test.each([
    { ci: 'empty', env: { CI: '' } },
    { ci: '0', env: { CI: '0' } },
    { ci: 'false', env: { CI: 'false' } }
  ])('moves on a terminal where CI is $ci, as a person turns it off by hand', ({ env }) => {
    expect(wantsMotion({ isTTY: true, env })).toBe(true);
  });
});

describe('wantsLinks', () => {
  test.each([
    { stream: 'a terminal', env: {} },
    { stream: 'a terminal in 256 colours', env: { TERM: 'xterm-256color' } },
    { stream: 'a terminal with colour forced', env: { FORCE_COLOR: '1' } }
  ])('shows links on $stream', ({ env }) => {
    expect(wantsLinks({ isTTY: true, env })).toBe(true);
  });

  test.each([
    { stream: 'a pipe', isTTY: false, env: {} },
    { stream: 'a pipe with colour forced', isTTY: false, env: { FORCE_COLOR: '1' } },
    { stream: 'a pipe with CLICOLOR_FORCE', isTTY: false, env: { CLICOLOR_FORCE: '1' } },
    { stream: 'a terminal with NO_COLOR set', isTTY: true, env: { NO_COLOR: '1' } },
    { stream: 'a terminal with FORCE_COLOR=0', isTTY: true, env: { FORCE_COLOR: '0' } },
    { stream: 'a terminal with TERM=dumb', isTTY: true, env: { TERM: 'dumb' } },
    {
      stream: 'a dumb terminal with colour forced',
      isTTY: true,
      env: { TERM: 'dumb', FORCE_COLOR: '1' }
    }
  ])('shows none on $stream', ({ isTTY, env }) => {
    expect(wantsLinks({ isTTY, env })).toBe(false);
  });
});

describe('widthOf', () => {
  test.each([
    { stream: 'a terminal 80 wide', facts: { isTTY: true, columns: 80 }, width: 80 },
    { stream: 'a terminal 40 wide', facts: { isTTY: true, columns: 40 }, width: 40 },
    { stream: 'a terminal 200 wide', facts: { isTTY: true, columns: 200 }, width: 100 },
    { stream: 'a terminal giving no width', facts: { isTTY: true }, width: 80 },
    { stream: 'a terminal giving 0', facts: { isTTY: true, columns: 0 }, width: 80 },
    { stream: 'a pipe or a file', facts: { isTTY: false, columns: 80 }, width: Infinity }
  ])('gives $stream lines of $width columns at most', ({ facts, width }) => {
    expect(widthOf(facts)).toBe(width);
  });
});

describe('wantsQuestions', () => {
  test.each([
    { case: 'both ends terminals', env: {} },
    { case: 'CI empty', env: { CI: '' } },
    { case: 'CI set to 0', env: { CI: '0' } },
    { case: 'CI set to false', env: { CI: 'false' } }
  ])('asks with $case', ({ env }) => {
    expect(wantsQuestions({ inputIsTTY: true, outputIsTTY: true, env })).toBe(true);
  });

  test.each([
    { case: 'the input a pipe', inputIsTTY: false, outputIsTTY: true, env: {} },
    { case: 'the output a pipe', inputIsTTY: true, outputIsTTY: false, env: {} },
    { case: 'CI set to true', inputIsTTY: true, outputIsTTY: true, env: { CI: 'true' } },
    { case: 'CI set to 1', inputIsTTY: true, outputIsTTY: true, env: { CI: '1' } }
  ])('never asks with $case', ({ inputIsTTY, outputIsTTY, env }) => {
    expect(wantsQuestions({ inputIsTTY, outputIsTTY, env })).toBe(false);
  });
});
