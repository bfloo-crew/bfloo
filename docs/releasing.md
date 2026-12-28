# Making a release

A release is made by pushing a version tag. The workflow `.github/workflows/release.yml` then builds
the four binaries (`darwin-arm64`, `darwin-x64`, `linux-x64`, `linux-arm64`), runs each one on its
own platform and publishes them with `SHA256SUMS` and `install.sh` as a GitHub release. Nothing
else makes a release: the workflow has no manual trigger and no pull request runs it. This page is
for the maintainer. What a user sees of a release is in [the manual](../manual/cli/README.md).

## What must exist before the first tag

The workflow's checks are conveniences and not controls (below), so what keeps a release safe is
set up in GitHub, once, by the maintainer. Do not push a release tag before all of these exist.

1. **A tag ruleset on `v[0-9]*`.** Only maintainers may create such a tag, and nobody may move or
   change one. A rule that blocks deleting such a tag is set too (7 December 2026): a release's
   links read its tag, so a tag a release was made from must stay what it was.
2. **Two environments, `release` and `tap`.** Each has its tag policy saved (only `v[0-9]*` tags
   may deploy to it). The `release` environment is the one the `publish` job runs in. `tap` is the
   one the Homebrew tap's `push` job runs in, and holds the tap's credential (item 5). Add the
   maintainer as the required reviewer of `release`, so each publish waits for a click; `tap`
   needs none, as it runs only after a publish that was approved, and a re-run of an older
   release's job stops before it writes, because the tap's formula already names a newer release.
