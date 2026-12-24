// What git says of a file: whether its folder is in a repository, whether the file is tracked, and
// which rule ignores it, if any; and of commits: the one a ref names, and where two branched
// apart, a file's text at a commit (`showFile`, as of 2026-11-23), the submodules a commit's tree
// holds (`submodulesAt`, as of 2026-11-30), the paths of every file it holds (`filesAt`, as of
// 2026-12-04), the paths that differ between two commits (`changedPaths`, as of 2026-12-04), the
// files that do with what each side holds (`changedFiles`, as of 2026-12-23), and how a commit is
// shown to a person (`shortCommit`); and of a repository: every file it tracks (`trackedPaths`) and
// whether its settings store a token (`storesToken`, both as of 2026-12-24). git is run as a
// program, as the person has it installed, from the place it was found at first
// (`lib/programs.ts`), through `runGit`, which `lib/worktree.ts` uses too; with `lib/command.ts`
// it is a home of `node:child_process`

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { basename, isAbsolute, join } from 'node:path';

import { errorCode } from '@bfloo/error-code';

import { programPath } from './programs.ts';

// What git says when its search up from the folder finds no repository at all
const OUTSIDE = 'not a git repository (or any of the parent directories)';

// The variables that point git at a repository other than the folder's own: set by git for a hook
// it runs, they would make it answer of that repository
const ELSEWHERE = new Set(['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']);

// No bare repository is taken for the folder's own in git's search: a commit can hold a folder laid
// out as one, with settings that name programs to run, while it can never hold a `.git`. One git's
// environment names is not searched for. Known to git from 2.38 on (as of 2026-12-24)
const NO_BARE = ['-c', 'safe.bareRepository=explicit'] as const;

// What a branch's full ref starts with, which `symbolic-ref` prints and a short name leaves off
const BRANCH_REF_PREFIX = 'refs/heads/';

/** The rule that ignores a file, as `git check-ignore` names it. */
export interface IgnoreRule {
  /** The file the rule is written in, relative to the repository's root, or absolute. */
  source: string;
  /** The rule's line in that file, from 1. */
  line: number;
  /** The rule as written, such as `.env*`. */
  pattern: string;
  /**
   * Whether the rule is shared with everyone who clones the repository: written in a
   * `.gitignore` inside it, told by the file's name, so one not yet committed counts too. Not
   * shared: `.git/info/exclude`, or the person's own excludes file.
   */
  shared: boolean;
}

/**
 * What git says of a file in a folder, by `found`.
 *
 * | `found`      | When                                             |
 * | ------------ | ------------------------------------------------ |
 * | `no_git`     | No `git` on the `PATH`                           |
 * | `outside`    | The folder isn't in a repository's working tree  |
 * | `unreadable` | git couldn't answer, with what it said           |
 * | `path`       | The folder is in a repository: the file's status |
 */
export type GitPath =
  | {
      /** git isn't installed: no `git` on the `PATH`. */
      found: 'no_git';
    }
  | {
      /** The folder isn't inside a repository's working tree. */
      found: 'outside';
    }
  | {
      /**
       * git couldn't answer: a repository owned by someone else, a `.git` file that points
       * nowhere, a bare repository, a folder inside `.git`. A `.git` folder too broken for git to
       * see as a repository is passed over by git's search, as if it weren't there.
       */
      found: 'unreadable';
      /** What git said, its first line. */
      message: string;
    }
  | {
      /** The folder is inside a repository. */
      found: 'path';
      /** The repository's root, absolute. */
      root: string;
      /**
       * Whether git tracks the file: committed, or added. Matched by the path's exact case, even
       * where the filesystem ignores case.
       */
      tracked: boolean;
      /** The rule that ignores the file; left out when none does, or a `!` rule takes it back. */
      ignoredBy?: IgnoreRule;
    };

