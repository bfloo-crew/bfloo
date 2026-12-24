// `startPlace` and `writeNewConfig` in folders on disk: where a project may start, by its real
// path, and a first config written whole or refused with nothing left behind, a failing disk
// played where the real one won't fail

import { describe, expect, test } from 'bun:test';
import {
  chmodSync,
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync
} from 'node:fs';
import { join } from 'node:path';

import { createRepo, tempFolder } from '@bfloo/test-harness';
import { asPath, plain, say } from '@bfloo/words';

import { type StartPlace, startPlace, writeNewConfig } from './create.ts';

// A project at `folder`: its bfloo/config.yaml, holding `text`
function project(folder: string, text = 'databases: {}\n'): string {
  mkdirSync(join(folder, 'bfloo'), { recursive: true });
  writeFileSync(join(folder, 'bfloo', 'config.yaml'), text);
  return join(folder, 'bfloo', 'config.yaml');
}

// What an `unreadable` place says, as plain text; empty for any other place
function unreadableWords(place: StartPlace): string {
  return place.found === 'unreadable' ? plain(place.message) : '';
}

// A temporary folder by its real path, as startPlace gives every folder
const realFolder = () => realpathSync(tempFolder());

// The text a first config is written with
const TEXT = 'databases:\n  main: { schemas: [public] }\n';

// What writeNewConfig says when something other than a config is at the config's path, its path
// marked
const NOT_A_CONFIG = say`Couldn't write ${asPath('bfloo/config.yaml')}: something other than a config is at that path`;

// The disk's own way of writing and linking, as writeNewConfig uses it unless given another
const DISK = {
  write: (path: string, text: string) => {
    writeFileSync(path, text, { flag: 'wx' });
  },
  link: (from: string, to: string) => {
    linkSync(from, to);
  }
};

// A step of the disk that fails with a system's code, as a full disk or a file system without
// links does
function failingWith(code: string) {
  return (): never => {
    throw Object.assign(new Error(`${code}: refused`), { code });
  };
}

// A write that fills the disk partway through the config: the temporary file whole, the config
// its first few bytes, then a full disk
function halfWrite(path: string, text: string): void {
  const temporary = path.endsWith('.tmp');
  DISK.write(path, temporary ? text : text.slice(0, 10));
  if (!temporary) {
    failingWith('ENOSPC')();
  }
}

describe('startPlace', () => {
  test('lets a project start in a folder that belongs to none, by its real path', () => {
    const folder = realFolder();

    expect(startPlace(folder)).toEqual({ found: 'free', root: folder });
  });

  test('takes --dir from the folder bfloo runs in', () => {
    const folder = realFolder();
    mkdirSync(join(folder, 'apps', 'api'), { recursive: true });

    expect(startPlace(folder, 'apps/api')).toEqual({
      found: 'free',
      root: join(folder, 'apps', 'api')
    });
  });

  test('says a project is here already, with its config', () => {
    const folder = realFolder();
    const config = project(folder);

    expect(startPlace(folder)).toEqual({ found: 'exists', file: config });
  });

  test('refuses a folder inside a project, naming the config above', () => {
    const folder = realFolder();
    const config = project(folder);
    mkdirSync(join(folder, 'apps', 'api'), { recursive: true });

    expect(startPlace(join(folder, 'apps', 'api'))).toEqual({ found: 'inside', file: config });
  });

  test('finds the project above a folder reached through a symbolic link', () => {
    const folder = realFolder();
    const config = project(join(folder, 'work', 'shop'));
    mkdirSync(join(folder, 'work', 'shop', 'api'));
    symlinkSync(join(folder, 'work', 'shop', 'api'), join(folder, 'api-link'));

    expect(startPlace(folder, 'api-link')).toEqual({ found: 'inside', file: config });
  });

  test.each([
    { case: 'nothing at the path', dir: 'nowhere', found: 'missing' },
    { case: 'a file at the path', dir: 'notes.txt', found: 'not_folder' },
    { case: 'a path through a file', dir: 'notes.txt/inner', found: 'not_folder' }
  ])('refuses $case', ({ dir, found }) => {
    const folder = realFolder();
    writeFileSync(join(folder, 'notes.txt'), '');

    expect(startPlace(folder, dir)).toEqual({ found });
  });

  test("refuses a folder inside git's own .git folder", () => {
    const repo = createRepo();

    expect(startPlace(repo, '.git/hooks')).toEqual({ found: 'in_git_folder' });
  });

  // Root enters any folder whatever its mode, so this holds for any other user: CI's and a
  // developer's
  test("says a --dir it can't look at, as it was given, and why", () => {
    const folder = realFolder();
    mkdirSync(join(folder, 'locked', 'inner'), { recursive: true });
    chmodSync(join(folder, 'locked'), 0o000);

    const place = startPlace(folder, 'locked/inner');
    chmodSync(join(folder, 'locked'), 0o755);

    expect(unreadableWords(place)).toBe("Couldn't look at locked/inner: permission denied");
  });

  test('says a search that stopped in a folder from where bfloo runs, as every command does', () => {
    const folder = realFolder();
    mkdirSync(join(folder, 'bfloo'));
    symlinkSync('config.yaml', join(folder, 'bfloo', 'config.yaml'));

    expect(unreadableWords(startPlace(folder))).toBe(
      "Couldn't look for bfloo/config.yaml in this folder: a symbolic link points back at itself"
    );
  });
});

