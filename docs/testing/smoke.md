# Smoke tests

A smoke test answers one question: **does what we ship start on the machines it ships to?** It runs
a released `bfloo` the way a user gets it, installed through npm, Homebrew or the install script, on
each system it's built for, and checks one path through it. It tests no logic: a build that passes
every other check here can still fail to start on a system nobody ran it on, or install a file that
isn't the one that was tested.

How the CLI behaves is for [unit](unit.md), [integration](integration.md) and
[binary](integration.md#binary-tests) tests. A smoke doesn't stand in for them, nor they for it:
they prove the behaviour on the machine the tests run on, it proves the shipped file runs where it
lands. The other kinds of test, and the question each answers, are in [the overview](README.md).

## Where things stand

There are no releases yet, so there are no smoke tests (as of 2026-10-17). Until there are, the
binary tests are the nearest thing: they build `bfloo` exactly as a release is built and run it,
on the machine the tests run on: macOS on a developer's machine, Linux in CI.

They come with the first release, which will ship one binary per system: macOS on Apple and Intel
chips, Linux on x64 and arm64, and Windows. A smoke runs on each, after each release is published:

- **installed the way a user installs it**, through each channel the release offers;
- **the version it reports is the version released**, so an install that picked up an old file
  fails;
- **one real path**: `bfloo check` against a PostgreSQL 16 started for the smoke, which takes the
  config, the variables, the driver and TLS working together in the shipped file.

## How a smoke is built

These rules hold for the CLI's smoke scripts when they are written:

- **Run what ships.** The installed file, with the environment a user's shell would give it, and
  nothing of the machine's that a user wouldn't have.
- **Prove the real path ran,** not just that something started: the version it reports, the server
  version `bfloo check` read back.
- **Assert the specific failure,** where a failure is what the smoke expects. "Exited non-zero"
  passes for a missing file, a library the build left out and a crash alike.
- **Every wait has a limit, and the limit ends with the wait.** A timer left pending keeps the
  script running after its last check.
- **Fail loudly.** Name what failed, print the output of the run that failed, and remove what the
  smoke started first.
- **End with one line** saying what was proved: `ok  <what> (<system>, <channel>, <version>)`.

## Gaps

- **Windows is untested.** Nothing here runs on Windows yet: the binary's name (`bfloo.exe`), its
  paths, and the environment a process needs there (more than `PATH`) are unchecked (as of
  2026-10-17).
- **Linux on arm64 and macOS on Intel** have no binary yet: the build makes only the machine's own
  (as of 2026-10-17). Once a release builds them, no test runs them until the smokes exist.
- **Signing.** `bun build --compile` leaves only an ad-hoc signature (as of 2026-10-17). A binary
  downloaded in a browser needs a Developer ID signature and notarization to run on macOS without
  being blocked, and a code-signing certificate on Windows to avoid a warning; a copy fetched by
  `curl` or a package manager isn't marked as downloaded, so it isn't blocked. Signing is decided
  with the first release, and its smoke checks the signature.
