// `json`: a value as one line of JSON, every control and separator in it written as an escape the
// terminal shows, which reads back as the same value

import { describe, expect, test } from 'bun:test';

import { json } from './json.ts';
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
