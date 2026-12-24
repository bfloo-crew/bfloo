// `acceptedDangersOf` on real git repositories: where the file is looked for (the project's folder
// the command's config was found in, wherever the command runs), what a commit without one,
// with a sound one and with a bad one comes to, the bad one as the numbered error of a file's
// problems or as `invalid_acceptances` JSON with exit code 4, git's own failures as a run with no
// usable repository, and the lines after a checklist

import { describe, expect, test } from 'bun:test';
import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { createRepo, git, gitEnvironment, tempFolder } from '@bfloo/test-harness';
import { asPath, plain, say } from '@bfloo/words';

import { ACCEPTED_DANGERS_DOCS, ACCEPTED_DANGERS_PROBLEM_DOCS } from '../acceptance/constants.ts';
import { entryFor } from '../acceptance/match.fixtures.ts';
import { dangerSignature } from '../acceptance/rules.ts';
import { render } from '../output/terminal.ts';
import { acceptedDangersOf } from './accepted-dangers.ts';
import type { Refused, RunProblem } from './types.ts';

// The file's name as the text shows it from the repository's root
const FILE = 'bfloo/accepted-dangers.yaml';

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

// A file with two problems: a reason left out, and a code that is only a note
const BAD = [
  'dangers:',
  '  - code: column-dropped',
  '    schema: public',
  '    table: users',
  '    column: nickname',
  '  - code: index-added',
  '    reason: Fine.',
  ''
].join('\n');

// A base no repository holds, which git can't show a file at: every entry is new where a test gives
// no base of its own
const NO_COMMIT = 'c'.repeat(40);

// The signature of the danger `SOUND` accepts, which tells an entry earlier
const DROPPED = dangerSignature(entryFor('column-dropped'));

// A repository whose one commit holds these files, by their paths, and its root as git gives it
function committed(files: Readonly<Record<string, string>>): { root: string; commit: string } {
  const repo = createRepo();
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'commit');
  return { root: realpathSync(repo), commit: git(repo, 'rev-parse', 'HEAD').trim() };
}

// The databases the config of a test is taken to list, so an entry for either is a sound one
const DATABASES = ['main', 'analytics'];

// Reads the dangers of a repository from a folder of it, for a project's folder (the repository's
// root where a test gives none), in text
function read(
  input: {
    root: string;
    commit: string;
    base?: string;
    tip?: string;
    cwd?: string;
    project?: string;
  },
  more: { format?: 'text' | 'json'; command?: 'review' | 'gate'; afterChecklist?: boolean } = {}
) {
  return acceptedDangersOf({
    root: input.root,
    cwd: input.cwd ?? input.root,
    project: input.project ?? input.root,
    commit: input.commit,
    base: input.base ?? NO_COMMIT,
    ...(input.tip === undefined ? {} : { tip: input.tip }),
    databases: DATABASES,
    shell: gitEnvironment(),
    format: more.format ?? 'text',
    command: more.command ?? 'review',
    ...(more.afterChecklist === undefined ? {} : { afterChecklist: more.afterChecklist })
  });
}

// The outcome of a read that ended the run, its streams as a person reads them
function ended(read: ReturnType<typeof acceptedDangersOf>) {
  if (!('outcome' in read)) {
    throw new Error('Expected the run to end.');
  }
  return {
    exitCode: read.outcome.exitCode,
    stdout: render(read.outcome.stdout, 0),
    stderr: render(read.outcome.stderr, 0)
  };
}

// The run's ending and its problem, for a read that ended the run
function refusedBy(read: ReturnType<typeof acceptedDangersOf>): Refused {
  if (!('outcome' in read)) {
    throw new Error('Expected the run to end.');
  }
  return read;
}

// A file that could not be written, as `writeOutput` says one
const UNWRITTEN: RunProblem = {
  what: say`could not write ${asPath('comment.md')}`,
  standalone: true,
  next: say`check the folder.`
};

