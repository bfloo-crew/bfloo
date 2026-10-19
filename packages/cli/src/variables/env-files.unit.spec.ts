// `parseEnvFile`: each value as Bun reads it, with its line and whether an unquoted `#` cut it

import { describe, expect, test } from 'bun:test';

import { parseEnvFile } from './env-files.ts';

describe('parseEnvFile', () => {
  test('reads each variable with its value and its line', () => {
    const text = '# the local database\nDATABASE_URL=postgres://localhost/app\n\nDB_USER=app\n';

    expect(parseEnvFile(text)).toEqual(
      new Map([
        ['DATABASE_URL', { value: 'postgres://localhost/app', line: 2, cut: false }],
        ['DB_USER', { value: 'app', line: 4, cut: false }]
      ])
    );
  });

  test.each([
    { form: 'with export', text: 'export DB_USER=app\n', value: 'app' },
    { form: 'in double quotes', text: 'DB_USER="app user"\n', value: 'app user' },
    { form: 'in single quotes', text: "DB_USER='app user'\n", value: 'app user' },
    { form: 'with spaces around it', text: '  DB_USER = app  \n', value: 'app' },
    { form: 'empty', text: 'DB_USER=\n', value: '' },
    { form: 'naming another variable', text: 'DB_USER=$USER\n', value: '$USER' },
    { form: 'with Windows line endings', text: 'DB_USER=app\r\n', value: 'app' }
  ])('reads a value written $form', ({ text, value }) => {
    expect(parseEnvFile(text)).toEqual(new Map([['DB_USER', { value, line: 1, cut: false }]]));
  });

  test('takes the last of a name written twice, at its line', () => {
    expect(parseEnvFile('DB_USER=first\nDB_USER=second\n')).toEqual(
      new Map([['DB_USER', { value: 'second', line: 2, cut: false }]])
    );
  });

  test.each([
    { form: 'inside it', text: 'DB_NAME=app#2\n', value: 'app' },
    { form: 'right after the =', text: 'DB_NAME=#2\n', value: '' },
    { form: 'after export', text: 'export DB_NAME=app#2\n', value: 'app' }
  ])('marks a value an unquoted # cut short, $form', ({ text, value }) => {
    expect(parseEnvFile(text)).toEqual(new Map([['DB_NAME', { value, line: 1, cut: true }]]));
  });

  test.each([
    { form: 'a comment after a space', text: 'DB_USER=app # who connects\n', value: 'app' },
    { form: 'a comment holding a #', text: 'DB_USER=app # see issue#42\n', value: 'app' },
    { form: 'a comment after a tab', text: 'DB_USER=app\t#note\n', value: 'app' },
    { form: 'a # in double quotes', text: 'DB_USER="app#2"\n', value: 'app#2' },
    { form: 'a # in single quotes', text: "DB_USER='app#2'\n", value: 'app#2' },
    { form: 'an empty value before a comment', text: 'DB_USER= # none\n', value: '' }
  ])('leaves $form unmarked', ({ text, value }) => {
    expect(parseEnvFile(text)).toEqual(new Map([['DB_USER', { value, line: 1, cut: false }]]));
  });

  // A quoted value can run over several lines, and its text can look like settings
  test('passes over the lines inside a quoted value', () => {
    const text = 'DB_USER=real\nNOTE="one\nDB_USER=fake#y\n"\nDB_HOST=db\n';

    expect(parseEnvFile(text)).toEqual(
      new Map([
        ['DB_USER', { value: 'real', line: 1, cut: false }],
        ['NOTE', { value: 'one\nDB_USER=fake#y\n', line: 2, cut: false }],
        ['DB_HOST', { value: 'db', line: 5, cut: false }]
      ])
    );
  });

  test.each([
    { form: 'old Mac line endings', text: 'DB_USER=app\rDB_HOST=db' },
    { form: "a colon, which Bun's parseEnv takes", text: 'DB_USER: app\nDB_HOST: db\n' }
  ])('reads lines written with $form', ({ text }) => {
    expect(parseEnvFile(text)).toEqual(
      new Map([
        ['DB_USER', { value: 'app', line: 1, cut: false }],
        ['DB_HOST', { value: 'db', line: 2, cut: false }]
      ])
    );
  });

  test('reads a value at the start of a file with a byte-order mark', () => {
    expect(parseEnvFile('﻿DB_USER=app\n')).toEqual(
      new Map([['DB_USER', { value: 'app', line: 1, cut: false }]])
    );
  });

  // Every object answers to `constructor`; a file that doesn't set it hasn't set it
  test('reads no variable the file does not set, such as constructor', () => {
    expect(parseEnvFile('DB_USER=app\n').has('constructor')).toBe(false);
  });

  test('reads nothing from a file of comments', () => {
    expect(parseEnvFile('# DB_USER=app\n#\n')).toEqual(new Map());
  });
});
