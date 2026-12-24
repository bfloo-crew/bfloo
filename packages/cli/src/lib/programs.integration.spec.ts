// `programPath` on folders of the disk: the first program of the PATH, found once and kept, and
// git run from the place it was found

import { describe, expect, test } from 'bun:test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';

import { createRepo, gitEnvironment, tempFolder } from '@bfloo/test-harness';

import { runGit } from './git.ts';
import { programPath } from './programs.ts';

// A folder for a PATH, inside the test's own
function folderIn(parent: string, name: string): string {
  const folder = join(parent, name);
  mkdirSync(folder);
  return folder;
}

// A program of a folder that prints a word, and its path
function program(folder: string, name: string, word: string, mode = 0o755): string {
  const path = join(folder, name);
  writeFileSync(path, `#!/bin/sh\necho ${word}\n`, { mode });
  return path;
}

describe('programPath', () => {
  test('gives the first program of the PATH, passing over what no one may run', () => {
    const parent = tempFolder();
    const [first, second, third] = [
      folderIn(parent, 'first'),
      folderIn(parent, 'second'),
      folderIn(parent, 'third')
    ];
    program(first, 'tool', 'text', 0o644);
    folderIn(second, 'tool');
    const there = program(third, 'tool', 'third');
    const PATH = [first, second, third].join(delimiter);

    expect(programPath('tool', { PATH })).toBe(there);
    expect(programPath('other', { PATH })).toBeUndefined();
    expect(programPath('tool', {})).toBeUndefined();
  });

  test('passes over an entry that is not absolute', () => {
    const PATH = ['', '.', 'node_modules/.bin'].join(delimiter);

    expect(programPath('package.json', { PATH })).toBeUndefined();
  });

  test('keeps to the place it found, whatever the PATH gains or loses', () => {
    const parent = tempFolder();
    const [first, second] = [folderIn(parent, 'first'), folderIn(parent, 'second')];
    const PATH = [first, second].join(delimiter);
    const there = program(second, 'tool', 'second');

    expect(programPath('tool', { PATH })).toBe(there);
    expect(programPath('late', { PATH })).toBeUndefined();

    program(first, 'tool', 'first');
    program(first, 'late', 'first');
    rmSync(there);

    expect(programPath('tool', { PATH })).toBe(there);
    expect(programPath('late', { PATH })).toBeUndefined();
  });
});

describe('runGit', () => {
  test('runs the git it found first, never one that turns up before it on the PATH', () => {
    const repo = createRepo();
    const early = folderIn(tempFolder(), 'early');
    const env = {
      ...gitEnvironment(),
      PATH: [early, gitEnvironment().PATH].join(delimiter)
    };
    const root = () => runGit(repo, ['rev-parse', '--show-toplevel'], env)?.stdout.trim();

    expect(root()).toBe(repo);

    program(early, 'git', 'another');

    expect(root()).toBe(repo);
  });
});
