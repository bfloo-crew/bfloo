// `readEnvFiles` on files on disk: read from the project's folder or an absolute path, missing, or
// unreadable

import { describe, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempFolder } from '@bfloo/test-harness';

import { readEnvFiles } from './env-files.ts';

describe('readEnvFiles', () => {
  test('reads each file from the project folder, by its path as listed', () => {
    const root = tempFolder();
    writeFileSync(join(root, '.env'), 'DB_USER=app\n');
    mkdirSync(join(root, 'config'));
    writeFileSync(join(root, 'config', '.env.production'), 'DB_HOST=db\n');

    expect(readEnvFiles(root, ['.env', 'config/.env.production'])).toEqual(
      new Map([
        [
          '.env',
          { found: 'file', values: new Map([['DB_USER', { value: 'app', line: 1, cut: false }]]) }
        ],
        [
          'config/.env.production',
          { found: 'file', values: new Map([['DB_HOST', { value: 'db', line: 1, cut: false }]]) }
        ]
      ])
    );
  });

  test('reads a file listed by its absolute path', () => {
    const elsewhere = tempFolder();
    writeFileSync(join(elsewhere, 'shared.env'), 'DB_USER=app\n');

    expect(readEnvFiles(tempFolder(), [join(elsewhere, 'shared.env')])).toEqual(
      new Map([
        [
          join(elsewhere, 'shared.env'),
          { found: 'file', values: new Map([['DB_USER', { value: 'app', line: 1, cut: false }]]) }
        ]
      ])
    );
  });

  test('finds a file that is not there missing, as in CI', () => {
    expect(readEnvFiles(tempFolder(), ['.env'])).toEqual(new Map([['.env', { found: 'missing' }]]));
  });

  test("finds a folder by the file's name unreadable, saying why", () => {
    const root = tempFolder();
    mkdirSync(join(root, '.env'));

    expect(readEnvFiles(root, ['.env'])).toEqual(
      new Map([['.env', { found: 'unreadable', reason: 'it is a folder', code: 'EISDIR' }]])
    );
  });
});
