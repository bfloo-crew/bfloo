// `folderInRepository`: where a project's folder is in a git repository, told by real paths on a
// real folder tree: its path from the root with `/`, also through symbolic links on either side

import { describe, expect, test } from 'bun:test';
import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempFolder } from '@bfloo/test-harness';

import { folderInRepository } from './in-repository.ts';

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