describe('acceptedDangersOf, where the file is', () => {
  test('accepts nothing, and says nothing, when the commit has no file', () => {
    const { root, commit } = committed({ 'README.md': 'hello\n' });

    expect(read({ root, commit })).toEqual({
      entries: [],
      earlier: [],
      withdrawn: [],
      exists: false,
      uncommitted: false,
      path: FILE,
      shown: FILE
    });
  });

  test('names where the file would be, as the record and as a person is shown it', () => {
    const { root, commit } = committed({ 'apps/api/src/.keep': '' });
    mkdirSync(join(root, 'apps/api/bfloo'), { recursive: true });

    expect(
      read({ root, commit, project: join(root, 'apps/api'), cwd: join(root, 'apps/api/src') })
    ).toEqual({
      entries: [],
      earlier: [],
      withdrawn: [],
      exists: false,
      uncommitted: false,
      path: `apps/api/${FILE}`,
      shown: `../${FILE}`
    });
  });

  test("reads the file in the project's folder when the run is in a subfolder of it", () => {
    const { root, commit } = committed({ [FILE]: SOUND, 'apps/api/src/.keep': '' });

    const found = read({ root, commit, cwd: join(root, 'apps/api/src') });

    expect(found).toMatchObject({ entries: [{ code: 'column-dropped', line: 2 }] });
  });

  test("reads the file in the config's folder, not in a nearer folder that holds a bfloo folder", () => {
    const { root, commit } = committed({
      [FILE]: SOUND,
      [`apps/api/${FILE}`]: BAD,
      'apps/api/src/.keep': ''
    });

    const found = read({ root, commit, project: root, cwd: join(root, 'apps/api/src') });

    expect(found).toMatchObject({ entries: [{ code: 'column-dropped' }] });
  });

  test("reads a command's file in the folder its config is in, wherever it runs", () => {
    const { root, commit } = committed({
      [`apps/api/${FILE}`]: SOUND,
      [`apps/web/${FILE}`]: 'dangers: []\n'
    });

    expect(read({ root, commit, project: join(root, 'apps/api') })).toMatchObject({
      entries: [{ code: 'column-dropped' }]
    });
    expect(read({ root, commit, project: join(root, 'apps/web') })).toMatchObject({ entries: [] });
  });

  test('reads the file at the head commit, not a later one the working folder holds', () => {
    const { root, commit } = committed({ [FILE]: 'dangers: []\n' });
    writeFileSync(join(root, FILE), SOUND);
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', 'later');

    expect(read({ root, commit })).toMatchObject({ entries: [] });
  });

  test('does not read a file in the working folder that the head commit does not hold', () => {
    const { root, commit } = committed({ 'README.md': 'hello\n' });
    mkdirSync(join(root, 'bfloo'));
    writeFileSync(join(root, FILE), BAD);

    expect(read({ root, commit })).toMatchObject({ entries: [] });
  });

  test('reaches the file through real paths when the folder is given through a link', () => {
    const { root, commit } = committed({ [`apps/api/${FILE}`]: SOUND });
    const alias = join(tempFolder(), 'alias');
    symlinkSync(join(root, 'apps/api'), alias);

    expect(read({ root, commit, project: alias, cwd: alias })).toMatchObject({
      entries: [{ code: 'column-dropped' }]
    });
  });

  test('reads nothing for a project outside the repository', () => {
    const { root, commit } = committed({ [FILE]: SOUND });

    expect(read({ root, commit, project: tempFolder() })).toEqual({
      entries: [],
      earlier: [],
      withdrawn: [],
      exists: false,
      uncommitted: false,
      path: FILE,
      shown: FILE
    });
  });
});

