// The words of a left-out table, short for the terminal's footer and as a sentence with every name
// in a code span for the comment, for each kind of left-out table

import { describe, expect, test } from 'bun:test';

import { leftOutName, leftOutReason, leftOutSentence } from './report-words.ts';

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
    ).toBe("`schema_migrations`: named as a migration tool's own table (Rails).");
  });

  test('lists several tools plainly, with or as the terminal does, in no code span', () => {
    expect(
      leftOutSentence({
        namespace: 'public',
        name: 'schema_migrations',
        why: 'bookkeeping',
        tool: 'Rails, golang-migrate, dbmate and Ecto'
      })
    ).toBe(
      "`schema_migrations`: named as a migration tool's own table (Rails, golang-migrate, dbmate or Ecto)."
    );
  });
});
