// `withFix` and `fixFor`: a message's fix kept by the message, and a second, different fix for the
// same words refused as the schema loads

import { describe, expect, test } from 'bun:test';

import { fixFor, withFix } from './fixes.ts';

describe('withFix', () => {
  test('gives the message back, and keeps its fix for fixFor', () => {
    const message = withFix('A test message with a fix.', ['key: value']);

    expect(message).toBe('A test message with a fix.');
    expect(fixFor(message)).toEqual(['key: value']);
  });

  test('takes the same fix for the same message twice', () => {
    withFix('A test message given twice.', ['key: value']);

    expect(withFix('A test message given twice.', ['key: value'])).toBe(
      'A test message given twice.'
    );
  });

  test('refuses a second, different fix for the same message', () => {
    withFix('A test message with two fixes.', ['key: one']);

    expect(() => withFix('A test message with two fixes.', ['key: two'])).toThrow(
      'Two fixes for one message: A test message with two fixes.'
    );
  });
});

describe('fixFor', () => {
  test('finds no fix for a message given none', () => {
    expect(fixFor('A test message no rule gives.')).toBe(undefined);
  });
});