describe('acceptedDangersOf, a file with problems', () => {
  test('ends the run as one that could not be made, its problems numbered as the config’s are', () => {
    const { root, commit } = committed({ [FILE]: BAD });

    expect(ended(read({ root, commit }))).toEqual({
      exitCode: 4,
      stdout: '',
      stderr: [
        '✗ bfloo/accepted-dangers.yaml has 2 problems',
        '',
        '  1  bfloo/accepted-dangers.yaml:2:5  dangers[0].reason',
        '     Every danger says why it is safe, under reason.',
        '     Fix:',
        '     │ reason: <why it is safe>',
        '',
        '  2  bfloo/accepted-dangers.yaml:6:11  dangers[1].code',
        "     'index-added' is a note, not a danger: only dangers are accepted.",
        '',
        '  Next: put them right in bfloo/accepted-dangers.yaml.',
        `  See every option: ${ACCEPTED_DANGERS_DOCS}`,
        ''
      ].join('\n')
    });
  });

  test('says it for a gate the same way', () => {
    const { root, commit } = committed({ [FILE]: BAD });

    const { exitCode, stderr } = ended(read({ root, commit, project: root }, { command: 'gate' }));

    expect(exitCode).toBe(4);
    expect(stderr).toStartWith('✗ bfloo/accepted-dangers.yaml has 2 problems\n');
  });

  test('says one problem as one, and the next step in the singular', () => {
    const { root, commit } = committed({ [FILE]: SOUND.replace('    reason: Unused.\n', '') });

    expect(ended(read({ root, commit })).stderr).toContain(
      '✗ bfloo/accepted-dangers.yaml has 1 problem\n'
    );
    expect(ended(read({ root, commit })).stderr).toContain(
      'Next: put it right in bfloo/accepted-dangers.yaml.'
    );
  });

  test('says the file as a person is shown it from where they run, in a subfolder', () => {
    const { root, commit } = committed({
      [`apps/api/${FILE}`]: BAD,
      'apps/api/src/.keep': ''
    });

    const { stderr } = ended(
      read({ root, commit, project: join(root, 'apps/api'), cwd: join(root, 'apps/api/src') })
    );

    expect(stderr).toStartWith('✗ ../bfloo/accepted-dangers.yaml has 2 problems\n');
    expect(stderr).toContain('  1  ../bfloo/accepted-dangers.yaml:2:5  dangers[0].reason');
  });

  test('says it with --json as problems of the kind invalid_acceptances, each at its place', () => {
    const { root, commit } = committed({ [FILE]: BAD });

    const { exitCode, stdout, stderr } = ended(read({ root, commit }, { format: 'json' }));

    expect(exitCode).toBe(4);
    expect(stderr).toBe('');
    expect(JSON.parse(stdout)).toEqual({
      problems: [
        {
          kind: 'invalid_acceptances',
          file: FILE,
          line: 2,
          column: 5,
          path: 'dangers[0].reason',
          message: 'Every danger says why it is safe, under reason.',
          fix: ['reason: <why it is safe>']
        },
        {
          kind: 'invalid_acceptances',
          file: FILE,
          line: 6,
          column: 11,
          path: 'dangers[1].code',
          message: "'index-added' is a note, not a danger: only dangers are accepted."
        }
      ]
    });
  });

  test('refuses a file over 1 MiB as one problem of the file, exit code 4, before it is parsed', () => {
    const { root, commit } = committed({
      [FILE]: `${SOUND}${'# padding\n'.repeat(Math.ceil((3.15 * 1024 * 1024) / 10))}`
    });

    expect(ended(read({ root, commit }))).toEqual({
      exitCode: 4,
      stdout: '',
      stderr: [
        '✗ bfloo/accepted-dangers.yaml has 1 problem',
        '',
        '  1  bfloo/accepted-dangers.yaml:1:1',
        '     bfloo/accepted-dangers.yaml is 3.2 MiB; the limit is 1 MiB.',
        '',
        '  Next: put it right in bfloo/accepted-dangers.yaml.',
        `  See every option: ${ACCEPTED_DANGERS_DOCS}`,
        ''
      ].join('\n')
    });
  });

  test('says the size too with --json, as a problem of the kind invalid_acceptances', () => {
    const { root, commit } = committed({ [FILE]: `${SOUND}${'# padding\n'.repeat(110_000)}` });

    const { exitCode, stdout } = ended(read({ root, commit }, { format: 'json' }));

    expect(exitCode).toBe(4);
    expect(JSON.parse(stdout)).toEqual({
      problems: [
        {
          kind: 'invalid_acceptances',
          file: FILE,
          line: 1,
          column: 1,
          message: 'bfloo/accepted-dangers.yaml is 1.1 MiB; the limit is 1 MiB.'
        }
      ]
    });
  });

  test('keeps the file’s problems as one problem of the run, for the pull request comment', () => {
    const { root, commit } = committed({ [FILE]: BAD });

    const { problem } = refusedBy(read({ root, commit }));

    expect(plain(problem.what)).toBe(
      'bfloo/accepted-dangers.yaml has 2 problems at the head commit'
    );
    expect(problem.commit).toBe(commit);
    expect(problem.fields?.map(({ label, value }) => [label, plain(value)])).toEqual([
      ['line 2', 'Every danger says why it is safe, under reason.'],
      ['line 6', "'index-added' is a note, not a danger: only dangers are accepted."]
    ]);
    expect(plain(problem.next)).toBe(
      'put them right in bfloo/accepted-dangers.yaml, then push again.'
    );
    expect(problem.see).toEqual(ACCEPTED_DANGERS_PROBLEM_DOCS);
  });

  test('names the file by its path from the repository’s root, not as shown from the folder the run is in', () => {
    const { root, commit } = committed({ [`apps/api/${FILE}`]: BAD, 'apps/api/src/.keep': '' });

    const { problem } = refusedBy(
      read({ root, commit, project: join(root, 'apps/api'), cwd: join(root, 'apps/api/src') })
    );

    expect(plain(problem.what)).toStartWith('apps/api/bfloo/accepted-dangers.yaml has 2 problems');
  });

  test('says one problem in the singular', () => {
    const { root, commit } = committed({ [FILE]: SOUND.replace('    reason: Unused.\n', '') });

    const { problem } = refusedBy(read({ root, commit }));

    expect(plain(problem.what)).toContain('has 1 problem at the head commit');
    expect(plain(problem.next)).toStartWith('put it right in');
  });

  test('lists the first twenty problems and counts the rest', () => {
    const entry = [
      '  - code: column-dropped',
      '    schema: public',
      '    table: users',
      '    column: nickname'
    ];
    const { root, commit } = committed({
      [FILE]: ['dangers:', ...Array.from({ length: 23 }, () => entry).flat(), ''].join('\n')
    });

    const { problem } = refusedBy(read({ root, commit }));

    expect(plain(problem.what)).toContain('has 45 problems at the head commit');
    expect(problem.fields).toHaveLength(21);
    expect(problem.fields?.at(-1)).toEqual({ label: 'other problems', value: ['25'] });
  });

  test('says a file that could not be written after the problem, in text and in JSON', () => {
    const { root, commit } = committed({ [FILE]: BAD });

    const text = refusedBy(read({ root, commit })).withUnwritten([UNWRITTEN]);
    const json = refusedBy(read({ root, commit }, { format: 'json' })).withUnwritten([UNWRITTEN]);

    expect(render(text.stderr, 0)).toStartWith('✗ bfloo/accepted-dangers.yaml has 2 problems\n');
    expect(render(text.stderr, 0)).toContain('\n\n✗ bfloo review could not write comment.md\n');
    expect(JSON.parse(render(json.stdout, 0))).toEqual({
      problems: [
        expect.objectContaining({ kind: 'invalid_acceptances', line: 2 }),
        expect.objectContaining({ kind: 'invalid_acceptances', line: 6 }),
        {
          kind: 'write_failed',
          message: 'bfloo review could not write comment.md. Check the folder.'
        }
      ]
    });
  });

  test('keeps the problem as data for git’s own failures too', () => {
    const { root } = committed({ [FILE]: SOUND });

    const { problem } = refusedBy(read({ root, commit: 'b'.repeat(40) }));

    expect(plain(problem.what)).toBe(
      'git could not read bfloo/accepted-dangers.yaml at the head commit'
    );
    expect(problem.commit).toBe('b'.repeat(40));
  });

  test('starts with a blank line after a checklist, none otherwise, and never in JSON', () => {
    const { root, commit } = committed({ [FILE]: BAD });

    expect(ended(read({ root, commit }, { afterChecklist: true })).stderr).toStartWith(
      '\n✗ bfloo/accepted-dangers.yaml'
    );
    expect(ended(read({ root, commit }, { afterChecklist: false })).stderr).toStartWith('✗ ');
    expect(ended(read({ root, commit }, { format: 'json', afterChecklist: true })).stderr).toBe('');
  });

  test('checks a database an entry names against the config’s databases it is given', () => {
    const { root, commit } = committed({ [FILE]: `${SOUND}    database: analytics\n` });
    const input = {
      root,
      cwd: root,
      project: root,
      commit,
      base: NO_COMMIT,
      shell: gitEnvironment(),
      format: 'text',
      command: 'gate'
    } as const;

    expect(acceptedDangersOf({ ...input, databases: ['analytics'] })).toMatchObject({
      entries: [{ database: 'analytics' }]
    });
    expect(ended(acceptedDangersOf({ ...input, databases: ['main'] })).stderr).toContain(
      "'analytics' isn't one of the databases in bfloo/config.yaml, which are main."
    );
  });
});

