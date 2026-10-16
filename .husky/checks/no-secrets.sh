#!/usr/bin/env sh
# Refuses commits that carry credentials. POSIX sh, so it behaves the same under Git Bash.
#
# .gitignore already keeps .env out, but it only protects files nobody forces in: `git add -f`,
# a renamed copy like .env.backup, or a key pasted into a source file all slip past it. Once a
# secret reaches a commit, removing it means rewriting history and rotating the credential, so
# this catches it while it is still free to fix.
#
# With no arguments it checks what is staged: the pre-commit hook. With `<base> <head>` it checks
# what head adds on top of base, the way a CI job can run it on a pull request, which also covers
# a commit made with --no-verify.

# Bytes, not characters: under a UTF-8 locale, GNU grep reads a diff holding text in another
# encoding as binary and matches nothing in it, the credentials included
LC_ALL=C
export LC_ALL

# The diff as plain unified text, whatever the user's git config: colour codes (`color.ui=always`)
# or an external diff tool (difftastic) would hide every added line from the checks below, and
# `diff.noprefix` would change the file headers they skip. Names come unquoted, so a non-ASCII file
# name still matches the name rules
git_diff() {
  git -c core.quotePath=false diff --no-color --no-ext-diff --no-textconv \
    --src-prefix=a/ --dst-prefix=b/ "$@"
}

range=""

