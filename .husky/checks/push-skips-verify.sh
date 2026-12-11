#!/usr/bin/env sh
# Says whether a push may go without `bun run verify`: the pre-push hook's choice, with the lines
# git gives the hook on standard input (<local ref> <local sha> <remote ref> <remote sha>, one per
# ref) and the remote's name as its one argument. POSIX sh, so it behaves the same under Git Bash.
#
# Exit code: 0 when the push may skip the checks, 1 when they run, 2 for a wrong call. Every ref of
# the push must pass one of three rules, and one that passes none runs them:
#
# - A deletion: the push sends no code.
# - A tag of a commit the remote's `main` already holds: `main` takes no direct push, so its
#   commits passed the checks in their pull request, and the release workflow checks a final
#   release again. `main` is read as this clone last fetched it: a commit merged since but not
#   fetched is not skipped on this rule, never the other way round.
# - A branch or tag whose commit's tree `bun run verify` recorded, as it passed on this machine,
#   in `bfloo-verified` in git's common folder (`packages/verify/src/verified-trees.ts` writes it,
#   one tree hash a line): the checks read files, so the same files are the same checks, whatever
#   the commit's message or its parent. So a tag of a commit `main` lacks skips too when `verify`
#   passed on its files, and runs the checks when it did not, so no unchecked commit is tagged as
#   a release candidate, whose run checks nothing. Known limit: a file marked `--skip-worktree` or
#   `--assume-unchanged` hides its edits from the clean tree `verify` looked for.
#
# Skipping matters because git opens its connection to the remote before the hook runs and keeps
# it open while the hook does, and GitHub closes a connection that sits idle for the minutes
# `verify` takes (as of 2026-12-11), so nothing arrives (the v0.1.0 tag, 9 December 2026, and a
# branch twice after `verify` had passed). `bun run verify && git push` connects only after the
# checks have passed, and a push the hook ran the checks for and lost goes at once when pushed
# again, since the checks passed and recorded the commit.

if [ $# -ne 1 ] || [ -z "$1" ]; then
  echo "x Usage: sh .husky/checks/push-skips-verify.sh <remote> < <git's pre-push lines>"
  exit 2
fi

# The remote's `main` as this clone knows it. A push to an address rather than a remote's name
# has no such ref, so its tags run the checks
main="refs/remotes/$1/main"

# The file of trees verify passed, in the folder every worktree of the clone shares; left empty
# when git can't say where it is, so no tree is found in it
common=$(git rev-parse --git-common-dir 2>/dev/null) || common=""
verified=""
[ -n "$common" ] && verified="$common/bfloo-verified"

# Whether `bun run verify` recorded the tree of the commit given: its tree is a whole line of the
# file. A commit with no tree to read is not recorded
is_verified() {
  [ -n "$verified" ] && [ -f "$verified" ] || return 1
  tree=$(git rev-parse --verify --quiet "$1^{tree}" 2>/dev/null) || return 1
  [ -n "$tree" ] && grep -qxF "$tree" "$verified"
}

# Each ref git is about to push, one line each: a deletion (an all-zero local sha) sends nothing;
# anything else must name a commit (a tag is peeled to the one it names; a tag of anything else
# needs the checks, and git says why on standard error even with --quiet, which the checks make
# needless), and that commit passes when a tag's is on the remote's main, or its tree is recorded
tags=""
recorded=""
while read -r _local_ref local_sha remote_ref _remote_sha; do
  case "$local_sha" in
  *[!0]*) ;;
  *) continue ;;
  esac
  commit=$(git rev-parse --verify --quiet "$local_sha^{commit}" 2>/dev/null) || exit 1
  case "$remote_ref" in
  refs/tags/*)
    if git merge-base --is-ancestor "$commit" "$main" 2>/dev/null; then
      tags=1
      continue
    fi
    ;;
  esac
  is_verified "$commit" || exit 1
  recorded=1
done

# What let the push skip, said in a line each, so a skipped `verify` never goes unnoticed; a push
# of deletions alone says nothing, as before
if [ -n "$recorded" ]; then
  echo '– Pushing commits bun run verify passed on this machine: verify skipped'
fi
if [ -n "$tags" ]; then
  echo "– Tags of commits $1/main holds, which passed the checks in their pull requests: verify skipped"
fi
exit 0
