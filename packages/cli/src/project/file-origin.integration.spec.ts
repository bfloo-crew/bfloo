// `fileOrigin` in throwaway repositories: whose a file is, told by git, whatever name or link it is
// reached by

import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createRepo, git, gitEnvironment, tempFolder } from '@bfloo/test-harness';

import { fileOrigin } from './file-origin.ts';

// A repository that tracks `.env` and holds an untracked `.env.local`
function repoWithBoth(name?: string): string {
  const repo = createRepo(name);
  writeFileSync(join(repo, '.env'), 'A=1\n');
  writeFileSync(join(repo, '.env.local'), 'A=2\n');
  git(repo, 'add', '.env');
  return repo;
}

// Whose a tracked `.env` renamed to `.ENV` is: the project's still where the disk takes both names
// for one file, told by this spec's own name; where they are two, `.ENV` is a new file
const RESPELLED = existsSync(import.meta.path.toUpperCase()) ? 'project' : 'yours';

// Whose the file is, git run with none of the developer's settings
const originOf = (root: string, path: string) => fileOrigin(root, path, gitEnvironment());

describe('fileOrigin', () => {
  test('gives a tracked file to the project, and an untracked one to the person', () => {
    const repo = repoWithBoth();

    expect(originOf(repo, '.env')).toBe('project');
    expect(originOf(repo, '.env.local')).toBe('yours');
  });

  test('asks the same of a project in a folder of its repository', () => {
    const repo = repoWithBoth();
    mkdirSync(join(repo, 'apps/api'), { recursive: true });

    expect(originOf(join(repo, 'apps/api'), '../../.env')).toBe('project');
    expect(originOf(join(repo, 'apps/api'), '../../.env.local')).toBe('yours');
  });

  test('follows a link to the file it leads to', () => {
    const repo = repoWithBoth();
    symlinkSync('.env.local', join(repo, 'tracked-link'));
    symlinkSync('.env', join(repo, 'own-link'));
    git(repo, 'add', 'tracked-link');

    expect(originOf(repo, 'tracked-link')).toBe('yours');
    expect(originOf(repo, 'own-link')).toBe('project');
  });

  test('knows a tracked file whose name on disk is spelled in another case', () => {
    const repo = repoWithBoth();
    renameSync(join(repo, '.env'), join(repo, 'moved'));
    renameSync(join(repo, 'moved'), join(repo, '.ENV'));

    expect(originOf(repo, '.ENV')).toBe(RESPELLED);
  });

  test("can't say of a file another repository tracks", () => {
    const repo = repoWithBoth();
    const other = join(repo, 'other');
    mkdirSync(other);
    git(other, 'init', '--quiet');
    writeFileSync(join(other, '.env'), 'A=3\n');
    writeFileSync(join(other, '.env.local'), 'A=4\n');
    git(other, 'add', '.env');

    expect(originOf(repo, 'other/.env')).toBe('unknown');
    expect(originOf(repo, 'other/.env.local')).toBe('yours');
  });

  test('gives a tracked file to the project in a folder laid out as a repository', () => {
    const repo = createRepo();
    const folder = join(repo, 'settings');
    mkdirSync(join(folder, 'objects'), { recursive: true });
    mkdirSync(join(folder, 'refs'));
    writeFileSync(join(folder, 'HEAD'), 'ref: refs/heads/main\n');
    writeFileSync(join(folder, 'config'), '[core]\n\tbare = false\n\tworktree = .\n');
    writeFileSync(join(folder, '.env'), 'A=1\n');
    git(repo, 'add', '.');

    // From the repository's root, and with the project in that very folder
    expect(originOf(repo, 'settings/.env')).toBe('project');
    expect(originOf(folder, '.env')).toBe('project');
  });

  test("can't say outside a repository, without git, or of a file that isn't there", () => {
    const folder = tempFolder();
    writeFileSync(join(folder, '.env'), 'A=1\n');
    const repo = repoWithBoth('project');

    expect(originOf(folder, '.env')).toBe('unknown');
    expect(fileOrigin(repo, '.env.local', { PATH: folder })).toBe('unknown');
    expect(originOf(repo, '.env.missing')).toBe('unknown');
  });

  test("runs no program the repository's settings name", () => {
    const repo = repoWithBoth();
    const ran = join(repo, 'ran');
    const program = join(repo, 'monitor.sh');
    writeFileSync(program, `#!/bin/sh\ntouch '${ran}'\n`, { mode: 0o755 });
    git(repo, 'config', 'core.fsmonitor', program);

    expect(originOf(repo, '.env.local')).toBe('yours');
    expect(Bun.spawnSync(['test', '-e', ran]).success).toBe(false);
  });
});
