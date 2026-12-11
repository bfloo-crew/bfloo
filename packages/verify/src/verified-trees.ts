// What `bun run verify` remembers of a run that passed: the tree of the commit it checked, in a
// file of git's own folder, which the pre-push hook reads to push that commit without running the
// checks again. Why, and what the hook skips, is in `.husky/checks/push-skips-verify.sh` and
// CONTRIBUTING.md ("What the git hooks do"). The file is local and written by verify alone; CI
// runs every check again.

import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * The name of the file in git's common folder that holds the trees `verify` passed. It holds one
 * tree hash a line (40 hexadecimal characters, or 64 for a repository of SHA-256 objects), the
 * newest last, at most {@link KEPT_TREES} lines; the hook reads it with `grep -qxF`, so a line is
 * a hash and nothing else.
 */
export const VERIFIED_FILE = 'bfloo-verified';

/** How many trees the file keeps: the newest. */
export const KEPT_TREES = 20;

// The form of a tree hash a line of the file may have
const TREE_HASH = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

/**
 * The working tree at one moment: where `HEAD` was, its tree, and whether anything differed.
 */
export interface TreeLook {
  /** The commit `HEAD` named. */
  head: string;
  /** The tree of that commit, which is what the checks read when the working tree is clean. */
  tree: string;
  /** Whether `git status` printed nothing: no edit, no staged change, no untracked file. */
  clean: boolean;
}

/**
 * What {@link recordPass} did: recorded a tree, left it (the reason is a sentence for a spec or a
 * log, never shown), or could not write.
 */
export type RecordResult =
  | {
      /** The tree that was written to the file. */
      recorded: string;
    }
  | {
      /** Why the run records nothing, as a sentence. */
      skipped: string;
    }
  | {
      /** Why the file could not be written, as a sentence. */
      problem: string;
    };

// Runs git in the repository and says what it printed, or nothing when git failed. It is not
// release-age-check.ts's `git`, which is that script's own and gives the whole run: this one takes
// the root and gives a value. Every `GIT_` variable is left out of what git inherits (a git
// hook's `GIT_DIR` and `GIT_INDEX_FILE` would point it at another repository), so the folder it
// runs in names the repository
function gitOutput(root: string, ...args: string[]): string | undefined {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))
  );
  const run = Bun.spawnSync(['git', '--no-optional-locks', ...args], { cwd: root, env });
  return run.success ? run.stdout.toString().trim() : undefined;
}

/**
 * Looks at the repository's working tree: where `HEAD` is, its tree, and whether it is clean.
 * Untracked files count as a difference, since the checks lint and test them, and a changed
 * submodule does; ignored files do not, whatever the person's `status.showUntrackedFiles` and
 * `diff.ignoreSubmodules` say. A file marked `--skip-worktree` or `--assume-unchanged` hides its
 * edits from git, so from this: a known limit.
 *
 * @param root - The repository's working folder.
 * @returns The look; or `undefined` when git could not say, such as outside a repository or in one
 * with no commit.
 */
export function cleanTree(root: string): TreeLook | undefined {
  // 1. Where HEAD is, its tree, and what differs from it
  const head = gitOutput(root, 'rev-parse', '--verify', 'HEAD');
  const tree = gitOutput(root, 'rev-parse', '--verify', 'HEAD^{tree}');
  const status = gitOutput(
    root,
    'status',
    '--porcelain',
    '--untracked-files=all',
    '--ignore-submodules=none'
  );

  // 2. Any of them failing means nothing can be said
  if (head === undefined || tree === undefined || status === undefined) return undefined;
  return { head, tree, clean: status === '' };
}

/**
 * Says why a run of `verify` is not to be recorded, or that it is: it must have passed whole
 * (every check, none named, not stopped), outside CI, with the working tree clean, at the same
 * commit and tree, when it started and when it ended, so the files it checked are the commit's.
 *
 * @param run - How the run went.
 * @param run.passed - Whether every check passed and the run was not stopped.
 * @param run.names - The check names the call gave; any means a part of the checks ran.
 * @param run.ci - Whether the run was in CI, which records nothing.
 * @param run.before - The tree as the run started, if git could say.
 * @param run.after - The tree as the run ended, if git could say.
 * @returns Why nothing is recorded, as a sentence; or `undefined` when the run is to be recorded.
 */
