#!/bin/sh
# Installs the `bfloo` command line tool from a release of github.com/bfloo-crew/bfloo, after
# checking the download against the release's SHA256SUMS:
#
#   curl -fsSL <this script's address> | sh
#   curl -fsSL <this script's address> | sh -s -- --version v1.2.3
#
# POSIX sh, so it runs the same under dash, bash and a BSD or macOS sh. The whole of what it does is
# in one function, `main`, called on the last line: a download cut short ends before that call, and
# runs nothing. It reads no standard input (the script itself may be arriving on it), starts no
# `sudo`, edits no shell start-up file, and installs nothing unless every check passed: the
# checksum, and the version the downloaded program reports.
#
# Everything it says goes to standard error, but the text of --help, which goes to standard output.
# A problem is one sentence that says what failed and what to do, and the exit code is 0 only when
# the program is in place (1: it could not install, 2: it was called wrongly).
#
# Options:
#   --version <tag>   install that release, such as v1.2.3 or v1.3.0-rc.1, and not the newest
#   --help            print this help and stop
#   --end-of-script   the last argument the last line gives `main`, which refuses to run without
#                     it: a download cut inside that line (`main ` alone is a complete command)
#                     would run `main` without the arguments. It is not for a person to give
#
# Variables:
#   BFLOO_INSTALL_DIR        where `bfloo` goes (an absolute path); default $HOME/.local/bin
#   BFLOO_INSTALL_BASE_URL   an https:// or file:// folder to download <tag>/<file> from in place of
#                            the release's own address; it needs --version. It exists for this
#                            repository's specs and the release's own checks

set -eu

# Prints what the script is and takes, on standard output, for --help. The `$HOME` in it is text to
# show, not a variable to expand
usage() {
  # shellcheck disable=SC2016
  printf '%s\n' \
    'Installs the bfloo CLI from its latest GitHub release, after checking it against SHA256SUMS.' \
    '' \
    'Usage: install.sh [--version <tag>] [--help]' \
    '' \
    'Options:' \
    '  --version <tag>   Install that release, such as v1.2.3 or v1.3.0-rc.1, not the newest.' \
    '  --help            Print this help.' \
    '' \
    'Variables:' \
    '  BFLOO_INSTALL_DIR   Where bfloo goes, an absolute path. Default: $HOME/.local/bin'
}

# Says one line of progress, on standard error
say() {
  printf '%s\n' "$*" >&2
}

# Prints a message with every character that is not printable (a newline or an escape in a value
# a person typed, say) as `?`, so a problem stays one line and a value can't draw on the terminal
one_line() {
  printf '%s' "$*" | tr -c '[:print:]' '?'
}

# Says a problem on standard error and ends the script with exit code 1; the exit trap cleans up.
# The message is one sentence: what failed, and what to do
fail() {
  printf 'error: %s\n' "$(one_line "$*")" >&2
  exit 1
}

# Says a problem with how the script was called, points to --help and ends with exit code 2
fail_usage() {
  printf 'error: %s\n' "$(one_line "$*")" >&2
  printf 'Run it with --help to see what it takes.\n' >&2
  exit 2
}

# Removes the temporary folder, and the install folder too when this run made it and nothing is in
# it. Only that last folder goes: parents that `mkdir -p` made, such as `$HOME/.local`, stay, empty.
# It runs on every way out: the exit trap
cleanup() {
  if [ -n "$workdir" ]; then
    rm -rf "$workdir"
  fi
  if [ "$made_dir" = 1 ]; then
    rmdir "$install_dir" 2>/dev/null || true
  fi
}

# Says whether a text is a release tag this script installs: `v1.2.3` or `v1.2.3-rc.4`, each of the
# three numbers `0` or digits with no leading zero, and a candidate's number from 1: the shape
# `parseReleaseTag` reads, which a spec keeps the same. The text is first held to a short alphabet,
# so a newline can't make a second line the pattern matches
valid_tag() {
  case "$1" in
    '' | *[!0-9A-Za-z.-]*) return 1 ;;
  esac
  printf '%s\n' "$1" | grep -Eq '^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-rc\.[1-9][0-9]*)?$'
}

# Says whether this Linux uses musl, which the binary can't run on: what `ldd --version` says, or,
# with no `ldd`, whether a musl loader is installed. The script has no knob for where the loader
# folder is, so the spec's case of no `ldd` goes by the machine it runs on: where /lib holds no musl
# loader, as on CI's runners, it covers that half only (as of 2026-11-30)
is_musl() {
  if command -v ldd >/dev/null 2>&1; then
    ldd --version 2>&1 </dev/null | grep -qi musl
    return
  fi
  for loader in /lib/ld-musl-*; do
    if [ -e "$loader" ]; then
      return 0
    fi
  done
  return 1
}

