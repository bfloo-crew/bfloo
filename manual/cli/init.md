# `bfloo init`

`bfloo init` starts a project: it writes the project's first [config file](config.md) from the
database address your project already sets, and keeps your `.env` files out of git. Run it once,
in the folder of your code, before `env`, `ping`, `review` or `gate`.

It never writes a value. The config it makes says where a variable's value is read from, by the
variable's name. A password, or an address with one, stays in your `.env` file or your shell.

## Usage

```bash
bfloo init [options]
```

## Options

| Option           | Value      | Default                    | What it does                                       |
| ---------------- | ---------- | -------------------------- | -------------------------------------------------- |
| `--dir`          | `<folder>` | the folder `bfloo` runs in | Starts the project in this folder.                 |
| `--db`           | `<name>`   | the project folder's name  | Names the database in the new config.              |
| `--env`          | `<name>`   | `local`                    | Names the environment in the new config.           |
| `-y`, `--yes`    |            |                            | Takes the guesses without asking.                  |
| `--no-gitignore` |            |                            | Leaves `.gitignore` alone.                         |
| `--dry-run`      |            |                            | Shows what would be written, and writes nothing.   |
| `--json`         |            |                            | Prints the result as JSON, for scripts and agents. |
| `-h`, `--help`   |            |                            | Shows the command's help.                          |

A name given to `--db` or `--env` is lowercase letters, digits, `-` and `_`, starting with a
letter. Here `--db` and `--env` name something new. In [`env`](env.md) and [`ping`](ping.md) they
pick something the config already has.

Without `--db`, the database is named after the project's folder, the one `bfloo/` goes in, made to
fit that rule: lowercase, each run of other characters one `-`, anything before the first letter
and any `-` at the end dropped. A folder `shop` gives `shop`, `My Shop` gives `my-shop`, `web.client`
gives `web-client` and `2024-api` gives `api`. A folder with no letter in its name (`123`) gives
`app`.

## What it reads and writes

### What it guesses

The Bfloo CLI looks for a PostgreSQL address your project already sets, in this order:

1. The `.env` files in the project's folder: `.env.local`, then `.env.development`, then `.env`.
   The first file that sets an address wins.
2. Your shell's variables.

In each place it looks for a whole address first, then for an address in parts:

- A whole address in `DATABASE_URL`, then `POSTGRES_URL`. It counts only when it starts with
  `postgres://` or `postgresql://`. A `DATABASE_URL` that holds another database's address, such
  as MySQL, is passed over, and the report says so.
- Parts: `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` and `DB_PASSWORD`, then libpq's `PGHOST`,
  `PGPORT`, `PGDATABASE`, `PGUSER` and `PGPASSWORD`. The host, the name and the user must all be
  set in the same place. The port and the password are used only when they are set there too.

A variable set to nothing counts as not set. The Bfloo CLI reads a value only to tell what kind it
is, and never keeps it.

When the same variables are set in several files, they are one guess that lists each file. When
different variables reach the same host, port, database and role, they are one guess too, and the
report names the others as "Same address also in ...". When variables reach different addresses,
the first one found is used, and the report names the rest: "Also found ...".

It looks at nothing else: not `.env.production`, `docker-compose.yml`, Prisma's or Drizzle's
files. A project that keeps its address elsewhere gets a config that reads `DATABASE_URL`, and a
note that no address was found.