export function whyNotRecorded(run: {
  passed: boolean;
  names: readonly string[];
  ci: boolean;
  before: TreeLook | undefined;
  after: TreeLook | undefined;
}): string | undefined {
  // Each way a run is not a whole pass of one clean tree, in the order they are told
  if (!run.passed) return 'the run did not pass';
  if (run.names.length > 0) return 'only some checks ran';
  if (run.ci) return 'CI records nothing';
  if (run.before === undefined || run.after === undefined) return 'git could not look at the tree';
  if (!run.before.clean || !run.after.clean) return 'the working tree was not clean';
  if (run.before.head !== run.after.head || run.before.tree !== run.after.tree) {
    return 'HEAD moved during the run';
  }
  return undefined;
}

/**
 * Appends a tree to the file of verified trees, in git's common folder, which every worktree of
 * the clone shares. The tree goes last, once (an earlier line of it is dropped), and only the
 * newest {@link KEPT_TREES} lines stay; a line that is no tree hash is dropped as well. The file
 * is written whole beside itself and renamed over, so a reader never sees half of it; two runs
 * ending together can still lose one line, which only makes a push run the checks.
 *
 * @param root - The repository's working folder, or a linked worktree's.
 * @param tree - The tree to record: a hash the run itself looked at.
 * @returns The tree recorded, as `{ tree }`; or `{ problem }`, one sentence, when git could not
 * say the folder, the tree is no hash, or the file could not be written.
 */
export function recordVerified(root: string, tree: string): { tree: string } | { problem: string } {
  // 1. The tree as a hash, and the folder the file lives in (relative to the working folder when
  // git says it so)
  if (!TREE_HASH.test(tree)) return { problem: `'${tree}' is no tree hash` };
  const folder = gitOutput(root, 'rev-parse', '--git-common-dir');
  if (folder === undefined) {
    return { problem: "git could not say where the repository's common folder is" };
  }
  const file = join(resolve(root, folder), VERIFIED_FILE);
  const temporary = `${file}.${process.pid}.tmp`;

  // 2. The lines the file has, if it has any, without this tree, the newest last, written to a
  // file of its own and renamed over, the temporary one removed when that fails
  try {
    const earlier = existsSync(file)
      ? readFileSync(file, 'utf8')
          .split('\n')
          .filter((line) => TREE_HASH.test(line) && line !== tree)
      : [];
    const kept = [...earlier, tree].slice(-KEPT_TREES);
    writeFileSync(temporary, `${kept.join('\n')}\n`);
    renameSync(temporary, file);
  } catch (error) {
    rmSync(temporary, { force: true });
    return { problem: `${file} could not be written: ${String(error)}` };
  }
  return { tree };
}

/**
 * Ends a run of `verify`: records the tree it passed when the run was a whole pass of a clean tree
 * that did not move, and says what it did. It looks at the tree again itself, so the tree it
 * records is the one it compared with the start.
 *
 * @param root - The repository's working folder.
 * @param run - How the run went.
 * @param run.passed - Whether every check passed and the run was not stopped.
 * @param run.names - The check names the call gave.
 * @param run.ci - Whether the run was in CI.
 * @param run.before - The tree as the run started ({@link cleanTree}, taken then).
 * @returns `{ recorded }` with the tree; `{ skipped }` with the reason a run records nothing; or
 * `{ problem }` when the file could not be written, which changes nothing of the run's verdict.
 */
export function recordPass(
  root: string,
  run: {
    passed: boolean;
    names: readonly string[];
    ci: boolean;
    before: TreeLook | undefined;
  }
): RecordResult {
  // 1. Whether this run is one to record, the tree looked at as it ends
  const after = cleanTree(root);
  const why = whyNotRecorded({ ...run, after });
  if (why !== undefined || after === undefined) return { skipped: why ?? 'no tree' };

  // 2. The tree the end looked at, which equals the start's, is the one written
  const recorded = recordVerified(root, after.tree);
  return 'problem' in recorded ? recorded : { recorded: recorded.tree };
}