# Works out which release platform this machine is, into `platform`: one of the four the release
# holds, from `uname`, with a shell running under Rosetta counted as the Apple silicon Mac it is
# on. Any other machine is refused with what to do
detect_platform() {
  # 1. The operating system and the processor, as `uname` names them. Its standard input is closed
  # as that of every command this script starts is, though `uname` reads none (SC2217 says so)
  # shellcheck disable=SC2217
  system=$(uname -s </dev/null) || fail "Could not run uname to tell what system this is; check that uname works, then run this again."
  # shellcheck disable=SC2217
  machine=$(uname -m </dev/null) || fail "Could not run uname to tell what processor this is; check that uname works, then run this again."

  # 2. The operating system: macOS and Linux only, and a Windows shell sent to WSL 2
  case "$system" in
    Darwin) os=darwin ;;
    Linux) os=linux ;;
    MINGW* | MSYS* | CYGWIN*)
      fail "This is a Windows shell, and bfloo runs on Windows inside WSL 2; open a WSL 2 terminal and run this there."
      ;;
    *)
      fail "'$system' is not a system bfloo is built for; it is built for macOS and Linux, so run this on one of those."
      ;;
  esac

  # 3. The processor: x86-64 or 64-bit ARM, under the names each system gives them
  case "$machine" in
    x86_64 | amd64) arch=x64 ;;
    arm64 | aarch64) arch=arm64 ;;
    *)
      fail "'$machine' is not a processor bfloo is built for; it is built for x86-64 and 64-bit ARM, so run this on one of those."
      ;;
  esac

  # 4. A Linux that uses musl, such as Alpine: the binary needs glibc
  if [ "$os" = linux ] && is_musl; then
    fail "This Linux uses musl, and the bfloo binary needs glibc; run this on a glibc system, such as Debian, Ubuntu or Fedora."
  fi

  # 5. A shell running under Rosetta on an Apple silicon Mac reports x86-64: the Mac is arm64, and
  # the arm64 binary is the one to install
  if [ "$os" = darwin ] && [ "$arch" = x64 ]; then
    translated=$(sysctl -n sysctl.proc_translated 2>/dev/null </dev/null || true)
    if [ "$translated" = 1 ]; then
      arch=arm64
    fi
  fi

  # 6. The platform, only if it is one the release holds
  case "$os-$arch" in
    darwin-arm64 | darwin-x64 | linux-x64 | linux-arm64) platform="$os-$arch" ;;
    *) fail "'$os-$arch' is not a platform bfloo is built for; run this on macOS or Linux, x86-64 or 64-bit ARM." ;;
  esac
}

# Runs curl as every download here does: https only (or file, for a folder BFLOO_INSTALL_BASE_URL
# names), TLS 1.2 or newer, a failed status an error, silent but for errors, redirects followed
# and only to the same protocol. The standard input is closed, since the script may be on it, and
# `-q`, which must be the first argument, keeps curl from reading `~/.curlrc` (an `insecure`, a
# `proxy` or an `output` in it would change what a download is)
curl_get() {
  curl -q --proto "=$proto" --tlsv1.2 --proto-redir "=$proto" -fsSL "$@" </dev/null
}

# Finds the newest release's tag, into `tag`, with one request to GitHub's `releases/latest`: it
# answers with a redirect to the newest release that is not a pre-release, and the tag ends the
# address it lands on. A tag with a `-` in it, a release candidate, is never installed this way
resolve_latest() {
  # 1. The address the redirect lands on, asked for once
  say "Looking up the newest release ..."
  landed=$(curl_get -o /dev/null -w '%{url_effective}' "$latest_url") || fail "Could not look up the newest release at $latest_url; check your network, or name a release with --version."

  # 2. Its last part is the tag, which must have the shape of one
  tag=${landed##*/}
  if ! valid_tag "$tag"; then
    fail "The newest release's address does not end in a release tag; name a release with --version."
  fi

  # 3. A release candidate is installed only when asked for by name
  case "$tag" in
    *-*) fail "The newest release, $tag, is a release candidate, which is not installed by default; run this with --version $tag to install it." ;;
  esac
}

# Finds the tool that makes a sha256, into `sha_tool`: `sha256sum` (Linux), or `shasum` (macOS)
find_sha_tool() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha_tool=sha256sum
  elif command -v shasum >/dev/null 2>&1; then
    sha_tool=shasum
  else
    fail "This machine has neither sha256sum nor shasum, so the download can't be checked; install one of them and run this again."
  fi
}

