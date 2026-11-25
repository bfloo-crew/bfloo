// The cache on a real disk: a build found and marked used, a build published by rename (two
// publishes of one key leave one), the five last used kept, old trees swept, the cache emptied
// without touching the configuration or the launcher, and nothing removed outside the cache

import { describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  utimesSync,
  writeFileSync
} from 'node:fs';
import { join } from 'node:path';

import { tempFolder } from '../temp-folder.ts';
import {
  buildPaths,
  emptyCache,
  findBuild,
  listBuilds,
  pruneBuilds,
  publish,
  removeInside,
  sweepTrees,
  treeFolder,
  useBuild
} from './cache.ts';

// A moment, as a date and in milliseconds, which the tests set files' times to
const at = (seconds: number) => new Date(1_700_000_000_000 + seconds * 1000);

// Puts a finished build in a cache, as a publish would have: its folder with a binary of a size,
// the folder last used at a time
function makeBuild(cache: string, key: string, used: Date, content = 'binary'): void {
  const { folder, binary } = buildPaths(cache, key);
  mkdirSync(folder, { recursive: true });
  writeFileSync(binary, content);
  utimesSync(folder, used, used);
}

// A folder waiting to be published, with a binary in it
function staged(cache: string, name: string, content: string): string {
  const folder = treeFolder(cache, name);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'bfloo'), content);
  return folder;
}

// The keys of the builds in a cache, in the order of their names
function keys(cache: string): string[] {
  return listBuilds(cache)
    .map(({ key }) => key)
    .sort();
}

describe('useBuild and findBuild', () => {
  test('find nothing in a cache with no builds', () => {
    const cache = join(tempFolder(), 'cache');

    expect([useBuild(cache, 'abc', at(0)), findBuild(cache, 'abc')]).toEqual([
      undefined,
      undefined
    ]);
  });

  test('find the binary and the time it was built', () => {
    const cache = join(tempFolder(), 'cache');
    makeBuild(cache, 'abc', at(0));
    utimesSync(buildPaths(cache, 'abc').binary, at(5), at(5));

    expect(findBuild(cache, 'abc')).toEqual({
      binary: join(cache, 'builds', 'abc', 'bfloo'),
      built: at(5).getTime()
    });
  });

  test('mark a build used when it is used, the binary keeping the date it was built', () => {
    const cache = join(tempFolder(), 'cache');
    makeBuild(cache, 'abc', at(0));
    utimesSync(buildPaths(cache, 'abc').binary, at(5), at(5));

    useBuild(cache, 'abc', at(100));

    expect([
      statSync(buildPaths(cache, 'abc').folder).mtimeMs,
      statSync(buildPaths(cache, 'abc').binary).mtimeMs
    ]).toEqual([at(100).getTime(), at(5).getTime()]);
  });

  test('leave a build’s date alone when it is only looked for', () => {
    const cache = join(tempFolder(), 'cache');
    makeBuild(cache, 'abc', at(0));

    findBuild(cache, 'abc');

    expect(statSync(buildPaths(cache, 'abc').folder).mtimeMs).toBe(at(0).getTime());
  });
});

describe('publish', () => {
  test('puts the folder in place as the build, whole', () => {
    const cache = join(tempFolder(), 'cache');
    const folder = staged(cache, 'one-out', 'first');

    publish(cache, 'abc', folder);

    expect(readFileSync(buildPaths(cache, 'abc').binary, 'utf8')).toBe('first');
    expect(existsSync(folder)).toBe(false);
  });

  test('leaves one build when two runs publish the same key, the first one’s', () => {
    const cache = join(tempFolder(), 'cache');
    const first = staged(cache, 'one-out', 'first');
    const second = staged(cache, 'two-out', 'second');

    publish(cache, 'abc', first);
    publish(cache, 'abc', second);

    expect(keys(cache)).toEqual(['abc']);
    expect(readFileSync(buildPaths(cache, 'abc').binary, 'utf8')).toBe('first');
  });

  test('removes the second run’s folder when the key was taken', () => {
    const cache = join(tempFolder(), 'cache');
    publish(cache, 'abc', staged(cache, 'one-out', 'first'));
    const second = staged(cache, 'two-out', 'second');

    publish(cache, 'abc', second);

    expect(existsSync(second)).toBe(false);
  });

  test('publishes different keys side by side', () => {
    const cache = join(tempFolder(), 'cache');

    publish(cache, 'abc', staged(cache, 'one-out', 'first'));
    publish(cache, 'def', staged(cache, 'two-out', 'second'));

    expect(keys(cache)).toEqual(['abc', 'def']);
  });

  test('fails for a folder that is not there, as it is no key being taken', () => {
    const cache = join(tempFolder(), 'cache');

    expect(() => {
      publish(cache, 'abc', treeFolder(cache, 'missing'));
    }).toThrow(Error);
  });
});