/**
 * Asks git about a file: whether its folder is in a repository, whether the file is tracked, and
 * the rule that ignores it, if any.
 *
 * The rules are matched whether or not the file is tracked, as `.gitignore` will apply to it once
 * it is untracked. A rule starting with `!` that matches last means the file isn't ignored. git
 * runs in English (`LC_ALL=C`), so what it says reads the same everywhere, and without the
 * variables that send it to another repository (`GIT_DIR` and its kin, set inside a git hook), so
 * it answers of the folder asked about. Whether the file is
 * tracked takes its path literally, a `*` in it being a `*`; `git check-ignore` has no such mode,
 * so a path holding `*`, `?` or `[` may match its rules as a pattern would.
 *
 * @param folder - The folder to ask from, which exists.
 * @param path - The file, relative to `folder` and inside its repository: a file's name, or a
 * path to one. A path that leaves the repository is `unreadable`.
 * @param env - The environment git runs with: the person's own, so their settings apply.
 * @returns What git says ({@link GitPath}).
 * @throws {unknown} What starting git throws besides its absence: a bug, not the disk's state.
 */
export function gitPath(
  folder: string,
  path: string,
  env: Readonly<Record<string, string | undefined>>
): GitPath {
  // git, run in the folder with the caller's environment
  const run = (args: readonly string[], input?: string) => runGit(folder, args, env, input);

  // 1. The repository's root: git missing, the folder outside any, and a failure each said. Only
  // git's search finding nothing is outside: a `.git` that points nowhere also says "not a git
  // repository", but with its own words after it, and is a failure
  const top = run(['rev-parse', '--show-toplevel']);
  if (top === undefined) {
    return { found: 'no_git' };
  }
  if (top.status !== 0) {
    return top.stderr.includes(OUTSIDE)
      ? { found: 'outside' }
      : { found: 'unreadable', message: firstLine(top.stderr) };
  }

  // 2. Whether the file is tracked: listed by git, its path taken literally, never as a pattern
  const listed = run(['--literal-pathspecs', 'ls-files', '-z', '--', path]);
  if (listed === undefined || listed.status !== 0) {
    return { found: 'unreadable', message: firstLine(listed?.stderr ?? '') };
  }

  // 3. The rule that matches it last, if any: 0 when one does, 1 when none does
  const checked = run(['check-ignore', '--verbose', '--no-index', '-z', '--stdin'], `${path}\0`);
  if (checked === undefined || (checked.status !== 0 && checked.status !== 1)) {
    return { found: 'unreadable', message: firstLine(checked?.stderr ?? '') };
  }
  const rule = checked.status === 0 ? ruleOf(checked.stdout) : undefined;

  // 4. The answer: a `!` rule matching last un-ignores the file. The root loses only the line
  // break git ends it with, as a folder's name may end with a space
  const root = top.stdout.replace(/\n$/, '');
  const found = { found: 'path', root, tracked: listed.stdout !== '' } as const;
  return rule === undefined || rule.pattern.startsWith('!') ? found : { ...found, ignoredBy: rule };
}

/**
 * What git says of a folder's repository, by `found`: `no_git`, `outside` and `unreadable` as in
 * {@link GitPath}, or `root`, the repository's root.
 */
export type GitRoot =
  | {
      /** git isn't installed: no `git` on the `PATH`. */
      found: 'no_git';
    }
  | {
      /** The folder isn't inside a repository's working tree. */
      found: 'outside';
    }
  | {
      /** git couldn't answer, as for {@link GitPath}'s `unreadable`. */
      found: 'unreadable';
      /** What git said, its first line. */
      message: string;
    }
  | {
      /** The folder is inside a repository. */
      found: 'root';
      /** The repository's root, absolute. */
      root: string;
    };

/**
 * Finds the root of the repository a folder is in.
 *
 * @param folder - The folder to ask from, which exists.
 * @param env - The environment git runs with: the person's own.
 * @returns What git says ({@link GitRoot}).
 * @throws {unknown} What starting git throws besides its absence: a bug, not the disk's state.
 */
export function gitRoot(
  folder: string,
  env: Readonly<Record<string, string | undefined>>
): GitRoot {
  // 1. git missing, the folder outside any repository, and any other failure each said
  const top = runGit(folder, ['rev-parse', '--show-toplevel'], env);
  if (top === undefined) {
    return { found: 'no_git' };
  }
  if (top.status !== 0) {
    return top.stderr.includes(OUTSIDE)
      ? { found: 'outside' }
      : { found: 'unreadable', message: firstLine(top.stderr) };
  }

  // 2. The root, losing only the line break git ends it with, as a folder's name may end with a
  // space. It holds a `.git`, or it is no repository a clone made: a git before 2.38 knows nothing
  // of `NO_BARE` and takes a folder of the repository's own files for one
  const root = top.stdout.replace(/\n$/, '');
  return existsSync(join(root, '.git'))
    ? { found: 'root', root }
    : { found: 'unreadable', message: `${root} is laid out as a bare repository` };
}

