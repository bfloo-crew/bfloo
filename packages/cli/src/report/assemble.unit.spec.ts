// `assembled`: the verdict first, then each part that has lines, a blank line before it and two
// spaces before each of its lines, except a line marked `flush`

import { describe, expect, test } from 'bun:test';

import { render } from '../output/terminal.ts';
import { assembled, flush } from './assemble.ts';

describe('assembled', () => {
  test('sets each part apart by a blank line and moves it in two spaces, the verdict at the margin', () => {
    const text = assembled(['verdict'], [[['a'], ['b']], [['c']]]);

    expect(render(text, 0)).toBe('verdict\n\n  a\n  b\n\n  c\n');
  });

  test('leaves out a part with no lines, with its blank line', () => {
    expect(render(assembled(['verdict'], [[], [['c']], []]), 0)).toBe('verdict\n\n  c\n');
  });

  test('leaves a line marked flush at the margin, the others in the part moved in', () => {
    const text = assembled(['verdict'], [[['a'], flush(['dangers:']), ['b']]]);

    expect(render(text, 0)).toBe('verdict\n\n  a\ndangers:\n  b\n');
  });

  test('is the verdict alone when no part has anything to say', () => {
    expect(render(assembled(['verdict'], [[]]), 0)).toBe('verdict\n');
  });
});
