// The notes writer as the release workflow runs it: `release-notes-write.ts <tag> <changelog file>
// <out file>`, over changelog files in a temporary folder: a final tag and a candidate that uses
// its base version's section, the two output lines, each refusal with its exit code and nothing
// written (an existing out file left as it is), and a wrong call

import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { runProcess, tempFolder } from '@bfloo/test-harness';

import { releaseNotes } from './release-notes.ts';
import { parseReleaseTag } from './release-tag.ts';

// The entry point under test
const WRITE = join(import.meta.dirname, 'release-notes-write.ts');

// The usage line a wrong call is answered with
const USAGE =
  'x Usage: bun packages/verify/src/release-notes-write.ts <tag> <changelog file> <out file>';

// A changelog of two versions
const CHANGELOG = '# Changelog\n\n## 0.2.0 - 2026-12-01\n\n- Second.\n\n## 0.1.0\n\n- First.\n';

// A folder holding the changelog (with the text given) and the path of an out file not yet there
function setup(changelog: string = CHANGELOG) {
  const folder = tempFolder();
  const changelogFile = join(folder, 'CHANGELOG.md');
  writeFileSync(changelogFile, changelog);
  return { folder, changelogFile, outFile: join(folder, 'notes.md') };
}

// Runs the writer with the given arguments
function write(folder: string, ...args: string[]) {
  return runProcess([process.execPath, WRITE, ...args], { cwd: folder });
}

// The notes the writer must write for a tag and a section
function expectedNotes(tagText: string, section: string): string {
  const parsed = parseReleaseTag(tagText);
  if ('problem' in parsed) throw new Error(parsed.problem);
  return releaseNotes(parsed.tag, section);
}

describe('release-notes-write.ts', () => {
  test('writes the notes of a final release and prints its two output lines', async () => {
    const { folder, changelogFile, outFile } = setup();

    const run = await write(folder, 'v0.2.0', changelogFile, outFile);

    expect(run).toEqual({
      exitCode: 0,
      signal: null,
      stdout: 'version=0.2.0\nprerelease=false\n',
      stderr: `✓ wrote the notes of v0.2.0 to ${outFile}\n`
    });
    expect(readFileSync(outFile, 'utf8')).toBe(expectedNotes('v0.2.0', '- Second.'));
  });

  test("writes a candidate with its base version's section and says it is a prerelease", async () => {
    const { folder, changelogFile, outFile } = setup();

    const run = await write(folder, 'v0.2.0-rc.2', changelogFile, outFile);

    expect(run).toEqual({
      exitCode: 0,
      signal: null,
      stdout: 'version=0.2.0-rc.2\nprerelease=true\n',
      stderr: `✓ wrote the notes of v0.2.0-rc.2 to ${outFile}\n`
    });

    const notes = readFileSync(outFile, 'utf8');

    expect(notes).toBe(expectedNotes('v0.2.0-rc.2', '- Second.'));
    expect(notes).toStartWith('This is release candidate 2 of 0.2.0.');
  });

  test('replaces an out file that is already there', async () => {
    const { folder, changelogFile, outFile } = setup();
    writeFileSync(outFile, 'old');

    const run = await write(folder, 'v0.1.0', changelogFile, outFile);

    expect(run.exitCode).toBe(0);
    expect(readFileSync(outFile, 'utf8')).toBe(expectedNotes('v0.1.0', '- First.'));
  });

  test.each(['v1.2.3; rm -rf x', 'v01.2.3', 'v1.2.3-rc.0', '-v1.2.3', 'v1.2.3\nv1.2.4'])(
    'refuses the text %j as a tag, with exit code 1, leaving an existing out file as it was',
    async (tag) => {
      const { folder, changelogFile, outFile } = setup();
      writeFileSync(outFile, 'kept');

      const run = await write(folder, tag, changelogFile, outFile);

      expect(run).toMatchObject({ exitCode: 1, stdout: '' });
      expect(run.stderr).toStartWith('x ');
      expect(run.stderr).toContain('is no release tag');
      expect(run.stderr.trimEnd().split('\n')).toHaveLength(1);
      expect(readFileSync(outFile, 'utf8')).toBe('kept');
    }
  );

  test('refuses a changelog that cannot be read, with exit code 1 and nothing written', async () => {
    const { folder, outFile } = setup();
    const missing = join(folder, 'missing.md');

    const run = await write(folder, 'v0.2.0', missing, outFile);

    expect(run).toMatchObject({ exitCode: 1, stdout: '' });
    expect(run.stderr).toStartWith(`x the changelog ${missing} could not be read: `);
    expect(existsSync(outFile)).toBe(false);
  });

  test.each([
    {
      name: 'no section of the version',
      changelog: CHANGELOG,
      tag: 'v0.3.0',
      problem: "the changelog has no '## 0.3.0' section, with or without a date"
    },
    {
      name: 'two sections',
      changelog: '## 1.0.0\n\nA.\n\n## 1.0.0\n\nB.\n',
      tag: 'v1.0.0',
      problem: "the changelog has more than one '## 1.0.0' section"
    },
    {
      name: 'an empty section',
      changelog: '## 1.0.0\n\n## 0.9.0\n\nA.\n',
      tag: 'v1.0.0',
      problem: "the changelog's '## 1.0.0' section has nothing in it"
    },
    {
      name: "a candidate's base with no section",
      changelog: CHANGELOG,
      tag: 'v0.3.0-rc.1',
      problem: "the changelog has no '## 0.3.0' section, with or without a date"
    }
  ])(
    'refuses $name, leaving an existing out file as it was',
    async ({ changelog, tag, problem }) => {
      const { folder, changelogFile, outFile } = setup(changelog);
      writeFileSync(outFile, 'kept');

      const run = await write(folder, tag, changelogFile, outFile);

      expect(run).toMatchObject({ exitCode: 1, stdout: '' });
      expect(run.stderr).toBe(`x ${problem}\n`);
      expect(readFileSync(outFile, 'utf8')).toBe('kept');
    }
  );

  test('ends with exit code 1 when the out file cannot be written', async () => {
    const { folder, changelogFile } = setup();
    const outFile = join(folder, 'no-such-folder', 'notes.md');

    const run = await write(folder, 'v0.2.0', changelogFile, outFile);

    expect(run).toMatchObject({ exitCode: 1, stdout: '' });
    expect(run.stderr).toStartWith(`x ${outFile} could not be written: `);
  });

  test.each([
    { name: 'no argument', args: [] },
    { name: 'a tag only', args: ['v0.2.0'] },
    { name: 'no out file', args: ['v0.2.0', 'CHANGELOG.md'] },
    { name: 'a fourth argument', args: ['v0.2.0', 'CHANGELOG.md', 'notes.md', 'extra'] },
    { name: 'an empty changelog name', args: ['v0.2.0', '', 'notes.md'] },
    { name: 'an empty out file name', args: ['v0.2.0', 'CHANGELOG.md', ''] }
  ])('refuses $name, with exit code 2', async ({ args }) => {
    const { folder } = setup();

    const run = await write(folder, ...args);

    expect(run).toEqual({ exitCode: 2, signal: null, stdout: '', stderr: `${USAGE}\n` });
    expect(existsSync(join(folder, 'notes.md'))).toBe(false);
  });
});
