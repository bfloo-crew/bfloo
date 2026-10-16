#!/usr/bin/env sh
# Warns when the dependency state of the branch you just landed on differs from the one you left.
#
# Switching branches or pulling can change bun.lock without touching node_modules, and the
# symptoms are confusing: a module that "should" exist is missing, or a version is silently wrong.
# This installs nothing on its own — an unexpected multi-second install in the middle of a
# checkout is worse than a one-line reminder.

from="$1"
to="$2"

if [ -z "$from" ] || [ -z "$to" ]; then
  exit 0
fi

changed=$(git diff --name-only "$from" "$to" 2>/dev/null |
  grep -E '(^|/)(bun\.lock|bunfig\.toml|package\.json)$' || true)

if [ -z "$changed" ]; then
  exit 0
fi

echo "i Dependencies changed on this branch:"
echo "$changed" | sed 's/^/    /'
echo "    run: bun install"