3. **The repository variable `IMMUTABLE_ON`.** A published immutable release can never be changed
   or have its tag reused, which is what makes a release trustworthy, and a release cannot be
   un-announced once it is out. The workflow refuses a final release unless this variable is
   `true`. Turn on immutable releases in the repository's settings after the last release
   candidate and before `v0.1.0`, check it with
   `gh api repos/bfloo-crew/bfloo/immutable-releases` (it answers `{"enabled": true}`; the
   workflow's token cannot read that, which is why the variable exists), then set the variable to
   `true`. A release candidate does not need it.
4. **Optionally, `sha_pinning_required`**, a repository setting that refuses an action not pinned
   by its commit hash. The workflow-safety rules already hold that for every file here.
5. **The Homebrew tap** (done on 7 December 2026). The public repository `bfloo-crew/homebrew-tap`
   with its README and licence, and its Actions turned off, so no workflow of its own can reach
   what writes it. The GitHub App "Bfloo release tap", owned by the organisation, with the one
   permission Contents: Read and write, no webhook, and installed on `homebrew-tap` alone. A
   ruleset on the tap's default branch that restricts updates and blocks deletion and force
   pushes, with the App and the repository's admins as its only bypass. And in the environment
   `tap`, the App's client id as the variable `TAP_APP_CLIENT_ID` and a private key of the App as
   the secret `TAP_APP_PRIVATE_KEY`. A key is replaced by generating a new one on the App's page,
   saving it as the secret, and deleting the old one there.

## Making a release

1. Finish the changelog section of the version in `CHANGELOG.md`, a heading `## <version>` (a
   release candidate uses the section of the version it is a candidate for: `v0.2.0-rc.1` uses
   `## 0.2.0`). The pull requests that change what a user sees have already written their lines
   under that heading, which stays on `main` with no date until the release. The release writes
   the section's one-line summary if it has none yet, and reads the section whole against `git log`
   of the version, for anything a user sees that has no line. The workflow fails without the
   section, so no release goes out with no notes. The heading gets the release's date
   (`## 0.2.0 - 2026-12-01`) in the commit that is tagged, a candidate's too: the final release
   is tagged on its last candidate's commit ([Release candidates](#release-candidates)), so that
   commit must carry the date. When the release day moves, the date is put right with the next
   candidate. A name that
   [`versioning.md`](../manual/cli/versioning.md) says `0.x` keeps (an exit code, an input or
   output of the Action, a field of the JSON record) that the release removes or renames needs a
   line here naming it in a code span and saying it was removed or renamed:
   `kept-surface.integration.spec.ts` fails without it. The line goes in the new version's section,
   never in a published one. Its links to the manual are whole addresses at the release's tag
   (`.../blob/v0.2.0/manual/cli/gate.md`), as a release's page does not resolve a relative one.
   A candidate's page moves this repository's `/blob/v0.2.0/` and `/tree/v0.2.0/` addresses to the
   candidate's own tag (`.../blob/v0.2.0-rc.1/manual/cli/gate.md`), since `v0.2.0` is no tag until
   the final release, and its first line tells the reader that where the manual names `v0.2.0`,
   the candidate's tag is meant (as of 2026-12-23). The final release's page keeps the section as
   it is.
2. In the same pull request, move the manual to the release's version: every `uses:` line, install
   command, link and sample output in `manual/` that names an earlier release. The new addresses
   open only once the final release is out.
3. Merge it, so that the commit to release is on `main` and its checks passed.
4. Tag that commit and push the tag. The tag is `vX.Y.Z` for a final release and `vX.Y.Z-rc.N` for
   a candidate, with no leading zero in a number and `N` from 1. The `plan` job refuses any other
   tag.

   ```bash
   git tag -a -m v0.2.0-rc.1 v0.2.0-rc.1 <commit>
   git push origin v0.2.0-rc.1
   ```

   The push takes seconds: the pre-push hook skips `bun run verify` for tags whose commits
   `origin/main` holds, which passed it in their pull requests, and says so in a line. Pull `main`
   first, so the clone knows the merge; a tag of a commit it doesn't know runs the checks, unless
   `bun run verify` passed on that commit's files here, and the minutes they take can drop the
   connection git opened before the hook, so the tag never arrives (`v0.1.0`'s first push,
   9 December 2026). Run `bun run verify && git push origin <tag>` for such a tag: a commit
   `verify` passed skips the checks and goes at once.

5. Watch the run in the Actions tab. When `publish` is behind a required reviewer, approve it once
   every job before it has passed.
6. Read the release page and the `verify-install` jobs: they install the release from its real
   address, as a user does. Then the `Homebrew tap` jobs: a final release's formula is on the
   tap's `main` (a commit `bfloo <version>`), a candidate's on its `rehearsal` branch alone.

The tag is the only source of the version. The binary prints the tag without its `v`, the notes are
the changelog's section of that version, and every job compares against the same one.

## Release candidates

- **When.** A candidate comes before every `x.y.0` release (`0.2.0`, `1.0.0`, `2.0.0`) and before
  any release that changes how releases are made: the workflow, the install script, the signing
  or the table of platforms. A patch release ships straight. A candidate stands a few days, and
  the one before `1.0.0` longer.
- **How the final is made.** The final release is a new tag `vX.Y.Z` on the commit of the last good
  candidate, built and checked again by the same workflow. A tag is never moved or reused, and a
  candidate's files are never promoted to the final, because the version is compiled into the
  binary. A failed candidate is followed by `rc.N+1`.
- **Kept.** Candidates stay on the releases page, marked pre-release, and are not deleted: a
  deleted immutable release burns its tag name anyway. The first candidate, `v0.1.0-rc.1`
  (3 December 2026), stays too, as every candidate does. Immutable releases were not yet turned on
  when it was published (step 3 above, before `v0.1.0`), so its tag name could be used again, but
  it is not.
- **Pre-release and latest.** `publish` says which a release is, with `--prerelease` for a
  candidate and `--latest` for a final release, and does not leave it to GitHub, which sorts
  "latest" by creation time and an RC and its final can share a commit. GitHub documents that the
  latest release skips pre-releases for its REST API; that the same holds for the
  `releases/latest/download` address the install script uses is confirmed by the first
  candidate's release.
- **Installing one.** A user installs a candidate only by asking for it, with
  `--version v0.2.0-rc.1`. The install script never picks one as the newest.

## What each job checks, and why

- **`plan`** reads the tag (the one shape `release-tag.ts` accepts) and writes the notes from the
  changelog. For a final release it requires `IMMUTABLE_ON` and runs the whole `bun run verify` (on
  the Node the repository pins, as a pull request's checks do), because the commit was already checked in its pull request or
  its candidate and a final release is that tree built again. A candidate skips both.
- **`build`** makes all four binaries once, on Linux, and nothing builds them again. Each is built
  on the Bun release the repository pins (`packageManager`), whose zip is checked against the
  sha256 in `release-targets.ts` before it is opened: a version number is not proof of what a
  download holds. A move to another Bun changes `packageManager`, that table, the licence texts of
  what is inside Bun, which `bun scripts/bun-licences.ts` in `packages/cli` gathers again, and the
  version the manual names: specs fail until all four name one version (`docs/architecture.md`,
  "The licence texts"). The steps of `manual/cli/licenses.md` that build a changed Bun are then
  read against that version's own guide. The Linux binaries must stay within the table's glibc
  floor and need no libstdc++ (`glibc-check.ts`). The macOS binaries are signed ad hoc with `rcodesign` (Bun's own
  signature is the linker's, or Developer ID on x64 and invalid once the bundle is appended), whose
  tarball is checked against a pinned sha256, and then pass `signature-check.ts`. Each archive
  holds the one file `bfloo`, which has the licence texts of everything inside it, and stays under
  50 MB: a build that left Bun's command line in would not (`compileTrimmed` in `build.ts`). `SHA256SUMS`
  lists the four archives and `install.sh`, and the digest of `SHA256SUMS` is the job's output
  `sums_digest`.
- **`verify`** runs once on each platform's own runner (`macos-26`, `macos-15-intel`,
  `ubuntu-24.04`, `ubuntu-24.04-arm`) and rebuilds nothing. It downloads the files, recomputes the
  digest of `SHA256SUMS` and stops when it differs from `sums_digest`, installs with the release's
  own `install.sh` from a local folder, and checks that `bfloo --version` prints the version, that
  `--help` works, that `bfloo licenses --full` prints the licence texts and they are for the Bun
  inside the binary (as of 2026-12-28), that it doesn't act as that Bun when `BUN_BE_BUN` asks it to
  (as of 2026-12-29), and that `bfloo init --yes` works in an empty folder. On
  macOS it checks that the installed file has no `com.apple.quarantine` mark and that
  `codesign --verify --strict` accepts it. On Linux it runs the binary in an `almalinux:8`
  container (glibc 2.28, the oldest mainstream distribution still supported, pinned by its digest),
  because the runner's own glibc is newer and would pass a binary that needs it. On `linux-x64` it
  also runs the binary under `qemu-user` as a Nehalem CPU (SSE4.2, no AVX2) and a Haswell CPU, which
  must print the version, and as a Penryn CPU (no SSE4.2), which must fail: that last run is the
  proof the model restricts the CPU and the two passes mean something. The x64 binary needs a CPU
  with SSE4.2 (Intel since 2008, AMD since 2011).
- **`publish`** is the only job that can write, behind the `release` environment. It checks out
  nothing and installs nothing: its only action is the artifact download. It recomputes the digest
  against `sums_digest`, makes a **draft** release with the notes (`--verify-tag` refuses a tag not
  on the remote), uploads the files `SHA256SUMS` names and `SHA256SUMS`, and only then makes it
  public. A draft is seen by nobody but the repository's writers, so a failure before the last
  step leaves nothing public. Only the three steps that call `gh` have `GH_TOKEN`.
- **`verify-install`** runs only when the repository is public. It installs the published release
  from its real address, anonymously, on Linux and macOS, and checks the version.
- **`tap`** runs only when the repository is public, as Homebrew downloads the release with no
  token. It calls `.github/workflows/tap.yml`, whose jobs hold their own permissions and time
  limits (`tap-workflow.ts` holds that file's rules), and passes it one secret,
  `TAP_APP_PRIVATE_KEY`, by its name. The key lives in the environment `tap`, which only the
  `push` job runs in, but GitHub gives a called workflow an environment's secret only when its
  caller passes it: unpassed, it reads as an empty string with no error, which is how
  `v0.1.0-rc.2`'s push failed (8 December 2026). The call declares the key required, so a caller
  that leaves it out fails at once.
  - **`formula`** downloads `SHA256SUMS` and every file it names from the release's public address,
    with no token, and stops when the digest differs from `sums_digest` or a file from its
    checksum. For a final release it runs `gh release verify`, GitHub's own proof that the release
    is the immutable one it published, the one step that holds the run's read-only token. It
    writes the formula with `homebrew-formula-write.ts` (a candidate in rehearse mode), then runs
    `ruby -c`, `brew style` and `brew audit --strict --online` in a local tap, which Homebrew
    refuses to load until it is trusted (`brew trust`). A candidate's formula has a `version` line
    and a final release's has none, so for a candidate it also writes the final release's formula
    from the same files under the final tag, and runs the same checks on it offline, as that tag
    has no files yet. That line is how `v0.1.0`'s formula was refused (9 December 2026): written
    for a final release too, Homebrew's strict audit calls it redundant, and no candidate could
    show it.
  - **`gate`** installs and tests the formula from a local tap on `ubuntu-24.04`, `macos-26` and
    `macos-15-intel`, compares the version with the tag's, and on macOS checks that the installed
    file has no quarantine mark and keeps the ad-hoc signature. `push` waits for all three. GitHub's
    arm Linux runner has no Homebrew, so arm Linux is in the formula and not in this gate: its
    binary is run by `verify`, and its install through Homebrew was tried once by hand
    (7 December 2026, on a release candidate).
  - **`push`** runs in the `tap` environment, checks out nothing and runs no code of this
    repository. Before a token exists, it checks that the tag is a candidate's exactly when the
    call says so, and the formula byte for byte against a fixed template, in which only the
    checksums may vary. Then it mints a token of the App for
    `homebrew-tap`'s contents alone, revoked when the job ends, and writes `Formula/bfloo.rb`
    through GitHub's API, so the commit is signed by GitHub as the App. A final release writes the
    tap's `main`, only when the formula changes, and deletes the `rehearsal` branch; a candidate
    makes `rehearsal` again from `main` and writes the formula there, so no user ever installs a
    candidate.
  - **`confirm`** installs from the tap itself on `ubuntu-24.04` and `macos-26`: a final release
    with `brew install bfloo-crew/tap/bfloo`, as the install page says, a candidate from the tap's
    `rehearsal` branch. It checks the version and, on macOS, the signature, then uninstalls and
    untaps.

## Windows, inside WSL 2

A Windows user runs the Linux binary inside WSL 2, installed by `install.sh`. A release does not
run that, as it has no Windows job: `.github/workflows/wsl.yml` does, on its own, apart from any
release. It proves the route on GitHub's `windows-2025` runner (GitHub does not document
nested virtualisation for it, so each run is the proof, as of 2026-11-30).

- **When.** On a pull request to `main` that changes `install.sh`, `release-targets.ts`,
  `release-targets-list.ts` (the build reads the table through it), anything in
  `packages/cli/scripts/` (the build script and its options) or the workflow itself, and by hand
  from the Actions tab. Not on every pull request, as few changes touch the route. A tag does not
  run it: start it by hand on the commit to release when a change since its last run could have
  touched the route.
- **`build`** makes the `linux-x64` binary as the release does (the pinned Bun's zip checked against
  the table's sha256 before it is opened), stamped `0.0.0`, and lays out a folder as a release's
  address is: `v0.0.0/` holding `bfloo-linux-x64.tar.gz` (the one file `bfloo`), `install.sh` and
  `SHA256SUMS` over both. The folder is handed to the next job as an artifact kept one day.
- **`wsl`** downloads the folder on `windows-2025`, sets up WSL 2 with Ubuntu 24.04 (the action
  `Vampire/setup-wsl`, pinned by its commit), prints `wsl -l -v` and `uname -r` and fails unless the
  distribution is version 2 and the kernel is WSL 2's. It then runs `install.sh --version v0.0.0`
  inside WSL, with `BFLOO_INSTALL_BASE_URL` set to the folder as WSL sees it (`/mnt/d/...`), and
  requires `bfloo --version` to print exactly `0.0.0` and `bfloo --help` to run.
- **What it holds.** A read-only token in `build` and none in `wsl`, no secret, no write
  permission, a time limit on each job and the safety rules every workflow passes.
  `wsl-workflow.integration.spec.ts` holds the shape (the `paths` filter, the runner, the WSL 2
  proof, the exact version comparison).
- **What it does not test.** Docker inside WSL 2, which the throwaway database needs, and any
  distribution but Ubuntu 24.04. The manual says nothing more of Windows than this job proved.
- **When it fails.** If a run cannot be made green on the runner, the manual does not say Windows
  works, and the workflow is deleted rather than left red.

## The checks in the workflow are conveniences, not controls

Anyone who can change `release.yml` can change what its checks say. The rules that hold the file
(`release-workflow.ts`, held by its specs) keep an edit from weakening it by accident, and a review
catches the rest, but what actually controls a release is outside the file: the tag ruleset, which
says who may create a release tag; the `release` environment, which says who may approve a publish;
and immutable releases, which say that what was published stays. Keep those in place. The same
holds for `tap.yml` and `tap-workflow.ts`: what controls the tap is the `tap` environment's tag
policy, the App's one permission on one repository, and the tap's ruleset.

## When a job fails

- **Before `publish` made the draft.** Nothing is public. When the cause is outside the code (a
  runner, a download, a setting), fix it and re-run the failed jobs from the run's page, which
  builds the same tag again. When the cause is in the code, the fix is a new tag with the next
  number, as a tag is never moved or reused.
- **A draft exists but is not public.** A draft can be deleted cleanly with the release page or
  `gh release delete <tag>`. Delete it before anything is re-run, because `publish` makes the draft
  with `gh release create`, which fails on a release that exists. Then re-run the `publish` job, or
  the whole run.
- **A release is public.** It cannot be un-announced: people may already have installed it. With
  immutable releases the tag name is gone for good. Do not edit it. A failed candidate is
  followed by the next candidate, and a failed final release by the next patch number, with a note
  in its changelog section saying what was wrong.
- **A `Homebrew tap` job.** The release is public by then and stays as it is. When the cause is
  outside the code (a runner, a download, Homebrew), re-run the failed jobs from the run's page: a
  final release's push writes only when the formula changes and never over the formula of a newer
  release (it stops and says so), and a candidate's remakes `rehearsal`. When the formula on the tap's `main` is wrong, the
  answer is a revert commit in the tap, made by the maintainer, never a new tag; the next release
  writes the formula again. A revert commit must leave a formula of one release's addresses: the
  push job reads the release from them, and stops on a formula that names none or several.

## Things that end, and what the checksum is for

- **The Intel macOS runner ends in fall 2027** (as of 2026-11-30): GitHub is retiring its Intel
  macOS runners then. `darwin-x64` is built on Linux, so a build does not need that runner, but
  its binary is only run on it. When the runner goes, the table and the `verify` matrix lose the
  platform's check together, and the release either keeps shipping an x64 macOS binary that no
  job has run or stops shipping one. That is a decision for that day.
- **`SHA256SUMS` guards against damage, not against a changed release.** It lives with the release,
  so whoever could replace a file could replace it as well. `install.sh` checks the download
  against it, which catches a corrupt or cut-short download, and `install.sh` itself is the root
  of trust: a user who pipes it to a shell trusts the repository and GitHub.
