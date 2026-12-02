// The table of dangers an entry can name: the keys each danger takes and the words each key has.
// That the table holds exactly the dangers of `findings/registry.ts`, and that every key of an
// entry has its words, is the types' to hold (`DANGER_KEYS` is a `Record<DangerCode, …>` and
// `KEY_TEXT` a `Record<EntryField, …>`), so no spec repeats it (as of 2026-11-23)

import { describe, expect, test } from 'bun:test';

import {
  ACCEPTED_DANGERS_DOCS,
  ACCEPTED_DANGERS_FILE,
  ACCEPTED_DANGERS_MAX_BYTES,
  ACCEPTED_DANGERS_PROBLEM_DOCS,
  BYTES_PER_MIB,
  DANGER_KEYS,
  KEY_TEXT,
  OBJECT_KEYS
} from './constants.ts';

describe('DANGER_KEYS', () => {
  test('gives each danger exactly the keys of its object', () => {
    expect(DANGER_KEYS).toEqual({
      'table-dropped': ['schema', 'table'],
      'column-dropped': ['schema', 'table', 'column'],
      'column-replaced': ['schema', 'table', 'column'],
      'not-null-added': ['schema', 'table', 'column'],
      'type-changed': ['schema', 'table', 'column', 'from', 'to'],
      'type-changed-unknown': ['schema', 'table', 'column', 'from', 'to'],
      'enum-label-removed': ['schema', 'enum', 'label']
    });
  });

  test.each(Object.entries(DANGER_KEYS))(
    'gives %s keys an entry can write, each once',
    (_, keys) => {
      expect(new Set(keys).size).toBe(keys.length);
    }
  );

  test('lists every object key once, in the order the table names them', () => {
    expect(OBJECT_KEYS).toEqual(['schema', 'table', 'column', 'from', 'to', 'enum', 'label']);
  });
});

describe('KEY_TEXT', () => {
  test.each(Object.entries(KEY_TEXT))('gives %s a role and a placeholder to write', (_, text) => {
    expect(text.role).not.toBe('');
    expect(text.placeholder).toMatch(/^<.+>$/);
  });
});

describe('the size limit', () => {
  test('is 1 MiB, in bytes', () => {
    expect(BYTES_PER_MIB).toBe(1_048_576);
    expect(ACCEPTED_DANGERS_MAX_BYTES).toBe(1_048_576);
  });
});

describe('where the file is and where it is told', () => {
  test('is the file bfloo/accepted-dangers.yaml, written with a slash on every system', () => {
    expect(ACCEPTED_DANGERS_FILE).toBe('bfloo/accepted-dangers.yaml');
  });

  test('links to its page of the manual, with the words of its own reader', () => {
    expect(ACCEPTED_DANGERS_DOCS).toBe(
      'https://github.com/bfloo-crew/bfloo/blob/main/manual/cli/accepted-dangers.md'
    );
    expect(ACCEPTED_DANGERS_PROBLEM_DOCS).toEqual({
      see: 'See every option:',
      url: ACCEPTED_DANGERS_DOCS
    });
  });
});