// A repository with a base commit and a head commit on top of it, each holding the files given
// (a file the head does not list stays as the base has it), and both commits' hashes
function committedTwice(
  baseFiles: Readonly<Record<string, string>>,
  headFiles: Readonly<Record<string, string>>
): { root: string; base: string; commit: string } {
  const { root, commit: base } = committed(baseFiles);
  for (const [path, text] of Object.entries(headFiles)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '--allow-empty', '-m', 'head');
  return { root, base, commit: git(root, 'rev-parse', 'HEAD').trim() };
}

describe('acceptedDangersOf, which entries are earlier', () => {
  test('tells an entry the base’s file already holds, by its line in the head’s', () => {
    const { root, base, commit } = committedTwice(
      { [FILE]: SOUND },
      { [FILE]: `# moved\n${SOUND}` }
    );

    expect(read({ root, commit, base })).toMatchObject({
      entries: [{ code: 'column-dropped', line: 3 }],
      earlier: [DROPPED]
    });
  });

  test('does not make an entry new for a changed reason', () => {
    const { root, base, commit } = committedTwice(
      { [FILE]: SOUND },
      { [FILE]: SOUND.replace('Unused.', 'A better reason.') }
    );

    expect(read({ root, commit, base })).toMatchObject({
      entries: [{ reason: 'A better reason.' }],
      earlier: [DROPPED]
    });
  });

  test('makes an entry new that the base’s file does not hold, and tells each on its own', () => {
    const added = `${SOUND}  - code: table-dropped\n    schema: public\n    table: orders\n    reason: Gone.\n`;
    const { root, base, commit } = committedTwice({ [FILE]: SOUND }, { [FILE]: added });

    expect(read({ root, commit, base })).toMatchObject({
      entries: [{ line: 2 }, { line: 7 }],
      earlier: [DROPPED]
    });
  });

  test('makes an entry for another database new', () => {
    const { root, base, commit } = committedTwice(
      { [FILE]: `${SOUND}    database: main\n` },
      { [FILE]: `${SOUND}    database: analytics\n` }
    );

    expect(read({ root, commit, base })).toMatchObject({ earlier: [] });
  });

  test('makes every entry new when the base has no file, and says nothing', () => {
    const { root, base, commit } = committedTwice({ 'README.md': 'hello\n' }, { [FILE]: SOUND });

    expect(read({ root, commit, base })).toMatchObject({
      entries: [{ line: 2 }],
      earlier: []
    });
  });

  test('makes every entry new when the base’s file has problems, and says nothing of them', () => {
    const { root, base, commit } = committedTwice({ [FILE]: BAD }, { [FILE]: SOUND });

    expect(read({ root, commit, base })).toMatchObject({ entries: [{ line: 2 }], earlier: [] });
  });

  test('makes every entry new when git can not show the base, and says nothing', () => {
    const { root, commit } = committed({ [FILE]: SOUND });

    expect(read({ root, commit, base: 'd'.repeat(40) })).toMatchObject({ earlier: [] });
  });

  test('still stops the run for the head’s file with problems, whatever the base holds', () => {
    const { root, base, commit } = committedTwice({ [FILE]: SOUND }, { [FILE]: BAD });

    expect(ended(read({ root, commit, base })).exitCode).toBe(4);
  });

  test('reads the base’s file in the same project folder as the head’s, for a gate', () => {
    const { root, base, commit } = committedTwice(
      { [`apps/api/${FILE}`]: SOUND, [FILE]: 'dangers: []\n' },
      { [`apps/api/${FILE}`]: SOUND }
    );

    expect(
      read({ root, commit, base, project: join(root, 'apps/api') }, { command: 'gate' })
    ).toMatchObject({ earlier: [DROPPED] });
  });

  test('has none earlier when the head accepts nothing', () => {
    const { root, base, commit } = committedTwice({ [FILE]: SOUND }, { [FILE]: 'dangers: []\n' });

    expect(read({ root, commit, base })).toMatchObject({ entries: [], earlier: [] });
  });
});

