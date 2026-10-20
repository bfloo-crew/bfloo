// `tempFolder` on disk: an empty folder at its real path, a new one each time, and one made in a
// beforeEach there for its test (its removal is the test script's spec's)

import { beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, readdirSync, realpathSync } from 'node:fs';

import { tempFolder } from './temp-folder.ts';

describe('tempFolder', () => {
  test('makes an empty folder, at its real path', () => {
    const folder = tempFolder();

    expect({ entries: readdirSync(folder), real: realpathSync(folder) }).toEqual({
      entries: [],
      real: folder
    });
  });

  test('makes a new folder each time', () => {
    const first = tempFolder();

    const second = tempFolder();

    expect(second).not.toBe(first);
  });

  describe('called in a beforeEach', () => {
    let folder = '';

    beforeEach(() => {
      folder = tempFolder();
    });

    test('gives the test a folder that is there', () => {
      expect(existsSync(folder)).toBe(true);
    });
  });
});
