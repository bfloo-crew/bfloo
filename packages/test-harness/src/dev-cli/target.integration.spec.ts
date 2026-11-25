// A target checked against real folders and a real git, and the target `use` keeps on disk: a
// checkout's root, what is not one, a ref's kind and the commit it names, a ref that is not there,
// a kept folder that vanished, and that checking writes nothing

import { describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import { join } from 'node:path';

import { createRepo, git, gitEnvironment } from '../git.ts';
import { tempFolder } from '../temp-folder.ts';
import { checkoutRepo } from './checkout.fixtures.ts';
import { checkTarget, forgetTarget, keepTarget, readKept } from './target.ts';
import type { Target } from './types.ts';

// The environment git gets: none of the developer's settings
const ENV = gitEnvironment();

// A folder target, as `locate` makes it
function folder(path: string, typed = path): Target {
  return { kind: 'folder', folder: path, typed };
}

// A ref target
function ref(name: string): Target {
  return { kind: 'ref', ref: name };
}

// The commit a repository is at, in full
function head(repo: string): string {
  return git(repo, 'rev-parse', 'HEAD').trim();
}

describe('checkTarget, for a folder', () => {
  test('takes the root of a checkout, on its branch, with its head, with nothing changed', () => {
    const repo = checkoutRepo();

    expect(checkTarget(folder(repo), { repository: repo, kept: false }, ENV)).toEqual({
      checked: {
        kind: 'folder',
        folder: repo,
        branch: 'main',
        head: head(repo).slice(0, 7),
        changed: false
      }
    });
  });

  test('says a new file is a change', () => {
    const repo = checkoutRepo();
    writeFileSync(join(repo, 'new.ts'), 'x\n');

    expect(checkTarget(folder(repo), { repository: repo, kept: false }, ENV)).toEqual({
      checked: expect.objectContaining({ changed: true })
    });
  });

  test('says an edit is a change', () => {
    const repo = checkoutRepo();
    writeFileSync(join(repo, 'package.json'), '{"name":"bfloo-workspace","x":1}\n');

    expect(checkTarget(folder(repo), { repository: repo, kept: false }, ENV)).toEqual({
      checked: expect.objectContaining({ changed: true })
    });
  });

  test('leaves the branch out when the head is detached', () => {
    const repo = checkoutRepo();
    git(repo, 'checkout', '--quiet', '--detach');

    expect(checkTarget(folder(repo), { repository: repo, kept: false }, ENV)).toEqual({
      checked: { kind: 'folder', folder: repo, head: head(repo).slice(0, 7), changed: false }
    });
  });

  test('refuses a folder inside a checkout, as typed', () => {
    const repo = checkoutRepo();

    expect(
      checkTarget(
        folder(join(repo, 'packages'), './packages'),
        { repository: repo, kept: false },
        ENV
      )
    ).toEqual({ problem: { kind: 'not-a-checkout', typed: './packages' } });
  });

  test('refuses a folder whose package.json is another project', () => {
    // A checkout in every way but its name, so only the name can refuse it
    const repo = checkoutRepo();
    writeFileSync(join(repo, 'package.json'), '{"name":"other"}\n');

    expect(checkTarget(folder(repo, './other'), { repository: repo, kept: false }, ENV)).toEqual({
      problem: { kind: 'not-a-checkout', typed: './other' }
    });
  });

  test('refuses a folder whose package.json is not JSON', () => {
    const repo = createRepo();
    writeFileSync(join(repo, 'package.json'), 'not json');

    expect(checkTarget(folder(repo, './broken'), { repository: repo, kept: false }, ENV)).toEqual({
      problem: { kind: 'not-a-checkout', typed: './broken' }
    });
  });

  test('refuses a workspace folder that has no build script', () => {
    const repo = createRepo();
    writeFileSync(join(repo, 'package.json'), '{"name":"bfloo-workspace"}\n');

    expect(checkTarget(folder(repo, './old'), { repository: repo, kept: false }, ENV)).toEqual({
      problem: { kind: 'not-a-checkout', typed: './old' }
    });
  });

  test('refuses a folder that is not there when it was just typed', () => {
    const repo = checkoutRepo();
    const missing = join(tempFolder(), 'missing');

    expect(
      checkTarget(folder(missing, './missing'), { repository: repo, kept: false }, ENV)
    ).toEqual({
      problem: { kind: 'not-a-checkout', typed: './missing' }
    });
  });

  test('says a kept folder that is not there any more is gone', () => {
    const repo = checkoutRepo();
    const missing = join(tempFolder(), 'missing');

    expect(checkTarget(folder(missing), { repository: repo, kept: true }, ENV)).toEqual({
      problem: { kind: 'gone', folder: missing }
    });
  });

  test('refuses a copy of a checkout that is no git repository of its own', () => {
    const outer = checkoutRepo();
    const copy = join(outer, 'copy');
    mkdirSync(join(copy, 'packages', 'cli', 'scripts'), { recursive: true });
    writeFileSync(join(copy, 'package.json'), '{"name":"bfloo-workspace"}\n');
    writeFileSync(join(copy, 'packages', 'cli', 'scripts', 'build.ts'), '// the build\n');

    expect(checkTarget(folder(copy), { repository: outer, kept: false }, ENV)).toEqual({
      problem: {
        kind: 'git',
        where: copy,
        output: ['This folder is not the root of a git repository.']
      }
    });
  });

  test('says what git said for a checkout that is not a git repository at all', () => {
    const repo = createRepo();
    mkdirSync(join(repo, 'packages', 'cli', 'scripts'), { recursive: true });
    writeFileSync(join(repo, 'package.json'), '{"name":"bfloo-workspace"}\n');
    writeFileSync(join(repo, 'packages', 'cli', 'scripts', 'build.ts'), '// the build\n');
    rmSync(join(repo, '.git'), { recursive: true });

    expect(checkTarget(folder(repo), { repository: repo, kept: false }, ENV)).toEqual({
      problem: {
        kind: 'git',
        where: repo,
        output: [expect.stringMatching(/not a git repository/)]
      }
    });
  });

  test('writes nothing in the folder: its index keeps its date', () => {
    const repo = checkoutRepo();
    writeFileSync(join(repo, 'new.ts'), 'x\n');
    const before = statSync(join(repo, '.git', 'index')).mtimeMs;

    checkTarget(folder(repo), { repository: repo, kept: false }, ENV);

    expect(statSync(join(repo, '.git', 'index')).mtimeMs).toBe(before);
  });
});

describe('checkTarget, for a ref', () => {
  test('takes a branch, and the commit it names now', () => {
    const repo = checkoutRepo();

    expect(checkTarget(ref('main'), { repository: repo, kept: false }, ENV)).toEqual({
      checked: { kind: 'ref', ref: 'main', what: 'branch', commit: head(repo) }
    });
  });

  test('follows a branch as it moves', () => {
    const repo = checkoutRepo();
    git(repo, 'commit', '--quiet', '--allow-empty', '--message', 'second');

    expect(checkTarget(ref('main'), { repository: repo, kept: false }, ENV)).toEqual({
      checked: { kind: 'ref', ref: 'main', what: 'branch', commit: head(repo) }
    });
  });

  test('takes a branch with a slash in its name', () => {
    const repo = checkoutRepo();
    git(repo, 'branch', 'feat/gate');

    expect(checkTarget(ref('feat/gate'), { repository: repo, kept: false }, ENV)).toEqual({
      checked: { kind: 'ref', ref: 'feat/gate', what: 'branch', commit: head(repo) }
    });
  });

  test('takes a remote branch the repository already has as a branch', () => {
    const repo = checkoutRepo();
    git(repo, 'update-ref', 'refs/remotes/origin/feat', head(repo));

    expect(checkTarget(ref('origin/feat'), { repository: repo, kept: false }, ENV)).toEqual({
      checked: { kind: 'ref', ref: 'origin/feat', what: 'branch', commit: head(repo) }
    });
  });

  test('takes a tag', () => {
    const repo = checkoutRepo();
    git(repo, 'tag', 'v1.0.0');

    expect(checkTarget(ref('v1.0.0'), { repository: repo, kept: false }, ENV)).toEqual({
      checked: { kind: 'ref', ref: 'v1.0.0', what: 'tag', commit: head(repo) }
    });
  });

  test('takes a full commit hash, and a short one, as a commit', () => {
    const repo = checkoutRepo();
    const full = head(repo);

    expect([
      checkTarget(ref(full), { repository: repo, kept: false }, ENV),
      checkTarget(ref(full.slice(0, 7)), { repository: repo, kept: false }, ENV)
    ]).toEqual([
      { checked: { kind: 'ref', ref: full, what: 'commit', commit: full } },
      { checked: { kind: 'ref', ref: full.slice(0, 7), what: 'commit', commit: full } }
    ]);
  });

  test('takes another way to name a commit as a plain ref', () => {
    const repo = checkoutRepo();
    git(repo, 'commit', '--quiet', '--allow-empty', '--message', 'second');
    const first = git(repo, 'rev-parse', 'HEAD~1').trim();

    expect(checkTarget(ref('main~1'), { repository: repo, kept: false }, ENV)).toEqual({
      checked: { kind: 'ref', ref: 'main~1', what: 'ref', commit: first }
    });
  });

  test('refuses a ref the repository does not have, naming the repository', () => {
    const repo = checkoutRepo();

    expect(checkTarget(ref('feat/new'), { repository: repo, kept: false }, ENV)).toEqual({
      problem: { kind: 'unknown-ref', ref: 'feat/new', repository: repo }
    });
  });

  test('refuses a ref that starts with a dash instead of reading it as a flag', () => {
    const repo = checkoutRepo();

    expect(checkTarget(ref('--version'), { repository: repo, kept: false }, ENV)).toEqual({
      problem: { kind: 'unknown-ref', ref: '--version', repository: repo }
    });
  });

  test('says what git said when the repository is not one', () => {
    const notRepo = tempFolder();

    expect(checkTarget(ref('main'), { repository: notRepo, kept: false }, ENV)).toEqual({
      problem: {
        kind: 'git',
        where: notRepo,
        output: [expect.stringMatching(/not a git repository/)]
      }
    });
  });

  test('never fetches: a branch only a remote has stays unknown', () => {
    const origin = checkoutRepo();
    git(origin, 'branch', 'only-there');
    const clone = join(tempFolder(), 'clone');
    git(origin, 'clone', '--quiet', '--no-local', origin, clone);
    git(origin, 'branch', 'newer');

    expect(checkTarget(ref('origin/newer'), { repository: clone, kept: false }, ENV)).toEqual({
      problem: { kind: 'unknown-ref', ref: 'origin/newer', repository: clone }
    });
  });
});

describe('keepTarget, readKept and forgetTarget', () => {
  test('read back a folder as it was kept', () => {
    const config = join(tempFolder(), 'bfloo-dev');

    keepTarget(config, folder('/opt/bfloo'));

    expect(readKept(config)).toEqual({ kind: 'folder', folder: '/opt/bfloo', typed: '/opt/bfloo' });
  });

  test('read back a ref as it was kept', () => {
    const config = join(tempFolder(), 'bfloo-dev');

    keepTarget(config, ref('feat/gate'));

    expect(readKept(config)).toEqual({ kind: 'ref', ref: 'feat/gate' });
  });

  test('keep the new target when one is kept over another', () => {
    const config = join(tempFolder(), 'bfloo-dev');
    keepTarget(config, ref('main'));

    keepTarget(config, folder('/opt/bfloo'));

    expect(readKept(config)).toEqual({ kind: 'folder', folder: '/opt/bfloo', typed: '/opt/bfloo' });
  });

  test('leave nothing but the target in the folder: no temporary file', () => {
    const config = join(tempFolder(), 'bfloo-dev');

    keepTarget(config, ref('main'));

    expect(readdirSync(config)).toEqual(['target']);
  });

  test('read nothing when none was kept', () => {
    expect(readKept(join(tempFolder(), 'bfloo-dev'))).toBeUndefined();
  });

  test('read nothing from an empty file', () => {
    const config = tempFolder();
    writeFileSync(join(config, 'target'), '\n');

    expect(readKept(config)).toBeUndefined();
  });

  test('forget what was kept, so the default applies', () => {
    const config = join(tempFolder(), 'bfloo-dev');
    keepTarget(config, ref('main'));

    forgetTarget(config);

    expect([readKept(config), existsSync(join(config, 'target'))]).toEqual([undefined, false]);
  });

  test('forget nothing without failing when nothing was kept', () => {
    const config = join(tempFolder(), 'bfloo-dev');

    forgetTarget(config);

    expect(readKept(config)).toBeUndefined();
  });

  test('write a line with the target in it', () => {
    const config = join(tempFolder(), 'bfloo-dev');

    keepTarget(config, ref('feat/gate'));

    expect(readFileSync(join(config, 'target'), 'utf8')).toBe('feat/gate\n');
  });
});
