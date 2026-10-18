// Packages
import { describe, expect, test } from 'bun:test';

// Project
import { render, type Text, wantsColour } from './output.ts';

const USAGE: Text = [[{ text: 'Usage:', style: 'bold' }, ' bfloo [options]'], [], ['Done.']];

describe('render', () => {
  test('writes each line with its line break, a styled span as plain text', () => {
    const rendered = render(USAGE, false);

    expect(rendered).toBe('Usage: bfloo [options]\n\nDone.\n');
  });

  test('wraps a bold span in the escape codes of bold when in colour', () => {
    const rendered = render(USAGE, true);

    expect(rendered).toBe('\x1b[1mUsage:\x1b[22m bfloo [options]\n\nDone.\n');
  });

  test('writes nothing for no lines', () => {
    expect(render([], true)).toBe('');
  });
});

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
});
