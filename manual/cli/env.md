# `bfloo env`

`bfloo env` shows where each variable your [config file](config.md) reads comes from: your shell,
or a line of a `.env` file. Use it when `bfloo ping` says a variable isn't set, or to check which
file wins. It never shows a value.

## Usage

```bash
bfloo env [options]
```

## Options

| Option         | Value    | Default | What it does                                                                     |
| -------------- | -------- | ------- | -------------------------------------------------------------------------------- |
| `--env`        | `<name>` |         | Shows only this environment, and fails the run when a variable of it is not set. |
| `--json`       |          |         | Prints the result as JSON, for scripts and agents.                               |
| `-h`, `--help` |          |         | Shows the command's help.                                                        |

Without `--env`, every environment is shown, in the config's order, and a variable that is not set
does not fail the run: on a laptop, production's variables rarely are set. In CI, give `--env` for
the environment you are about to use. There is no `--db`: the command lists variables, not
databases.

## What it reads and writes

It reads `bfloo/config.yaml`, the `.env` files the shown environments list, and your shell's
variables. It writes nothing, connects to nothing and asks nothing.

For each environment, it lists every variable the environment's connections read, each once, in
the order the config writes them. Only a variable written as `{ env: NAME }` is listed. A value
written in the config is not a variable.

### Where it looks

The Bfloo CLI looks for each variable in this order, and the first place that holds a value wins:

1. Your shell.
2. The environment's own `env_files`, in the order listed.
3. The project's `env_files`, the key at the top of the config, in the order listed.

A variable set to nothing, such as `DB_HOST=`, counts as not set, and the next place is tried. When
no place holds a value, the variable is "set but empty" if some place sets it to nothing, and
"not set" otherwise.

A file listed in both places is read once, in the environment's place. A file that is missing, or
cannot be read, sets nothing, and a note says so. File paths are relative to the project's folder,
the one that holds `bfloo/`. Only the files of the environments shown are opened.

When your shell wins and a file sets a different value, the line names the file: `the shell
(.env.local, line 1, has another value, not used)`. This tells you a stale shell variable is
hiding the file's. When the file holds the same value, nothing is said.