// A commit that starts from the base and holds these files in place of the base's file (a file
// given as `undefined` is removed): the base's tip after it moved on. The checkout goes back to
// `head` after
function tipAfter(
  root: string,
  base: string,
  head: string,
  files: Readonly<Record<string, string | undefined>>
): string {
  git(root, 'checkout', '-q', '--detach', base);
  for (const [path, text] of Object.entries(files)) {
    if (text === undefined) git(root, 'rm', '-q', '-f', path);
    else writeFileSync(join(root, path), text);
  }
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '--allow-empty', '-m', 'tip');
  const tip = git(root, 'rev-parse', 'HEAD').trim();
  git(root, 'checkout', '-q', '--detach', head);
  return tip;
}

describe('acceptedDangersOf, which entries the base has removed', () => {
  test('tells an entry the merge base holds and the base’s tip no longer does', () => {
    const { root, base, commit } = committedTwice({ [FILE]: SOUND }, { 'README.md': 'head\n' });
    const tip = tipAfter(root, base, commit, { [FILE]: 'dangers: []\n' });

    expect(read({ root, commit, base, tip })).toMatchObject({
      earlier: [DROPPED],
      withdrawn: [DROPPED]
    });
  });

  test('tells it too when the base’s tip has no file at all', () => {
    const { root, base, commit } = committedTwice({ [FILE]: SOUND }, { 'README.md': 'head\n' });
    const tip = tipAfter(root, base, commit, { [FILE]: undefined });

    expect(read({ root, commit, base, tip })).toMatchObject({ withdrawn: [DROPPED] });
  });

  test('tells nothing of an entry the tip still holds', () => {
    const { root, base, commit } = committedTwice({ [FILE]: SOUND }, { 'README.md': 'head\n' });
    const kept = tipAfter(root, base, commit, { 'README.md': 'tip\n' });

    expect(read({ root, commit, base, tip: kept })).toMatchObject({ withdrawn: [] });
  });

  test('tells nothing of an entry the head added, which the merge base never held', () => {
    const { root, base, commit } = committedTwice({ 'README.md': 'base\n' }, { [FILE]: SOUND });
    const tip = tipAfter(root, base, commit, { 'README.md': 'tip\n' });

    expect(read({ root, commit, base, tip })).toMatchObject({ earlier: [], withdrawn: [] });
  });

  test('tells nothing when the tip is the merge base, or its file can not be read', () => {
    const { root, base, commit } = committedTwice({ [FILE]: SOUND }, { 'README.md': 'head\n' });
    const broken = tipAfter(root, base, commit, { [FILE]: BAD });

    expect(read({ root, commit, base, tip: base })).toMatchObject({ withdrawn: [] });
    expect(read({ root, commit, base, tip: broken })).toMatchObject({ withdrawn: [] });
    expect(read({ root, commit, base, tip: 'd'.repeat(40) })).toMatchObject({ withdrawn: [] });
  });
});

