// The source a report reads from disk: only a regular file inside the package's folder, and a
// package folder only inside the repository, whatever path a results file names

import { describe, expect, test } from 'bun:test';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempFolder } from '@bfloo/test-harness';

import { packageFolder, sourceText } from './source-frame.ts';

// A package folder holding `src/a.ts` with the text given, and a file beside the folder
function packageWith(text: string): string {
  const folder = join(tempFolder(), 'package');
  mkdirSync(join(folder, 'src'), { recursive: true });
  writeFileSync(join(folder, 'src', 'a.ts'), text);
  writeFileSync(join(folder, '..', 'outside.ts'), 'secret\n');
  return folder;
}

describe('sourceText', () => {
  test('reads a file inside the folder', () => {
    expect(sourceText(packageWith('a\nb\n'), 'src/a.ts')).toBe('a\nb\n');
  });

  test.each([
    ['a file that is not there', 'src/b.ts'],
    ['a folder', 'src'],
    ['a path out of the folder', '../outside.ts'],
    ['the folder itself', '.']
  ])('gives nothing for %s', (_, file) => {
    expect(sourceText(packageWith('a\n'), file)).toBeUndefined();
  });

  test('gives nothing for an absolute path outside the folder', () => {
    const folder = packageWith('a\n');

    expect(sourceText(folder, join(folder, '..', 'outside.ts'))).toBeUndefined();
  });

  test('gives nothing for a link that leads out of the folder', () => {
    const folder = packageWith('a\n');
    symlinkSync(join(folder, '..', 'outside.ts'), join(folder, 'src', 'link.ts'));

    expect(sourceText(folder, 'src/link.ts')).toBeUndefined();
  });

  test('gives nothing for a file too large to read', () => {
    const folder = packageWith(`${'x'.repeat(2_100_000)}\n`);

    expect(sourceText(folder, 'src/a.ts')).toBeUndefined();
  });
});

describe('packageFolder', () => {
  // A root with `packages/words` in it and a file beside the root
  function repository(): string {
    const root = join(tempFolder(), 'root');
    mkdirSync(join(root, 'packages', 'words'), { recursive: true });
    return root;
  }

  test('gives the real path of a folder inside the root', () => {
    const root = repository();

    expect(packageFolder(root, 'packages/words')).toEndWith('/root/packages/words');
  });

  test.each([
    ['the root itself', '.'],
    ['a folder up out of the root', '../'],
    ['a path that goes up again', 'packages/words/../../..'],
    ['an absolute path outside the root', '/etc'],
    ['a folder that is not there', 'packages/none']
  ])('gives nothing for %s', (_, folder) => {
    expect(packageFolder(repository(), folder)).toBeUndefined();
  });

  test('gives nothing for a link that leads out of the root', () => {
    const root = repository();
    symlinkSync(join(root, '..'), join(root, 'packages', 'link'));

    expect(packageFolder(root, 'packages/link')).toBeUndefined();
  });
});
