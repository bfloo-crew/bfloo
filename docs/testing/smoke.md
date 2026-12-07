# Smoke tests

A smoke test answers one question: **does what we ship start on the machines it ships to?** It runs
a released `bfloo` the way a user gets it, installed through the install script and through
Homebrew, on each system it's built for, and checks
one path through it. It tests no logic: a build that passes
every other check here can still fail to start on a system nobody ran it on, or install a file that
isn't the one that was tested.

How the CLI behaves is for [unit](unit.md), [integration](integration.md) and
[binary](integration.md#binary-tests) tests. A smoke doesn't stand in for them, nor they for it:
they prove the behaviour on the machine the tests run on, it proves the shipped file runs where it
lands. The other kinds of test, and the question each answers, are in [the overview](README.md).

## Where things stand

The first release candidate, `v0.1.0-rc.1`, was published on 3 December 2026 with the install
script's smokes; the Homebrew ones run from the next release on (as of 2026-12-07). The release
workflow (`.github/workflows/release.yml`, [how a release is made](../releasing.md)) holds the
install script's smokes, in two jobs of its own, the tap workflow (`.github/workflows/tap.yml`,
which the release calls) holds Homebrew's, and the Windows route has a workflow of its own. A
release ships one binary per platform: macOS on Apple and Intel chips, and Linux on x64 and arm64. Windows runs
the Linux binary inside WSL 2.

- **`verify`**, before anything is published, on each platform's own runner: the files downloaded,
  the digest of `SHA256SUMS` compared with the one the build took, the release's own `install.sh`
  run from a local folder, the version it reports compared with the tag's, `--help` and
  `bfloo init --yes` in an empty folder. On macOS the installed file has no quarantine mark and
  passes `codesign --verify --strict`; on Linux it runs in an AlmaLinux 8 container (the glibc
  floor), and on `linux-x64` under `qemu-user` as an older and a newer CPU, and as one that must
  fail (the proof that the model restricts the CPU).
- **`verify-install`**, after the release is public: the install page's command, from the
  release's real address with no token, on Linux and macOS, and the version compared with the
  tag's. It runs only where the repository is public, and is skipped on a private copy.
- **`.github/workflows/wsl.yml`**, apart from any release: the Linux binary installed with
  `install.sh` inside WSL 2 on a Windows runner, the version compared exactly.
- **The tap workflow's `gate`**, before the formula is pushed: the formula installed and tested
  from a local tap on Linux x64 and on macOS on Apple and Intel chips, the version compared with
  the tag's, and on macOS no quarantine mark and the ad-hoc signature kept.
- **The tap workflow's `confirm`**, after the push, on Linux and macOS:
  `brew install bfloo-crew/tap/bfloo` as the install page says it (a release candidate from the tap's
  `rehearsal` branch), the version and the macOS signature checked, then the uninstall. It ends
  with `ok  brew install (<runner>, tap, <version>)`.

What is not run is Homebrew on arm Linux, as GitHub's arm Linux runner has no Homebrew (the arm
binary itself is run by `verify`), and the one real path through the database: `bfloo ping`
against a PostgreSQL started for the smoke, which takes the config, the variables, the driver and
TLS working together in the shipped file. The shipped file is only started (`--version`, `--help`,
`init --yes`), so a driver or a library the build left out is not found by it.

## How a smoke is built

These rules hold for the CLI's smoke scripts when they are written:

- **Run what ships.** The installed file, with the environment a user's shell would give it, and
  nothing of the machine's that a user wouldn't have.
- **Prove the real path ran,** not just that something started: the version it reports, the server
  version `bfloo ping` read back.
- **Assert the specific failure,** where a failure is what the smoke expects. "Exited non-zero"
  passes for a missing file, a library the build left out and a crash alike.
- **Every wait has a limit, and the limit ends with the wait.** A timer left pending keeps the
  script running after its last check.
- **Fail loudly.** Name what failed, print the output of the run that failed, and remove what the
  smoke started first.
- **End with one line** saying what was proved: `ok  <what> (<system>, <channel>, <version>)`.

## Gaps

- **Native Windows is not supported.** Nothing here runs a `bfloo.exe`; the WSL 2 route is the only
  Windows check, and it does not run Docker inside WSL 2, which the throwaway database needs
  (as of 2026-11-30).
- **The WSL check does not run on a tag.** A path filter starts it on a pull request that touches
  the install route, and by hand; the maintainer starts it on the commit to release when a change
  since its last run could have touched the route ([the maintainer's page](../releasing.md)).
- **Signing.** The macOS binaries are signed ad hoc with `rcodesign` (identifier `com.bfloo.cli`),
  not with a Developer ID, and are not notarized (as of 2026-11-30). A binary downloaded in a
  browser would be blocked on macOS; a copy fetched by `curl`, as `install.sh` does, is not marked
  as downloaded, so it is not blocked. The `verify` job checks the signature and the missing mark.
