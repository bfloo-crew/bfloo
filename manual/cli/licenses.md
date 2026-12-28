# `bfloo licenses`

`bfloo licenses` shows the licence of the Bfloo CLI and of everything inside the `bfloo` program:
Bun, which runs it, and the npm packages it uses. With `--full` it adds the text of every licence.
Use it when you need to know what the program is made of, or when you pass the program on to others.

## Usage

```bash
bfloo licenses [options]
```

## Options

| Option         | Value | Default | What it does                                    |
| -------------- | ----- | ------- | ----------------------------------------------- |
| `--full`       |       |         | Adds the text of every licence, after the list. |
| `-h`, `--help` |       |         | Shows the command's help.                       |

## What it reads and writes

It reads the program itself and nothing else: no project, no config and no network. It writes
nothing and asks nothing. The list and the texts go to stdout; an error goes to stderr.

Every copy of `bfloo` holds every text, however you got it: with Homebrew, with the install script,
by hand or built from source. So whoever you give the program to has the texts too.

### What it tells you

The first line gives the licence of the Bfloo CLI itself, Apache 2.0, and how many npm packages are
inside. The list under it has two branches:

- **Bun.** The program holds the whole of Bun, and Bun is made of many other parts. The list names
  each part whose licence asks that you can get its source, and counts the others in one row, with
  the licences most of them are under.
- **npm packages.** Each package with code in the program, its version and its licence. A package
  that only builds or tests the Bfloo CLI is not inside, so it is not in the list.

With `--full`, each part follows with its texts, as its authors wrote them: the Bfloo CLI first,
then Bun, each part of Bun and each npm package. Above the texts stand the part's name, its version
where Bun says one, its licence and a link to its source. Some parts have a line or two more:

- `The source of the version inside: ...`: the licence, such as the MPL or the LGPL, asks that you
  can get the part's source. The link leads to it.
- `How to run bfloo with a changed one: ...`: the licence is the LGPL, which lets you change the
  part and use your own. The link leads to [the steps](#run-bfloo-with-a-changed-bun).
- A note, such as where Bun's own changes to the part are, or that the authors publish no text of the
  licence they name, so the standard text is shown.

A text that several parts share is there with each of them, so the whole is long: about 40,000
lines.

The licence of one part, libjpeg-turbo, asks that this page says: this software is based in part on
the work of the Independent JPEG Group.

## Environment variables

| Variable                                            | Effect                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NO_COLOR`, `FORCE_COLOR`, `CLICOLOR_FORCE`, `TERM` | Colour is off when `NO_COLOR` is set to anything but nothing, and when `FORCE_COLOR` is `0` or `false`. Otherwise it is on when `CLICOLOR_FORCE` (anything but nothing or `0`) or `FORCE_COLOR` (anything but nothing, `0` or `false`) forces it, even in a pipe or with `TERM=dumb`; without forcing it is on only in a terminal whose `TERM` isn't `dumb`. `NO_COLOR` and `FORCE_COLOR=0` win over forcing. |

## Exit codes

| Code | When                                                                                                                               |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | The list is shown, with `--full` the texts too.                                                                                    |
| `1`  | The Bfloo CLI runs from its source code, which has no texts inside. A release has them, and so has a binary you build from source. |
| `2`  | The call was wrong: an unknown option, or an argument.                                                                             |
| `3`  | A bug in the Bfloo CLI.                                                                                                            |

The signals' codes are in [exit codes](exit-codes.md).

## JSON output

There is none: the list and the texts are for a person to read. `--json` is an unknown option here,
and ends with exit code `2`. As in every wrong call with `--json`, the problem is then printed as
JSON, on stdout ([problems](json.md#problems)).

## Examples

### What is inside

```bash
bfloo licenses
```

The output, with `…` here for the rows left out:

```text
bfloo licenses · Apache 2.0 · Bun and 16 npm packages are inside

  Bun 1.5.0                           MIT
  ├─ Code of others in Bun’s files    LGPL 2 and others
  ├─ cssparser 0.36.0                 MPL 2.0
  …
  ├─ JavaScriptCore and WebKit        LGPL 2
  …
  ├─ TinyCC                           LGPL 2.1
  └─ 339 other parts                  MIT, Apache 2.0, BSD, ISC and others
  npm packages
  ├─ pg 8.23.1                        MIT
  …
  ├─ yaml 2.9.1                       ISC
  └─ zod 4.6.7                        MIT

  Next: bfloo licenses --full adds the text of every licence.
```

### Every text, in a file

```bash
bfloo licenses --full > bfloo-licences.txt
```

In a file or a pipe there is no colour, and each text has the lines its authors gave it. Each part
starts with a rule, its name and its licence:

```text
────────────────────────────────────────────────────────────────────────
pg 8.23.1 · MIT · https://www.npmjs.com/package/pg/v/8.23.1

MIT License

Copyright (c) 2010 - 2021 Brian Carlson

Permission is hereby granted, free of charge, to any person obtaining a copy
```

### Run `bfloo` with a changed Bun

Parts of Bun are under the LGPL: JavaScriptCore, which runs the JavaScript, TinyCC, a small C
compiler, and some of Bun's own files, which came from WebKit. You may change them and use the Bfloo
CLI with your own version, because it can be built on any Bun you give it:

1. Build Bun with your change. Take the source of Bun 1.5.0 and of the part, both as
   `bfloo licenses --full` links them, so that you start from the versions inside, and set your
   machine up as [Bun's guide](https://github.com/oven-sh/bun/blob/bun-v1.5.0/CONTRIBUTING.md) says.
   Then, in the folder of Bun's source:

   - **JavaScriptCore:** get its source as
     [the guide says](https://github.com/oven-sh/bun/blob/bun-v1.5.0/CONTRIBUTING.md#building-webkit-locally--debug-mode-of-jsc),
     change it, and run `bun run build:release:local`. Your Bun is `build/release-local/bun`.
   - **TinyCC:** apply Bun's own patches to your copy, the three files in `patches/tinycc`, as Bun does
     not do that for [a copy of yours](https://github.com/oven-sh/bun/blob/bun-v1.5.0/scripts/build/deps/README.md#iterating-on-a-dep-from-a-local-checkout).
     Change it, and run `bun run build:release --local-deps=tinycc=<its folder>`. Your Bun is
     `build/release/bun`.
   - **A file of Bun's own:** change it, and run `bun run build:release`. Your Bun is
     `build/release/bun`.

2. Get the source of your release of the Bfloo CLI, which `bfloo --version` names, and its
   dependencies. For this step you need the published Bun 1.5.0, as in
   [Build from source](install.md#build-from-source):

   ```bash
   git clone --branch "v$(bfloo --version)" https://github.com/bfloo-crew/bfloo.git
   cd bfloo
   bun install
   ```

3. Build the Bfloo CLI on your Bun. Give the platform it runs on (`bun-darwin-arm64`,
   `bun-darwin-x64`, `bun-linux-x64` or `bun-linux-arm64`) and the path of your Bun, here
   `~/my-bun/bun`:

   ```bash
   bun packages/cli/scripts/build.ts --version "$(bfloo --version)" --target bun-darwin-arm64 --compile-executable-path ~/my-bun/bun
   ```

   The binary is `packages/cli/dist/bfloo`, with your Bun inside. It is about twice as big as a
   release's, which leaves out the command line of Bun: only the Buns that Bun publishes are made so
   that a part can be left out, and the build says so.

## See also

- [Install the Bfloo CLI](install.md): every way to get it, and how to build it from source.
- [Exit codes](exit-codes.md): every exit code.