# An empty argument would turn the range into `...`, which git reads as something else entirely
if [ $# -ne 0 ] && { [ $# -ne 2 ] || [ -z "$1" ] || [ -z "$2" ]; }; then
  echo "x Usage: sh .husky/checks/no-secrets.sh [<base> <head>]"
  exit 2
fi

if [ $# -eq 2 ]; then
  range="$1...$2"
  changed_files() { git_diff --name-only --diff-filter=ACMR "$range"; }
  changed_lines() { git_diff -U0 "$range"; }
else
  changed_files() { git_diff --cached --name-only --diff-filter=ACMR; }
  changed_lines() { git_diff --cached -U0; }
fi

files=$(changed_files) || exit 1

if [ -z "$files" ]; then
  exit 0
fi

blocked=""

# A literal newline, so the list builds without relying on printf interpreting escapes
nl='
'

# One file per line, so a name with spaces stays one name, and no pathname expansion, so a name
# that looks like a pattern (`[a].env`) stays that name
set -f
IFS=$nl
for file in $files; do
  case "$file" in
  # Real env files, but never the committed templates
  .env | .env.* | */.env | */.env.*)
    case "$file" in
    *.example | *.template | *.sample) ;;
    *) blocked="$blocked  $file (environment file)$nl" ;;
    esac
    ;;
  # Key stores and private SSH keys. A `.pem` or `.crt` is left to the content check below: a
  # certificate on its own is public, and TLS tests need them as fixtures
  *.p12 | *.pfx | *.keystore | *.jks)
    blocked="$blocked  $file (key store)$nl"
    ;;
  id_rsa | */id_rsa | id_ecdsa | */id_ecdsa | id_ed25519 | */id_ed25519)
    blocked="$blocked  $file (private SSH key)$nl"
    ;;
  # libpq's password file: it holds nothing else
  .pgpass | */.pgpass)
    blocked="$blocked  $file (password file)$nl"
    ;;
  # The root keys directory only. A source folder named keys (primary and foreign keys, in a
  # database tool) is ordinary code
  keys/*)
    blocked="$blocked  $file (keys directory)$nl"
    ;;
  esac
done
unset IFS
set +f

# Content checks, on added lines only. Each pattern is the shape of one kind of credential, so a
# match is worth stopping for wherever it lands. Both greps read every byte as text (`-a`): a NUL
# in a text file would otherwise make grep stop at it, and every line after it would go unchecked
added=$(changed_lines | grep -a -E '^\+' | grep -a -vE '^\+\+\+ (b/|/dev/null)')

# Not `grep -q`: it stops reading at the first match, and printf, still writing a large diff (a
# first commit is the whole repo), dies on the closed pipe with a "Broken pipe" error
found() {
  printf '%s\n' "$added" | grep -E -e "$1" > /dev/null
}

# The token patterns start at a word boundary, or they match inside identifiers that merely
# contain a token's prefix
token_start='(^|[^A-Za-z0-9_])'

# Values that stand for a secret rather than being one: a placeholder starts with `<`, `$` or `{`,
# or is only stars, and these words are what templates, examples and local databases use
placeholder_start='[<${*]'
placeholder_words='(postgres|password|secret|change-?me[^[:space:]&@]*|your[-_][^[:space:]&@]*'
placeholder_words="$placeholder_words|example[^[:space:]&@]*|placeholder|dummy)"

# This file's own comments and patterns write each `=` that a rule matches after as `[=]`, or
# describe the value as `<value>`: otherwise the check would refuse its own commit

if found '-----BEGIN [A-Z ]*PRIVATE KEY( BLOCK)?-----'; then
  blocked="$blocked  a private key block$nl"
fi

# GitHub's recommended character class and an open length, so both the 40-character tokens and
# the much longer JWT-shaped App installation tokens (ghs_, with dots, `-` and `_`) match
if found "${token_start}(gh[pousr]_[A-Za-z0-9._-]{36,}|github_pat_[A-Za-z0-9_]{22,})"; then
  blocked="$blocked  a GitHub token$nl"
fi

# A granular access token (npm_ and 36 characters), or one written into an .npmrc as
# `_authToken=<value>`
if found "${token_start}npm_[A-Za-z0-9]{36}" || found "_authToken[=][^[:space:]<\${]"; then
  blocked="$blocked  an npm token$nl"
fi

# An Anthropic key or token (sk-ant-…), or an OpenAI key (sk-proj-…, sk-svcacct-…, sk-admin-…,
# or the older plain sk-…)
if found "${token_start}sk-((ant|proj|svcacct|admin)-[A-Za-z0-9_-]{32,}|[A-Za-z0-9]{40,})"; then
  blocked="$blocked  an AI provider key$nl"
fi

# An AWS access key id, or its secret as an AWS credentials file writes it
if found "${token_start}(AKIA|ASIA)[0-9A-Z]{16}([^0-9A-Z]|\$)" ||
  found 'aws_secret_access_key[[:space:]]*=[[:space:]]*[A-Za-z0-9/+]{40}'; then
  blocked="$blocked  an AWS key$nl"
fi

# A Postgres connection string with a password. Each URL is cut out of its line and judged on its
# own, so a harmless URL beside it can't excuse it. Local hosts (a throwaway test database) and
# documentation hosts (host, *.example.com) don't count, and neither do placeholder passwords
# The host ends at a port, a path, a query, a quote or the punctuation around a URL in prose
pg_url='postgres(ql)?://[^:/@[:space:]]+:[^@[:space:]]+@(\[[0-9A-Fa-f:]+\]|[^]/:?[:space:]"'"'"'[`),;>]*)'
pg_placeholder="://[^:/@]+:(${placeholder_start}|${placeholder_words}@)"
pg_harmless_host='@(localhost|127\.0\.0\.1|\[::1\]|host|[A-Za-z0-9.-]*example\.(com|org|net))$'

if [ -n "$(printf '%s\n' "$added" | grep -oE "$pg_url" | grep -vE "$pg_placeholder" |
  grep -vE "$pg_harmless_host")" ]; then
  blocked="$blocked  a Postgres connection string with a password$nl"
fi

# A password as a URL parameter (`?password=<value>`, `&sslpassword=<value>`) or in libpq's
# keyword form (`host=db password=<value>`), at the start of a line too, as a service file
# (pg_service.conf) writes it: the `+` is the diff's mark for an added line
pg_param_password="(^|[+?&[:space:]\"'])(ssl)?password[=][^&[:space:]\"'<\${*][^&[:space:]\"']*"

if [ -n "$(printf '%s\n' "$added" | grep -oE "$pg_param_password" |
  grep -vE "password=${placeholder_words}([&[:space:]\"']|\$)")" ]; then
  blocked="$blocked  a password in a connection parameter$nl"
fi

# A secret-named variable given a real-looking value, at the start of a line or inside one
# (`PGPASSWORD=<value> psql …`, `docker run -e …`): PGPASSWORD, ANTHROPIC_API_KEY, NPM_TOKEN and
# the like. A value of 8 or more characters counts, unless it is a placeholder, a reference (`$VAR`,
# `${{ secrets.X }}`) or a plain number (`TOKEN_TTL_MS`). A `_FILE` or `_PATH` variable holds where
# a secret is, not the secret
assignment="${token_start}[A-Z0-9_]*(SECRET|PASSWORD|PASSWD|TOKEN|API_KEY)[A-Z0-9_]*[=]"
assignment="$assignment[\"']?[^[:space:]\"'<\${*][^[:space:]\"']{7,}"

if [ -n "$(printf '%s\n' "$added" | grep -oE "$assignment" | grep -vE '(_FILE|_PATH)[=]' |
  grep -vE "[=][\"']?(${placeholder_words}|[0-9]+)[\"']?\$")" ]; then
  blocked="$blocked  a secret assigned to a variable$nl"
fi

if [ -n "$blocked" ]; then
  echo "x Blocked: this looks like a credential."
  # %s, never the variable itself: a file name containing % would break a format string
  printf '%s' "$blocked"
  echo ""
  if [ -n "$range" ]; then
    echo "  If it is real: rotate it now, since it is already pushed, then remove it from the branch"
    echo "  Template values belong in .env.example"
    echo "  A false alarm: change the line so it no longer has the shape the check matches"
  else
    echo "  Unstage it:              git restore --staged <file>"
    echo "  Template values belong in .env.example, as placeholders: <your key>, \${VAR}"
    echo "  A false alarm:           change the line so it no longer has the shape the check matches"
    echo "  Only if that can't be:   git commit --no-verify -s  (it skips the other hooks too)"
  fi
  exit 1
fi
