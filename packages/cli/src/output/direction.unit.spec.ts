// `directionLines`: from and to drawn, a change with an arrow and drift with a sign, the names bold
// and the commits dim, a note under it and a part at the right

import { describe, expect, test } from 'bun:test';

import { directionLines } from './direction.ts';
import { asCode } from './spans.ts';
import { render } from './terminal.ts';

describe('directionLines', () => {
  test('draws a change as from, an arrow and to, each with its commit', () => {
    const lines = directionLines({
      from: { name: 'main', commit: '6d062a8' },
      to: { name: 'drop-nickname', commit: '751f309' },
      kind: 'change'
    });

    expect(render(lines, 0)).toBe('main 6d062a8 ──▶ drop-nickname 751f309\n');
  });

  test('draws drift as two that differ, with a sign', () => {
    const lines = directionLines({
      from: { name: 'production' },
      to: { name: 'main', commit: 'ea37cc3' },
      kind: 'drift'
    });

    expect(render(lines, 0)).toBe('production ≠ main ea37cc3\n');
  });

  test('draws two that agree with the word matches', () => {
    const lines = directionLines({
      from: { name: 'production' },
      to: { name: 'main', commit: 'ea37cc3' },
      kind: 'match',
      right: ['✓ no drift']
    });

    expect(render(lines, 0)).toBe('production matches main ea37cc3  ✓ no drift\n');
  });

  test('draws a place without a commit as its name alone', () => {
    const lines = directionLines({ from: { name: 'a' }, to: { name: 'b' }, kind: 'change' });

    expect(render(lines, 0)).toBe('a ──▶ b\n');
  });

  test('shows the names bold and the commits dim, in 16 colours', () => {
    const lines = directionLines({
      from: { name: 'main', commit: '6d062a8' },
      to: { name: 'drop' },
      kind: 'change'
    });

    expect(render(lines, 16)).toBe(
      '\x1b[1mmain\x1b[22m \x1b[2m6d062a8\x1b[22m ──▶ \x1b[1mdrop\x1b[22m\n'
    );
  });

  test('puts a dim note on a line under it, and none without one', () => {
    const lines = directionLines({
      from: { name: 'main' },
      to: { name: 'drop' },
      kind: 'change',
      note: 'from where drop branched off main'
    });

    expect(render(lines, 0)).toBe('main ──▶ drop\nfrom where drop branched off main\n');
    expect(render(lines, 16)).toBe(
      '\x1b[1mmain\x1b[22m ──▶ \x1b[1mdrop\x1b[22m\n\x1b[2mfrom where drop branched off main\x1b[22m\n'
    );
  });

  test('puts the right part at the right edge on a terminal', () => {
    const lines = directionLines({
      from: { name: 'main' },
      to: { name: 'drop' },
      kind: 'change',
      right: ['2 changes']
    });

    expect(render(lines, 0, 30)).toBe('main ──▶ drop        2 changes\n');
  });

  test('puts the right part after two spaces in a pipe, where the line has no width', () => {
    const lines = directionLines({
      from: { name: 'production' },
      to: { name: 'main' },
      kind: 'drift',
      right: [asCode('x')]
    });

    expect(render(lines, 0)).toBe('production ≠ main  x\n');
  });

  test('measures a wide character in a name as two columns, so the right part ends at the edge', () => {
    const lines = directionLines({
      from: { name: '表表表表' },
      to: { name: 'b' },
      kind: 'change',
      right: ['x']
    });

    expect(render(lines, 0, 20)).toBe('表表表表 ──▶ b     x\n');
  });
});
