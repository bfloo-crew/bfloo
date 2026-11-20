// The sentences the comment and the terminal share: what was compared, said plain or in code spans,
// what fails the check, and each kind of left-out table

import { describe, expect, test } from 'bun:test';

import { inlineCode } from './inline-code.ts';
import {
  comparedSentence,
  failsSentence,
  leftOutName,
  leftOutReason,
  leftOutSentence
} from './report-words.ts';
import { recordOf, revision } from './review.fixtures.ts';

// A review of `HEAD~1`'s merge base with `HEAD`
const RECORD = recordOf({
  base: revision('HEAD~1', '6d062a8e43eb0f1c2d3e4f5a6b7c8d9e0f1a2b3c'),
  head: revision('HEAD', '47b8b45a1b2c3d4e5f60718293a4b5c6d7e8f901')
});

describe('comparedSentence', () => {
  test('says the merge base first, then the head, as the terminal reads it', () => {
    expect(comparedSentence(RECORD, (text) => text)).toBe(
      'Compared 6d062a8 (merge base of HEAD~1) with HEAD (47b8b45).'
    );
  });

  test('says the same in code spans for the comment', () => {
    expect(comparedSentence(RECORD, inlineCode)).toBe(
      'Compared `6d062a8` (merge base of `HEAD~1`) with `HEAD` (`47b8b45`).'
    );
  });
});

describe('failsSentence', () => {
  test('says the check fails until the danger findings are fixed', () => {
    expect(failsSentence()).toBe('The check fails until the danger findings are fixed.');
  });
});

describe('leftOutName and leftOutReason', () => {
  test('name the table as every table is named: with its schema, unless that is public', () => {
    expect(leftOutName({ namespace: 'drizzle', name: '__drizzle_migrations', why: 'bfloo' })).toBe(
      'drizzle.__drizzle_migrations'
    );
    expect(leftOutName({ namespace: 'public', name: 'geo', why: 'bfloo' })).toBe('geo');
  });

  test('say why in short words, with no code span', () => {
    expect(leftOutReason({ namespace: 'bfloo', name: 'runs', why: 'bfloo' })).toBe(
      "the Bfloo CLI's own table"
    );
    expect(
      leftOutReason({ namespace: 'public', name: 'geo', why: 'extension', extension: 'postgis' })
    ).toBe('created by the extension postgis');
    expect(
      leftOutReason({
        namespace: 'drizzle',
        name: '__drizzle_migrations',
        why: 'bookkeeping',
        tool: 'Drizzle'
      })
    ).toBe("Drizzle's own table");
  });

  test('say a name several tools share as a migration tool’s own table, naming them', () => {
    expect(
      leftOutReason({
        namespace: 'public',
        name: 'schema_migrations',
        why: 'bookkeeping',
        tool: 'Rails, golang-migrate, dbmate and Ecto'
      })
    ).toBe("a migration tool's own table: Rails, golang-migrate, dbmate or Ecto");
  });
});

describe('leftOutSentence', () => {
  test('says bfloo’s own table', () => {
    expect(leftOutSentence({ namespace: 'bfloo', name: 'runs', why: 'bfloo' })).toBe(
      "`bfloo.runs`: bfloo's own table."
    );
  });

  test('says the extension that created a table', () => {
    expect(
      leftOutSentence({ namespace: 'public', name: 'geo', why: 'extension', extension: 'postgis' })
    ).toBe('`geo`: created by the extension `postgis`.');
  });

  test('says the migration tool whose bookkeeping a table is', () => {
    expect(
      leftOutSentence({
        namespace: 'public',
        name: 'schema_migrations',
        why: 'bookkeeping',
        tool: 'Rails'
      })
    ).toBe("`schema_migrations`: named as a migration tool's own table (`Rails`).");
  });
});
