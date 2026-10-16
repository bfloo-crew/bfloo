#!/usr/bin/env sh
# Refuses a pull request when one of its commits lacks a DCO sign-off: the commit-msg hook's check,
# for every commit <head> has that <base> hasn't. CI runs it, which also covers a commit made with
# --no-verify or in GitHub's web editor. POSIX sh, so it behaves the same under Git Bash.
#
# It reads each message as the hook does: carriage returns dropped, the same pattern for the line,
# and messages Git writes itself let through. It can tell those apart where the hook can't: a
# `Merge…` subject passes only on a real merge, one with two parents or more, and a `Revert…` one
# only with the `This reverts commit <hash>.` line `git revert` writes.

if [ $# -ne 2 ] || [ -z "$1" ] || [ -z "$2" ]; then
  echo "x Usage: sh .husky/checks/sign-off.sh <base> <head>"
  exit 2
fi

# Bytes, not characters, as in the hook: tr stops at the first byte that isn't UTF-8 otherwise
LC_ALL=C
export LC_ALL

# Every commit <head> has that <base> hasn't. <base> is the base branch as it is now (CI passes
# origin/<branch>): a base recorded before main moved on would also sweep in the main commits the
# branch merged since, and main's own commits carry no sign-off. A range git can't resolve is an
# error, not an empty list of commits that passes
commits=$(git rev-list --reverse "$1..$2") || exit 1

unsigned=""

# A literal newline, so the list builds without relying on printf interpreting escapes
nl='
'

for sha in $commits; do
  message=$(git log -1 --format=%B "$sha" | tr -d '\r')
  subject=$(printf '%s\n' "$message" | head -n 1)

  case "$subject" in
  "Initial commit"*)
    continue
    ;;
  Revert*)
    if printf '%s\n' "$message" | grep -qE '^This reverts commit [0-9a-f]{40}\.?$'; then
      continue
    fi
    ;;
  Merge*)
    # `git rev-list --parents` prints the commit, then each parent
    if [ "$(git rev-list --parents -n 1 "$sha" | wc -w)" -gt 2 ]; then
      continue
    fi
    ;;
  esac

  if ! printf '%s\n' "$message" | grep -qE '^Signed-off-by: .+ <[^>]+@[^>]+>[[:space:]]*$'; then
    unsigned="$unsigned  $(git log -1 --format='%h %s' "$sha")$nl"
  fi
done

if [ -n "$unsigned" ]; then
  echo "x These commits have no Signed-off-by line:"
  # %s, never the variable itself: a subject containing % would break a format string
  printf '%s' "$unsigned"
  echo ""
  echo "  Sign them off: git rebase --signoff <base>, then push the branch again"
  echo "  Why:           CONTRIBUTING.md, Sign-off"
  exit 1
fi
