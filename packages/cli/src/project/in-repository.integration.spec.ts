// `nearestProjectFolder` and `folderInRepository`: where a project's folder is in a git repository,
// told by real paths on a real folder tree: the nearest `bfloo/` from where bfloo runs up to the
// repository's root (the root when none has one), and a folder's path from the root with `/`, also
// through symbolic links on either side

import { describe, expect, test } from 'bun:test';
import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempFolder } from '@bfloo/test-harness';

import { folderInRepository, nearestProjectFolder } from './in-repository.ts';

// A folder tree made of these folders, each with a `.keep` file so it stays; the root is real, as
// git gives it
function treeOf(...folders: string[]): string {
  const root = realpathSync(tempFolder());
  for (const folder of folders) {
    mkdirSync(join(root, folder), { recursive: true });
    writeFileSync(join(root, folder, '.keep'), '');
  }
  return root;
}

describe('nearestProjectFolder', () => {
  test('gives the folder bfloo runs in when it holds a bfloo folder', () => {
    const root = treeOf('apps/api/bfloo');

    expect(nearestProjectFolder(root, join(root, 'apps/api'))).toBe(join(root, 'apps/api'));
  });

  test('gives the nearest folder above that holds one', () => {
    const root = treeOf('apps/api/bfloo', 'apps/api/src/deep');

    expect(nearestProjectFolder(root, join(root, 'apps/api/src/deep'))).toBe(
      join(root, 'apps/api')
    );
  });

  test('gives the nearest of two projects, the inner one', () => {
    const root = treeOf('bfloo', 'apps/api/bfloo');

    expect(nearestProjectFolder(root, join(root, 'apps/api'))).toBe(join(root, 'apps/api'));
    expect(nearestProjectFolder(root, join(root, 'apps'))).toBe(root);
  });

  test("gives the repository's root when no folder up to it holds one", () => {
    const root = treeOf('apps/api/src');

    expect(nearestProjectFolder(root, join(root, 'apps/api/src'))).toBe(root);
    expect(nearestProjectFolder(root, root)).toBe(root);
  });

  test('stops at the root: a bfloo folder above the repository is not its project', () => {
    const outer = treeOf('bfloo', 'repo/apps');
    const root = join(outer, 'repo');

    expect(nearestProjectFolder(root, join(root, 'apps'))).toBe(root);
  });

  test('does not count a file named bfloo', () => {
    const root = treeOf('apps/api');
    writeFileSync(join(root, 'apps/api/bfloo'), 'not a folder');

    expect(nearestProjectFolder(root, join(root, 'apps/api'))).toBe(root);
  });

  test('gives real paths: from a folder reached through a link, the real folder', () => {
    const root = treeOf('apps/api/bfloo');
    const reached = join(tempFolder(), 'link');
    symlinkSync(join(root, 'apps/api'), reached);

    expect(nearestProjectFolder(root, reached)).toBe(join(root, 'apps/api'));
  });
});

describe('folderInRepository', () => {
  test("gives an empty path for the repository's root itself", () => {
    const root = treeOf('apps');

    expect(folderInRepository(root, root)).toBe('');
  });

  test('gives the path from the root, written with a slash', () => {
    const root = treeOf('apps/api');

    expect(folderInRepository(root, join(root, 'apps/api'))).toBe('apps/api');
  });

  test('gives the path by real paths when the folder is reached through a link', () => {
    const root = treeOf('apps/api');
    const reached = join(tempFolder(), 'link');
    symlinkSync(join(root, 'apps/api'), reached);

    expect(folderInRepository(root, reached)).toBe('apps/api');
  });

  test('gives the path by real paths when the root is given through a link', () => {
    const root = treeOf('apps/api');
    const reached = join(tempFolder(), 'link');
    symlinkSync(root, reached);

    expect(folderInRepository(reached, join(root, 'apps/api'))).toBe('apps/api');
  });

  test('gives nothing for a folder outside the repository, above it or beside it', () => {
    const outer = treeOf('repo', 'other');

    expect(folderInRepository(join(outer, 'repo'), outer)).toBeUndefined();
    expect(folderInRepository(join(outer, 'repo'), join(outer, 'other'))).toBeUndefined();
  });

  test('takes a folder whose name starts with two dots as inside', () => {
    const root = treeOf('..hidden/project');

    expect(folderInRepository(root, join(root, '..hidden/project'))).toBe('..hidden/project');
  });
});
