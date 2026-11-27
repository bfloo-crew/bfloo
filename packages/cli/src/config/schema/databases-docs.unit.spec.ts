// A drift check: the table of the Databases section of the config page (`manual/cli/config.md`)
// lists exactly the keys a database takes in the schema, so the first key a database takes cannot
// go undocumented, nor a key stay listed after it is removed; and the check itself, shown failing
// on pages that are wrong

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { databaseKeyProblems } from './databases-docs.fixtures.ts';
import { Config_DatabaseKeys } from './file.ts';

// The manual's CLI folder in the repository
const MANUAL = join(import.meta.dirname, '../../../../../manual/cli');

// A page whose Databases section holds the rows given, then a section after it with a table of
// its own that must not be read
function pageOf(...rows: string[]): string {
  return [
    '# `bfloo/config.yaml`',
    '',
    '### Databases',
    '',
    'A database is its name.',
    '',
    '| Key | Holds |',
    '| --- | ----- |',
    ...rows,
    '',
    '### Environments',
    '',
    '| Key           | Holds |',
    '| ------------- | ----- |',
    '| `connections` | How   |',
    ''
  ].join('\n');
}

describe('the Databases section of the config page', () => {
  test('lists the keys a database takes in the schema, and no other', () => {
    const page = readFileSync(join(MANUAL, 'config.md'), 'utf8');

    expect(databaseKeyProblems(Config_DatabaseKeys, page)).toEqual([]);
  });

  test('passes a table that lists every key, and reads no table of another section', () => {
    expect(databaseKeyProblems(['version'], pageOf('| `version` | The major |'))).toEqual([]);
  });

  test('refuses a page with no Databases section', () => {
    expect(databaseKeyProblems(['version'], '# `bfloo/config.yaml`\n')).toEqual([
      'manual/cli/config.md has no section headed "### Databases"'
    ]);
  });

  test('refuses a key the schema takes that the table leaves out', () => {
    expect(databaseKeyProblems(['version', 'timezone'], pageOf('| `version` | x |'))).toEqual([
      'manual/cli/config.md: does not list timezone, which a database takes'
    ]);
  });

  test('refuses a key the table lists that the schema does not take', () => {
    expect(
      databaseKeyProblems(['version'], pageOf('| `version` | x |', '| `bogus` | x |'))
    ).toEqual(['manual/cli/config.md: lists bogus, which a database does not take']);
  });

  test('refuses a key listed twice', () => {
    expect(
      databaseKeyProblems(['version'], pageOf('| `version` | x |', '| `version` | y |'))
    ).toEqual(['manual/cli/config.md: lists a database key twice']);
  });

  test('refuses a section with a table of no keys when the schema takes one', () => {
    expect(databaseKeyProblems(['version'], pageOf())).toEqual([
      'manual/cli/config.md: does not list version, which a database takes'
    ]);
  });
});