When no address is found, the config reads `DATABASE_URL` (or `POSTGRES_URL` when `DATABASE_URL`
holds another database's address, or `BFLOO_DATABASE_URL` when both do) from `.env.local` when
that file exists. Otherwise it reads it from `.env`, unless `.env` is a folder or git tracks it:
then it is `.env.local` too. The report tells you to add the variable there.

### What it asks

On a terminal, it asks up to four questions, on stderr:

1. Which address, when more than one was found. Press Enter for the first.
2. Which variable will hold the address, when none was found. Enter takes the default.
3. Which schemas the Bfloo CLI should compare, offering `public`: the names separated by commas, or
   Enter for `public`. List every schema your migrations make: `bfloo init` never connects to your
   database, so it cannot read them for you. A name the config refuses (one starting with `pg_`,
   `information_schema` or `bfloo`), an empty one or one listed twice is asked again, with why. A
   name is taken as typed, apart from the spaces around it, which are dropped (a capital, a quote or
   a space inside it stay); one that holds a comma is written in the file instead.
4. `Write it?`, after showing the plan. `y` or Enter writes, `n` stops, `e` lets you change the
   names and the schemas: it asks them again, with the schemas you gave as the default, then shows
   the plan again. The question is not asked with `--dry-run`.

If you answer no, or the input ends, it prints `– Nothing written: you answered no` on stderr and
exits 1.

It asks nothing, and takes the first guess, when any of these holds:

- You gave `--yes` or `--json`.
- Stdin or stderr is not a terminal.
- The `CI` variable is set to anything but nothing, `0` or `false`.

Without a terminal, when no address is found, it uses the default variable and tells you to set it.
It writes `schemas: [public]`, and says in its report that the list is a starting point to check,
not something it read from your database ([The schemas](#the-schemas)).

### What it writes

- `bfloo/config.yaml` in the project's folder, created with its `bfloo/` folder when needed. It is
  written whole or not at all, and it never replaces a config that exists. A `bfloo` that is a
  symbolic link is refused: nothing is written through it.
- `.gitignore` in the project's folder, only when the project is in a git repository. It adds one
  line for each `.env` file the config lists, unless git already keeps the file out of every
  clone, or tracks it. A missing `.gitignore` is made. `--no-gitignore` skips this step.

The config for a project in a folder named `shop`, whose address is in `.env.local`:

```yaml
# bfloo's config: the project's databases, and where they run. It is committed with the code,
# so it holds no secret: a password, or an address with one, is read from a variable.
# Every option: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/config.md

# Each database, by a name you choose: each environment below says how to reach it.
databases:
  shop:
    # The schemas bfloo review and bfloo gate compare: list every schema your migrations make.
    schemas:
      - public

# Where the databases run: how each environment reaches them, by name.
environments:
  local:
    # .env files this environment reads variables from, before any the whole project reads.
    # A variable set in the shell wins over them.
    env_files:
      - .env.local

    # How to reach each database: its address, or its parts, each read from a variable or
    # written here (a password only read).
    connections:
      shop:
        url: { env: DATABASE_URL }
```

The database is written with its `schemas`, the one key every database needs ([The
schemas](#the-schemas)). `bfloo init` does not connect to your database, so it writes none of the
database's other keys (`version`, which tells `bfloo review` the PostgreSQL major to replay on, is
yours to add, see [the config file](config.md#databases)).

### The schemas

The schemas are the ones the Bfloo CLI compares, so the list should hold every schema your
migrations make. `bfloo init` can't know them, as it never connects to your database:

- On a terminal it asks, offering `public`, and writes what you answer, in the order you give it.
- Without a terminal, or with `--yes` or `--json`, it writes `schemas: [public]`. That is a starting
  point, not something read from your database, and the report says so in a warning. In `--json`,
  `schemas.source` is `starting_point`, where it is `asked` for names you answered.
- Check the list before you rely on it: a schema it leaves out is not compared. The rules a name
  keeps to are in [the config file](config.md#databases).

The text report's warning reads:

```text
⚠ The schemas to compare, public, are a starting point, not read from your database (bfloo init never connects): check them in bfloo/config.yaml, and list every schema your migrations make
```

An address in parts is written as `host`, `port`, `name`, `user` and `password` keys, each reading
its variable. When the variables come from your shell alone, no `env_files` key is written. For
what each key means, see [the config file](config.md).

### What it never does

- It never writes a value: not in the config, not in its output.
- It never creates or edits a `.env` file. It tells you which variable to add where.
- It never replaces or edits a config. When one exists, in the folder or in a folder above it, it
  stops with exit 1 and changes nothing.
- It never edits a `.env` file that git tracks, and never adds it to `.gitignore`. It warns that
  git's history keeps what it holds.
- It never commits, and never connects to a database.

## Environment variables

| Variable                                                                                  | Effect                                                                   |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `DATABASE_URL`, `POSTGRES_URL`, `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Read from your shell and your `.env` files to guess the address.         |
| `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD`                                  | Read from your shell and your `.env` files to guess the address.         |
| `CI`                                                                                      | Set to anything but nothing, `0` or `false`, it turns the questions off. |
| `NO_COLOR`, `FORCE_COLOR`, `CLICOLOR_FORCE`, `TERM`                                       | Turn colour off or on (see below).                                       |

Only the variables' names go in the config. `PG*` variables are read here to guess, but the Bfloo
CLI never uses them to connect.

Colour is off when `NO_COLOR` is set to anything but nothing, and when `FORCE_COLOR` is `0` or
`false`. Otherwise it is on when `CLICOLOR_FORCE` (anything but nothing or `0`) or `FORCE_COLOR`
(anything but nothing, `0` or `false`) forces it, even in a pipe or with `TERM=dumb`; without
forcing it is on only in a terminal whose `TERM` isn't `dumb`. `NO_COLOR` and `FORCE_COLOR=0` win
over forcing.

## Exit codes

| Code | When                                                                                                                                                                                    |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | The config was written, or `--dry-run` showed what would be.                                                                                                                            |
| `1`  | A config exists in the folder or above it. A folder or file could not be read or written. You answered no, or the input ended. The config was written but its `.gitignore` step failed. |
| `2`  | The call was wrong: an unknown option, a bad `--db` or `--env` name, or a `--dir` that is empty, missing, a file, or inside `.git`.                                                     |
| `3`  | A bug in the Bfloo CLI.                                                                                                                                                                 |

When the `.gitignore` step fails, the config stays written and the report says what to do. A
`--dry-run` also exits 1 when git cannot say what it ignores. The signals' codes are in
[exit codes](exit-codes.md).

## JSON output

`--json` prints one line of JSON on stdout and asks nothing, as `--yes` does. A run that is
refused prints `{"problems": [...]}` instead, with exit 1 or 2 (see [JSON output](json.md)).

```json
{
  "project": "/home/me/shop",
  "config": "bfloo/config.yaml",
  "written": true,
  "engine": { "name": "postgresql" },
  "database": "shop",
  "schemas": { "names": ["public"], "source": "starting_point" },
  "environment": "local",
  "connection": {
    "found": "files",
    "variables": ["DATABASE_URL"],
    "files": [".env.local"],
    "also_set": [],
    "alternatives": [],
    "passed_over": [],
    "unreadable": [],
    "elsewhere": []
  },
  "git": {
    "status": "repository",
    "files": [{ "file": ".env.local", "status": "added" }],
    "config_ignored_by": null
  },
  "next": ["bfloo env", "bfloo ping"]
}
```

| Field                     | Type             | Meaning                                                                                                                                                       |
| ------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `project`                 | string           | The project's folder, as an absolute path.                                                                                                                    |
| `config`                  | string           | The config's path, from the folder `bfloo` ran in.                                                                                                            |
| `written`                 | boolean          | `false` with `--dry-run`.                                                                                                                                     |
| `engine`                  | object           | `name` is `postgresql`; it has no version, as `init` never connects.                                                                                          |
| `database`                | string           | The database's name.                                                                                                                                          |
| `schemas.names`           | array of strings | The schemas the config lists for the database. Never read from the database: `init` never connects.                                                           |
| `schemas.source`          | string           | `asked` when you answered the question, `starting_point` when `init` wrote `public` for you to check.                                                         |
| `environment`             | string           | The environment's name.                                                                                                                                       |
| `connection.found`        | string           | Where the address was found: `files`, `shell` or `none`.                                                                                                      |
| `connection.variables`    | array of strings | The variables the config reads. With `none`, the one you are to set.                                                                                          |
| `connection.files`        | array of strings | The `.env` files the config lists. With `none`, the one to set it in.                                                                                         |
| `connection.also_set`     | array of objects | Other variables that reach the same address, each with `variables` and `files`.                                                                               |
| `connection.alternatives` | array of objects | Other addresses found and not used, each with `variables` and `files`.                                                                                        |
| `connection.passed_over`  | array of objects | Addresses that are not PostgreSQL's: `name`, and `file` (`null` for the shell).                                                                               |
| `connection.unreadable`   | array of objects | Files that could not be read: `file` and `reason`.                                                                                                            |
| `connection.elsewhere`    | array of objects | Files above the project that set an address: `file` and `variables`.                                                                                          |
| `git.status`              | string           | `repository`, `outside` (not in a repository), `no_git` (git is not installed) or `unreadable`.                                                               |
| `git.message`             | string           | What git said. Only with `unreadable`.                                                                                                                        |
| `git.files`               | array of objects | One per `.env` file the config lists: `file`, `status` and sometimes `message`. The status is `ignored`, `tracked`, `added`, `would_add`, `left` or `failed`. |
| `git.config_ignored_by`   | string or null   | The pattern that keeps `bfloo/config.yaml` out of git, when one does.                                                                                         |
| `next`                    | array of strings | The commands to run next, as the text lists them. Without an address, `bfloo ping`, and `bfloo env` first when a file could not be read.                      |
| `text`                    | string           | The config's text. Only with `--dry-run`.                                                                                                                     |

The JSON lists every file that could not be read, including a `.env` that is a folder, which the
text leaves out.

## Examples

### Start a project

The address is in `.env.local`, in a git repository:

```bash
bfloo init
```

```text
bfloo init · done, with a warning · wrote bfloo/config.yaml

  ⚠ The schemas to compare, public, are a starting point, not read from your database (bfloo init never connects): check them in bfloo/config.yaml, and list every schema your migrations make

  database      shop
  schemas       public
  environment   local, reads DATABASE_URL from .env.local
  ✓ .gitignore made, with .env.local

  Next
  1. bfloo env    where each variable comes from
  2. bfloo ping   connect, read-only, and check it
```

The first line is the verdict (`done`, `dry run`, or `done, with a warning`) and what was written.
Under it come the warnings, what the config holds, a mark for each step taken on `.gitignore` or
found on the way, and the next steps, numbered. Run on a terminal, where you were asked which
schemas to compare, it has no warning about them.

### See what it would write

```bash
bfloo init --dry-run
```

```text
bfloo init · dry run · would write bfloo/config.yaml

  ⚠ The schemas to compare, public, are a starting point, not read from your database (bfloo init never connects): check them in bfloo/config.yaml, and list every schema your migrations make

  database      shop
  schemas       public
  environment   local, reads DATABASE_URL from .env.local
  – Would add .env.local to .gitignore

  │ # bfloo's config: the project's databases, and where they run. It is committed with the code,
  │ # so it holds no secret: a password, or an address with one, is read from a variable.
  │ # Every option: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/config.md
  │
  │ # Each database, by a name you choose: each environment below says how to reach it.
  │ databases:
  │   shop:
  │     # The schemas bfloo review and bfloo gate compare: list every schema your migrations make.
  │     schemas:
  │       - public
  │
  │ # Where the databases run: how each environment reaches them, by name.
  │ environments:
  │   local:
  │     # .env files this environment reads variables from, before any the whole project reads.
  │     # A variable set in the shell wins over them.
  │     env_files:
  │       - .env.local
  │
  │     # How to reach each database: its address, or its parts, each read from a variable or
  │     # written here (a password only read).
  │     connections:
  │       shop:
  │         url: { env: DATABASE_URL }

  Nothing written (--dry-run).
```

### Choose between two addresses

With `DATABASE_URL` in `.env.local` and `POSTGRES_URL` in `.env`, on a terminal:

```text
? Several addresses found: which should bfloo read? (1)
  1  DATABASE_URL in .env.local
  2  POSTGRES_URL in .env
›
List every schema your migrations make: bfloo review and bfloo gate compare these and no others.
bfloo init never connects to your database, so it can't read them for you.
? Which schemas should bfloo compare? (separate several with commas) (public) public, app
bfloo init will write bfloo/config.yaml
  database      shop
  schemas       public and app
  environment   local, reads DATABASE_URL from .env.local
  .gitignore    gets .env.local
? Write it? (Y/n, e to edit) y
bfloo init · done · wrote bfloo/config.yaml

  ✓ .gitignore made, with .env.local

  Next
  1. bfloo env    where each variable comes from
  2. bfloo ping   connect, read-only, and check it
```

Pressing Enter at the first question took the first address, and the schemas were typed. Without a
terminal, or with `--yes`, the same address is taken without asking, `public` is the schemas, and
the report adds a line:

```text
• Also found POSTGRES_URL in .env, not used: edit the connection in bfloo/config.yaml to use it
```

### No address found

```bash
bfloo init
```

```text
bfloo init · done, with a warning · wrote bfloo/config.yaml

  ⚠ The schemas to compare, public, are a starting point, not read from your database (bfloo init never connects): check them in bfloo/config.yaml, and list every schema your migrations make

  database      shop
  schemas       public
  environment   local, reads DATABASE_URL from .env (not set yet)
  • No PostgreSQL address in .env.local, .env.development, .env or your shell
  ✓ .gitignore made, with .env

  Next
  1. Add DATABASE_URL to .env:
     DATABASE_URL=postgres://user:password@localhost:5432/database
  2. bfloo ping   connect, read-only, and check it
```

The placeholder address is only text in the report. No file gets it.

### Name the project's pieces, in a folder of the repository

```bash
bfloo init --dir apps/api --db orders --env staging --no-gitignore
```

```text
bfloo init · done, with a warning · wrote apps/api/bfloo/config.yaml

  ⚠ The schemas to compare, public, are a starting point, not read from your database (bfloo init never connects): check them in apps/api/bfloo/config.yaml, and list every schema your migrations make
  ⚠ Left apps/api/.gitignore alone (--no-gitignore): add .env.local to it

  database      orders
  schemas       public
  environment   staging, reads DATABASE_URL from .env.local

  Next, in apps/api:
  1. bfloo env    where each variable comes from
  2. bfloo ping   connect, read-only, and check it
```

### A project exists already

```bash
bfloo init
```

```text
✗ bfloo/config.yaml is here already

  Next: bfloo env shows what it reads, bfloo ping tests it; to add a database or an environment, edit it.
  https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/config.md
```

This goes to stderr, with exit 1. In a folder inside a project, the message says the folder
already belongs to it, and exits 1 too.

## See also

- [The config file](config.md): every key of the file `bfloo init` writes.
- [`bfloo env`](env.md): where each variable of the config comes from.
- [`bfloo ping`](ping.md): connect to each database, read-only.
- [Getting started](getting-started.md): the tutorial, from an empty folder to a first review.
- [JSON output](json.md): how every command's `--json` is written.
- [Exit codes](exit-codes.md): every exit code.
