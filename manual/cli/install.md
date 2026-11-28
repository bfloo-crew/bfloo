# Install the Bfloo CLI

This page tells you what the Bfloo CLI needs and how to get the `bfloo` command on your machine.

The Bfloo CLI has no release yet, so you build it from source. The repository is private, so you
need access to clone it.

## What it needs

| You want to run             | You need                                                                    |
| --------------------------- | --------------------------------------------------------------------------- |
| `bfloo init`, `env`, `ping` | nothing more: `init` writes the config that `env` and `ping` read           |
| `bfloo review`, `gate`      | the project's `bfloo/config.yaml`, which `bfloo init` writes                |
| `bfloo review`, `gate`      | git, with the project's repository checked out                              |
| `bfloo review`, `gate`      | Docker, unless `BFLOO_REPLAY_DATABASE_URL` points at a throwaway one        |
| `bfloo ping`, `gate`        | a PostgreSQL 15 to 18 database to connect to (the target), reachable by you |
| building the Bfloo CLI      | Bun 1.4.4, the version the repository pins                                  |

The binary itself needs no Node, Bun or other runtime. Your own migration command needs whatever
your project needs.

The Bfloo CLI is built and tested in CI on Linux (ubuntu-24.04) and used on macOS. Windows is not
tested.

## Build from source

1. Install [Bun](https://bun.sh) 1.4.4. Check the version:

   ```bash
   bun --version
   ```

2. Clone the repository and install its dependencies:

   ```bash
   git clone https://github.com/Bfloo-App/bfloo.git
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

   If `~/.local/bin` is not on your `PATH` yet, add this line to your shell's startup file
   (`~/.zshrc` or `~/.bashrc`) and open a new terminal:

   ```bash
   export PATH="$HOME/.local/bin:$PATH"
   ```

## Check it works

```bash
bfloo --version
```

```text
0.0.0-dev
```

`bfloo --help` lists the commands. Next, try it on a project: [Getting started](getting-started.md).
