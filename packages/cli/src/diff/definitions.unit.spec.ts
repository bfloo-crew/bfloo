// `withoutStateWords`: the state words taken off the end of a printed constraint definition, and
// nothing else

import { describe, expect, test } from 'bun:test';

import { withoutStateWords } from './definitions.ts';

describe('withoutStateWords', () => {
  const rule = 'FOREIGN KEY (team_id) REFERENCES public.teams(id)';

  test('takes a trailing NOT VALID off', () => {
    expect(withoutStateWords(`${rule} NOT VALID`)).toBe(rule);
  });

  test('takes a trailing NOT ENFORCED off', () => {
    expect(withoutStateWords(`${rule} NOT ENFORCED`)).toBe(rule);
  });

  test('takes both off, in either order', () => {
    expect(withoutStateWords(`${rule} NOT ENFORCED NOT VALID`)).toBe(rule);
    expect(withoutStateWords(`${rule} NOT VALID NOT ENFORCED`)).toBe(rule);
  });

  test('leaves a definition with no state words as it is', () => {
    expect(withoutStateWords(rule)).toBe(rule);
    expect(withoutStateWords('CHECK ((a > 0)) NO INHERIT')).toBe('CHECK ((a > 0)) NO INHERIT');
  });

  test('takes NOT VALID off after NO INHERIT, which stays', () => {
    expect(withoutStateWords('CHECK ((a > 0)) NO INHERIT NOT VALID')).toBe(
      'CHECK ((a > 0)) NO INHERIT'
    );
  });

  test('takes off only what ends the definition', () => {
    // The same words inside a check's string are part of its rule
    const inside = "CHECK ((note <> ' NOT VALID '::text))";

    expect(withoutStateWords(inside)).toBe(inside);
    expect(withoutStateWords(`${inside} NOT VALID`)).toBe(inside);
  });

  test('keeps the words that come before the state, such as the deferral', () => {
    expect(withoutStateWords(`${rule} DEFERRABLE INITIALLY DEFERRED NOT VALID`)).toBe(
      `${rule} DEFERRABLE INITIALLY DEFERRED`
    );
  });
});
