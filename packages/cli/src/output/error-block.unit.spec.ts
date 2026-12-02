// `errorBlock`: an error in rustc's shape, as a pipe and a terminal in colour show it, each part
// there or left out; `keptLines`: the last lines of a tool's output an error shows

import { describe, expect, test } from 'bun:test';

import { asCommand } from '@bfloo/words';

import { errorBlock, keptLines } from './error-block.ts';
import { render } from './terminal.ts';

describe('errorBlock', () => {
  test('is the mark and the sentence alone for an error with nothing else', () => {
    const lines = errorBlock({ summary: ['bfloo review could not be made'] });

    expect(render(lines, 0)).toBe('✗ bfloo review could not be made\n');
  });

  test('shows the mark red and the sentence bold, in 16 colours', () => {
    const lines = errorBlock({ summary: ['it failed'] });

    expect(render(lines, 16)).toBe('\x1b[31m✗\x1b[39m \x1b[1mit failed\x1b[22m\n');
  });

  test('draws the fields as two columns, the labels dim and padded to the longest', () => {
    const lines = errorBlock({
      summary: ['it failed'],
      fields: [
        { label: 'command', value: ['bun run x'] },
        { label: 'ended', value: ['exit code 1'] }
      ]
    });

    expect(render(lines, 0)).toBe(
      '✗ it failed\n\n  command   bun run x\n  ended     exit code 1\n'
    );
    expect(render(lines, 16)).toBe(
      '\x1b[31m✗\x1b[39m \x1b[1mit failed\x1b[22m\n\n  \x1b[2mcommand\x1b[22m   bun run x\n  \x1b[2mended\x1b[22m     exit code 1\n'
    );
  });

  test('carries a field’s value that wraps on under itself', () => {
    const lines = errorBlock({
      summary: ['x'],
      fields: [{ label: 'command', value: ['one two three'] }]
    });

    expect(render(lines, 0, 24)).toBe('✗ x\n\n  command   one two\n            three\n');
  });

  test('shows the last lines of a tool’s output behind a dim edge, each whole', () => {
    const lines = errorBlock({
      summary: ['x'],
      output: { heading: 'Output', lines: ['one', '', 'two three'], keep: 5 }
    });

    expect(render(lines, 0, 12)).toBe('✗ x\n\n  Output\n  │ one\n  │\n  │ two three\n');
    expect(render(lines, 16, 80)).toBe(
      '\x1b[31m✗\x1b[39m \x1b[1mx\x1b[22m\n\n  \x1b[2mOutput\x1b[22m\n  \x1b[2m│ \x1b[22mone\n  \x1b[2m│\x1b[22m\n  \x1b[2m│ \x1b[22mtwo three\n'
    );
  });

  test('cuts the output to its last lines and says how many earlier ones it left out', () => {
    const lines = errorBlock({
      summary: ['x'],
      output: { heading: 'Output', lines: ['a', 'b', 'c', 'd'], keep: 2 }
    });

    expect(render(lines, 0)).toBe('✗ x\n\n  Output\n  │ ... 2 earlier lines\n  │ c\n  │ d\n');
  });

  test('says `1 earlier line` for one left out', () => {
    const lines = errorBlock({
      summary: ['x'],
      output: { heading: 'Output', lines: ['a', 'b', 'c'], keep: 2 }
    });

    expect(render(lines, 0)).toContain('  │ ... 1 earlier line\n');
  });

  test('shows only the count when none is to be kept', () => {
    const lines = errorBlock({
      summary: ['x'],
      output: { heading: 'Output', lines: ['a', 'b'], keep: 0 }
    });

    expect(render(lines, 0)).toBe('✗ x\n\n  Output\n  │ ... 2 earlier lines\n');
  });

  test('leaves out an output with no lines, heading and all', () => {
    const lines = errorBlock({
      summary: ['x'],
      output: { heading: 'Output', lines: [], keep: 5 }
    });

    expect(render(lines, 0)).toBe('✗ x\n');
  });

  test('ends with the next step, its command bold', () => {
    const lines = errorBlock({
      summary: ['x'],
      next: ['run ', asCommand('bfloo env')]
    });

    expect(render(lines, 0)).toBe('✗ x\n\n  Next: run bfloo env\n');
    expect(render(lines, 16)).toContain('  Next: run \x1b[1mbfloo env\x1b[22m\n');
  });

  test('puts the parts in order, a blank line between: fields, output, next', () => {
    const lines = errorBlock({
      summary: ['x'],
      fields: [{ label: 'a', value: ['1'] }],
      output: { heading: 'Output', lines: ['o'], keep: 3 },
      next: ['go']
    });

    expect(render(lines, 0)).toBe('✗ x\n\n  a   1\n\n  Output\n  │ o\n\n  Next: go\n');
  });

  test('shows a tool’s coloured output as plain text behind the edge, and a lone ESC as its code', () => {
    const lines = errorBlock({
      summary: ['x'],
      output: {
        heading: 'Output',
        lines: [
          '\x1b[0m\x1b[31mfailed: no such table\x1b[0m',
          '\x1b]0;owned\x07\x1b[2Jnext',
          'a\x1b'
        ],
        keep: 5
      }
    });

    expect(render(lines, 0)).toBe(
      '✗ x\n\n  Output\n  │ failed: no such table\n  │ next\n  │ a\\u001b\n'
    );
  });

  test('draws the closing line under the next step, at its indent, with no blank line between', () => {
    const lines = errorBlock({
      summary: ['x'],
      next: ['go.'],
      see: ['See more: ', { link: 'https://example.test/a', href: 'https://example.test/a' }]
    });

    expect(render(lines, 0)).toBe('✗ x\n\n  Next: go.\n  See more: https://example.test/a\n');
  });

  test('wraps the closing line under its own start, not at the left edge', () => {
    const url = 'https://github.com/bfloo-crew/bfloo/blob/main/manual/cli/config.md';
    const lines = errorBlock({
      summary: ['x'],
      next: ['go.'],
      see: ['See every option: ', { link: url, href: url }]
    });

    const text = render(lines, 0, 40);
    const wrapped = text.split('\n').slice(3, -1);

    expect(wrapped[0]).toBe('  See every option:');
    expect(wrapped.length).toBeGreaterThan(1);
    expect(wrapped.slice(1).every((line) => line.startsWith('  ') && !line.startsWith('   '))).toBe(
      true
    );
    expect(wrapped.join('').replaceAll(' ', '')).toContain(url.slice(0, 20));
  });

  test('paints the closing line’s link as a link in colour', () => {
    const url = 'https://example.test/a';
    const lines = errorBlock({
      summary: ['x'],
      next: ['go.'],
      see: ['See: ', { link: url, href: url }]
    });

    expect(render(lines, 16, 120)).toContain(`See: \x1b[4m\x1b[34m${url}\x1b[39m\x1b[24m\n`);
  });

  test('draws the closing line as a part of its own when there is no next step', () => {
    const lines = errorBlock({
      summary: ['x'],
      fields: [{ label: 'a', value: ['1'] }],
      see: ['See y']
    });

    expect(render(lines, 0)).toBe('✗ x\n\n  a   1\n\n  See y\n');
  });

  test('draws a fix as `Fix:` and its lines behind the edge, after the output, before next', () => {
    const lines = errorBlock({
      summary: ['x'],
      output: { heading: 'Output', lines: ['o'], keep: 3 },
      fix: ['a: true', '  b: 1'],
      next: ['go']
    });

    expect(render(lines, 0)).toBe(
      '✗ x\n\n  Output\n  │ o\n\n  Fix:\n  │ a: true\n  │   b: 1\n\n  Next: go\n'
    );
  });

  test('keeps a marked word in the sentence as it is, and wraps the sentence under its text', () => {
    const lines = errorBlock({
      summary: ['run ', asCommand('bun run x'), ' once more']
    });

    expect(render(lines, 0, 14)).toBe('✗ run\n  bun run x\n  once more\n');
  });

  test('pads labels by the columns a terminal draws, a wide character two', () => {
    const lines = errorBlock({
      summary: ['x'],
      fields: [
        { label: '表表', value: ['1'] },
        { label: 'ab', value: ['2'] }
      ]
    });

    expect(render(lines, 0)).toBe('✗ x\n\n  表表   1\n  ab     2\n');
  });

  test('shows a control character in the tool’s output as its code, so it cannot act on the terminal', () => {
    const lines = errorBlock({
      summary: ['x'],
      output: { heading: 'Output', lines: ['\x07bell\rover'], keep: 1 }
    });

    expect(render(lines, 0)).toContain('  │ \\u0007bell\\u000dover\n');
  });
});

