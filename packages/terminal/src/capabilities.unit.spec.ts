// What a stream can show: colour, only on a terminal the person hasn't turned it off for, and
// motion, on any terminal that moves its cursor

import { describe, expect, test } from 'bun:test';

import { wantsColour, wantsMotion } from './capabilities.ts';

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
