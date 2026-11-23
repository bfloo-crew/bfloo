// The table of dangers an entry can name, held to `findings/severity.ts`: the codes of the table
// are exactly the findings that are dangers, so a code made a danger (or one that stops being)
// without a row here is caught, and every key the table gives has the words a problem needs

import { describe, expect, test } from 'bun:test';

import { FINDING_CODES } from '../findings/codes.fixtures.ts';
import { severityNamed } from '../findings/severity.ts';
import {
  ACCEPTED_DANGERS_DOCS,
  ACCEPTED_DANGERS_FILE,
  ACCEPTED_DANGERS_PROBLEM_DOCS,
  DANGER_KEYS,
  KEY_TEXT,
  OBJECT_KEYS
} from './constants.ts';

describe('DANGER_KEYS', () => {
  test('holds exactly the finding codes that are dangers', () => {
    const dangers = FINDING_CODES.filter((code) => severityNamed(code) === 'danger');

    expect(Object.keys(DANGER_KEYS).sort()).toEqual([...dangers].sort());
    expect(dangers).toHaveLength(7);
  });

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
      // Each key is one an entry can write, with the words a problem says of it
      expect(keys.every((key) => key in KEY_TEXT)).toBe(true);
      expect(new Set(keys).size).toBe(keys.length);
    }
  );

  test('lists every object key once, in the order the table names them', () => {
    expect(OBJECT_KEYS).toEqual(['schema', 'table', 'column', 'from', 'to', 'enum', 'label']);
  });
});

describe('KEY_TEXT', () => {
  test('has words for every key of an entry and for no other', () => {
    expect(Object.keys(KEY_TEXT).sort()).toEqual(
      ['code', 'database', 'reason', ...OBJECT_KEYS].sort()
    );
  });

  test.each(Object.entries(KEY_TEXT))('gives %s a role and a placeholder to write', (_, text) => {
    expect(text.role).not.toBe('');
    expect(text.placeholder).toMatch(/^<.+>$/);
  });
});

describe('where the file is and where it is told', () => {
  test('is the file bfloo/accepted-dangers.yaml, written with a slash on every system', () => {
    expect(ACCEPTED_DANGERS_FILE).toBe('bfloo/accepted-dangers.yaml');
  });

  test('links to its page of the manual, with the words of its own reader', () => {
    expect(ACCEPTED_DANGERS_DOCS).toBe(
      'https://github.com/Bfloo-App/bfloo/blob/main/manual/cli/accepted-dangers.md'
    );
    expect(ACCEPTED_DANGERS_PROBLEM_DOCS).toEqual({
      see: 'See every option:',
      url: ACCEPTED_DANGERS_DOCS
    });
  });
});
