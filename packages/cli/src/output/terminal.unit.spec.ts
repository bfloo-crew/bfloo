// `render`: text for a stream, with nothing in it able to recolour or rewrite the terminal. Which
// characters are acted on is `printable`'s, in `@bfloo/terminal`, and its spec's; here, that every
// span goes through it

import { describe, expect, test } from 'bun:test';

import { render } from './terminal.ts';
import type { Text } from './types.ts';

// Lines with a bold span and a blank line between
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

  test('shows a control in a plain span as its code, so the terminal never acts on it', () => {
    expect(render([['safe\rfake']], false)).toBe('safe\\u000dfake\n');
  });

  test.each([
    { style: 'green', painted: '\x1b[32m✓\x1b[39m' },
    { style: 'yellow', painted: '\x1b[33m✓\x1b[39m' },
    { style: 'red', painted: '\x1b[31m✓\x1b[39m' },
    { style: 'gray', painted: '\x1b[90m✓\x1b[39m' }
  ] as const)('paints a $style span in its colour', ({ style, painted }) => {
    expect(render([[{ text: '✓', style }]], true)).toBe(`${painted}\n`);
  });

  test('shows a control inside a styled span as its code, in colour too', () => {
    expect(render([[{ text: 'a\x1bb', style: 'bold' }]], true)).toBe('\x1b[1ma\\u001bb\x1b[22m\n');
  });
});