describe('keptLines', () => {
  test('keeps the last lines asked for, each without a trailing carriage return', () => {
    expect(keptLines({ heading: 'h', lines: ['a', 'b\r', 'c\r'], keep: 2 })).toEqual(['b', 'c']);
  });

  test('takes out a tool’s colour codes and cursor moves, which would otherwise show as text', () => {
    expect(
      keptLines({
        heading: 'h',
        lines: ['\x1b[0m\x1b[31mmigration 003_broken.sql failed\x1b[0m\r', '\x1b[2K\x1b[1Aok'],
        keep: 5
      })
    ).toEqual(['migration 003_broken.sql failed', 'ok']);
  });

  test('leaves a lone ESC or a bare control character, for the output block to show as its code', () => {
    expect(keptLines({ heading: 'h', lines: ['a\x1b', 'b\x07'], keep: 5 })).toEqual([
      'a\x1b',
      'b\x07'
    ]);
  });

  test('keeps none when none are asked for, not all as `slice(-0)` would', () => {
    expect(keptLines({ heading: 'h', lines: ['a', 'b'], keep: 0 })).toEqual([]);
  });

  test('keeps all of them when it is asked for more, and a whole number of them for a fraction', () => {
    expect(keptLines({ heading: 'h', lines: ['a', 'b'], keep: 5 })).toEqual(['a', 'b']);
    expect(keptLines({ heading: 'h', lines: ['a', 'b'], keep: 1.9 })).toEqual(['b']);
  });
});