How a `.env` file is read, and what a variable can be, is in
[the config file](config.md#variables). A name set twice in a file takes the last value. A line
that cannot be read is skipped without a word.

### What it tells you

Each variable's line is one of these:

| Line                                                    | Means                                                            |
| ------------------------------------------------------- | ---------------------------------------------------------------- |
| `the shell`                                             | Your shell holds the value.                                      |
| `.env, line 1`                                          | That line of that file holds the value.                          |
| `the shell (.env, line 1, has another value, not used)` | Your shell wins over a file with another value.                  |
| `set but empty in .env, line 2`                         | It is set, to nothing, and nowhere else.                         |
| `not set: looked in the shell and .env`                 | No place holds it. The places are named, in the order looked in. |

Each variable's row starts with a mark: `✓` when a place holds its value, `✗` when it is not set
or set to nothing, `⚠` when a value was cut short at an unquoted `#`: the line under that row
says so, and it is `cut` in the JSON.

The report is a tree. Its first line gives the verdict and the counts, as in
`bfloo env · 3 not set · production reads 3 variables`, or `bfloo env · all set · local reads 2
variables`. Under it, each environment is a branch that names the files it reads, with its
variables as rows. After the variables and a blank line, a note follows for each file that
cannot be used, each once: `• .env.local is listed but doesn't exist` or `⚠ .env.local can't be
read: it is a folder`. The last line is `Next:`, and it is there only when a variable is not set:
it says to set it in the shell or in a file the environment reads, then to run `bfloo ping`. With
`--env`, the command to run is `bfloo ping --env <name>`.

Everything goes to stdout, and nothing to stderr.

## Environment variables

Every variable the config names with `{ env: NAME }` is read, from your shell first. Libpq's `PG*`
variables never change how the Bfloo CLI connects, but the config can name them, and they are read
like any other.

| Variable                                            | Effect                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NO_COLOR`, `FORCE_COLOR`, `CLICOLOR_FORCE`, `TERM` | Colour is off when `NO_COLOR` is set to anything but nothing, and when `FORCE_COLOR` is `0` or `false`. Otherwise it is on when `CLICOLOR_FORCE` (anything but nothing or `0`) or `FORCE_COLOR` (anything but nothing, `0` or `false`) forces it, even in a pipe or with `TERM=dumb`; without forcing it is on only in a terminal whose `TERM` isn't `dumb`. `NO_COLOR` and `FORCE_COLOR=0` win over forcing. |

## Exit codes

| Code | When                                                                                                                                                       |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | The report is shown. Without `--env`, this holds even when variables are not set.                                                                          |
| `1`  | `--env` names an environment with a variable that is not set or set to nothing. There is no project here, or the config could not be read or has problems. |
| `2`  | `--env` names an environment the config does not have, or an option is unknown.                                                                            |
| `3`  | A bug in the Bfloo CLI.                                                                                                                                    |

The signals' codes are in [exit codes](exit-codes.md).

## JSON output

`--json` prints one line of JSON on stdout, with the same exit code as the text. With `--env` and a
variable not set, the document is printed and nothing goes to stderr. When the config cannot be
used, or `--env` names no environment, it prints `{"problems": [...]}` (see [JSON output](json.md)).

```json
{
  "environments": [
    {
      "name": "production",
      "files": [".env"],
      "variables": [
        {
          "name": "PROD_DB_HOST",
          "status": "set",
          "source": { "from": "file", "file": ".env", "line": 1, "cut": true }
        },
        {
          "name": "PROD_DB_USER",
          "status": "empty",
          "where": { "from": "file", "file": ".env", "line": 2 }
        },
        {
          "name": "PROD_DB_PASSWORD",
          "status": "set",
          "source": { "from": "file", "file": ".env", "line": 3, "cut": false }
        }
      ]
    }
  ],
  "files": [{ "path": ".env", "status": "read" }]
}
```

| Field                      | Type             | Meaning                                                                |
| -------------------------- | ---------------- | ---------------------------------------------------------------------- |
| `environments`             | array of objects | One per environment shown, in the config's order.                      |
| `environments[].name`      | string           | The environment's name.                                                |
| `environments[].files`     | array of strings | Its `.env` files, in the order looked in: its own, then the project's. |
| `environments[].variables` | array of objects | Its variables, each with a `name` and a `status`.                      |
| `files`                    | array of objects | Every file looked at, each once, in the order first listed.            |
| `files[].path`             | string           | The file's path, as listed in the config.                              |
| `files[].status`           | string           | `read`, `missing` or `unreadable`.                                     |
| `files[].reason`           | string           | Why it can't be read. Only with `unreadable`.                          |

A variable's `status` decides its other fields:

| `status`  | Other fields | When                                                                        |
| --------- | ------------ | --------------------------------------------------------------------------- |
| `set`     | `source`     | A place holds a value.                                                      |
| `empty`   | `where`      | It is set to nothing, and the first place that does so is `where`.          |
| `not_set` | `looked_in`  | No place sets it. `looked_in` is a list of every place looked in, in order. |

A place is `{ "from": "shell" }` or `{ "from": "file", "file": ".env", "line": 1 }`; `line` is left
out when it is unknown. `source` is a place with one more key: for a file, `cut` is `true` when an
unquoted `#` stopped the value, and the rest was read as a comment. For the shell, `source` may
hold `hides`, the `file` and `line` whose different value the shell is hiding. The value itself is
never in the document.

## Examples

### Every environment

```bash
bfloo env
```

```text
bfloo env · 3 not set · 2 environments read 5 variables

  local        reads .env.local, then .env
  ├─ ✓ DATABASE_URL       .env.local, line 1
  └─ ✓ ANALYTICS_URL      .env, line 1
  production   reads .env
  ├─ ✗ PROD_DB_HOST       not set: looked in the shell and .env
  ├─ ✗ PROD_DB_USER       not set: looked in the shell and .env
  └─ ✗ PROD_DB_PASSWORD   not set: looked in the shell and .env

  Next: set them in the shell or in a file the environment reads, then bfloo ping
```

The exit code is 0, although production's variables are not set.

### One environment, in CI

```bash
bfloo env --env production
```

```text
bfloo env · 3 not set · production reads 3 variables

  production   reads .env
  ├─ ✗ PROD_DB_HOST       not set: looked in the shell and .env
  ├─ ✗ PROD_DB_USER       not set: looked in the shell and .env
  └─ ✗ PROD_DB_PASSWORD   not set: looked in the shell and .env

  Next: set them in the shell or in a file the environment reads, then bfloo ping --env production
```

The exit code is 1.

### The shell wins over a file

```bash
DATABASE_URL=postgres://user:password@localhost/app bfloo env --env local
```

```text
bfloo env · all set · local reads 2 variables

  local   reads .env.local, then .env
  ├─ ✓ DATABASE_URL    the shell (.env.local, line 1, has another value, not used)
  └─ ✓ ANALYTICS_URL   .env, line 1
```

The exit code is 0.

### A value cut short, and a variable set to nothing

In a `.env` with `PROD_DB_HOST=db.example.com#primary` and `PROD_DB_USER=`:

```bash
bfloo env --env production
```

```text
bfloo env · 1 not set · production reads 3 variables

  production   reads .env
  ├─ ⚠ PROD_DB_HOST       .env, line 1
  │                       the value stops at '#', and the rest is read as a comment. Quote the value to keep it.
  ├─ ✗ PROD_DB_USER       set but empty in .env, line 2
  └─ ✓ PROD_DB_PASSWORD   .env, line 3

  Next: set it in the shell or in a file the environment reads, then bfloo ping --env production
```

A cut value does not count as not set, so the count is 1 and the exit code is 1.

### A listed file that is missing

```bash
bfloo env --env local
```

```text
bfloo env · 2 not set · local reads 2 variables

  local   reads .env.local, then .env
  ├─ ✗ DATABASE_URL    not set: looked in the shell, .env.local and .env
  └─ ✗ ANALYTICS_URL   not set: looked in the shell, .env.local and .env

  • .env.local is listed but doesn't exist
  • .env is listed but doesn't exist

  Next: set them in the shell or in a file the environment reads, then bfloo ping --env local
```

The exit code is 1. In CI, `.env` files are often absent and the shell holds the variables: a note
about a missing file is then no problem.

### A name the config does not have

```bash
bfloo env --env prod
```

```text
✗ bfloo/config.yaml has no environment 'prod'

  environments   local and production

  Next: bfloo env lists every environment and what it reads.
```

This goes to stderr, with exit 2.

## See also

- [The config file](config.md): the file, its `env_files` and how a `.env` file is read.
- [`bfloo init`](init.md): writes the config.
- [`bfloo ping`](ping.md): connects to each database.
- [JSON output](json.md): how every command's `--json` is written.
- [Exit codes](exit-codes.md): every exit code.