describe('acceptedDangersOf, whether the file exists and has changes not committed', () => {
  test('says the head commit holds the file, and nothing is uncommitted when the folder agrees', () => {
    const { root, commit } = committed({ [FILE]: SOUND });

    expect(read({ root, commit })).toMatchObject({ exists: true, uncommitted: false });
  });

  test('says the file is uncommitted when the head is the checked out commit and it is edited', () => {
    const { root, commit } = committed({ [FILE]: SOUND });
    writeFileSync(join(root, FILE), `${SOUND}# edited\n`);

    expect(read({ root, commit })).toMatchObject({ exists: true, uncommitted: true });
  });

  test('says the file is uncommitted where it is only in the working folder', () => {
    const { root, commit } = committed({ 'README.md': 'hello\n' });
    mkdirSync(join(root, 'bfloo'));
    writeFileSync(join(root, FILE), SOUND);

    expect(read({ root, commit })).toMatchObject({ exists: false, uncommitted: true });
  });

  test('says the file is uncommitted where it is deleted from the working folder', () => {
    const { root, commit } = committed({ [FILE]: SOUND });
    git(root, 'rm', '-q', '-f', FILE);

    expect(read({ root, commit })).toMatchObject({ exists: true, uncommitted: true });
  });

  test('says nothing is uncommitted when the head is a commit other than the checked out one', () => {
    const { root, commit } = committed({ [FILE]: SOUND });
    writeFileSync(join(root, FILE), `${SOUND}# edited\n`);
    git(root, 'commit', '-q', '-a', '-m', 'later');
    writeFileSync(join(root, FILE), `${SOUND}# edited again\n`);

    expect(read({ root, commit })).toMatchObject({ exists: true, uncommitted: false });
  });

  test('says nothing is uncommitted for a project outside the repository', () => {
    const { root, commit } = committed({ [FILE]: SOUND });

    expect(read({ root, commit, project: tempFolder() })).toMatchObject({ uncommitted: false });
  });
});