# Prints a file's sha256, 64 hexadecimal characters, with the tool find_sha_tool found
sha256_of() {
  if [ "$sha_tool" = sha256sum ]; then
    sha256sum "$1" </dev/null | awk '{ print $1 }'
  else
    shasum -a 256 "$1" </dev/null | awk '{ print $1 }'
  fi
}

# Reads the sha256 the release lists for the archive, into `expected`, from the SHA256SUMS file at
# `sums_file`. The line is the one whose name field is exactly the archive's name (a name with
# `*` before it, binary mode's way of writing it, counts), never a pattern: a longer name that
# only starts or ends like it is another file. There must be exactly one line
read_expected_sum() {
  # 1. How many lines name the archive. The `$2` in the test is awk's field, not a variable of the
  # shell's to expand
  # shellcheck disable=SC2016
  matching='NF == 2 && ($2 == name || $2 == "*" name)'
  count=$(awk -v name="$asset" "$matching { n++ } END { print n + 0 }" "$sums_file" </dev/null)
  if [ "$count" = 0 ]; then
    fail "The release's SHA256SUMS has no line for $asset, so the download can't be checked; nothing was installed."
  fi
  if [ "$count" != 1 ]; then
    fail "The release's SHA256SUMS has $count lines for $asset, so the download can't be checked; nothing was installed."
  fi

  # 2. Its sha256, which must be 64 lowercase hexadecimal characters
  expected=$(awk -v name="$asset" "$matching { print \$1 }" "$sums_file" </dev/null)
  case "$expected" in
    *[!0-9a-f]*) fail "The release's SHA256SUMS line for $asset does not hold a sha256; nothing was installed." ;;
  esac
  if [ "${#expected}" -ne 64 ]; then
    fail "The release's SHA256SUMS line for $asset does not hold a sha256; nothing was installed."
  fi
}

