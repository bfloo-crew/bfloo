// `loadConfig` on projects on disk: each outcome, from a sound config to one it can't read

import { describe, expect, test } from 'bun:test';
import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempFolder } from '@bfloo/test-harness';
import { asKey, asTyped, say } from '@bfloo/words';

import { SOUND } from '../test/config.fixtures.ts';
import { loadConfig } from './load.ts';

// A project at `folder` whose config holds `text`
function project(folder: string, text: string): string {
  mkdirSync(join(folder, 'bfloo'), { recursive: true });
  writeFileSync(join(folder, 'bfloo', 'config.yaml'), text);
  return join(folder, 'bfloo', 'config.yaml');
}

describe('loadConfig', () => {
  test('gives the config, its file and the project folder, from a folder inside the project', () => {
    const folder = tempFolder();
    const file = project(folder, SOUND);
    mkdirSync(join(folder, 'src'));

    expect(loadConfig(join(folder, 'src'))).toEqual({
      found: 'config',
      file,
      root: folder,
      config: {
        databases: { main: { schemas: ['public'] } },
        environments: { local: { connections: { main: { url: { env: 'DATABASE_URL' } } } } }
      }
    });
  });

  test("gives a config's problems, with its file", () => {
    const folder = tempFolder();
    const file = project(folder, `${SOUND}colour: red\n`);

    expect(loadConfig(folder)).toEqual({
      found: 'problems',
      file,
      problems: [
        {
          line: 7,
          column: 1,
          path: 'colour',
          message: say`Unknown key ${asTyped(asKey('colour'))}: the keys here are ${asKey('env_files')}, ${asKey('databases')} and ${asKey('environments')}.`
        }
      ]
    });
  });

  test('finds none outside every project', () => {
    expect(loadConfig(tempFolder())).toEqual({ found: 'none' });
  });

  test("says where the search stopped when a config can't be checked", () => {
    const folder = tempFolder();
    mkdirSync(join(folder, 'bfloo'));
    symlinkSync('config.yaml', join(folder, 'bfloo', 'config.yaml'));

    expect(loadConfig(folder)).toEqual({
      found: 'unreadable',
      of: 'folder',
      path: folder,
      reason: 'a symbolic link points back at itself'
    });
  });

  // Root reads any file whatever its mode, so this holds for any other user: CI's and a
  // developer's
  test("says which file can't be read, and why", () => {
    const folder = tempFolder();
    const file = project(folder, SOUND);
    chmodSync(file, 0o000);

    expect(loadConfig(folder)).toEqual({
      found: 'unreadable',
      of: 'config',
      path: file,
      reason: 'permission denied'
    });
  });
});
