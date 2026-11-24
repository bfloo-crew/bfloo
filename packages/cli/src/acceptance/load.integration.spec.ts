// `loadAcceptances` on real git repositories: the file read as the commit holds it (never as the
// working folder does: one only on disk, or changed after the commit, is not what is read), in the
// root or a project's subfolder, its problems with their lines, and what git can't answer

import { describe, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { createRepo, git, gitEnvironment, tempFolder } from '@bfloo/test-harness';
import { plain } from '@bfloo/words';

import type { Problem } from '../lib/problems.ts';
import { ACCEPTED_DANGERS_MAX_BYTES, BYTES_PER_MIB } from './constants.ts';
import { loadAcceptances, type LoadedAcceptances } from './load.ts';
import type { AcceptedDanger } from './types.ts';

// A sound file accepting one danger
const SOUND = [
  'dangers:',
  '  - code: column-dropped',
  '    schema: public',
  '    table: users',
  '    column: nickname',
  '    reason: Unused.',
  ''
].join('\n');

// Writes files into a repository's working folder
function write(repo: string, files: Readonly<Record<string, string>>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
}

// A repository whose one commit holds these files, and that commit's full hash
function committed(files: Readonly<Record<string, string>>): { repo: string; commit: string } {
  const repo = createRepo();
  write(repo, files);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'commit');
  return { repo, commit: git(repo, 'rev-parse', 'HEAD').trim() };
}

// What loading the file of a project folder of a repository at a commit says
function load(repo: string, commit: string, folder = '', databases?: readonly string[]) {
  return loadAcceptances({
    root: repo,
    folder,
    commit,
    shell: gitEnvironment(),
    ...(databases === undefined ? {} : { databases })
  });
}

// The entries a load found, none for any other answer
function entriesIn(loaded: LoadedAcceptances): AcceptedDanger[] {
  return loaded.found === 'entries' ? loaded.entries : [];
}

// The lines of the problems a load found, none for any other answer
function problemLinesIn(loaded: LoadedAcceptances): number[] {
  return loaded.found === 'problems' ? loaded.problems.map(({ line }) => line) : [];
}

// The problems a load found, none for any other answer
function problemsIn(loaded: LoadedAcceptances): Problem[] {
  return loaded.found === 'problems' ? loaded.problems : [];
}

