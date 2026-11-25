// Development only: bfloo-dev's target (src/dev-cli.ts): what a person typed turned into a folder
// or a ref, a target checked against the repository, and the target `use` keeps in the
// configuration folder, written by a temporary file and a rename. Git in a folder is only read

import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import { join, resolve } from 'node:path';

import { shapeOf } from './args.ts';
import { xdgFolder } from './cache.ts';
import {
  BUILD_SCRIPT,
  NAME,
  SHOWN_COMMIT_LENGTH,
  TARGET_FILE,
  WORKSPACE_NAME
} from './constants.ts';
import { readGit } from './fingerprint.ts';
import type { Checked, Env, Problem, RefKind, Target } from './types.ts';

/**
 * Gives the configuration folder: `bfloo-dev` in `$XDG_CONFIG_HOME`, else in `~/.config`.
 *
 * @param env - The environment.
 * @param home - The home folder.
 * @returns The folder, absolute; it may not exist yet.
 */
export function configFolder(env: Env, home: string): string {
  return join(xdgFolder('XDG_CONFIG_HOME', ['.config'], env, home), NAME);
}

/**
 * Turns what a person typed into a target: a ref as it is, a folder as an absolute path, `~`
 * expanded and the rest from the folder the call runs in.
 *
 * @param text - The target, as typed.
 * @param cwd - The folder the call runs in.
 * @param home - The home folder.
 * @returns The target.
 */
export function locate(text: string, cwd: string, home: string): Target {
  // 1. A ref is named as it is
  if (shapeOf(text) === 'ref') {
    return { kind: 'ref', ref: text };
  }

  // 2. A folder from the home folder, or from where the call runs
  const folder = text.startsWith('~/') ? join(home, text.slice(2)) : resolve(cwd, text);
  return { kind: 'folder', folder: resolve(folder), typed: text };
}

/**
 * Reads the target `use` kept.
 *
 * @param config - The configuration folder.
 * @returns The target; or `undefined` when none was kept, so the default applies.
 */
export function readKept(config: string): Target | undefined {
  // 1. Nothing kept: no file, or an empty one
  const file = join(config, TARGET_FILE);
  if (!existsSync(file)) {
    return undefined;
  }
  const text = readFileSync(file, 'utf8').trim();
  if (text === '') {
    return undefined;
  }

  // 2. What was kept is an absolute path or a ref, which its shape tells apart
  return shapeOf(text) === 'folder'
    ? { kind: 'folder', folder: text, typed: text }
    : { kind: 'ref', ref: text };
}

/**
 * Keeps a target: written to a temporary file, then renamed into place, so a call that reads it
 * at the same moment sees the old target or the new one, never half of either.
 *
 * @param config - The configuration folder, made when it is not there.
 * @param target - The target to keep.
 */
export function keepTarget(config: string, target: Target): void {
  mkdirSync(config, { recursive: true });
  const temporary = join(config, `${TARGET_FILE}.${process.pid}.tmp`);
  writeFileSync(temporary, `${target.kind === 'folder' ? target.folder : target.ref}\n`);
  renameSync(temporary, join(config, TARGET_FILE));
}

/**
 * Forgets the kept target, so the default applies.
 *
 * @param config - The configuration folder.
 */
export function forgetTarget(config: string): void {
  rmSync(join(config, TARGET_FILE), { force: true });
}

// A problem from what git said, one line to an entry
function gitProblem(where: string, said: string): Problem {
  return { kind: 'git', where, output: said.split('\n') };
}

// Whether a folder is the root of a checkout of this repository: its package.json names the
// workspace, and it holds the build the binary is made by
function isCheckout(folder: string): boolean {
  try {
    const manifest: unknown = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
    return (
      typeof manifest === 'object' &&
      manifest !== null &&
      'name' in manifest &&
      manifest.name === WORKSPACE_NAME &&
      existsSync(join(folder, BUILD_SCRIPT))
    );
  } catch {
    return false;
  }
}