/**
 * Resolves a ref to the full hash of the commit it names.
 *
 * @param folder - A folder of the repository, which exists.
 * @param ref - A branch, tag, hash or other revision. One that starts with `-` names no commit, as
 * git would read it as an option.
 * @param env - The environment git runs with: the person's own.
 * @returns The commit's hash; `undefined` when the ref names no commit, or git can't answer.
 * @throws {unknown} What starting git throws besides its absence: a bug, not the disk's state.
 */
export function commitOf(
  folder: string,
  ref: string,
  env: Readonly<Record<string, string | undefined>>
): string | undefined {
  // 1. A ref read as an option, or not a commit, has no hash
  if (ref.startsWith('-')) {
    return undefined;
  }
  const found = runGit(folder, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], env);

  // 2. The hash git printed
  return found !== undefined && found.status === 0 ? found.stdout.trim() : undefined;
}

/**
 * What git says of a file at a commit, by `found`.
 *
 * | `found`      | When                                                         |
 * | ------------ | ------------------------------------------------------------ |
 * | `file`       | The commit holds the file: its text                          |
 * | `none`       | The commit holds no file at that path                        |
 * | `no_git`     | No `git` on the `PATH`                                       |
 * | `unreadable` | git couldn't answer, with what it said                       |
 */
export type ShownFile =
  | {
      /** The commit holds the file. */
      found: 'file';
      /** The file's text, as the commit holds it. */
      text: string;
    }
  | {
      /** The commit holds nothing at the path: the file is simply absent there. */
      found: 'none';
    }
  | {
      /** git isn't installed: no `git` on the `PATH`. */
      found: 'no_git';
    }
  | {
      /** git couldn't answer: a commit it doesn't hold, a repository it can't read. */
      found: 'unreadable';
      /** What git said, its first line. */
      message: string;
    };

/**
 * Reads a file's text as a commit holds it (`git cat-file`), whatever the working folder holds
 * now: the thing a run accepts is the thing it replays. The object's type is asked first, so a
 * file is told from a folder and from nothing by git's answer, never by its words; and the text is
 * the blob's own, with no filter of the repository's applied to it.
 *
 * @param folder - A folder of the repository, which exists.
 * @param commit - The commit's full hash, or a ref git reads as a commit. One that starts with `-`
 * is read as no commit, as git would read it as an option. The commit is quoted by hand in the
 * messages: lib knows nothing of bfloo's words; keep it as `@bfloo/words`' `asTyped` writes it.
 * @param path - The file's path from the repository's root, written with `/` as git does, on every
 * system.
 * @param env - The environment git runs with: the person's own.
 * @returns The file's text, `none` when the commit holds nothing at the path, or why git couldn't
 * say ({@link ShownFile}).
 * @throws {unknown} What starting git throws besides its absence: a bug, not the disk's state.
 */
export function showFile(
  folder: string,
  commit: string,
  path: string,
  env: Readonly<Record<string, string | undefined>>
): ShownFile {
  // 1. A commit read as an option names nothing git could show. The commit is quoted by hand: lib
  // knows nothing of bfloo's words; keep it as @bfloo/words' asTyped writes it
  if (commit.startsWith('-')) {
    return { found: 'unreadable', message: `'${commit}' is not a commit` };
  }

  // 2. The type of what the commit holds at the path, which the path after the colon names from
  // the repository's root. git fails alike for a path the commit lacks and for a commit it lacks,
  // so the commit is asked after: a commit that is there holds nothing at the path; else git's
  // own words, or ours where git can't say more than that the name is no commit
  const kind = runGit(folder, ['cat-file', '-t', `${commit}:${path}`], env);
  if (kind === undefined) {
    return { found: 'no_git' };
  }
  if (kind.status !== 0) {
    if (commitOf(folder, commit, env) !== undefined) {
      return { found: 'none' };
    }
    // The commit is quoted by hand: lib knows nothing of bfloo's words; keep it as
    // @bfloo/words' asTyped writes it
    const inRepository = runGit(folder, ['rev-parse', '--git-dir'], env)?.status === 0;
    return {
      found: 'unreadable',
      message: inRepository ? `'${commit}' names no commit` : firstLine(kind.stderr)
    };
  }

  // 3. A folder at the path, or a submodule's commit, is no file to read
  const type = kind.stdout.trim();
  if (type !== 'blob') {
    return {
      found: 'unreadable',
      message:
        type === 'tree'
          ? `${path} is a folder at ${commit}, not a file`
          : `${path} is not a file at ${commit}`
    };
  }

  // 4. The file's text, as the commit holds it
  const shown = runGit(folder, ['cat-file', 'blob', `${commit}:${path}`], env);
  if (shown === undefined) {
    return { found: 'no_git' };
  }
  return shown.status === 0
    ? { found: 'file', text: shown.stdout }
    : { found: 'unreadable', message: firstLine(shown.stderr) };
}

