// What a stream can show: colour, only on a terminal the person hasn't turned it off for, and
// 256 colours where the terminal says it shows them; motion, on any terminal that moves its
// cursor; and questions, only with a person at a terminal on both ends, outside CI

import { describe, expect, test } from 'bun:test';

import { coloursOf, wantsColour, wantsMotion, wantsQuestions, widthOf } from './capabilities.ts';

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

  test.each([
    { stream: 'a pipe', isTTY: false, coloured: false },
    { stream: 'a terminal', isTTY: true, coloured: true }
  ])('changes nothing for $stream when FORCE_COLOR is set', ({ isTTY, coloured }) => {
    expect(wantsColour({ isTTY, env: { FORCE_COLOR: '1' } })).toBe(coloured);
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
    { level: '0', env: { TERM: 'xterm-256color', FORCE_COLOR: '0' }, colours: 256 },
    { level: '1', env: { TERM: 'xterm-256color', FORCE_COLOR: '1' }, colours: 256 },
    { level: '3', env: { TERM: 'xterm', FORCE_COLOR: '3' }, colours: 16 }
  ])('changes nothing for FORCE_COLOR=$level', ({ env, colours }) => {
    expect(coloursOf({ isTTY: true, env })).toBe(colours);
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
    { stream: 'a terminal with TERM=dumb', isTTY: true, env: { TERM: 'dumb' } }
  ])('keeps $stream still', ({ isTTY, env }) => {
    expect(wantsMotion({ isTTY, env })).toBe(false);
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