describe('loadAcceptances', () => {
  test("reads the file in the repository's root as the commit holds it", () => {
    const { repo, commit } = committed({ 'bfloo/accepted-dangers.yaml': SOUND });

    const loaded = load(repo, commit);

    expect(loaded).toMatchObject({ found: 'entries', path: 'bfloo/accepted-dangers.yaml' });
    expect(entriesIn(loaded)).toEqual([
      {
        code: 'column-dropped',
        keys: { schema: 'public', table: 'users', column: 'nickname' },
        reason: 'Unused.',
        line: 2
      }
    ]);
  });

  test('reads the file of a project in a subfolder, its path from the root', () => {
    const { repo, commit } = committed({ 'apps/api/bfloo/accepted-dangers.yaml': SOUND });

    expect(load(repo, commit, 'apps/api')).toMatchObject({
      found: 'entries',
      path: 'apps/api/bfloo/accepted-dangers.yaml'
    });
    expect(load(repo, commit)).toEqual({ found: 'none' });
  });

  test('says there is no file when the commit holds none: nothing is accepted', () => {
    const { repo, commit } = committed({ 'README.md': 'hello\n' });

    expect(load(repo, commit)).toEqual({ found: 'none' });
    expect(load(repo, commit, 'apps/api')).toEqual({ found: 'none' });
  });

  test('does not read a file that is in the working folder but not committed', () => {
    const { repo, commit } = committed({ 'README.md': 'hello\n' });
    write(repo, { 'bfloo/accepted-dangers.yaml': SOUND });

    expect(load(repo, commit)).toEqual({ found: 'none' });
  });

  test('does not read a file added and not committed, or changed after the commit', () => {
    const { repo, commit } = committed({ 'bfloo/accepted-dangers.yaml': 'dangers: []\n' });
    write(repo, { 'bfloo/accepted-dangers.yaml': SOUND });
    git(repo, 'add', '-A');

    expect(load(repo, commit)).toMatchObject({ found: 'entries', entries: [] });
  });

  test('reads the file of the commit asked for, not of a later one', () => {
    const { repo, commit } = committed({ 'bfloo/accepted-dangers.yaml': 'dangers: []\n' });
    write(repo, { 'bfloo/accepted-dangers.yaml': SOUND });
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'accepts one');

    expect(entriesIn(load(repo, commit))).toEqual([]);
    expect(entriesIn(load(repo, 'HEAD')).map(({ code }) => code)).toEqual(['column-dropped']);
  });

  test('says every problem of a file that breaks a rule, with the path it was read from', () => {
    const { repo, commit } = committed({
      'apps/api/bfloo/accepted-dangers.yaml': 'dangers:\n  - code: index-added\n    reason: x\n'
    });

    const loaded = load(repo, commit, 'apps/api');

    expect(loaded).toMatchObject({
      found: 'problems',
      path: 'apps/api/bfloo/accepted-dangers.yaml'
    });
    expect(problemLinesIn(loaded)).toEqual([2]);
  });

  test("checks an entry's database against the databases given", () => {
    const { repo, commit } = committed({
      'bfloo/accepted-dangers.yaml': `${SOUND}    database: analytics\n`
    });

    expect(load(repo, commit, '', ['analytics'])).toMatchObject({ found: 'entries' });
    expect(load(repo, commit, '', ['main'])).toMatchObject({ found: 'problems' });
    expect(load(repo, commit)).toMatchObject({ found: 'entries' });
  });

  test('reads an empty file and a file of comments as no entries', () => {
    const empty = committed({ 'bfloo/accepted-dangers.yaml': '' });
    const comments = committed({ 'bfloo/accepted-dangers.yaml': '# nothing yet\n' });

    expect(load(empty.repo, empty.commit)).toMatchObject({ found: 'entries', entries: [] });
    expect(load(comments.repo, comments.commit)).toMatchObject({ found: 'entries', entries: [] });
  });

  test("says what git said for a commit that doesn't exist", () => {
    const { repo } = committed({ 'bfloo/accepted-dangers.yaml': SOUND });
    const missing = 'a'.repeat(40);

    expect(load(repo, missing)).toEqual({
      found: 'unreadable',
      path: 'bfloo/accepted-dangers.yaml',
      message: `'${missing}' names no commit`
    });
  });

  test('says git is missing when no git is on the PATH', () => {
    const { repo, commit } = committed({ 'bfloo/accepted-dangers.yaml': SOUND });

    expect(
      loadAcceptances({ root: repo, folder: '', commit, shell: { PATH: tempFolder() } })
    ).toEqual({ found: 'no_git' });
  });

  describe('the size limit', () => {
    // A sound file padded with comment lines to exactly this many bytes
    function paddedTo(bytes: number): string {
      const padding = bytes - SOUND.length;
      return `${SOUND}${'#'.repeat(padding - 1)}\n`;
    }

    test('reads a file of exactly 1 MiB, which the limit allows', () => {
      const { repo, commit } = committed({
        'bfloo/accepted-dangers.yaml': paddedTo(ACCEPTED_DANGERS_MAX_BYTES)
      });

      const loaded = load(repo, commit);

      expect(loaded).toMatchObject({ found: 'entries' });
      expect(entriesIn(loaded)).toHaveLength(1);
    });

    test('refuses a file one byte over 1 MiB as one problem at its top, without parsing it', () => {
      const { repo, commit } = committed({
        'bfloo/accepted-dangers.yaml': paddedTo(ACCEPTED_DANGERS_MAX_BYTES + 1)
      });

      const loaded = load(repo, commit);

      expect(loaded).toMatchObject({ found: 'problems', path: 'bfloo/accepted-dangers.yaml' });
      expect(problemsIn(loaded).map(({ line, column }) => [line, column])).toEqual([[1, 1]]);
      expect(problemsIn(loaded).map(({ message }) => plain(message))).toEqual([
        'bfloo/accepted-dangers.yaml is 1.1 MiB; the limit is 1 MiB.'
      ]);
    });

    test('tells the size in MiB with one decimal, rounded up, of a file of 3.2 MiB', () => {
      const bytes = Math.floor(3.15 * BYTES_PER_MIB);
      const { repo, commit } = committed({ 'bfloo/accepted-dangers.yaml': paddedTo(bytes) });

      expect(problemsIn(load(repo, commit)).map(({ message }) => plain(message))).toEqual([
        'bfloo/accepted-dangers.yaml is 3.2 MiB; the limit is 1 MiB.'
      ]);
    });

    test('refuses a file that is not even YAML with the size alone, as the size comes first', () => {
      const { repo, commit } = committed({
        'bfloo/accepted-dangers.yaml': `{ [ ${'x'.repeat(ACCEPTED_DANGERS_MAX_BYTES)}`
      });

      expect(problemsIn(load(repo, commit))).toHaveLength(1);
    });

    test('counts bytes, not characters: a file of 3-byte characters under 1 MiB of them is over', () => {
      const characters = Math.ceil(ACCEPTED_DANGERS_MAX_BYTES / 3) + 1;
      const { repo, commit } = committed({
        'bfloo/accepted-dangers.yaml': `# ${'€'.repeat(characters)}\n${SOUND}`
      });

      expect(
        loadAcceptances({ root: repo, folder: '', commit, shell: gitEnvironment() })
      ).toMatchObject({
        found: 'problems'
      });
    });

    test("names the project's file by its path from the root when the project is in a subfolder", () => {
      const { repo, commit } = committed({
        'apps/api/bfloo/accepted-dangers.yaml': paddedTo(ACCEPTED_DANGERS_MAX_BYTES + 1)
      });

      expect(
        problemsIn(load(repo, commit, 'apps/api')).map(({ message }) => plain(message))
      ).toEqual(['apps/api/bfloo/accepted-dangers.yaml is 1.1 MiB; the limit is 1 MiB.']);
    });
  });
});