describe('acceptedDangersOf, what git can not answer', () => {
  test('ends the run as one with no usable repository when git is not on the PATH', () => {
    const { root, commit } = committed({ [FILE]: SOUND });

    const found = acceptedDangersOf({
      root,
      cwd: root,
      project: root,
      commit,
      base: NO_COMMIT,
      databases: DATABASES,
      shell: { PATH: tempFolder() },
      format: 'text',
      command: 'review'
    });

    expect(ended(found)).toMatchObject({
      exitCode: 4,
      stderr: expect.stringContaining('✗ bfloo review could not be made: git could not be run')
    });
  });

  test("says git's words when it can't show the file, as a JSON problem too", () => {
    const { root } = committed({ [FILE]: SOUND });
    const missing = 'b'.repeat(40);

    const text = ended(read({ root, commit: missing }));
    const json = ended(read({ root, commit: missing }, { format: 'json' }));

    expect(text.exitCode).toBe(4);
    expect(text.stderr).toContain(
      `✗ bfloo review could not be made: git could not read bfloo/accepted-dangers.yaml at the head commit`
    );
    expect(text.stderr).toContain(`why   '${missing}' names no commit`);
    expect(JSON.parse(json.stdout).problems).toEqual([
      {
        kind: 'no_repository',
        message: expect.stringContaining(`'${missing}' names no commit`)
      }
    ]);
  });
});
