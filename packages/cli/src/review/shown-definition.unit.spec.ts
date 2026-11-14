// `shownDefinition`: a definition shown whole up to the cap, cut with an ellipsis above it, and
// never cut through a character

import { describe, expect, test } from 'bun:test';

import { DEFINITION_MAX_CHARS } from './constants.ts';
import { shownDefinition } from './shown-definition.ts';

describe('shownDefinition', () => {
  test('shows a short definition whole, in a code span', () => {
    expect(shownDefinition('CHECK ((a > 0))')).toBe('`CHECK ((a > 0))`');
  });

  test('shows a definition of exactly the cap whole', () => {
    const exact = 'a'.repeat(DEFINITION_MAX_CHARS);

    expect(shownDefinition(exact)).toBe(`\`${exact}\``);
  });

  test('cuts a longer one to the cap and ends it with an ellipsis', () => {
    const long = 'a'.repeat(DEFINITION_MAX_CHARS + 1);

    expect(shownDefinition(long)).toBe(`\`${'a'.repeat(DEFINITION_MAX_CHARS)}…\``);
  });

  test('cuts by whole characters, so a pair of code units is never split', () => {
    const long = '😀'.repeat(DEFINITION_MAX_CHARS + 5);

    expect(shownDefinition(long)).toBe(`\`${'😀'.repeat(DEFINITION_MAX_CHARS)}…\``);
  });

  test('cuts the text before it is escaped, so an escape is never split', () => {
    const long = `${'a'.repeat(DEFINITION_MAX_CHARS - 1)}\n${'b'.repeat(10)}`;

    expect(shownDefinition(long)).toBe(`\`${'a'.repeat(DEFINITION_MAX_CHARS - 1)}\\n…\``);
  });
});
