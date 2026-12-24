// `json`: a value as one line of JSON, every control and separator in it written as an escape the
// terminal shows, which reads back as the same value; `escapedJson`, the same for a document of
// many lines (the `--record` file); and `fileProblemsJson`: the problems of one
// file as `--json` problems, each at its place

import { describe, expect, test } from 'bun:test';

import { asKey, say } from '@bfloo/words';

import type { Problem } from '../lib/problems.ts';
import { escapedJson, fileProblemsJson, json } from './json.ts';
import { render } from './terminal.ts';

// A character by its code point, so no control or separator sits unseen in this file's text
const char = (code: number) => String.fromCodePoint(code);

describe('json', () => {
  test('writes its line whole on a narrow terminal too, its spaces kept', () => {
    const value = { message: 'two  spaces, then more words than fit' };

    const written = render(json(value), 0, 20);

    expect({ written, read: JSON.parse(written) }).toEqual({
      written: '{"message":"two  spaces, then more words than fit"}\n',
      read: value
    });
  });

  test('writes a value on one line, read back whole', () => {
    const value = { name: 'local', files: ['.env'], nested: { line: 3, cut: false } };

    const written = render(json(value), 0);

    expect({ written, read: JSON.parse(written) }).toEqual({
      written: '{"name":"local","files":[".env"],"nested":{"line":3,"cut":false}}\n',
      read: value
    });
  });

  test.each([
    {
      character: 'an escape code',
      value: { text: `a${char(0x1b)}b` },
      written: '{"text":"a\\u001bb"}\n'
    },
    {
      character: 'a C1 control',
      value: { text: `a${char(0x9b)}b` },
      written: '{"text":"a\\u009bb"}\n'
    },
    {
      character: 'a right-to-left override',
      value: { text: `a${char(0x202e)}b` },
      written: '{"text":"a\\u202eb"}\n'
    },
    {
      character: 'the line separator',
      value: { text: `a${char(0x2028)}b` },
      written: '{"text":"a\\u2028b"}\n'
    },
    {
      character: 'the paragraph separator',
      value: { text: `a${char(0x2029)}b` },
      written: '{"text":"a\\u2029b"}\n'
    },
    {
      character: 'a control in a key',
      value: { [`k${char(0x9b)}`]: 1 },
      written: '{"k\\u009b":1}\n'
    }
  ])('writes $character as its escape, read back as it was', ({ value, written }) => {
    const line = render(json(value), 256);

    expect({ line, read: JSON.parse(line) }).toEqual({ line: written, read: value });
  });
});

describe('escapedJson', () => {
  test.each([
    { character: 'DEL', code: 0x7f, written: '\\u007f' },
    { character: 'a C1 control', code: 0x85, written: '\\u0085' },
    { character: 'a right-to-left override', code: 0x202e, written: '\\u202e' },
    { character: 'an isolate', code: 0x2066, written: '\\u2066' },
    { character: 'the line separator', code: 0x2028, written: '\\u2028' },
    { character: 'the paragraph separator', code: 0x2029, written: '\\u2029' }
  ])('writes $character in a document as its code, read back as the same value', (row) => {
    const value = { text: `a${char(row.code)}b` };

    const written = escapedJson(JSON.stringify(value, null, 2));

    expect(written).toBe(`{\n  "text": "a${row.written}b"\n}`);
    expect(JSON.parse(written)).toEqual(value);
  });

  test('keeps the line breaks of an indented document, and agrees with the line json writes', () => {
    const value = { a: [1, { b: `x${char(0x202e)}y` }] };

    expect(escapedJson(JSON.stringify(value, null, 2)).split('\n')).toHaveLength(8);
    expect(`${escapedJson(JSON.stringify(value))}\n`).toBe(render(json(value), 0));
  });
});

describe('fileProblemsJson', () => {
  // A problem with a key path and a fix, one with neither, and one with a path and no fix
  const problems: Problem[] = [
    {
      line: 5,
      column: 5,
      path: 'dangers[0].reason',
      message: say`Every danger says why it is safe, under ${asKey('reason')}.`,
      fix: ['reason: <why it is safe>']
    },
    { line: 3, column: 1, message: ['A [ is never closed.'] },
    { line: 9, column: 11, path: 'dangers[1].code', message: ['Not a danger.'] }
  ];

  test('gives each problem its kind, file, place and plain message, the path and fix when it has them', () => {
    expect(
      fileProblemsJson('invalid_acceptances', 'bfloo/accepted-dangers.yaml', problems)
    ).toEqual([
      {
        kind: 'invalid_acceptances',
        file: 'bfloo/accepted-dangers.yaml',
        line: 5,
        column: 5,
        path: 'dangers[0].reason',
        message: 'Every danger says why it is safe, under reason.',
        fix: ['reason: <why it is safe>']
      },
      {
        kind: 'invalid_acceptances',
        file: 'bfloo/accepted-dangers.yaml',
        line: 3,
        column: 1,
        message: 'A [ is never closed.'
      },
      {
        kind: 'invalid_acceptances',
        file: 'bfloo/accepted-dangers.yaml',
        line: 9,
        column: 11,
        path: 'dangers[1].code',
        message: 'Not a danger.'
      }
    ]);
  });

  test('gives the kind it is asked for, so the config’s problems are told the same way', () => {
    expect(
      fileProblemsJson('config', 'bfloo/config.yaml', problems).map(({ kind }) => kind)
    ).toEqual(['config', 'config', 'config']);
  });

  test('gives no problem for none', () => {
    expect(fileProblemsJson('invalid_acceptances', 'x.yaml', [])).toEqual([]);
  });
});
