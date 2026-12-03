# Install the Bfloo CLI

This page tells you what the Bfloo CLI runs on and how to get the `bfloo` command on your machine:
with one command, by hand, or by building it from source.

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
| `bfloo review`, `gate`      | the project's `bfloo/config.yaml`, which `bfloo init` writes                |
| `bfloo review`, `gate`      | git, with the project's repository checked out                              |
| `bfloo review`, `gate`      | Docker, unless `BFLOO_REPLAY_DATABASE_URL` points at a throwaway one        |
| `bfloo ping`, `gate`        | a PostgreSQL 15 to 18 database to connect to (the target), reachable by you |
| building the Bfloo CLI      | Bun 1.4.5, the version the repository pins                                  |

The binary itself needs no Node, Bun or other runtime. Your own migration command needs whatever
your project needs.

## Install

The release files download from GitHub with no token and no account, so the `curl` command below
works as it is.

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

Check it works:

```bash
bfloo --version
```

```text
0.1.0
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
curl -fsSL https://github.com/bfloo-crew/bfloo/releases/download/v0.1.0/install.sh | sh -s -- --version v0.1.0
```

`bfloo --version` then prints the version without the `v`: `0.1.0`.

A release candidate, such as `v0.2.0-rc.1`, is installed only this way, with its own tag in both
places: the plain command above never picks one. The releases are listed on the
[releases page](https://github.com/bfloo-crew/bfloo/releases).

## The same steps by hand

The script does nothing you cannot do yourself. Download two files from the release's page, in a
folder of your own: the archive for your platform and `SHA256SUMS`. The archive is one of
`bfloo-darwin-arm64.tar.gz`, `bfloo-darwin-x64.tar.gz`, `bfloo-linux-x64.tar.gz` and
`bfloo-linux-arm64.tar.gz`. Fetch them with `curl`, as the script does, with the release's tag
in the address (here `v0.1.0` and `bfloo-darwin-arm64.tar.gz`):

```bash
curl -fsSLO https://github.com/bfloo-crew/bfloo/releases/download/v0.1.0/bfloo-darwin-arm64.tar.gz
curl -fsSLO https://github.com/bfloo-crew/bfloo/releases/download/v0.1.0/SHA256SUMS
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

## What the checksum guards

The check tells you the archive is the file the release lists, and that it arrived undamaged: a
download cut short or changed on the way fails it.

It does not tell you who made the release. `SHA256SUMS` is in the same release as the archives, so
whoever could change an archive could change `SHA256SUMS` too. And when you run the script, the
script itself is what you trust: it is a file of the release, and you run it as you download it.
Read it first if you want to know what it does; it is a shell script.

## Upgrade

Run the install again. It puts the newest release over the one you have, and leaves the old one in
place when anything fails.

## Uninstall

Remove the file:

```bash
rm ~/.local/bin/bfloo
```

Or the file in the folder you chose with `$BFLOO_INSTALL_DIR`. The script puts no other file
anywhere; at most it made the folder itself, which you can remove too.

## Build from source

You need access to the repository's source, and Bun 1.4.5.

1. Install [Bun](https://bun.sh) 1.4.5. Check the version:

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

   The binary is `packages/cli/dist/bfloo`.

4. Put it on your `PATH`. This links it into `~/.local/bin`, so a later build is picked up with no
   copy:

   ```bash
   mkdir -p ~/.local/bin
   ln -sf "$PWD/packages/cli/dist/bfloo" ~/.local/bin/bfloo
   ```

   If `~/.local/bin` is not on your `PATH` yet, add the line shown under [Install](#install).

A binary built this way is not a release: `bfloo --version` prints `0.0.0-dev`.