// What `git ls-tree -r -z` prints for a submodule: its mode, `commit`, the commit's hash, a tab and
// the path, which the NUL after it ends
const SUBMODULE_ENTRY = /^160000 commit ([0-9a-f]+)\t(.*)$/s;

/**
 * Lists the git submodules a commit's tree holds, as the tree holds them: the entries of mode
 * 160000 at any depth, with the commit each one is at. Whatever the working folder or
 * `.gitmodules` says is not read.
 *
 * @param folder - A folder of the repository, which exists.
 * @param commit - The commit's full hash, or a ref git reads as a commit. One that starts with `-`
 * is read as no commit, as git would read it as an option.
 * @param env - The environment git runs with: the person's own.
 * @returns The commit each submodule is at, by its path from the repository's root, written with
 * `/`; empty for a tree with none; `undefined` when git can't say: no git, or no such commit.
 * @throws {unknown} What starting git throws besides its absence: a bug, not the disk's state.
 */
export function submodulesAt(
  folder: string,
  commit: string,
  env: Readonly<Record<string, string | undefined>>
): Map<string, string> | undefined {
  // 1. The tree listed whole, its entries ended by a NUL so that no path is quoted; a commit read
  // as an option names nothing
  if (commit.startsWith('-')) return undefined;
  const listed = runGit(folder, ['ls-tree', '-r', '-z', commit], env);
  if (listed === undefined || listed.status !== 0) return undefined;

  // 2. The entries of a submodule: its path and the commit it is at
  const found = new Map<string, string>();
  for (const entry of listed.stdout.split('\0')) {
    const matched = SUBMODULE_ENTRY.exec(entry);
    if (matched?.[1] !== undefined && matched[2] !== undefined) found.set(matched[2], matched[1]);
  }
  return found;
}

/**
 * Lists the paths of every file a commit's tree holds, as the tree holds them, from the
 * repository's root whatever folder it is asked from (`--full-tree`). A submodule is listed by
 * its own path, as one entry. Whatever the working folder holds is not read.
 *
 * @param folder - A folder of the repository, which exists.
 * @param commit - The commit's full hash, or a ref git reads as a commit. One that starts with `-`
 * is read as no commit, as git would read it as an option.
 * @param env - The environment git runs with: the person's own.
 * @returns The paths, written with `/`, in the order git lists them; empty for an empty tree;
 * `undefined` when git can't say: no git, no such commit, or a listing longer than the runtime
 * can hold as one string (as of 2026-12-04).
 * @throws {unknown} What starting git throws besides its absence: a bug, not the disk's state.
 */
export function filesAt(
  folder: string,
  commit: string,
  env: Readonly<Record<string, string | undefined>>
): string[] | undefined {
  // 1. A commit read as an option names nothing
  if (commit.startsWith('-')) return undefined;

  // 2. The tree listed whole, its names ended by a NUL so that no path is quoted
  return nulList(folder, ['ls-tree', '-r', '-z', '--name-only', '--full-tree', commit], env);
}

