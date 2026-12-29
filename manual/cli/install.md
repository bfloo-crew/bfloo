# Install the Bfloo CLI

This page tells you what the Bfloo CLI runs on and how to get the `bfloo` command on your machine:
with Homebrew, with one command, by hand, or by building it from source.

## What it runs on

| System          | Processor                | Notes                                                           |
| --------------- | ------------------------ | --------------------------------------------------------------- |
| macOS           | Apple silicon and Intel  |                                                                 |
| Linux           | x86-64 and 64-bit ARM    | glibc 2.17 or newer; not Alpine or another Linux that uses musl |
| Windows (WSL 2) | what the Linux build has | the Linux binary, inside WSL 2; native Windows is not supported |

- **Linux.** The binary needs glibc 2.17 or newer, which a release checks in the binary itself. It
  is run before each release on AlmaLinux 8 and on Ubuntu 24.04. Alpine and other musl Linux
  systems are not supported.
- **x86-64 processors** need SSE4.2: Intel since Nehalem (2008), AMD since Bulldozer (2011).
- **Windows.** Install the Linux binary inside WSL 2. It is tested on Ubuntu 24.04 in WSL 2. The
  throwaway database that `bfloo review` and `bfloo gate` start needs Docker inside WSL 2; that is
  not tested.

What each command needs besides the binary:

| You want to run             | You need                                                                    |
| --------------------------- | --------------------------------------------------------------------------- |
| `bfloo init`, `env`, `ping` | nothing more: `init` writes the config that `env` and `ping` read           |
| `bfloo licenses`            | nothing more, and no project                                                |
| `bfloo review`, `gate`      | the project's `bfloo/config.yaml`, which `bfloo init` writes                |
| `bfloo review`, `gate`      | git, with the project's repository checked out                              |
| `bfloo review`, `gate`      | Docker, unless `BFLOO_REPLAY_DATABASE_URL` points at a throwaway one        |
| `bfloo ping`, `gate`        | a PostgreSQL 15 to 18 database to connect to (the target), reachable by you |
| building the Bfloo CLI      | Bun 1.5.0, the version the repository pins                                  |

The binary itself needs no Node, Bun or other runtime. Your own migration command needs whatever
your project needs.

## Install