describe('listBuilds', () => {
  test('list nothing for a cache with no builds folder', () => {
    expect(listBuilds(join(tempFolder(), 'cache'))).toEqual([]);
  });

  test('list each build with the time it was last used', () => {
    const cache = join(tempFolder(), 'cache');
    makeBuild(cache, 'abc', at(10));

    expect(listBuilds(cache)).toEqual([{ key: 'abc', used: at(10).getTime() }]);
  });
});

describe('pruneBuilds', () => {
  test('keep the five most recently used and remove the rest', () => {
    const cache = join(tempFolder(), 'cache');
    makeBuild(cache, 'a', at(1));
    makeBuild(cache, 'b', at(2));
    makeBuild(cache, 'c', at(3));
    makeBuild(cache, 'd', at(4));
    makeBuild(cache, 'e', at(5));
    makeBuild(cache, 'f', at(6));
    makeBuild(cache, 'g', at(7));

    const removed = pruneBuilds(cache, 5, 'g');

    expect(removed).toEqual(['a', 'b']);
    expect(keys(cache)).toEqual(['c', 'd', 'e', 'f', 'g']);
  });

  test('keep the build just made even when its date is the oldest', () => {
    const cache = join(tempFolder(), 'cache');
    makeBuild(cache, 'new', at(1));
    makeBuild(cache, 'b', at(2));
    makeBuild(cache, 'c', at(3));
    makeBuild(cache, 'd', at(4));
    makeBuild(cache, 'e', at(5));
    makeBuild(cache, 'f', at(6));
    makeBuild(cache, 'g', at(7));

    pruneBuilds(cache, 5, 'new');

    expect(keys(cache)).toEqual(['c', 'd', 'e', 'f', 'g', 'new']);
  });

  test('remove nothing while there are five builds or fewer', () => {
    const cache = join(tempFolder(), 'cache');
    makeBuild(cache, 'a', at(1));
    makeBuild(cache, 'b', at(2));

    expect(pruneBuilds(cache, 5, 'b')).toEqual([]);
    expect(keys(cache)).toEqual(['a', 'b']);
  });

  test('count a build used again as newer than one built later', () => {
    const cache = join(tempFolder(), 'cache');
    makeBuild(cache, 'a', at(1));
    makeBuild(cache, 'b', at(2));
    makeBuild(cache, 'c', at(3));
    useBuild(cache, 'a', at(10));

    pruneBuilds(cache, 2, 'c');

    expect(keys(cache)).toEqual(['a', 'c']);
  });
});

describe('sweepTrees', () => {
  test('remove a tree untouched for more than an hour and keep a newer one', () => {
    const cache = join(tempFolder(), 'cache');
    const old = staged(cache, 'old', 'x');
    const recent = staged(cache, 'recent', 'x');
    utimesSync(old, at(0), at(0));
    utimesSync(recent, at(3000), at(3000));

    const swept = sweepTrees(cache, 60 * 60 * 1000, at(3700));

    expect(swept).toBe(1);
    expect(readdirSync(join(cache, 'trees'))).toEqual(['recent']);
  });

  test('keep a tree of exactly an hour', () => {
    const cache = join(tempFolder(), 'cache');
    const tree = staged(cache, 'edge', 'x');
    utimesSync(tree, at(0), at(0));

    expect(sweepTrees(cache, 60 * 60 * 1000, at(3600))).toBe(0);
  });

  test('sweep nothing in a cache with no trees', () => {
    expect(sweepTrees(join(tempFolder(), 'cache'), 1, at(0))).toBe(0);
  });
});