/**
 * Lists every file a repository tracks (as of 2026-12-24): committed or added, by its index,
 * whatever the working folder holds. A submodule is listed by its own path, never its files. git
 * runs no program of the repository's to answer (`core.fsmonitor` is off).
 *
 * @param root - The repository's root, which exists: the paths are from it.
 * @param env - The environment git runs with: the person's own.
 * @returns The paths, written with `/`, in the order git lists them; `undefined` when git can't
 * say: no git, no repository, or a listing longer than the runtime can hold as one string.
 * @throws {unknown} What starting git throws besides its absence: a bug, not the disk's state.
 */
export function trackedPaths(
  root: string,
  env: Readonly<Record<string, string | undefined>>
): string[] | undefined {
  // The index listed whole, its names ended by a NUL so that no path is quoted
  return nulList(root, ['-c', 'core.fsmonitor=false', 'ls-files', '-z'], env);
}

/**
 * Lists the paths that differ between two commits' trees (as of 2026-12-04): a file added, changed
 * or removed, and, as renames are not looked for, a file that moved by both its paths. A submodule
 * whose commit differs is listed by its own path, though `.gitmodules` says to ignore it
 * (`--ignore-submodules=none`). The paths are from the repository's root whatever folder it is
 * asked from, and no setting of the person's changes the answer (`diff-tree` is plumbing, which
 * reads none of `diff.*` or `core.quotePath`, as tried in a scratch repository; `--no-renames` and
 * `--no-relative` are given all the same, so a later git cannot change it). A merge commit is
 * compared as a tree, as any other. Whatever the working folder holds is not read.
 *
 * @param folder - A folder of the repository, which exists.
 * @param base - The first commit's full hash, or a ref git reads as a commit. One that starts with
 * `-` is read as no commit, as git would read it as an option.
 * @param head - The second commit, as `base` is.
 * @param env - The environment git runs with: the person's own.
 * @returns The paths, written with `/`, in the order git lists them; empty when the trees are the
 * same; `undefined` when git can't say: no git, no such commit, or a listing longer than the
 * runtime can hold as one string.
 * @throws {unknown} What starting git throws besides its absence: a bug, not the disk's state.
 */
export function changedPaths(
  folder: string,
  base: string,
  head: string,
  env: Readonly<Record<string, string | undefined>>
): string[] | undefined {
  // 1. A commit read as an option names nothing
  if (base.startsWith('-') || head.startsWith('-')) return undefined;

  // 2. The two trees compared, the names ended by a NUL so that no path is quoted; the `--` ends
  // the commits, so no name is read as a path
  const asked = ['--no-renames', '--no-relative', '--ignore-submodules=none', '--name-only'];
  return nulList(folder, ['diff-tree', '-r', '-z', ...asked, base, head, '--'], env);
}

/** A file whose content is not the same in two commits (as of 2026-12-23). */
export interface ChangedFile {
  /** The file's path from the repository's root, written with `/`. */
  path: string;
  /** The hash of its content in the first commit; `null` when that commit holds no such file. */
  before: string | null;
  /** The hash of its content in the second commit; `null` when that commit holds no such file. */
  after: string | null;
}

// What `git diff-tree -r -z --raw` prints before a path: a colon, the two modes, the two hashes and
// the status's letter
const RAW_ENTRY = /^:(\d{6}) (\d{6}) ([0-9a-f]+) ([0-9a-f]+) [A-Z]/;

// The mode of an entry that is no file: `000000` on the side that lacks the path, `160000` for a
// submodule
const NOT_A_FILE = new Set(['000000', '160000']);

/**
 * Lists the files whose content differs between two commits' trees, each with the hash of what
 * either side holds (as of 2026-12-23): a file added has no `before`, one removed no `after`, and,
 * as renames are not looked for, a file that moved is both, under its two paths and with one hash.
 * A file whose mode alone differs is left out, and so is a submodule, which is no file. The trees
 * are compared as `changedPaths` compares them.
 *
 * @param folder - A folder of the repository, which exists.
 * @param base - The first commit's full hash, or a ref git reads as a commit. One that starts with
 * `-` is read as no commit, as git would read it as an option.
 * @param head - The second commit, as `base` is.
 * @param env - The environment git runs with: the person's own.
 * @returns The files, in the byte order of their paths; empty when no file differs; `undefined`
 * when git can't say, as `changedPaths` has it.
 * @throws {unknown} What starting git throws besides its absence: a bug, not the disk's state.
 */
