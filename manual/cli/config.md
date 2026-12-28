# `bfloo/config.yaml`

`bfloo/config.yaml` tells the Bfloo CLI a project's databases and where they run. It sits in a
folder named `bfloo/` at the root of the project, and is committed with the code.

**Passwords, and addresses that carry one, always come from variables.** The file is committed,
so it never holds a secret: the Bfloo CLI refuses one written in it.

The Bfloo CLI finds the file from the folder it runs in or any folder above it, as git finds
`.git`, so every command that reads the file works from anywhere inside the project. The folder
that holds `bfloo/` is the project's folder: paths in the file are relative to it, unless said
otherwise below. A file in a folder above the one you run in is used only when it and its `bfloo/`
folder belong to you or to root, or you run as root: another user may have made a folder where you
happen to work, and a command that connects would use its file. Otherwise the command stops, says
which folder and whose file, and its next step is to run it in the project's own folder.

Which commands read the file:

- [`bfloo env`](env.md) and [`bfloo ping`](ping.md) read it, and need it.
- [`bfloo gate`](gate.md) reads it too: `--env` names one of its environments, the same ones
  `env` and `ping` use, and the gate checks one database per run. Of that target's database it
  reads [`schemas`](#databases), `version` (for a note only: the gate replays on the major its
  target runs) and [`image`](#databases).
- [`bfloo review`](review.md) needs it too, as it says which schemas to compare: without it, the
  review [ends with exit code `4`](review.md#a-review-needs-a-config), as the gate does. It reads
  three keys of a database, [`schemas`](#databases), `version`, the PostgreSQL major it replays on,
  and [`image`](#databases), the Docker image it starts the throwaway database from. A file with
  problems, or that can't be read, [ends the review at once](review.md#a-config-with-problems)
  (exit code `4`), with the problems listed.
- [`bfloo init`](init.md) writes it.

The Bfloo CLI works with PostgreSQL 15 to 18.

## The file `bfloo init` writes

[`bfloo init`](init.md) writes a file like this one, from the database address the project
already sets. This is the text `bfloo init --dry-run --yes` prints for a folder named `shop` with a
`.env` that holds `DATABASE_URL`:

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
      - .env

    # How to reach each database: its address, or its parts, each read from a variable or
    # written here (a password only read).
    connections:
      shop:
        url: { env: DATABASE_URL }
```

- `shop` is the database's name, here the name of the project's folder: `bfloo init` names the
  database after it, unless `--db` gives another. Under it are the database's own keys: `schemas`,
  the schemas the Bfloo CLI compares, here `public`, which `bfloo init` writes when it is not asked,
  as a starting point to check ([`schemas`](#databases) says how). Where the database runs, and how
  to reach it, are written under `environments`.
- `local` is an environment: a place the database runs, such as your machine, staging or
  production.
- `{ env: DATABASE_URL }` means "read it from the variable `DATABASE_URL`": from your shell, or
  else from `.env`, the file listed under `env_files`.

So `bfloo ping` reaches `shop`, in `local`, at the address `DATABASE_URL` holds.

## Common setups

### A production environment from CI's variables

Add an environment beside `local`. Its connection is written in parts, each read from a variable
your CI sets in the job's environment, or written as text where it is no secret:

```yaml
databases:
  main: { schemas: [public] }

environments:
  local:
    env_files: [.env]
    connections:
      main: { url: { env: DATABASE_URL } }

  production:
    connections:
      main:
        host: { env: DB_HOST }
        name: app
        user: { env: DB_USER }
        password: { env: DB_PASSWORD }
```

No `.env` file is needed in CI: the job's variables are read from the shell. No `tls` line is
needed either: for a server on another machine, the Bfloo CLI checks its certificate
(`verify-full`) unless told otherwise ([TLS](#tls)). Then, in CI:

```bash
bfloo ping --env production
```

The same environment is the one [`bfloo gate --env production`](gate.md) checks in a deploy
pipeline.

### PostgreSQL in Docker

**From your machine,** through the port Compose publishes (`ports: ["5432:5432"]`), the database is
on this machine: `DATABASE_URL` holds `postgres://app:secret@localhost:5432/app`, and nothing more
is needed. The Bfloo CLI connects without TLS to `localhost`, `127.0.0.1` and `::1`.

**From another container,** by the database's service name (`db`), the database is on another
machine as far as the Bfloo CLI can tell, and it asks for TLS, which a development database rarely
has. Turn TLS off, and say that it is meant:

```yaml
databases:
  main: { schemas: [public] }

environments:
  local:
    connections:
      main:
        host: { env: DB_HOST }
        name: app
        user: app
        password: { env: DB_PASSWORD }
        tls: { mode: disable }
        allow_unverified_tls: true
```

`DB_HOST` is `db`, set beside `DB_PASSWORD`, in the container's environment or a `.env` file: a
password goes only to [a host from the same side](#where-a-variables-value-may-go). With an address,
write `?sslmode=disable` at its end, and `allow_unverified_tls: true` beside `url`. Do this only
where the network between is yours, as Docker's network on your machine is.

### A server signed by your own certificate authority

A managed database or a company server often has a certificate signed by its own certificate
authority (CA), not by a public one. Give the Bfloo CLI the CA's certificate, a file you can
commit, as it holds no secret:

```yaml
databases:
  main: { schemas: [public] }

environments:
  production:
    connections:
      main:
        host: { env: DB_HOST }
        name: app
        user: { env: DB_USER }
        password: { env: DB_PASSWORD }
        tls: { mode: verify-full, ca_file: certs/db-ca.pem }
```

`ca_file` is relative to the project's folder. With an address, write
`?sslmode=verify-full&sslrootcert=certs/db-ca.pem` at its end.

## When the Bfloo CLI refuses a connection

`bfloo ping` says what went wrong as a short phrase, and under it, behind `Next:`, what to do. For
a server that does not do TLS, reached with the default for another machine:

```text
  └─ ✗ a   0.0.0.0:54703 doesn't encrypt connections, and bfloo asks for TLS by default
           Next: turn TLS on at the server, or, if the network between is yours, add sslmode=disable to OFF_HOST_URL and allow it with allow_unverified_tls: true
```

The phrases about TLS:

| The phrase says                             | What to do                                                                                         |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| … nothing checks it reaches your server     | Use `verify-full`, or give `verify-ca` its `ca_file`; on a network that is yours, allow it instead |
| … doesn't encrypt connections               | Turn TLS on there; on a network that is yours, `disable` it                                        |
| … isn't signed by an authority trusted here | Give the CA's certificate: `ca_file`, or `sslrootcert` in a URL                                    |
| … isn't for `<name>`                        | Connect by that name, or, in parts, give it as `server_name`                                       |
| … only takes encrypted connections          | Write `verify-full`: as `mode`, or as `sslmode` in a URL                                           |
| … has expired, or … isn't valid yet         | Renew it at the server, or check this machine's clock                                              |

"Allow it" is `allow_unverified_tls: true`, beside the connection's keys
([below](#tls)); `disable` to another machine needs it too.

[TLS](#tls) explains the modes. A phrase that says a variable "would go to a host that only the
project's files name" is about [where its value may go](#where-a-variables-value-may-go).

## The file, key by key

| Key            | Holds                                                                    |
| -------------- | ------------------------------------------------------------------------ |
| `env_files`    | Optional: `.env` files every environment reads ([Variables](#variables)) |
| `databases`    | The project's databases, at least one, by name, each with its keys       |
| `environments` | Where they run, at least one, by name: how each reaches its databases    |

**Names.** A database's or an environment's name is lowercase letters, digits, `-` and `_`,
starting with a letter: `main`, `analytics`, `local`, `staging-eu`.

A key the file doesn't know is refused, named with the one it most likely meant: `env_file` is
told `Unknown key 'env_file': did you mean env_files?` ([Checking it](#checking-it)).

### Databases

```yaml
databases:
  main:
    schemas: [public]
  analytics:
    schemas: [public, app]
    version: 17
    image: supabase/postgres:17.12.0.002
```

A database is its name, with its keys under it, `schemas` always among them. The names are the list
each environment's `connections` are checked against. A key a database doesn't know is refused,
named with the one it most likely meant.

| Key       | Holds                                                                          |
| --------- | ------------------------------------------------------------------------------ |
| `schemas` | Required, with no default: the schemas the Bfloo CLI compares, at least one    |
| `version` | Optional: the PostgreSQL major your team runs, a whole number from 15 to 18    |
| `image`   | Optional: the Docker image the throwaway database starts from, text, no spaces |

**`schemas`** is the list of the schemas your migrations make, and so the ones the Bfloo CLI
compares: list every one of them. A schema left out is not compared, so a change that touches only
it passes without a word. It has no default, because a default would be a guess about your database
that the Bfloo CLI could get wrong without saying so: a config without it is refused, with a line
to write that is a suggestion for you to adapt, not a default:

```text
  1  bfloo/config.yaml:2:3  databases.main.schemas
     A database lists the schemas to compare under schemas.
     Fix:
     │ schemas: [public]
```

- It is a list of at least one name, each written as text.
- A name is exact, as PostgreSQL stores it: `Billing` and `billing` are two schemas, and a name with
  a quote, a dot or a space is that name, written in quotes in YAML (`"my.schema"`). Nothing is
  folded to lowercase or quoted for SQL.
- A name listed twice is refused, at the second.
- A name PostgreSQL or the Bfloo CLI keeps for itself is refused, as the Bfloo CLI never compares
  it: any name starting with `pg_` (`pg_catalog`, `pg_toast`, `pg_temp_3`), `information_schema`,
  and `bfloo`. The problem quotes the name, points at it, and gives the list without it as the fix:

  ```text
    1  bfloo/config.yaml:3:23  databases.main.schemas[1]
       'pg_catalog' can't be listed in schemas: bfloo never compares the schemas PostgreSQL keeps for itself, whose names start with pg_.
       Fix:
       │ schemas: [public]
  ```

- `bfloo init` asks which schemas to compare, offering `public`; without a terminal, or with
  `--yes`, it writes `[public]` as a starting point and says so, as it never connects to your
  database to read the schemas it has. Check the list: [`init`](init.md) says how.

**What a run does with it.** [`bfloo review`](review.md) and [`bfloo gate`](gate.md) read the
schemas the list names, and no others, in every database they read: the replay's throwaway database
at each commit and, for the gate, its target. A table in another schema is no change and no drift,
so the schemas a platform keeps for itself (Supabase's `auth` or `vault`, say) can stay out of the
list ([a Supabase project](review.md#a-supabase-project) and
[a Neon database](review.md#a-neon-database) show it). The check that the throwaway database is
empty counts the tables in these schemas alone, a migration tool's and an extension's included, and
names every one it finds, in the `holds` line of the error (the whole error is on
[the review page](review.md)):

```text
  database   test_db
  address    127.0.0.1:54329
  holds      2 tables in the schemas compared: public.orders, public.profiles
```

- **Which databases a command reads.** `review` reads the databases it replays: every database in
  the file, or the one `--db` names. `gate` reads its target, the one database of the environment
  `--env` names.
- **A review needs the file.** Run where no `bfloo/config.yaml` is, it ends with exit code `4` and
  says that `bfloo init` starts one.
- **Several databases, one list.** A review replays every database it reads on one throwaway
  database, so their lists must name the same schemas: the order is only how a row is shown. Where
  they don't, the review is a wrong call (exit code `2`) that names each database with its list and
  says to replay one database with `--db <name>`. `gate` replays for one database, so it takes its
  target's list and asks nothing of the others.
- **A name no database has.** Which schemas a run compared, which the databases it read have and it
  did not compare, and which listed ones none of them has, is in the record's `schemas`
  ([JSON output](json.md#the-schemas-a-run-compared)): a name misspelt, or a schema your
  migrations never make, shows there in `not_found`. A run in which none of
  the listed schemas is in any database it read is refused after the migrations ran (exit code
  `4`), quoting the names written. `bfloo gate` says the same, with its own name in the first line:

  ```text
  ✗ bfloo review could not be made: none of the schemas bfloo/config.yaml lists is in the databases: 'pubic', 'ap'

    migrations   ran at both commits

    Next: check the names of the schemas in bfloo/config.yaml, then run it again.
    See every config option: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/config.md
  ```

- **What the gate reports as drift.** The gate compares the listed schemas only. A schema it lists
  that production has and the migrations never make is drift; a schema it does not list is not.

**`version`** tells [`bfloo review`](review.md) which PostgreSQL to replay the migrations on, as a
review has no database of yours to ask. It is the version of the database engine, which is
PostgreSQL: the only engine the Bfloo CLI works with today. `bfloo init` never writes it, as it
doesn't connect to your database; you add it. A review picks its major in this order, the first
that says one:

1. the option [`--engine-version`](review.md#options);
2. the `version` of the databases the review replays: every database in the file, or the one `--db`
   names. A database without the key has no say;
3. the database you give in `BFLOO_REPLAY_DATABASE_URL`: it runs a major, so the review replays on
   that one (15 to 18);
4. PostgreSQL 16.

A review replays every database of the project on one throwaway database, so the keys that are set
must agree. Where they don't, the review is a wrong call (exit code `2`) that names each database
with its major, and says to replay one database with `--db <name>`, or to say the version with
`--engine-version`. [`bfloo gate`](gate.md) takes no such choice: it replays on the major its
target database runs, and when this key says another for that database, it says so in one line
under its report and replays on the target's major all the same.

A value that is not a whole number from 15 to 18 is refused, as are a decimal and a number in
quotes; the problem names the value written, points at it, and gives the line to write:

```text
  1  bfloo/config.yaml:4:14  databases.main.version
     version must be a PostgreSQL major from 15 to 18, not '19'.
     Fix:
     │ version: 17
```

**`image`** is the Docker image the Bfloo CLI starts the throwaway database from, when it starts
one itself. Name one when your migrations lean on what a plain PostgreSQL does not have: the
schemas, roles and extensions of Supabase's own image, say
([a Supabase project](review.md#a-supabase-project) shows it). A neutral example is
`image: postgres:17-alpine`.

- It is text that is not empty, has no whitespace and does not start with a dash (Docker would
  read that as an option), an image as Docker names it: a tag (`postgres:17-alpine`), or a digest
  (`postgres@sha256:<digest>`). The problem names the value written, points at it, and gives the
  line to write:

  ```text
    1  bfloo/config.yaml:4:12  databases.main.image
       image must be the name of a Docker image, as text with no spaces and no leading dash, not 'postgres 17'.
       Fix:
       │ image: postgres:17-alpine
  ```

- **It says no major.** `version` does, and a run checks that the throwaway runs the major it was
  told, as it does for any image. Write the image's major in `version` (`version: 17` for
  `supabase/postgres:17.12.0.002`): a review with no `version` replays on PostgreSQL 16 and
  refuses an image of another major, saying so, with a next step that names the key (write
  `version` beside `image`, or change the `image`). [`bfloo gate`](gate.md) replays on the major
  its target runs, so the image must run that one.
- **Which image a run starts**, the first that says one:
  1. the option `--engine-image` of [`review`](review.md#options) or [`gate`](gate.md#options);
  2. the `image` of the databases the review replays: every database in the file, or the one `--db`
     names (a database without the key has no say). The gate takes its target's database;
  3. the pinned `postgres:<major>-alpine` image of the major the run needs.
- **Several databases, one image.** A review replays every database it reads on one throwaway
  database, so the keys that are set must agree. Where they don't, the review is a wrong call (exit
  code `2`) that names each database with its image, and says to replay one database with
  `--db <name>`, or to say the image with `--engine-image`, which wins over the key.
- **A database you give.** The key is for a throwaway the Bfloo CLI starts. With a database in
  `BFLOO_REPLAY_DATABASE_URL`, no image is started, so the key is not used, and the last line of
  the text report's footer says so, ending with the link to this page (the review's pull request
  comment says it in `How it was run`, as a line `Image … not used` under the database given):

  ```text
  • bfloo/config.yaml names the image supabase/postgres:17.12.0.002 for main; the run used the database given in BFLOO_REPLAY_DATABASE_URL, so the image was not used. https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/config.md
  ```

  There is no such line when `--engine-image` was given, or no database names an image. A database
  you start from a platform's image, Supabase's say, goes in the variable as the image's own
  `postgres` database: the platform's schemas are in it only, not in a database made inside the
  container (`CREATE DATABASE replay`), where a migration that refers to `auth.users` fails
  ([a Supabase project](review.md#a-supabase-project)). The emptiness check looks only at the
  schemas the config lists, so the platform's own tables do not count: keep their schemas out of
  `schemas`. Or leave the variable unset, and the Bfloo CLI starts the image from the key.

- **In the footer.** A run that started the throwaway from the key's image says so, with where
  each value came from. A review's first parenthesis is the version's, the second the image's; the
  gate's major comes from its target, so its line has the image's parenthesis alone:

  ```text
  Replayed on PostgreSQL 17.12 (bfloo/config.yaml), on the image supabase/postgres:17.12.0.002 (bfloo/config.yaml).
  ```

  A run with `--engine-image`, or the pinned image, says nothing of an image.

- **In [the GitHub Action](github-action.md#inputs)**, the `engine-image` input starts the
  container itself and gives its address, so the key is used only when that input is empty and the
  Bfloo CLI starts the throwaway.

### Environments

```yaml
environments:
  local:
    env_files: [.env.local]
    connections:
      main: { url: { env: DATABASE_URL } }
```

| Key           | Holds                                                               |
| ------------- | ------------------------------------------------------------------- |
| `env_files`   | Optional: `.env` files this environment reads, before the project's |
| `connections` | How to reach each database, at least one, by the database's name    |

Each name under `connections` is one of `databases`; a name that isn't is refused, with the one it
most likely meant. An environment needn't reach every database: `bfloo ping --env local` checks
the ones it lists, and `bfloo ping --db main` checks `main` in every environment that lists it.

[`bfloo gate --env <name>`](gate.md) reads the same environments. It checks one database per run,
so an environment you gate lists exactly one; with none or several, it says so and stops.

### A connection

A connection is written in one of two shapes: a URL, read from a variable, or its parts. Writing
both at once is refused.

**A URL:**

```yaml
connections:
  main: { url: { env: DATABASE_URL } }
```

`url` is always read from a variable, as a URL usually carries a password. It is a PostgreSQL URL:

```text
postgres://user:password@host:5432/database?sslmode=verify-full
```

- The scheme is `postgres://` or `postgresql://`.
- The user is needed. The database, left out, is the user's name, as with `psql`. The port, left
  out, is 5432. An IPv6 host is written in brackets: `postgres://app@[::1]/app`.
- A user or password holding a character with a meaning in a URL (`@ : / ? # [ ] %` or a space)
  writes it percent-encoded: `p@ss` is `p%40ss`. A malformed `%` is refused.
- One host only: several hosts (`host1,host2`) are refused, and so is a Unix socket (no host, a
  path, or `?host=`).

The Bfloo CLI reads three of the URL's parameters, each given once:

| Parameter         | Means                                                              |
| ----------------- | ------------------------------------------------------------------ |
| `sslmode`         | How the connection is encrypted ([TLS](#tls))                      |
| `sslrootcert`     | The CA's certificate to check the server against ([TLS](#tls))     |
| `channel_binding` | `disable`, `prefer` (when left out) or `require`                   |
| Any other         | Ignored, without a word: `connect_timeout`, `options` and the rest |

`sslcert`, `sslkey`, `sslpassword`, `sslcrl`, `sslcrldir` and `require_auth` are refused: they
would secure the connection in a way the Bfloo CLI doesn't support yet. It waits 10 seconds for a
connection, whatever the URL says, and names itself `bfloo` to the server.
`channel_binding=require` is a wish, not a guarantee: the driver binds the channel only when the
server offers to, and `bfloo ping` says so.

**Its parts:**

```yaml
connections:
  main:
    host: { env: DB_HOST }
    port: 5432
    name: app
    user: { env: DB_USER }
    password: { env: DB_PASSWORD }
    tls: { mode: verify-full }
```

| Key        | Holds                                                       | Needed |
| ---------- | ----------------------------------------------------------- | ------ |
| `host`     | The server's name or address: a variable, or text           | Yes    |
| `port`     | A number from 1 to 65535, or a variable; 5432 when left out | No     |
| `name`     | The database's name on the server: text or a variable       | Yes    |
| `user`     | The role to connect as: text or a variable                  | Yes    |
| `password` | Its password, read from a variable only                     | No     |
| `tls`      | How the connection is encrypted ([TLS](#tls))               | No     |

`port` is a number: `"5432"`, in quotes, is text, and refused. A `host` that starts with `/` (a
Unix socket) is refused when `bfloo ping` connects. Read `host` from a variable when `password` is
in your shell or your CI's secrets: a password from there is
[not sent to a host written here](#where-a-variables-value-may-go), this machine aside.

**Without a password,** the Bfloo CLI connects with none: it never reads `~/.pgpass`. If the
server asks for one, `bfloo ping` says so: for a URL, it names the variable that holds it; for
parts, it says to add `password: { env: … }`.

### TLS

How a connection is encrypted, and whether the Bfloo CLI checks it reaches your server, is its
mode:

| Mode          | Encrypted | Checks the server                                         |
| ------------- | --------- | --------------------------------------------------------- |
| `disable`     | No        | No                                                        |
| `require`     | Yes       | No                                                        |
| `verify-ca`   | Yes       | Its certificate is signed by the CA in `ca_file`          |
| `verify-full` | Yes       | That, and the certificate is for the host it connected to |

libpq's `allow` and `prefer` (libpq is PostgreSQL's own client library, whose words URLs use) are
refused: they may connect without encryption, and never check the server.

**When no mode is written,** the Bfloo CLI chooses by the host: `disable` on this machine
(`localhost`, `127.0.0.1` or `::1`, and only these), `verify-full` anywhere else, Docker's service
names included.

In the parts shape, `tls` holds the mode and what checks it:

| Key           | Holds                                                                    |
| ------------- | ------------------------------------------------------------------------ |
| `mode`        | One of the modes above; needed whenever `tls` is written                 |
| `ca_file`     | Optional: the CA's certificate, relative to the project's folder         |
| `server_name` | Optional: the name the certificate must be for, when it isn't the host's |

- `ca_file` is the path of the certificate's file, which the Bfloo CLI reads when it connects: a
  certificate is always read from its file, never from a variable's value.
- `ca_file` replaces the CAs the Bfloo CLI trusts out of the box (the public ones): only it is
  trusted.
  It is checked by `verify-ca` and `verify-full` alone, so beside `disable` or `require` it is
  refused. A file that is missing, can't be read or holds no certificate fails in `bfloo ping`.
- `server_name` is checked by `verify-full` alone, and refused beside any other mode.
- Both are text or a variable.

In a URL, the mode is `sslmode` and the CA's certificate `sslrootcert`, relative to the project's
folder too. There, as libpq does, `sslmode=require` with `sslrootcert` checks the signer, as
`verify-ca` does. `sslrootcert=system` means the CAs the Bfloo CLI trusts and `verify-full`; beside
any other `sslmode` it is refused.

**Unchecked TLS to another machine.** `disable` or `require` to a server on another machine leaves
the connection open to anyone on the network between: `require` encrypts it, but nothing checks it
reaches your server. So does `verify-ca` with no `ca_file` (or `sslrootcert`): without the file, the
CAs the Bfloo CLI trusts out of the box are the ones that count, and any certificate a public
authority signed is taken, one made for a domain that is not yours too. The Bfloo CLI refuses
these, unless the connection allows it with `allow_unverified_tls: true`; the way to fix it is to
give `ca_file`, or to write `verify-full`:

```yaml
connections:
  main:
    host: { env: DB_HOST }
    name: app
    user: app
    password: { env: DB_PASSWORD }
    tls: { mode: require }
    allow_unverified_tls: true
```

`allow_unverified_tls` sits beside the connection's other keys, in either shape, never inside
`tls`. `true` lets the connection go unchecked, and `bfloo ping` says in the database's line that
the config allows it; `false`, or leaving it out, refuses it. On this machine it is never needed.

### Variables

`{ env: NAME }` reads a value from a variable. A variable's name is letters, digits and `_`, not
starting with a digit.

| Keys                                             | Take                    |
| ------------------------------------------------ | ----------------------- |
| `host`, `name`, `user`, `ca_file`, `server_name` | Text, or a variable     |
| `port`                                           | A number, or a variable |
| `url`, `password`                                | A variable only         |

**The first place that sets a variable wins,** in this order:

1. the shell the Bfloo CLI runs in;
2. the environment's own `env_files`, in the order listed;
3. the project's `env_files`, in the order listed.

So the file listed first wins over those after it: `bfloo init` lists `.env.local` before `.env`,
as Next.js reads them.
A file listed in both places is read once, in the environment's place.

**An empty value counts as not set,** and the next place is looked in: `DB_HOST=` in the shell
doesn't hide `DB_HOST=db` in `.env`. If no place sets a variable, its connection isn't set up in
that environment: `bfloo ping` says so, and fails with `--env`.

**`env_files`** are relative to the project's folder, not to `bfloo/`; an absolute path is read as
it is. A file listed but missing is not an error: its variables are just not there, as in CI, and
`bfloo env` says it doesn't exist; for one that can't be read, such as a folder, it says why.

`bfloo env`, `bfloo ping` and `bfloo gate` read only the `.env` files the config lists.
`bfloo init`, before there is a config, looks for the project's address in the shell and in
`.env.local`, `.env.development` and `.env` in the project's folder. Finding none in a git
repository, it looks in those files in the folders above too, up to the repository's root, only to
say which one to list. It writes variables' names, never their values.

libpq's own variables (`PGHOST`, `PGPASSWORD`, `PGSSLMODE` and the rest) never change how the
Bfloo CLI connects: only the config does. The config can still read them, as `{ env: PGHOST }`.

`bfloo env` shows where each variable comes from (the shell, or a file and its line), never its
value.

### Where a variable's value may go

This file belongs to the project: whoever can commit to it can write any host in it. A password in
your shell belongs to you. So the Bfloo CLI sends a value from your side to another machine only
when the host is from your side too, and it checks that before it connects.

**Your side** is the shell, and a `.env` file git doesn't track. **The project's side** is this file,
and a `.env` file git tracks.

| The host comes from               | The value comes from | The value is |
| --------------------------------- | -------------------- | ------------ |
| Your side                         | Anywhere             | Sent         |
| The project's side                | The project's side   | Sent         |
| A `.env` file, tracked or not     | The same file        | Sent         |
| The project's side                | Your side            | Refused      |
| `localhost`, `127.0.0.1` or `::1` | Anywhere             | Sent         |

The rule covers `port`, `name`, `user` and `password` when they are read from a variable. A
connection written as a `url` always passes: its host and its password are one value. So does the
config `bfloo init` writes.

A connection it refuses says where the host and each value come from, and what to set:

```text
  └─ ✗ main   DB_PASSWORD would go to a host that only the project's files name
              host       db.example.com, from bfloo/config.yaml
              password   DB_PASSWORD, from the shell
              Next: if that host is yours, set DB_HOST in the shell beside DB_PASSWORD, and write host in the config as { env: DB_HOST }
```

Where git can't say whether it tracks a file (outside a repository, or with no `git` here), a host
in that file counts as the project's, and any other value in it as yours.

### What the file can't hold

- A password, or an address with one, anywhere: in `url`, `host`, a file's name or any other value.
  A value shaped `user:password@host` is refused too, even a name that only looks like one, such
  as a role `ops:team@corp`: read such a value from a variable.
- YAML's anchors and aliases (`&name`, `*name`), tags (`!!str`), directives (`%YAML`), and more
  than one document (`---`).
- A key written twice in the same mapping, or a key that is a list or a mapping.
- A key named `__proto__`.
- Values nested more than 64 levels deep.

Comments are welcome anywhere.

### Checking it

- `bfloo`, run bare, checks the file. When it is sound, it says so (`✓ bfloo/config.yaml is fine`,
  the file's path from the folder you run in) and shows the help; outside any project it says so
  (`– No Bfloo project here: no bfloo/config.yaml in this folder or any folder above it.`), tells
  you to start one with `bfloo init`, and shows the help. When it is not sound, it counts
  its problems and shows them all at once (the first 20, then how many more), numbered, each at
  its `file:line:column`, the file's path from the folder you run in, with the text that puts it
  right where there is one, and ends with a link to this page. A config with a misspelled key, a
  port in quotes and a password written in the file reads:

  ```text
  ✗ bfloo/config.yaml has 3 problems

    1  bfloo/config.yaml:5:5  environments.local.env_file
       Unknown key 'env_file': did you mean env_files?

    2  bfloo/config.yaml:10:15  environments.local.connections.main.port
       The port is a number, such as 5432: "5432" in quotes is text.
       Fix:
       │ port: 5432

    3  bfloo/config.yaml:13:19  environments.local.connections.main.password
       A password can't be written in this file: read it from a variable.
       Fix:
       │ password: { env: DB_PASSWORD }

    Next: put them right in bfloo/config.yaml.
    See every config option: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/config.md
  ```

  A file that is not YAML at all says what is wrong with it in plain words, such as
  `A { map must end with a } and stay indented under its key: close it, or indent this line.`, at
  the line the reading stopped on, such as `bfloo/config.yaml:3:1`.

- `bfloo env` shows where each variable the file reads comes from.
- `bfloo ping` connects to each database, read-only, in a transaction it rolls back, and says
  whether it can be reached, safely: the server's version, the role, whether it is a superuser,
  and the connection's TLS. Each query has 10 seconds. A server other than PostgreSQL 15 to 18 fails.

Every command that reads the file takes `--json`, for scripts and agents; with it, `env`, `ping` and
`gate` list every problem of the file, not only the first 20. The shapes are on
[the JSON page](json.md).

## What the Bfloo CLI reads in a `.env` file

```bash
# a comment
DB_HOST=db.internal
export DB_USER=app
DB_NAME="app"
DB_NOTE='single quotes keep \n as it is'
```

- `NAME=value`, with spaces around `=` and the value trimmed; `export` before it, and
  `NAME: value` (a colon, then a space), are read too.
- Values may be in double quotes, single quotes or backticks, and quoted ones may span lines.
  Inside double quotes, `\n` is a line break.
- A `#` outside quotes starts a comment, even in the middle of a value: `DB_NAME=app#2` is read as
  `app`. Quote a value that holds `#`; `bfloo env` points out a value cut this way.
- `$VAR` and `${VAR}` are kept as written, never expanded.
- A name set twice in one file takes its last value.
- A line the Bfloo CLI can't read is skipped, without a word.
