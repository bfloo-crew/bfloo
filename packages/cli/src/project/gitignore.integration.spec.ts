// `ignoreStatus` and `ignoreFiles` in throwaway repositories: what git says of a project's file,
// and the project's `.gitignore` given its lines, its own rules still working after, whatever
// state the file was in

import { describe, expect, test } from 'bun:test';
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createRepo, git, gitEnvironment, tempFolder } from '@bfloo/test-harness';

import { asPath, say } from '../lib/utils/words.ts';
import { ignoreFiles, ignoreStatus } from './gitignore.ts';

// A repository whose files hold these texts, by their paths from its root
function repoWith(files: Readonly<Record<string, string>>): string {
  const repo = createRepo();
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(repo, path, '..'), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
  return repo;
}

// Whether git keeps each file out of a repository, by its path
function keptOut(repo: string, ...files: string[]): Record<string, string> {
  return Object.fromEntries(
    files.map((file) => {
      const status = ignoreStatus(repo, file, gitEnvironment());
      return [file, status.found === 'repository' ? status.ignored : status.found];
    })
  );
}

// The project's .gitignore, as text
const gitignoreOf = (repo: string) => readFileSync(join(repo, '.gitignore'), 'utf8');

describe('ignoreStatus', () => {
  test('says a file no rule keeps out, in the repository', () => {
    const repo = repoWith({ '.env': 'A=1\n' });

    expect(ignoreStatus(repo, '.env', gitEnvironment())).toEqual({
      found: 'repository',
      repository: repo,
      tracked: false,
      ignored: 'no'
    });
  });

  test("says a .gitignore's rule keeps a file out everywhere, naming the rule", () => {
    const repo = repoWith({ '.gitignore': '.env*\n' });

    expect(ignoreStatus(repo, '.env.local', gitEnvironment())).toEqual({
      found: 'repository',
      repository: repo,
      tracked: false,
      ignored: 'everywhere',
      rule: '.env* (.gitignore)'
    });
  });

  test('says a rule in .git/info/exclude keeps a file out on this machine only', () => {
    const repo = repoWith({ '.git/info/exclude': '.env\n' });

    expect(ignoreStatus(repo, '.env', gitEnvironment())).toMatchObject({ ignored: 'here_only' });
  });

  test('says git tracks a file committed before', () => {
    const repo = repoWith({ '.env': 'A=1\n' });
    git(repo, 'add', '.env');

    expect(ignoreStatus(repo, '.env', gitEnvironment())).toMatchObject({ tracked: true });
  });

  test.each([
    {
      case: 'outside any repository',
      folder: () => tempFolder(),
      env: gitEnvironment,
      found: { found: 'outside' }
    },
    {
      case: 'without git',
      folder: () => tempFolder(),
      env: () => ({ PATH: tempFolder() }),
      found: { found: 'no_git' }
    }
  ])('says so $case', ({ folder, env, found }) => {
    expect(ignoreStatus(folder(), '.env', env())).toEqual(found);
  });
});

describe('ignoreFiles', () => {
  test('makes a .gitignore with the lines when there is none', () => {
    const repo = createRepo();

    const edit = ignoreFiles(repo, ['.env.local', '.env']);

    expect(edit).toEqual({ created: true });
    expect(gitignoreOf(repo)).toBe('.env.local\n.env\n');
    expect(keptOut(repo, '.env.local', '.env')).toEqual({
      '.env.local': 'everywhere',
      '.env': 'everywhere'
    });
  });

  test('adds a line break first to a file that ends without one, its last rule still working', () => {
    const repo = repoWith({ '.gitignore': 'node_modules\n.env' });

    const edit = ignoreFiles(repo, ['.env.local']);

    expect(edit).toEqual({ created: false });
    expect(gitignoreOf(repo)).toBe('node_modules\n.env\n.env.local\n');
    expect(keptOut(repo, '.env', '.env.local')).toEqual({
      '.env': 'everywhere',
      '.env.local': 'everywhere'
    });
  });

  test('adds a line after a comment that ends the file, so the line is a rule', () => {
    const repo = repoWith({ '.gitignore': 'dist\n# local files' });

    ignoreFiles(repo, ['.env.local']);

    expect(gitignoreOf(repo)).toBe('dist\n# local files\n.env.local\n');
    expect(keptOut(repo, '.env.local')).toEqual({ '.env.local': 'everywhere' });
  });

  test('ends the lines as a file whose lines end with \\r\\n ends them', () => {
    const repo = repoWith({ '.gitignore': 'dist\r\nnode_modules\r\n' });

    ignoreFiles(repo, ['.env.local']);

    expect(gitignoreOf(repo)).toBe('dist\r\nnode_modules\r\n.env.local\r\n');
  });

  test('adds to an empty .gitignore', () => {
    const repo = repoWith({ '.gitignore': '' });

    ignoreFiles(repo, ['.env']);

    expect(gitignoreOf(repo)).toBe('.env\n');
  });

  test('keeps a file out that an earlier ! rule took back', () => {
    const repo = repoWith({ '.gitignore': '.env*\n!.env.local\n' });

    ignoreFiles(repo, ['.env.local']);

    expect(keptOut(repo, '.env.local')).toEqual({ '.env.local': 'everywhere' });
  });

  test('leaves a .gitignore that is a symbolic link alone, and what it points at', () => {
    const repo = repoWith({ 'elsewhere.txt': 'mine\n' });
    symlinkSync(join(repo, 'elsewhere.txt'), join(repo, '.gitignore'));

    const edit = ignoreFiles(repo, ['.env']);

    expect(edit).toEqual({
      problem: say`${asPath('.gitignore')} is a symbolic link, which git doesn't read.`
    });
    expect(readFileSync(join(repo, 'elsewhere.txt'), 'utf8')).toBe('mine\n');
  });

  test('leaves a .gitignore that is a folder alone', () => {
    const repo = createRepo();
    mkdirSync(join(repo, '.gitignore'));

    expect(ignoreFiles(repo, ['.env'])).toEqual({
      problem: say`${asPath('.gitignore')} here isn't a file.`
    });
  });

  test("gives a project in a repository's subfolder its own .gitignore", () => {
    const repo = repoWith({ '.gitignore': 'dist\n', 'apps/api/package.json': '{}\n' });
    const root = join(repo, 'apps', 'api');

    ignoreFiles(root, ['.env.local']);

    expect({
      top: gitignoreOf(repo),
      project: gitignoreOf(root),
      kept: keptOut(root, '.env.local')
    }).toEqual({ top: 'dist\n', project: '.env.local\n', kept: { '.env.local': 'everywhere' } });
  });
});