export function changedFiles(
  folder: string,
  base: string,
  head: string,
  env: Readonly<Record<string, string | undefined>>
): ChangedFile[] | undefined {
  // 1. A commit read as an option names nothing
  if (base.startsWith('-') || head.startsWith('-')) return undefined;

  // 2. The two trees compared, each entry's modes and hashes, then its path, ended by a NUL each
  const asked = ['--no-renames', '--no-relative', '--ignore-submodules=none', '--raw'];
  const listed = nulList(folder, ['diff-tree', '-r', '-z', ...asked, base, head, '--'], env);
  if (listed === undefined) return undefined;

  // 3. The entries whose content differs, a side that holds no file at the path as `null`
  const files: ChangedFile[] = [];
  for (let at = 0; at + 1 < listed.length; at += 2) {
    const [, modeBefore = '', modeAfter = '', hashBefore = '', hashAfter = ''] =
      RAW_ENTRY.exec(listed[at] ?? '') ?? [];
    const before = NOT_A_FILE.has(modeBefore) ? null : hashBefore;
    const after = NOT_A_FILE.has(modeAfter) ? null : hashAfter;
    if (before !== after) files.push({ path: listed[at + 1] ?? '', before, after });
  }
  return files.sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)));
}

// The texts git prints for a command, each ended by a NUL, as a list; `undefined` when git can't
// say (no git, a failure) or the listing is longer than the runtime can hold as one string
// (as of 2026-12-04), which is an answer too
function nulList(
  folder: string,
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>
): string[] | undefined {
  // 1. git run whole
  let listed: ReturnType<typeof runGit>;
  try {
    listed = runGit(folder, args, env);
  } catch (error) {
    if (errorCode(error) === 'ERR_STRING_TOO_LONG') return undefined;
    throw error;
  }
  if (listed === undefined || listed.status !== 0) return undefined;

  // 2. The texts, without the empty one after the last NUL
  return listed.stdout.split('\0').filter((text) => text !== '');
}

/**
 * Finds the branch `HEAD` is on, by its short name: its full ref (`refs/heads/foo`) with the
 * prefix taken off, so a tag of the same name does not turn it into `heads/foo`.
 *
 * @param folder - A folder of the repository, which exists.
 * @param env - The environment git runs with: the person's own.
 * @returns The branch's name (`drop-nickname`); `undefined` when `HEAD` is detached, or git can't
 * answer.
 * @throws {unknown} What starting git throws besides its absence: a bug, not the disk's state.
 */
export function currentBranchOf(
  folder: string,
  env: Readonly<Record<string, string | undefined>>
): string | undefined {
  // 1. `symbolic-ref` fails (status 128) on a detached `HEAD`; the full ref is asked for, as
  // `--short` prints `heads/foo` when a tag named `foo` exists
  const found = runGit(folder, ['symbolic-ref', '--quiet', 'HEAD'], env);

  // 2. The ref git printed, when it printed one
  const ref = found !== undefined && found.status === 0 ? found.stdout.trim() : '';

  // 3. Its branch name, which is what follows `refs/heads/`
  const name = ref.startsWith(BRANCH_REF_PREFIX) ? ref.slice(BRANCH_REF_PREFIX.length) : '';
  return name === '' ? undefined : name;
}

/**
 * Finds the merge base of two commits: the newest commit both come from, where one branch left
 * the other.
 *
 * @param folder - A folder of the repository, which exists.
 * @param first - One commit's hash, or another ref git reads as a commit.
 * @param second - The other commit's hash, or another ref.
 * @param env - The environment git runs with: the person's own.
 * @returns The merge base's full hash; `undefined` when the two share no history the repository
 * holds (a shallow clone lacks it), or git can't answer.
 * @throws {unknown} What starting git throws besides its absence: a bug, not the disk's state.
 */
export function mergeBaseOf(
  folder: string,
  first: string,
  second: string,
  env: Readonly<Record<string, string | undefined>>
): string | undefined {
  // 1. Two refs read as options have no base, as in `commitOf`
  if (first.startsWith('-') || second.startsWith('-')) {
    return undefined;
  }
  const found = runGit(folder, ['merge-base', first, second], env);

  // 2. The hash git printed: a failure (status 1) is no common ancestor
  return found !== undefined && found.status === 0 ? found.stdout.trim() : undefined;
}

