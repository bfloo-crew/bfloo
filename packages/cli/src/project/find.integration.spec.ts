// `findConfig` in folders on disk: the nearest config upward, what doesn't count as one, and a
// folder it can't check

import { describe, expect, test } from 'bun:test';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { tempFolder } from '@bfloo/test-harness';

import { ConfigSearchError, findConfig } from './find.ts';

// A project at `folder`: its bfloo/config.yaml, whose content no search reads
function project(folder: string): string {
  mkdirSync(join(folder, 'bfloo'), { recursive: true });
  writeFileSync(join(folder, 'bfloo', 'config.yaml'), '');
  return join(folder, 'bfloo', 'config.yaml');
}

describe('findConfig', () => {
  test('finds the config of the folder it starts from', () => {
    const folder = tempFolder();
    const config = project(folder);

    expect(findConfig(folder)).toBe(config);
  });

  test('finds the config from a folder deep inside the project', () => {
    const folder = tempFolder();
    const config = project(folder);
    const deep = join(folder, 'src', 'routes', 'api');
    mkdirSync(deep, { recursive: true });

    expect(findConfig(deep)).toBe(config);
  });

  test('finds the nearest config, for a project inside another', () => {
    const folder = tempFolder();
    project(folder);
    const inner = project(join(folder, 'services', 'billing'));

    expect(findConfig(join(folder, 'services', 'billing'))).toBe(inner);
  });

  test('finds none outside every project', () => {
    expect(findConfig(tempFolder())).toBe(undefined);
  });

  test('looks past a bfloo/config.yaml that is a folder', () => {
    const folder = tempFolder();
    const config = project(folder);
    const inner = join(folder, 'packages', 'app');
    mkdirSync(join(inner, 'bfloo', 'config.yaml'), { recursive: true });

    expect(findConfig(inner)).toBe(config);
  });

  test('looks past a bfloo that is a file', () => {
    const folder = tempFolder();
    const config = project(folder);
    const inner = join(folder, 'packages', 'app');
    mkdirSync(inner, { recursive: true });
    writeFileSync(join(inner, 'bfloo'), '');

    expect(findConfig(inner)).toBe(config);
  });

  test('finds a config that is a link to a file', () => {
    const folder = tempFolder();
    writeFileSync(join(folder, 'shared.yaml'), '');
    mkdirSync(join(folder, 'bfloo'));
    symlinkSync(join(folder, 'shared.yaml'), join(folder, 'bfloo', 'config.yaml'));

    expect(findConfig(folder)).toBe(join(folder, 'bfloo', 'config.yaml'));
  });

  test('finds the config from a relative folder, as an absolute path', () => {
    const folder = tempFolder();
    const config = project(folder);

    expect(findConfig(relative(process.cwd(), folder))).toBe(config);
  });

  // The files here are the test's own, so a list of users that has no real one (-1) makes them
  // another user's
  test("stops at a config above that isn't the user's, saying whose it is", () => {
    const folder = tempFolder();
    project(folder);
    const inner = join(folder, 'work');
    mkdirSync(inner);

    expect(() => findConfig(inner, [-1])).toThrow(ConfigSearchError);
  });

  test("uses a config above that is a trusted user's, and the one in the folder itself whoever's it is", () => {
    const folder = tempFolder();
    const config = project(folder);
    const inner = join(folder, 'work');
    mkdirSync(inner);
    const mine = process.getuid?.() ?? 0;

    expect([findConfig(inner, [mine]), findConfig(folder, [mine + 1])]).toEqual([config, config]);
  });

  // A config the search can't check may be there: saying there is none would be a guess. A link
  // that points at itself fails the check for every user, root included, where a folder without
  // permission stops everyone but root
  test("stops at a config it can't check, saying where and why", () => {
    const folder = tempFolder();
    mkdirSync(join(folder, 'bfloo'));
    symlinkSync('config.yaml', join(folder, 'bfloo', 'config.yaml'));

    expect(() => findConfig(folder)).toThrow(ConfigSearchError);
    expect(() => findConfig(folder)).toThrow(new ConfigSearchError(folder, 'ELOOP'));
  });
});
