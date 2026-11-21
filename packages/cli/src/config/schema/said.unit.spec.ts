// `said`, `wordsFor` and `fixFor`: a message's words and fix kept by its text, the latest words
// kept for a text marked two ways, and a second, different fix refused as the schema loads

import { describe, expect, test } from 'bun:test';

import { asKey, say } from '@bfloo/words';

import { fixFor, said, wordsFor } from './said.ts';

// A fix that is a function: the lines that write a text, none for any other value
function writtenText(input: unknown): readonly string[] | undefined {
  return typeof input === 'string' ? [`key: ${input}`] : undefined;
}

describe('said', () => {
  test('gives the message as text, and keeps its words and fix for the reader', () => {
    const message = said(say`'${asKey('port')}' is a test message.`, ['port: 5432']);

    expect(message).toBe("'port' is a test message.");
    expect(wordsFor(message)).toEqual(["'", asKey('port'), "' is a test message."]);
    expect(fixFor(message)).toEqual(['port: 5432']);
  });

  test('keeps plain text as words of its own, with no fix', () => {
    const message = said('A plain test message.');

    expect(wordsFor(message)).toEqual(['A plain test message.']);
    expect(fixFor(message)).toBe(undefined);
  });

  test('takes the same message said the same way twice', () => {
    said('A test message given twice.', ['key: value']);

    expect(said('A test message given twice.', ['key: value'])).toBe('A test message given twice.');
  });

  test('keeps the latest words for a text marked two ways, as keys a file holds can make it', () => {
    said(say`Unknown keys '${asKey("a' and 'b")}' and '${asKey('c')}'.`);
    said(say`Unknown keys '${asKey('a')}' and '${asKey("b' and 'c")}'.`);

    expect(wordsFor("Unknown keys 'a' and 'b' and 'c'.")).toEqual([
      "Unknown keys '",
      asKey('a'),
      "' and '",
      asKey("b' and 'c"),
      "'."
    ]);
  });

  test('gives a fix that is a function the value the issue is about', () => {
    const message = said('A test message with a fix that reads the value.', writtenText);

    expect([fixFor(message, 'one'), fixFor(message, 5), fixFor(message)]).toEqual([
      ['key: one'],
      undefined,
      undefined
    ]);
  });

  test('keeps the latest function for a text, and takes a function where lines were', () => {
    said('A test message that changes its fix.', ['key: lines']);
    const message = said('A test message that changes its fix.', () => ['key: function']);

    expect(fixFor(message)).toEqual(['key: function']);
  });

  test('refuses a second, different fix for the same text', () => {
    said('A test message with two fixes.', ['key: one']);

    expect(() => said('A test message with two fixes.', ['key: two'])).toThrow(
      'Two fixes for one message: A test message with two fixes.'
    );
  });
});

describe('wordsFor and fixFor', () => {
  test('give a message no rule said as its text alone, with no fix', () => {
    expect([
      wordsFor('A test message no rule gives.'),
      fixFor('A test message no rule gives.')
    ]).toEqual([['A test message no rule gives.'], undefined]);
  });
});
