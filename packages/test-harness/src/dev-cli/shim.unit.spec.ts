// What the shell script says, as text, and where the launcher and the script are by default: the
// marker that says bfloo-dev wrote it, a path quoted whole, its own words, and whether a folder is
// on the PATH

import { describe, expect, test } from 'bun:test';

import { MADE_BY } from './constants.ts';
import { dataFolderOf, defaultBinFolder, isOnPath, shimText } from './shim.ts';

// The facts a script is written from
const FACTS = {
  bun: '/Users/ana/.bun/bin/bun',
  repository: '/Users/ana/bfloo/repos/bfloo',
  dataFolder: '/Users/ana/.local/share/bfloo-dev',
  origin: 'chore/dev-cli b49dc18'
};

describe('shimText', () => {
  test('is a shell script, whose second line says bfloo-dev wrote it', () => {
    const lines = shimText(FACTS).split('\n');

    expect(lines.slice(0, 2)).toEqual(['#!/bin/sh', `# ${MADE_BY}`]);
  });

  test('holds the Bun, the repository, the launcher, its bunfig.toml and the origin, each quoted whole', () => {
    const lines = shimText(FACTS).split('\n');

    expect(lines).toContain("bun='/Users/ana/.bun/bin/bun'");
    expect(lines).toContain("repository='/Users/ana/bfloo/repos/bfloo'");
    expect(lines).toContain("launcher='/Users/ana/.local/share/bfloo-dev/launcher.js'");
    expect(lines).toContain("bunfig='/Users/ana/.local/share/bfloo-dev/bunfig.toml'");
    expect(lines).toContain("origin='chore/dev-cli b49dc18'");
  });

  test('quotes a path with a space and a single quote so a shell reads it back whole', () => {
    const lines = shimText({ ...FACTS, repository: "/Users/ana/it's here" }).split('\n');

    expect(lines).toContain("repository='/Users/ana/it'\\''s here'");
  });

  test('sends its own words to the launcher as they are', () => {
    expect(shimText(FACTS)).toContain('  use | which | clean | --dev-help)\n    launch "$@"');
  });

  test('asks the launcher with no input, and gives 125 when it cannot say', () => {
    expect(shimText(FACTS)).toContain('binary=$(launch resolve "$@" </dev/null) || exit 125');
  });

  test('ends by replacing itself with the binary, given its arguments as they came', () => {
    expect(shimText(FACTS).trimEnd().split('\n').at(-1)).toBe('exec "$binary" "$@"');
  });

  test('turns off the caller’s .env and bunfig.toml for the launcher', () => {
    expect(shimText(FACTS)).toContain('"$bun" --no-env-file "--config=$bunfig" "$launcher" "$@"');
  });

  test('ends with a line break', () => {
    expect(shimText(FACTS).endsWith('\n')).toBe(true);
  });
});

describe('dataFolderOf and defaultBinFolder', () => {
  test('put the launcher in bfloo-dev in $XDG_DATA_HOME', () => {
    expect(dataFolderOf({ XDG_DATA_HOME: '/srv/data' }, '/home/ana')).toBe('/srv/data/bfloo-dev');
  });

  test('put the launcher in ~/.local/share without it', () => {
    expect(dataFolderOf({}, '/home/ana')).toBe('/home/ana/.local/share/bfloo-dev');
  });

  test('put the script in ~/.local/bin', () => {
    expect(defaultBinFolder('/home/ana')).toBe('/home/ana/.local/bin');
  });
});

describe('isOnPath', () => {
  test('is true for a folder the PATH lists', () => {
    expect(isOnPath('/home/ana/.local/bin', '/usr/bin:/home/ana/.local/bin:/bin')).toBe(true);
  });

  test('is true for a folder the PATH lists with a trailing slash', () => {
    expect(isOnPath('/home/ana/.local/bin', '/usr/bin:/home/ana/.local/bin/')).toBe(true);
  });

  test('is false for a folder the PATH does not list, though it lists one that starts like it', () => {
    expect(isOnPath('/home/ana/.local/bin', '/usr/bin:/home/ana/.local/bin2')).toBe(false);
  });

  test('is false when there is no PATH', () => {
    expect(isOnPath('/home/ana/.local/bin', undefined)).toBe(false);
  });

  test('is false for an empty PATH, whose empty entry is no folder', () => {
    expect(isOnPath('/home/ana/.local/bin', '')).toBe(false);
  });
});