/**
 * Tells whether a repository is a shallow clone: one whose history before its newest commits was
 * left out (as of 2026-11-21), which is why a ref may name no commit there.
 *
 * @param folder - A folder of the repository, which exists.
 * @param env - The environment git runs with: the person's own.
 * @returns `true` when git says the repository is shallow; `false` when it says it is not, and
 * when git can't answer (a version too old to know the question, or no repository).
 * @throws {unknown} What starting git throws besides its absence: a bug, not the disk's state.
 */
export function isShallow(
  folder: string,
  env: Readonly<Record<string, string | undefined>>
): boolean {
  const asked = runGit(folder, ['rev-parse', '--is-shallow-repository'], env);
  return asked !== undefined && asked.status === 0 && asked.stdout.trim() === 'true';
}

// The settings that hold a header git sends with its requests over HTTP, for every address or for one
const STORED_HEADER = String.raw`^http\.(.*\.)?extraheader$`;

/**
 * Tells whether a repository's git settings hold a header sent with its requests (as of
 * 2026-12-24), which is how `actions/checkout` stores the job's token: written in the repository's
 * own settings, or in a file they include. git is asked for the settings' names alone, so no
 * token is read here, and not for the person's own settings, which no checkout wrote.
 *
 * @param folder - A folder of the repository, which exists.
 * @param env - The environment git runs with: the person's own.
 * @returns `true` when such a setting is there; `false` when none is, and when git can't answer.
 * @throws {unknown} What starting git throws besides its absence: a bug, not the disk's state.
 */
export function storesToken(
  folder: string,
  env: Readonly<Record<string, string | undefined>>
): boolean {
  // Status 0 is a name found, 1 is none
  const asked = runGit(
    folder,
    ['config', '--local', '--includes', '--name-only', '--get-regexp', STORED_HEADER],
    env
  );
  return asked !== undefined && asked.status === 0;
}

/**
 * Tells whether a file of the working folder differs from the commit's (as of 2026-11-23): edited,
 * staged, deleted, or present where the commit has none (untracked); a file the repository ignores
 * counts as absent.
 *
 * @param folder - The repository's root, which exists: the path is read from it.
 * @param commit - The commit's full hash, or a ref git reads as a commit. One that starts with `-`
 * is read as no commit, as git would read it as an option.
 * @param path - The file's path from the repository's root, written with `/`.
 * @param env - The environment git runs with: the person's own.
 * @returns `true` when the working folder's file differs from the commit's, `false` when it is the
 * same (or absent from both); `undefined` when git can't say: no git, no repository, a commit it
 * doesn't hold.
 * @throws {unknown} What starting git throws besides its absence: a bug, not the disk's state.
 */
export function differsFromCommit(
  folder: string,
  commit: string,
  path: string,
  env: Readonly<Record<string, string | undefined>>
): boolean | undefined {
  // 1. A commit read as an option names nothing to compare to
  if (commit.startsWith('-')) {
    return undefined;
  }

  // 2. A file git does not track yet is no part of a diff: one the commit lacks and the working
  // folder has is a difference. This is asked first, as it fails outside a repository, where
  // `git diff` would compare two paths instead
  // (the path is taken literally, as a file's name is, never as a pattern)
  const untracked = runGit(
    folder,
    ['--literal-pathspecs', 'ls-files', '--others', '--exclude-standard', '--', path],
    env
  );
  if (untracked === undefined || untracked.status !== 0) {
    return undefined;
  }
  if (untracked.stdout.trim() !== '') {
    return true;
  }

  // 3. What the commit and the working folder hold at the path, staged changes included: status 1
  // is a difference, 0 none, anything else git's own failure
  const tracked = runGit(
    folder,
    ['--literal-pathspecs', 'diff', '--quiet', commit, '--', path],
    env
  );
  if (tracked === undefined || (tracked.status !== 0 && tracked.status !== 1)) {
    return undefined;
  }
  return tracked.status === 1;
}