// Checks a folder target: a checkout, the root of a git work tree, and what git reads of it
function checkFolder(
  target: Extract<Target, { kind: 'folder' }>,
  kept: boolean,
  env: Env
): { checked: Checked } | { problem: Problem } {
  const { folder, typed } = target;

  // 1. A folder that is not there: one `use` kept is gone, one just typed was a mistake
  let isFolder = false;
  try {
    isFolder = statSync(folder).isDirectory();
  } catch {
    // No such folder, or one that can't be read: not a folder here either way
  }
  if (!isFolder) {
    return { problem: kept ? { kind: 'gone', folder } : { kind: 'not-a-checkout', typed } };
  }

  // 2. A folder that is not the root of a checkout of this repository
  if (!isCheckout(folder)) {
    return { problem: { kind: 'not-a-checkout', typed } };
  }

  // 3. Its git work tree's root is the folder itself: the key reads the files git lists from it
  const top = readGit(folder, ['rev-parse', '--show-toplevel'], env);
  if ('problem' in top) {
    return { problem: gitProblem(folder, top.problem) };
  }
  if (realpathSync(top.output.trim()) !== realpathSync(folder)) {
    return { problem: gitProblem(folder, 'This folder is not the root of a git repository.') };
  }

  // 4. Where it stands: its head, its branch (none when the head is detached), and whether git
  // sees changes in it
  const head = readGit(folder, ['rev-parse', 'HEAD'], env);
  if ('problem' in head) {
    return { problem: gitProblem(folder, head.problem) };
  }
  const branch = readGit(folder, ['branch', '--show-current'], env);
  if ('problem' in branch) {
    return { problem: gitProblem(folder, branch.problem) };
  }
  const status = readGit(folder, ['status', '--porcelain'], env);
  if ('problem' in status) {
    return { problem: gitProblem(folder, status.problem) };
  }
  const name = branch.output.trim();
  return {
    checked: {
      kind: 'folder',
      folder,
      ...(name === '' ? {} : { branch: name }),
      head: head.output.trim().slice(0, SHOWN_COMMIT_LENGTH),
      changed: status.output.trim() !== ''
    }
  };
}

// Whether a ref exists under a full name, such as `refs/heads/main`
function hasRef(repository: string, name: string, env: Env): boolean {
  return 'output' in readGit(repository, ['show-ref', '--verify', '--quiet', name], env);
}

// What kind of name a ref is: a branch (a remote's included), a tag, a commit hash, or another
// way to name a commit, such as `main~2`
function refKind(repository: string, ref: string, commit: string, env: Env): RefKind {
  if (
    hasRef(repository, `refs/heads/${ref}`, env) ||
    hasRef(repository, `refs/remotes/${ref}`, env)
  ) {
    return 'branch';
  }
  if (hasRef(repository, `refs/tags/${ref}`, env)) {
    return 'tag';
  }
  return /^[0-9a-f]{4,40}$/i.test(ref) && commit.startsWith(ref.toLowerCase()) ? 'commit' : 'ref';
}

// Checks a ref target: it names a commit of the repository now, never fetching to find one
function checkRef(
  target: Extract<Target, { kind: 'ref' }>,
  repository: string,
  env: Env
): { checked: Checked } | { problem: Problem } {
  // 1. The commit it names; `--end-of-options` so a ref that starts with a dash is a name, not a
  // flag
  const { ref } = target;
  const found = readGit(
    repository,
    ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`],
    env
  );
  if ('problem' in found) {
    // 2. A repository that is no repository is a git problem; one that lacks the ref, an unknown
    const inside = readGit(repository, ['rev-parse', '--git-dir'], env);
    return {
      problem:
        'problem' in inside
          ? gitProblem(repository, inside.problem)
          : { kind: 'unknown-ref', ref, repository }
    };
  }

  // 3. What it is, and the commit it names now
  const commit = found.output.trim();
  return { checked: { kind: 'ref', ref, what: refKind(repository, ref, commit, env), commit } };
}

/**
 * Checks a target before it is kept or built: a folder is the root of a checkout of this
 * repository and of a git work tree; a ref names a commit of the user's repository, never fetched.
 * Git is only read.
 *
 * @param target - The target.
 * @param where - The user's repository, which refs are looked up in, and whether the target was
 * kept by `use` earlier, so a folder that has since vanished is said so.
 * @param env - The environment git gets.
 * @returns What the target stands at now; or `{ problem }` that says why it can't be used.
 */
export function checkTarget(
  target: Target,
  where: { repository: string; kept: boolean },
  env: Env
): { checked: Checked } | { problem: Problem } {
  return target.kind === 'folder'
    ? checkFolder(target, where.kept, env)
    : checkRef(target, where.repository, env);
}
