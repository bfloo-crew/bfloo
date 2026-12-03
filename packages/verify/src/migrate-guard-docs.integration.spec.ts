// The guard that the migrate page shows for a base with no migrations yet, read out of the page in
// both of its forms (the shell command and the GitHub Action's `yaml` block, which must be the same
// commands) and run through `sh` as the replay runs a command, with a stand-in tool on the `PATH`
// that notes it ran. The tool is skipped before the project's first migration and runs from then
// on, in the cases the page names: no folder, a folder with only `.gitkeep`, a migration, a moved
// folder and a shallow clone. The install guard is run with and without a lock file.

import { describe, expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { createRepo, git, gitEnvironment, runProcess, tempFolder } from '@bfloo/test-harness';

import { ROOT } from './test/checks.ts';

// The page under test
const PAGE = readFileSync(join(ROOT, 'manual', 'cli', 'migrate-command.md'), 'utf8');

// Its section on a base with no migrations, up to the next section of its level
const SECTION = /^## When the base has no migrations yet$([\s\S]*?)^## /m.exec(PAGE)?.[1] ?? '';

// The two commands of the page's shell form: the text between the single quotes after `--install`
// and after `--migrate`
const SHELL = {
  install: /--install '([^']*)'/.exec(SECTION)?.[1] ?? '',
  migrate: /--migrate '([^']*)' *$/m.exec(SECTION)?.[1] ?? ''
};

// The two commands of the page's `yaml` form: the line under `install: |-` and under `migrate: |-`
const YAML = {
  install: /^\s*install: \|-\n\s+(.+)$/m.exec(SECTION)?.[1] ?? '',
  migrate: /^\s*migrate: \|-\n\s+(.+)$/m.exec(SECTION)?.[1] ?? ''
};

// A migration file of the page's example guard (`drizzle/*.sql`), as a repository holds it
const MIGRATIONS = 'drizzle/0000_first.sql';

// Writes files in a repository and commits them, or removes the paths in `remove`
function commit(
  repo: string,
  files: Record<string, string>,
  message: string,
  remove: string[] = []
) {
  // 1. The files written, each in its folder
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  }

  // 2. The paths moved away, as one commit with the files
  for (const path of remove) git(repo, 'rm', '--quiet', '-r', path);
  git(repo, 'add', '--all');
  git(repo, 'commit', '--quiet', '--message', message);
}

// A folder with stand-ins for `npx` and `npm` that note their own name and arguments in a file of
// the folder, and the command's environment that finds them first
function standIns() {
  // 1. The two programs, executable, each writing a line to the note
  const folder = tempFolder();
  const note = join(folder, 'ran.txt');
  for (const name of ['npx', 'npm']) {
    const program = join(folder, name);
    writeFileSync(program, `#!/bin/sh\necho "${name} $*" >> "${note}"\n`);
    chmodSync(program, 0o755);
  }

  // 2. The environment: git's, with the stand-ins before the system's programs
  const env = { ...gitEnvironment(), PATH: `${folder}:${process.env.PATH ?? ''}` };
  return { env, ran: () => (existsSync(note) ? readFileSync(note, 'utf8') : '') };
}

// Runs a command of the page in a repository as the replay does, under `sh`, and says what the
// stand-in tools were asked to do and how the command ended
async function runGuard(command: string, repo: string) {
  const { env, ran } = standIns();
  const run = await runProcess(['sh', '-c', command], { cwd: repo, env });
  return { exitCode: run.exitCode, stderr: run.stderr, ran: ran() };
}

// A repository whose first commit is a base without migrations
function baseWithNothing() {
  const repo = createRepo();
  commit(repo, { 'README.md': 'a project\n' }, 'base');
  return repo;
}

describe('the guard of the migrate page', () => {
  test('is found in the page, and the shell form and the yaml form are the same commands', () => {
    // Without the commands the cases below would run an empty command and pass
    expect(SHELL.migrate).toContain('git log -1 --format=%h -- "drizzle/*.sql"');
    expect(SHELL.install).toContain('package-lock.json');
    expect(YAML).toEqual(SHELL);
  });

  describe.each([
    { form: 'shell', commands: SHELL },
    { form: 'yaml', commands: YAML }
  ])('in its $form form', ({ commands }) => {
    test('skips the tool on a base with no migrations folder', async () => {
      const repo = baseWithNothing();

      const run = await runGuard(commands.migrate, repo);

      expect(run).toEqual({ exitCode: 0, stderr: '', ran: '' });
    });

    test('skips the tool on a base whose folder holds only .gitkeep', async () => {
      const repo = baseWithNothing();
      commit(repo, { 'drizzle/.gitkeep': '' }, 'an empty folder');

      const run = await runGuard(commands.migrate, repo);

      expect(run).toEqual({ exitCode: 0, stderr: '', ran: '' });
    });

    test('runs the tool once the project has a migration', async () => {
      const repo = baseWithNothing();
      commit(repo, { [MIGRATIONS]: 'create table t ();\n' }, 'the first migration');

      const run = await runGuard(commands.migrate, repo);

      expect(run).toEqual({ exitCode: 0, stderr: '', ran: 'npx drizzle-kit migrate\n' });
    });

    test('runs the tool after a later commit that touches no migration', async () => {
      const repo = baseWithNothing();
      commit(repo, { [MIGRATIONS]: 'create table t ();\n' }, 'the first migration');
      commit(repo, { 'README.md': 'changed\n' }, 'something else');

      const run = await runGuard(commands.migrate, repo);

      expect(run.ran).toBe('npx drizzle-kit migrate\n');
    });

    test('runs the tool when the folder was moved after it had migrations', async () => {
      const repo = baseWithNothing();
      commit(repo, { [MIGRATIONS]: 'create table t ();\n' }, 'the first migration');
      commit(repo, { 'db/0000_first.sql': 'create table t ();\n' }, 'move the folder', ['drizzle']);

      const run = await runGuard(commands.migrate, repo);

      expect(run.ran).toBe('npx drizzle-kit migrate\n');
    });

    test('runs the tool in a shallow clone whose last commit touches no migration', async () => {
      const source = baseWithNothing();
      commit(source, { [MIGRATIONS]: 'create table t ();\n' }, 'the first migration');
      commit(source, { 'README.md': 'changed\n' }, 'something else');
      const parent = tempFolder();
      git(parent, 'clone', '--quiet', '--depth', '1', `file://${source}`, 'clone');

      const run = await runGuard(commands.migrate, join(parent, 'clone'));

      expect(run.ran).toBe('npx drizzle-kit migrate\n');
    });

    test('runs the install command with a lock file and skips it without one', async () => {
      const without = baseWithNothing();
      const withLock = baseWithNothing();
      commit(withLock, { 'package-lock.json': '{}\n' }, 'a lock file');

      const skipped = await runGuard(commands.install, without);
      const ran = await runGuard(commands.install, withLock);

      expect(skipped).toEqual({ exitCode: 0, stderr: '', ran: '' });
      expect(ran).toEqual({ exitCode: 0, stderr: '', ran: 'npm ci\n' });
    });
  });
});