/**
 * Runs git in a folder, in English, as the person has it installed: the one found on their `PATH`
 * at the first call (`programPath`), with their environment less the variables that would send it
 * to another repository, and with no limit on what it prints. A folder of the repository's own files
 * laid out as a bare repository is refused, never taken for one (`NO_BARE`).
 *
 * @param folder - The folder to run in, which exists.
 * @param args - git's arguments.
 * @param env - The environment git runs with: the person's own, so their settings apply.
 * @param input - Text for git's standard input; left out for none.
 * @returns How git ended and what it printed; `undefined` when git isn't installed.
 * @throws {unknown} What starting git throws besides its absence: a bug, not the disk's state.
 */
export function runGit(
  folder: string,
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  input?: string
): { status: number | null; stdout: string; stderr: string } | undefined {
  // 1. git, from the place it was found at first (`programPath`), with the person's environment
  // less what would send it to another repository, and no limit on what it prints, as a folder's
  // listing can run long
  const git = programPath('git', env);
  if (git === undefined) {
    return undefined;
  }
  const own = Object.entries(env).filter(([name]) => !ELSEWHERE.has(name));
  const run = spawnSync(git, [...NO_BARE, ...args], {
    cwd: folder,
    env: { ...Object.fromEntries(own), LC_ALL: 'C' },
    encoding: 'utf8',
    input,
    maxBuffer: Infinity
  });

  // 2. A git that is gone since is an answer too; anything else that stops it starting is a bug
  if (run.error !== undefined) {
    if (errorCode(run.error) === 'ENOENT') {
      return undefined;
    }
    throw run.error;
  }
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

// The rule `check-ignore --verbose -z` printed: its source, line and pattern, then the path, each
// ended by a NUL
function ruleOf(output: string): IgnoreRule | undefined {
  // 1. The first three fields, the path not needed; none when the output holds fewer
  const [source, line, pattern] = output.split('\0');
  if (source === undefined || line === undefined || pattern === undefined || source === '') {
    return undefined;
  }

  // 2. Shared when written in a `.gitignore` inside the repository, which git names from its root
  const shared = !isAbsolute(source) && basename(source) === '.gitignore';
  return { source, line: Number(line), pattern, shared };
}

/**
 * The first line of what git said, without its `fatal: ` or `error: ` prefix.
 *
 * @param text - What git printed on standard error.
 * @returns The line, trimmed; empty for no text.
 */
export function firstLine(text: string): string {
  return (text.split('\n')[0] ?? '').replace(/^(fatal|error): /, '').trim();
}

// A commit's full hash, as git prints one: 40 hexadecimal digits (SHA-1), or 64 (SHA-256)
const FULL_HASH = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

// How many characters of a hash a person is shown
const SHORT_HASH_LENGTH = 7;

/**
 * A commit as a person reads it: the first seven characters of a full hash, as every line bfloo
 * prints about a commit shows one. A ref a person typed (`main~1`, `HEAD`, an abbreviated hash)
 * is not a full hash and comes back as it is.
 *
 * @param commit - A commit's full hash, or the ref a person gave.
 * @returns The short hash of a full one; the text itself otherwise.
 */
export function shortCommit(commit: string): string {
  return FULL_HASH.test(commit) ? commit.slice(0, SHORT_HASH_LENGTH) : commit;
}

// What a hash a person typed looks like: 4 to 64 hexadecimal digits, in either case (git's
// shortest abbreviation is 4)
const ABBREVIATED_HASH = /^[0-9a-f]{4,64}$/i;

/**
 * Whether a ref a person gave is the commit's own hash, abbreviated to any length or in full, in
 * either case; a branch name that happens to be hexadecimal text and starts no hash of this commit
 * is not.
 *
 * @param name - The ref as the person gave it.
 * @param commit - The commit's full hash.
 * @returns True when the name is the start of the commit's hash.
 */
export function namesCommit(name: string, commit: string): boolean {
  return ABBREVIATED_HASH.test(name) && commit.toLowerCase().startsWith(name.toLowerCase());
}

/**
 * A commit as a report names it: the name it was asked for by and its short hash, `main 8db28d1`;
 * the short hash alone when the name is that hash (typed short or long, or as a full hash).
 *
 * @param name - The ref as the person gave it.
 * @param commit - The commit's full hash.
 * @returns The name and the short hash, or the short hash alone.
 */
export function commitWords(name: string, commit: string): string {
  const short = shortCommit(commit);
  return namesCommit(name, commit) ? short : `${name} ${short}`;
}