# The whole script: arguments, system, version, the downloads and their checks, the program run
# once, and the rename into place. Called on the last line, so a truncated file runs none of it;
# and the call's last argument is `--end-of-script`, which a cut inside that line would lack, so
# `main` refuses to run without it
main() {
  # 1. What the run needs known before the first step can fail: the exit trap reads these, and
  # `set -u` would stop on any of them unset. Bytes, not characters, for the text tools
  LC_ALL=C
  export LC_ALL
  workdir=''
  made_dir=0
  install_dir=''
  tag=''
  releases_url='https://github.com/bfloo-crew/bfloo/releases'

  # 2. Every way out removes the temporary folder: the exit trap, and the signals that end a run
  trap cleanup EXIT
  trap 'exit 129' HUP
  trap 'exit 130' INT
  trap 'exit 143' TERM

  # 3. The arguments, in order, each checked as it is read: --help prints and stops, --version
  # takes a tag that is refused unless it has the exact shape of one, --end-of-script is the
  # script's own last argument, anything else is refused
  complete=0
  while [ $# -gt 0 ]; do
    case "$1" in
      --end-of-script)
        complete=1
        shift
        ;;
      --help)
        usage
        return 0
        ;;
      --version)
        if [ -n "$tag" ]; then
          fail_usage "--version was given twice; give it once, with one tag."
        fi
        if [ $# -lt 2 ] || [ "$2" = --end-of-script ]; then
          fail_usage "--version needs a release tag after it, such as --version v1.2.3."
        fi
        if ! valid_tag "$2"; then
          fail_usage "'$2' is not a release tag; a tag is v1.2.3, or v1.2.3-rc.1 for a release candidate."
        fi
        tag=$2
        shift 2
        ;;
      *)
        fail_usage "'$1' is not an option of this script; it takes --version <tag> and --help."
        ;;
    esac
  done

  # Without the script's own last argument the call was cut short, and nothing is done
  if [ "$complete" != 1 ]; then
    printf 'error: the script was cut short; download it again.\n' >&2
    exit 2
  fi

  # 4. Where the files come from: GitHub's release address, or the https:// or file:// folder
  # BFLOO_INSTALL_BASE_URL names, said on a line of its own. A folder has no newest release, so it
  # needs a tag; its one protocol is the only one curl may use
  base=${BFLOO_INSTALL_BASE_URL:-}
  if [ -n "$base" ]; then
    case "$base" in
      https://?*) proto='https' ;;
      file://?*) proto='file' ;;
      *) fail "BFLOO_INSTALL_BASE_URL must start with https:// or file://; unset it to install from GitHub." ;;
    esac
    if [ -z "$tag" ]; then
      fail_usage "BFLOO_INSTALL_BASE_URL has no newest release to look up; name one with --version."
    fi
    say "! BFLOO_INSTALL_BASE_URL is set: downloading from $base and not from GitHub."
    download_url=${base%/}
  else
    proto='https'
    download_url="$releases_url/download"
  fi
  latest_url="$releases_url/latest"

  # 5. The machine: its platform, and the tools the rest needs
  detect_platform
  asset="bfloo-$platform.tar.gz"
  for tool in curl tar gzip mktemp awk grep tr; do
    if ! command -v "$tool" >/dev/null 2>&1; then
      fail "This machine has no $tool, which the install needs; install it and run this again."
    fi
  done
  find_sha_tool

  # 6. The release: the one named, or the newest, asked of GitHub once
  if [ -z "$tag" ]; then
    resolve_latest
  fi
  version=${tag#v}

  # 7. The install folder: $BFLOO_INSTALL_DIR, else $HOME/.local/bin, an absolute path, made if
  # it is missing, which may already hold an older bfloo and other files
  install_dir=${BFLOO_INSTALL_DIR:-}
  if [ -z "$install_dir" ]; then
    if [ -z "${HOME:-}" ]; then
      fail "HOME is not set, so there is no default install folder; set BFLOO_INSTALL_DIR to an absolute path."
    fi
    install_dir="$HOME/.local/bin"
  fi
  case "$install_dir" in
    /*) ;;
    *) fail "BFLOO_INSTALL_DIR must be an absolute path, and '$install_dir' is not; give it a path that starts with /." ;;
  esac
  if [ -d "$install_dir/bfloo" ]; then
    fail "$install_dir/bfloo is a folder, so bfloo can't be installed there; move it away or set BFLOO_INSTALL_DIR."
  fi
  if [ ! -d "$install_dir" ]; then
    mkdir -p "$install_dir" || fail "Could not make the folder $install_dir; check its parent's permissions, or set BFLOO_INSTALL_DIR."
    made_dir=1
  fi

  # 8. A temporary folder inside the install folder, so the last step is a rename on one
  # filesystem, which is atomic: the downloads, the unpacked program and its check all stay in it
  workdir=$(mktemp -d "$install_dir/.bfloo-install.XXXXXX") || fail "Could not write in $install_dir; check its permissions, or set BFLOO_INSTALL_DIR."
  sums_file="$workdir/SHA256SUMS"
  archive_file="$workdir/$asset"

  # 9. The checksums and the archive, from the release
  say "Installing bfloo $version for $platform ..."
  curl_get -o "$sums_file" "$download_url/$tag/SHA256SUMS" || fail "Could not download SHA256SUMS of release $tag; check the tag and your network. Nothing was installed."
  curl_get -o "$archive_file" "$download_url/$tag/$asset" || fail "Could not download $asset of release $tag; check the tag and your network. Nothing was installed."

  # 10. The archive against its line in SHA256SUMS: the one line there must be, the same sha256
  read_expected_sum
  actual=$(sha256_of "$archive_file")
  if [ "$actual" != "$expected" ]; then
    fail "The sha256 of $asset is not the one SHA256SUMS lists, so it was damaged or changed; nothing was installed, try again later."
  fi
  say "Checked $asset against SHA256SUMS."

  # 11. Only the member `bfloo` unpacked, owned by whoever runs this (as root, tar would restore
  # the owner the archive records), and it must be a plain file, never a link
  tar -xzf "$archive_file" -C "$workdir" --no-same-owner bfloo </dev/null || fail "Could not unpack bfloo from $asset; nothing was installed."
  if [ -L "$workdir/bfloo" ] || [ ! -f "$workdir/bfloo" ]; then
    fail "The bfloo in $asset is not a plain file; nothing was installed."
  fi
  chmod 755 "$workdir/bfloo"

  # 12. The unpacked program run once, and it must say the version the tag names
  reported=$("$workdir/bfloo" --version </dev/null 2>/dev/null) || fail "The downloaded bfloo does not run on this machine, or $install_dir is on a noexec mount; nothing was installed, try another folder with BFLOO_INSTALL_DIR."
  if [ "$reported" != "$version" ]; then
    fail "The downloaded bfloo says it is version '$reported' and not $version; nothing was installed."
  fi

  # 13. Into place, replacing an older one, by a rename that is atomic
  mv -f "$workdir/bfloo" "$install_dir/bfloo" || fail "Could not put bfloo in $install_dir; check its permissions."

  # 14. What was installed, and a line to add when the folder is not on the PATH (no start-up file
  # is edited here)
  say "Installed bfloo $version ($platform) in $install_dir/bfloo."
  case ":${PATH:-}:" in
    *":$install_dir:"*) ;;
    *)
      say "$install_dir is not on your PATH. Add this line to your shell's start-up file, then open a new terminal:"
      say "  export PATH=\"$install_dir:\$PATH\""
      ;;
  esac
}

main "$@" --end-of-script