There are two ways, and each takes the newest release, never a release candidate. The release
files download from GitHub with no token and no account, so the commands below work as they are.
To know who published a release, see [Check a release with GitHub](#check-a-release-with-github).

### With Homebrew

On macOS or Linux with [Homebrew](https://brew.sh), run this in a terminal:

```bash
brew install bfloo-crew/tap/bfloo
```

It adds Bfloo's tap, `bfloo-crew/tap`, and installs the formula `bfloo` from it. Homebrew
downloads the release's archive for your platform and installs nothing unless its sha256 is the one
the formula holds, which the formula takes from the release's `SHA256SUMS`
([what the checksum guards](#what-the-checksum-guards)).

- **Linux.** The binary needs glibc 2.17 or newer, as above: Homebrew does not change that.
  Homebrew on 64-bit ARM Linux is not tested on each release; the binary it installs is.
- **A tap you added first.** Homebrew trusts the formula when you install it by its full name, as
  above. If you added the tap first, with `brew tap bfloo-crew/tap`, and Homebrew refuses to load
  it, trust the one formula and run the install again:

  ```bash
  brew trust --formula bfloo-crew/tap/bfloo
  ```

### With the install script

Run this in a terminal:

```bash
curl -fsSL https://github.com/bfloo-crew/bfloo/releases/latest/download/install.sh | sh
```

The script:

- picks the platform it runs on;
- takes the newest release, which is never a release candidate;
- downloads that release's archive for the platform and its `SHA256SUMS`;
- installs nothing unless the archive's sha256 is the one `SHA256SUMS` lists for it;
- runs the unpacked `bfloo` once, and installs nothing unless it reports the release's version;
- puts `bfloo` in `~/.local/bin`, or in the folder `$BFLOO_INSTALL_DIR` names (an absolute path).

It never uses `sudo` and edits no start-up file. When the folder is not on your `PATH`, it says so
and prints the line to add to your shell's start-up file (`~/.zshrc` or `~/.bashrc`); add it and
open a new terminal:

```bash
export PATH="$HOME/.local/bin:$PATH"
```

### Check it works

Whichever way you installed it:

```bash
bfloo --version
```

```text
0.2.0
```

`bfloo --help` lists the commands. Next:

- In a project of your own, run [`bfloo init`](init.md) to write its `bfloo/config.yaml`, then
  `bfloo review` with [the command for your tool](migrate-command.md#one-command-for-each-tool).
- To try it on a small example first, follow [Getting started](getting-started.md).
- For anything else, see [What do you want to do?](README.md#what-do-you-want-to-do)

## Install a given version

Name the release with its tag, which starts with a `v`, and take the install script of that same
release, so a later release cannot change what runs:

```bash
curl -fsSL https://github.com/bfloo-crew/bfloo/releases/download/v0.2.0/install.sh | sh -s -- --version v0.2.0
```

`bfloo --version` then prints the version without the `v`: `0.2.0`.

A release candidate, such as `v0.2.0-rc.1`, is installed only this way, with its own tag in both
places: the plain command above never picks one. Homebrew installs the newest release alone; for
any other, use the script as above. The releases are listed on the
[releases page](https://github.com/bfloo-crew/bfloo/releases).

### Into a folder of your project

To keep the binary in the project, so that the project names the version it uses, give the script
the folder in `BFLOO_INSTALL_DIR`. Run this in the project's root folder:

```bash
curl -fsSL https://github.com/bfloo-crew/bfloo/releases/download/v0.2.0/install.sh | BFLOO_INSTALL_DIR="$PWD/.tools/bin" sh -s -- --version v0.2.0
```

The script makes the folder, checks the archive against `SHA256SUMS` as always, and puts `bfloo`
there. The folder must be an absolute path: the script refuses a relative one, which is why the
command starts it with `$PWD`. The script does not put the folder on your `PATH`, so run the binary
by its path, or add the folder as the script says:

```bash
.tools/bin/bfloo --version
```

Do not commit the binary. Add its folder to `.gitignore`, so that each clone runs the command once:

```bash
echo '.tools/' >> .gitignore
```

## The same steps by hand

The script does nothing you cannot do yourself. Download two files from the release's page, in a
folder of your own: the archive for your platform and `SHA256SUMS`. The archive is one of
`bfloo-darwin-arm64.tar.gz`, `bfloo-darwin-x64.tar.gz`, `bfloo-linux-x64.tar.gz` and
`bfloo-linux-arm64.tar.gz`. Fetch them with `curl`, as the script does, with the release's tag
in the address (here `v0.2.0` and `bfloo-darwin-arm64.tar.gz`):

```bash
curl -fsSLO https://github.com/bfloo-crew/bfloo/releases/download/v0.2.0/bfloo-darwin-arm64.tar.gz
curl -fsSLO https://github.com/bfloo-crew/bfloo/releases/download/v0.2.0/SHA256SUMS
```

Check the archive against its line of `SHA256SUMS`. On macOS, for the Apple silicon archive:

```bash
grep ' bfloo-darwin-arm64.tar.gz$' SHA256SUMS | shasum -a 256 -c -
```

On Linux, for the x86-64 archive:

```bash
grep ' bfloo-linux-x64.tar.gz$' SHA256SUMS | sha256sum -c -
```

Each prints the archive's name and `OK`, and prints `FAILED` when the file is not the listed one.
Use the archive's own name in the command. Only when it prints `OK`, unpack the archive, which
holds one file, `bfloo`, and move it into a folder on your `PATH`. A check that prints nothing has
checked nothing, so do not go on:

```bash
tar -xzf bfloo-darwin-arm64.tar.gz bfloo
mkdir -p ~/.local/bin
mv bfloo ~/.local/bin/bfloo
```

A binary downloaded with `curl` runs on macOS with no warning: macOS marks a file that a browser
downloads, not one that `curl` downloads, and it is the mark that brings the warning. So the steps
above use `curl`.

The archive holds no licence file. The licence texts, of the Bfloo CLI and of everything inside it,
are in the program itself: [`bfloo licenses --full`](licenses.md) prints them, whichever way you
installed it.

## What the checksum guards

The check tells you the archive is the file the release lists, and that it arrived undamaged: a
download cut short or changed on the way fails it.

It does not tell you who made the release. `SHA256SUMS` is in the same release as the archives, so
whoever could change an archive could change `SHA256SUMS` too. The same holds for Homebrew: the
formula's checksums are copied from that `SHA256SUMS`, so they catch damage, not a changed
release. And when you run the script, the script itself is what you trust: it is a file of the
release, and you run it as you download it. Read it first if you want to know what it does; it is
a shell script.

The checksum alone cannot say who published a release. For that, ask GitHub, as the next section
shows.

## Check a release with GitHub

Every release from `0.1.0` on, and every release candidate after it, is immutable on GitHub: once it
is published, nobody can add, remove or replace a file in it. GitHub also signs a list of the
release's files, with the release's tag. You can check a release, or one file you downloaded,
against that signature. You need GitHub's command line, `gh`, signed in to GitHub.

To check the whole release:

```bash
gh release verify v0.2.0 -R bfloo-crew/bfloo
```

It prints the id of the release's tag, says that the release is verified, and lists each file of the
release with its sha256. That id is not the commit's: the tag is an annotated tag, which has an id
of its own. To see the commit it names:

```bash
git ls-remote https://github.com/bfloo-crew/bfloo 'refs/tags/v0.2.0^{}'
```

To check one file, such as the archive you downloaded, in the folder that holds it:

```bash
gh release verify-asset v0.2.0 bfloo-darwin-arm64.tar.gz -R bfloo-crew/bfloo
```

When the file is not the one the release holds, for example because it was changed after you
downloaded it, the command fails with exit code `1`.

What a pass proves: the signature covers the tag and the files, so the file is the one published in
that release of this repository, at the commit its tag names, and nobody has replaced it since.
What it does not prove: that the binary was built from the source of that commit. It is a check of
who published the file and that it did not change, not of how it was made.

## Upgrade

With Homebrew:

```bash
brew upgrade bfloo-crew/tap/bfloo
```

With the install script, run the install again. It puts the newest release over the one you have,
and leaves the old one in place when anything fails.

If your project pins a release, the Action and the CLI that your deploy job installs are pinned
apart. To move to a new release, change every `uses: bfloo-crew/bfloo@...` line and every
`--version v...` in one pull request, together with the tag in the address of the install script,
and read that release's section of the
[changelog](https://github.com/bfloo-crew/bfloo/blob/main/CHANGELOG.md) first
([pinning a version](versioning.md#pinning-a-version)).

## Uninstall

With Homebrew, remove the formula, then the tap:

```bash
brew uninstall bfloo-crew/tap/bfloo
brew untap bfloo-crew/tap
```

With the install script, remove the file:

```bash
rm ~/.local/bin/bfloo
```

Or the file in the folder you chose with `$BFLOO_INSTALL_DIR`. The script puts no other file
anywhere; at most it made the folder itself, which you can remove too.

## Build from source

You need access to the repository's source, and Bun 1.5.0.

1. Install [Bun](https://bun.sh) 1.5.0. Check the version:

   ```bash
   bun --version
   ```

2. Clone the repository and install its dependencies:

   ```bash
   git clone https://github.com/bfloo-crew/bfloo.git
   cd bfloo
   bun install
   ```

3. Build the binary. Use `bun run build`, not a bare `bun build`, which starts Bun's own bundler:

   ```bash
   bun run build
   ```

   The binary is `packages/cli/dist/bfloo`. With a Bun that Bun didn't publish, such as the one of
   Homebrew's own formula, the build says that Bun's command line cannot be left out: every command
   of `bfloo` does the same, but the binary is about twice as big, and
   [acts as Bun where `BUN_BE_BUN=1` is set](how-it-works.md#what-the-bfloo-cli-never-does).

4. Put it on your `PATH`. This links it into `~/.local/bin`, so a later build is picked up with no
   copy:

   ```bash
   mkdir -p ~/.local/bin
   ln -sf "$PWD/packages/cli/dist/bfloo" ~/.local/bin/bfloo
   ```

   If `~/.local/bin` is not on your `PATH` yet, add the line shown under [Install](#install).

A binary built this way is not a release: `bfloo --version` prints `0.0.0-dev`.