describe('emptyCache', () => {
  test('remove every build and every tree, and count the builds and their bytes', () => {
    const cache = join(tempFolder(), 'cache');
    makeBuild(cache, 'a', at(1), '12345');
    makeBuild(cache, 'b', at(2), '123');
    staged(cache, 'tree', 'x');

    const removed = emptyCache(cache);

    expect(removed).toEqual({ builds: 2, bytes: 8 });
    expect(readdirSync(cache)).toEqual([]);
  });

  test('count nothing in a cache that is not there', () => {
    expect(emptyCache(join(tempFolder(), 'cache'))).toEqual({ builds: 0, bytes: 0 });
  });

  test('leave the cache folder and a file in it bfloo-dev did not put there', () => {
    const cache = join(tempFolder(), 'cache');
    makeBuild(cache, 'a', at(1));
    writeFileSync(join(cache, 'notes.txt'), 'mine');

    emptyCache(cache);

    expect(readdirSync(cache)).toEqual(['notes.txt']);
  });

  test('leave the configuration and the launcher, which are not in the cache', () => {
    const root = tempFolder();
    const cache = join(root, 'cache', 'bfloo-dev');
    const config = join(root, 'config', 'bfloo-dev');
    const data = join(root, 'data', 'bfloo-dev');
    makeBuild(cache, 'a', at(1));
    mkdirSync(config, { recursive: true });
    mkdirSync(data, { recursive: true });
    writeFileSync(join(config, 'target'), 'main\n');
    writeFileSync(join(data, 'launcher.js'), '// launcher');

    emptyCache(cache);

    expect([readdirSync(config), readdirSync(data)]).toEqual([['target'], ['launcher.js']]);
  });
});

describe('removeInside', () => {
  test('remove a folder inside the cache, whatever is in it', () => {
    const cache = tempFolder();
    const tree = staged(cache, 'tree', 'x');

    removeInside(cache, tree);

    expect(existsSync(tree)).toBe(false);
  });

  test('remove nothing for a path that is not there, saying nothing', () => {
    const cache = tempFolder();

    expect(() => {
      removeInside(cache, join(cache, 'trees', 'missing'));
    }).not.toThrow();
  });

  test('refuse the cache folder itself', () => {
    const cache = tempFolder();
    writeFileSync(join(cache, 'keep'), 'x');

    expect(() => {
      removeInside(cache, cache);
    }).toThrow(new Error(`bfloo-dev would remove ${cache}, outside its cache ${cache}.`));
    expect(existsSync(join(cache, 'keep'))).toBe(true);
  });

  test('refuse a path outside the cache', () => {
    const root = tempFolder();
    const cache = join(root, 'cache');
    const other = join(root, 'other');
    mkdirSync(cache);
    mkdirSync(other);

    expect(() => {
      removeInside(cache, other);
    }).toThrow(new Error(`bfloo-dev would remove ${other}, outside its cache ${cache}.`));
    expect(existsSync(other)).toBe(true);
  });

  test('refuse a path that climbs out of the cache', () => {
    const root = tempFolder();
    const cache = join(root, 'cache');
    mkdirSync(cache);
    mkdirSync(join(root, 'other'));

    expect(() => {
      removeInside(cache, join(cache, '..', 'other'));
    }).toThrow(Error);
    expect(existsSync(join(root, 'other'))).toBe(true);
  });

  test('remove a folder whose name only starts with two dots', () => {
    const cache = tempFolder();
    mkdirSync(join(cache, '..odd'));

    removeInside(cache, join(cache, '..odd'));

    expect(existsSync(join(cache, '..odd'))).toBe(false);
  });
});
