# Sourced by every hook. Written for POSIX sh, so it runs under Git Bash on Windows
# exactly as it does under sh on macOS and Linux.
#
# Git clients launched from a desktop environment (VS Code's Source Control panel, Tower,
# Fork, GitHub Desktop) do not inherit the PATH from your shell profile. Bun's installer puts
# it in ~/.bun/bin, which they therefore don't see, and every hook dies with "bun: command not
# found" while the same commit works from a terminal. Re-adding the usual locations makes hooks
# behave identically wherever the commit comes from.
#
# ESLint and Prettier run on Node when it is on PATH (Homebrew's is added below) and on Bun
# otherwise: Bun follows a tool's `node` shebang only when it finds a `node` (Bun 1.4.3, as of
# 2026-10-16).
#
# Each directory goes at the end, so whatever PATH the client did pass keeps its order, and the
# system's git, grep and sed, which the checks call, are never shadowed.

# macOS and Linux: Apple silicon's Homebrew before Intel's. On Windows, Git Bash's $HOME is the
# user's profile folder, where Bun installs too
for dir in "$HOME/.bun/bin" /opt/homebrew/bin /usr/local/bin; do
  case ":$PATH:" in
  *":$dir:"*) ;;
  *) [ -d "$dir" ] && PATH="$PATH:$dir" ;;
  esac
done

# Windows, as Git Bash sees Node's installer location
for dir in "/c/Program Files/nodejs"; do
  case ":$PATH:" in
  *":$dir:"*) ;;
  *) [ -d "$dir" ] && PATH="$PATH:$dir" ;;
  esac
done

export PATH

# Fails with a fix rather than letting the hook error out cryptically.
require_bun() {
  if ! command -v bun >/dev/null 2>&1; then
    echo "x Bun was not found, so the git hooks cannot run."
    echo ""
    echo "  Install it:            https://bun.com/docs/installation"
    echo "  Already installed?     add its directory to PATH in .husky/common.sh"
    echo "  Bypass this one time:  git commit --no-verify"
    exit 1
  fi
}
