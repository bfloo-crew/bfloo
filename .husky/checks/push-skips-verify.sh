#!/usr/bin/env sh
# Says whether a push may go without `bun run verify`: the pre-push hook's choice, with the lines
# git gives the hook on standard input (<local ref> <local sha> <remote ref> <remote sha>, one per
# ref) and the remote's name as its one argument. POSIX sh, so it behaves the same under Git Bash.
#
# Exit code: 0 when the push may skip the checks, 1 when they run, 2 for a wrong call. A push may
# skip them when it sends no code (it only deletes remote refs), or sends only tags of commits the
# remote's `main` already holds: `main` takes no direct push, so its commits passed the checks in
# their pull request, and the release workflow checks a final release again. Anything else runs
# them, a branch in the push or a tag of a commit `main` lacks, so no unchecked commit is tagged as
# a release candidate, whose run checks nothing. `main` is read as this clone last fetched it: a
# commit merged since but not fetched runs the checks, never the other way round.
#
# Skipping matters for a release tag: git opens its connection to the remote before the hook runs,
# and a connection idle for the minutes `verify` takes can be dropped, so the tag never arrives
# (v0.1.0, 9 December 2026).

if [ $# -ne 1 ] || [ -z "$1" ]; then
  echo "x Usage: sh .husky/checks/push-skips-verify.sh <remote> < <git's pre-push lines>"
  exit 2
fi

# The remote's `main` as this clone knows it. A push to an address rather than a remote's name
# has no such ref, so its tags run the checks
main="refs/remotes/$1/main"

# Each ref git is about to push, one line each: a deletion (an all-zero local sha) sends nothing;
# a tag passes when the commit it names is on the remote's main; anything else needs the checks
tags=""
while read -r _local_ref local_sha remote_ref _remote_sha; do
  case "$local_sha" in
  *[!0]*) ;;
  *) continue ;;
  esac
  case "$remote_ref" in
  refs/tags/*) ;;
  *) exit 1 ;;
  esac
  # The commit the tag names, peeled from an annotated tag; a tag of anything else needs the
  # checks (git says why on standard error even with --quiet, which the checks make needless)
  commit=$(git rev-parse --verify --quiet "$local_sha^{commit}" 2>/dev/null) || exit 1
  git merge-base --is-ancestor "$commit" "$main" 2>/dev/null || exit 1
  tags=1
done

# Tags alone, said in one line, so a skipped `verify` never goes unnoticed; a push of deletions
# alone says nothing, as before
if [ -n "$tags" ]; then
  echo "– Tags of commits $1/main holds, which passed the checks in their pull requests: verify skipped"
fi
exit 0
