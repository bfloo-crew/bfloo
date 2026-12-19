// `typeWords`: a type alone, a domain with the types under it, and a chain whose quoted name holds
// the words that join it

import { describe, expect, test } from 'bun:test';

import { typeWords } from './type-words.ts';

// Each name in brackets, to see where the chain was split
const bracketed = (name: string) => `[${name}]`;

describe('typeWords', () => {
  test('names a type with nothing under it alone', () => {
    expect(typeWords('integer', null, bracketed)).toBe('[integer]');
  });

  test('names each type of a chain by itself', () => {
    expect(typeWords('public.d2', 'public.d1 over integer', bracketed)).toBe(
      '[public.d2] (over [public.d1] over [integer])'
    );
  });

  test('keeps a quoted name that holds the joining words whole', () => {
    expect(typeWords('public.d', 'public."a over b" over integer', bracketed)).toBe(
      '[public.d] (over [public."a over b"] over [integer])'
    );
  });

  test('keeps a quoted name with a doubled quote and the joining words whole', () => {
    expect(typeWords('public.d', 'public."x"" over y" over text', bracketed)).toBe(
      '[public.d] (over [public."x"" over y"] over [text])'
    );
  });
});