describe('writeNewConfig', () => {
  test('writes the config whole, leaving only it in bfloo/', () => {
    const folder = realFolder();

    const written = writeNewConfig(folder, TEXT);

    expect(written).toEqual({ found: 'written', file: join(folder, 'bfloo', 'config.yaml') });
    expect(readFileSync(join(folder, 'bfloo', 'config.yaml'), 'utf8')).toBe(TEXT);
    expect(readdirSync(join(folder, 'bfloo'))).toEqual(['config.yaml']);
  });

  test('writes into a bfloo/ that is there already, and leaves its other files', () => {
    const folder = realFolder();
    mkdirSync(join(folder, 'bfloo'));
    writeFileSync(join(folder, 'bfloo', 'main.yaml'), 'tables: []\n');

    const written = writeNewConfig(folder, TEXT);

    expect(written.found).toBe('written');
    expect(readdirSync(join(folder, 'bfloo')).sort()).toEqual(['config.yaml', 'main.yaml']);
  });

  test('says a config is there first, as when another init wrote it, and leaves it as it was', () => {
    const folder = realFolder();
    const config = project(folder, 'the other one\n');

    const written = writeNewConfig(folder, TEXT);

    expect(written).toEqual({ found: 'exists', file: config });
    expect(readFileSync(config, 'utf8')).toBe('the other one\n');
    expect(readdirSync(join(folder, 'bfloo'))).toEqual(['config.yaml']);
  });

  test.each([
    {
      case: 'a folder at the config path',
      arrange: (folder: string) =>
        mkdirSync(join(folder, 'bfloo', 'config.yaml'), { recursive: true }),
      message: NOT_A_CONFIG
    },
    {
      case: 'a symbolic link to nothing at the config path',
      arrange: (folder: string) => {
        mkdirSync(join(folder, 'bfloo'));
        symlinkSync(join(folder, 'nowhere'), join(folder, 'bfloo', 'config.yaml'));
      },
      message: NOT_A_CONFIG
    }
  ])('refuses $case, leaving it as it was', ({ arrange, message }) => {
    const folder = realFolder();
    arrange(folder);
    const before = readdirSync(join(folder, 'bfloo'));

    const written = writeNewConfig(folder, TEXT);

    expect(written).toEqual({ found: 'failed', message });
    expect(readdirSync(join(folder, 'bfloo'))).toEqual(before);
  });

  test('refuses a bfloo that is a file, leaving the folder as it was', () => {
    const folder = realFolder();
    writeFileSync(join(folder, 'bfloo'), 'a file\n');

    const written = writeNewConfig(folder, TEXT);

    expect(written).toEqual({
      found: 'failed',
      message: say`Couldn't write ${asPath('bfloo/config.yaml')}: ${asPath('bfloo')} here isn't a folder`
    });
    expect({
      files: readdirSync(folder),
      bfloo: readFileSync(join(folder, 'bfloo'), 'utf8')
    }).toEqual({
      files: ['bfloo'],
      bfloo: 'a file\n'
    });
  });

  test('refuses a bfloo that is a symbolic link to a folder, writing nothing through it', () => {
    const folder = realFolder();
    const elsewhere = realFolder();
    symlinkSync(elsewhere, join(folder, 'bfloo'));

    const written = writeNewConfig(folder, TEXT);

    expect(written).toEqual({
      found: 'failed',
      message: say`Couldn't write ${asPath('bfloo/config.yaml')}: ${asPath('bfloo')} here is a symbolic link`
    });
    expect(readdirSync(elsewhere)).toEqual([]);
  });

  test('makes nothing, not even the project folder, when that folder is gone', () => {
    const folder = join(realFolder(), 'gone');

    const written = writeNewConfig(folder, TEXT);

    expect(written).toEqual({
      found: 'failed',
      message: say`Couldn't write ${asPath('bfloo/config.yaml')}: nothing is at that path`
    });
    expect(existsSync(folder)).toBe(false);
  });

  test('writes the config directly on a file system that has no links', () => {
    const folder = realFolder();

    const written = writeNewConfig(folder, TEXT, { ...DISK, link: failingWith('EPERM') });

    expect(written.found).toBe('written');
    expect(readFileSync(join(folder, 'bfloo', 'config.yaml'), 'utf8')).toBe(TEXT);
    expect(readdirSync(join(folder, 'bfloo'))).toEqual(['config.yaml']);
  });

  test('leaves no half-written config and no bfloo/ it made when the direct write fails', () => {
    const folder = realFolder();

    const written = writeNewConfig(folder, TEXT, { write: halfWrite, link: failingWith('EPERM') });

    expect(written).toEqual({
      found: 'failed',
      message: say`Couldn't write ${asPath('bfloo/config.yaml')}: the disk is full`
    });
    expect(readdirSync(folder)).toEqual([]);
  });

  test('leaves a bfloo/ that was there, with its files, when the write fails', () => {
    const folder = realFolder();
    mkdirSync(join(folder, 'bfloo'));
    writeFileSync(join(folder, 'bfloo', 'main.yaml'), 'tables: []\n');

    const written = writeNewConfig(folder, TEXT, { write: failingWith('ENOSPC'), link: DISK.link });

    expect(written.found).toBe('failed');
    expect(readdirSync(join(folder, 'bfloo'))).toEqual(['main.yaml']);
  });
});
