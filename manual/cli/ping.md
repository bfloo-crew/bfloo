# `bfloo ping`

`bfloo ping` connects to each database your [config file](config.md) lists, reads from it without
changing anything, and says whether it can be reached. Use it to check a connection before you
run [`review`](review.md) or [`gate`](gate.md), and in CI to check a secret is set.

## Usage

```bash
bfloo ping [options]
```

## Options

| Option         | Value    | Default | What it does                                                                              |
| -------------- | -------- | ------- | ----------------------------------------------------------------------------------------- |
| `--env`        | `<name>` |         | Checks only this environment, and fails the run when a database of it is not set up here. |
| `--db`         | `<name>` |         | Checks only this database, in every environment that lists it.                            |
| `--json`       |          |         | Prints the result as JSON, for scripts and agents.                                        |
| `-h`, `--help` |          |         | Shows the command's help.                                                                 |

`--env` and `--db` together check one database in one environment. They pick something the config
has already. In [`init`](init.md), they name something new.

## What it reads and writes

It reads `bfloo/config.yaml`, the `.env` files the checked environments list, your shell's
variables, and the certificate authority's file when the connection names one. It writes nothing
to disk, and nothing to the database.

Every database checked is checked at once, all environments together, and reported in the config's
order. For each database:

1. Every variable its connection reads must hold a value (shell first, then the environment's
   `env_files`, then the project's: the order [`env`](env.md) shows). If one does not, the
   database is "not set up here", and the Bfloo CLI does not try to connect.
2. The connection's settings are checked before anything is sent: an address that cannot be read,
   a port that is not a port, a weak TLS mode (see [TLS](#tls)). A variable that holds no address
   at all fails on its row, and `Next:` names the variable and shows what an address looks like:
   `check DATABASE_URL: an address looks like postgres://user:password@localhost:5432/database`.
   A value from your shell, or from a `.env` file git doesn't track, is not sent to a host that only
   the project's files name ([where a variable's value may go](config.md#where-a-variables-value-may-go)).
3. It connects, and runs one read-only transaction.
4. It checks the server runs PostgreSQL 15 to 18 (see
   [Supported PostgreSQL versions](#supported-postgresql-versions)).

### What read-only means

After connecting, it opens a read-only transaction (`READ ONLY`, at the `REPEATABLE READ` level)
and sets a statement time limit for it. It runs one `SELECT` that asks the server for its
version, its current user and database, whether the user is a superuser, and how its own session
is encrypted. It reads no table of yours. Then it rolls the transaction back and closes
the connection. The server refuses any write in a read-only transaction.

It names itself to the server as `bfloo` (`application_name`), so you can see it in
`pg_stat_activity`.

### What it never does

- It never prints a password. Its messages name variables, never values, and a password in a
  library's error message is replaced by `***`: a password of four characters or more wherever it
  appears, a shorter one only where it stands alone, so a word that contains it stays whole.
- It never reads `~/.pgpass`, and never lets libpq's `PG*` variables (`PGHOST`, `PGPASSWORD`,
  `PGSSLMODE` ...) change how it connects. A connection is what the config says. A server that asks
  for a password the connection does not give is a failure that says so.
- It never connects over a Unix socket. It connects over TCP.
- It never retries.

### Supported PostgreSQL versions

The Bfloo CLI works with PostgreSQL 15, 16, 17 and 18. A server that reports another major version
fails, and its line says which version it runs and which are supported:

```text
127.0.0.1:54704 runs PostgreSQL 14.12: Bfloo supports PostgreSQL 15 to 18.
```

There is no option to change this. The version is read from the server's own answer, so a provider
that runs one of the four passes.

### Time limits

Connecting gets ten seconds, and so does each query (the transaction's start, the time limit, the
`SELECT` and the rollback each have their own ten). A database that gives no connection within the
limit fails with `<host>:<port> didn't answer in time`, and `Next:` says to check the host, the port
and the network. A database that connects, but whose read runs past the limit, fails with
`<host>:<port> answered, but a read did not finish in time`, and `Next:` says to look in
`pg_stat_activity` and `pg_locks` for another session's lock or a busy server, or to check the
network, then run it again. No option changes the limits.

### TLS

Unless the connection says otherwise, the Bfloo CLI asks for TLS and checks the server's
certificate and name (`verify-full`) for every host except `localhost`, `127.0.0.1` and `::1`.
Those three get no TLS (`disable`). Any other name counts as another machine, `127.0.0.2`,
`0.0.0.0`, `host.docker.internal` and a Compose service name included.

- `allow` and `prefer`, which may connect without encryption, are refused.
- `require` and `disable` leave another machine's server unchecked, and so does `verify-ca` with
  no `ca_file` (or `sslrootcert`): without the file, any certificate a public authority signed is
  taken. The Bfloo CLI refuses them before connecting, unless the connection has
  `allow_unverified_tls: true`. The report then shows the database as reached like any other, and
  its line says the config allows it.
- A server that does not speak TLS, reached with the default for another machine, fails with a
  message that says how to turn TLS on, or how to allow no TLS.
- A certificate that is not signed by a trusted authority, is not for the name, has expired or has
  been revoked fails with a message that says which.
- Client certificates are not supported yet: an address with `sslcert`, `sslkey` or `sslpassword`
  is refused.

The keys that set all this (`tls.mode`, `tls.ca_file`, `tls.server_name`, `allow_unverified_tls`)
and the `sslmode` and `sslrootcert` of an address are in [the config file](config.md#tls).

### What a database's line says

On success: `PostgreSQL 16.16   127.0.0.1:54703/postgres   postgres (superuser)   no TLS, this
machine`: the server's version, the host and port from the config and the database as the server
says it, the role as the server says it (`(superuser)` when it is one), and how the session is
encrypted:

| Words                                                 | Means                                                                                                 |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `no TLS, this machine`                                | No TLS, to this machine.                                                                              |
| `TLS 1.3, server verified`                            | The certificate and the name were checked.                                                            |
| `TLS 1.3, signer verified, name not checked`          | `verify-ca`, with the CA's file, or to this machine.                                                  |
| `TLS 1.3, server not verified, this machine`          | `require`, to this machine.                                                                           |
| `TLS 1.3, server not verified, allowed in the config` | `require`, or `verify-ca` with no CA's file, to another machine, allowed with `allow_unverified_tls`. |
| `no TLS, allowed in the config`                       | `disable`, to another machine, allowed with `allow_unverified_tls`.                                   |

`TLS (version not reported)` stands in for the version when the server gives none, as behind a
connection pooler.

With `channel_binding=require`, a second line under the database's line says the binding is used
only when the server offers it.

On failure, the row is a short phrase that says what happened, such as `127.0.0.1:1 refused the
connection` or `the server refused the password for postgres, or has no role by that name`. Every
name in it (a host, a role, a database) is shown bold and never quoted. Under it is the step to
take, behind `Next:`: what the failure itself says to do (`start PostgreSQL there, or check the host
and port`), or, for a refused password, the variable to check (`check DB_PASSWORD with bfloo env
--env local`, or the variable of the whole address for a connection written as a `url`), or, when
there is nothing more to say, where the variables come from (`bfloo env --env <name>`). A fix to
write in the config is shown as `Fix:` and the lines to copy. A value that would go to a host only
the project's files name has a line for the host and for each such value, with where it comes from,
above its `Next:`. The text names variables, never their values. In `--json`, the same failure is one
sentence in `problem.message`.

A database whose variables have no value is `– not set up here: ...`; with `--env`, it is `✗`.

The first line counts them, as in `bfloo ping · reached · the database reached`, `bfloo ping ·
reached · all 3 databases reached` or `bfloo ping · 1 failed · 1 of 2 databases reached`. A count
of databases not set up follows, as in `; 1 not set up here`.

When no database could be tried, because every variable is missing, the first line says so and the
report ends with a next step. This is the report for one database, with the exit code `1`:

```text
bfloo ping · nothing checked · no database could be tried: its variables are not set

  production
  └─ – main   not set up here: PRODUCTION_DATABASE_URL isn't set

  Next: bfloo env shows where each variable is looked for
```

With more than one database, the line reads `their variables are not set`. The next step comes only
when nothing was checked: a run that reached some database and left others not set up has none. The
first line says `no environment is set up here` only when nothing was checked and no database is
missing its variables. With `--env`, the row is `✗`, and its next step is
`bfloo env --env <name> shows where it's looked for`.

Without a terminal, or in CI, no spinner is drawn. On a terminal outside CI, the Bfloo CLI shows a
spinner on stderr while it connects, and erases it for the report on stdout.

## Environment variables

Every variable the config names with `{ env: NAME }` is read, from your shell first. Nothing else
changes a connection. `PATH` is where `git` is looked for, to ask whether it tracks a `.env` file.

| Variable                                            | Effect                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NO_COLOR`, `FORCE_COLOR`, `CLICOLOR_FORCE`, `TERM` | Colour is off when `NO_COLOR` is set to anything but nothing, and when `FORCE_COLOR` is `0` or `false`. Otherwise it is on when `CLICOLOR_FORCE` (anything but nothing or `0`) or `FORCE_COLOR` (anything but nothing, `0` or `false`) forces it, even in a pipe or with `TERM=dumb`; without forcing it is on only in a terminal whose `TERM` isn't `dumb`. `NO_COLOR` and `FORCE_COLOR=0` win over forcing. Forcing colour never turns the spinner on. |
| `CI`                                                | Set to anything but nothing, `0` or `false`, it turns the spinner off, even on a terminal.                                                                                                                                                                                                                                                                                                                                                               |

## Exit codes

| Code | When                                                                                                                                                                                                            |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | Every database checked is reachable. A database that is not set up here does not count against it, unless you gave `--env`. At least one database must have been checked.                                       |
| `1`  | A database failed. Or `--env` was given and a database is not set up. Or nothing could be checked, because no database is set up. Or there is no project here, or the config could not be read or has problems. |
| `2`  | `--env` or `--db` names something the config does not have, or an option is unknown.                                                                                                                            |
| `3`  | A bug in the Bfloo CLI.                                                                                                                                                                                         |

Plain `bfloo ping` exits 0 when some databases are reachable and others are only "not set up here".
A CI job that forgot a secret passes, unless it gives `--env <name>`: use `--env` in CI. `--db`
alone does not make a run strict. When nothing is set up at all, plain `bfloo ping` exits 1.

A signal stops the spinner and exits with its code (see [exit codes](exit-codes.md)).

## JSON output

`--json` prints one line of JSON on stdout, with no spinner, and the exit code of the text run.
When the config cannot be used, or `--env` or `--db` names nothing, it prints `{"problems": [...]}`
(see [JSON output](json.md)).

```json
{
  "environments": [
    {
      "name": "local",
      "connections": [
        {
          "database": "main",
          "status": "reachable",
          "target": {
            "host": "127.0.0.1",
            "port": 54703,
            "database": "postgres",
            "role": "postgres"
          },
          "server": { "version": "16.16", "superuser": true },
          "tls": {
            "mode": "disable",
            "default": true,
            "version": null,
            "allowed_unverified": false
          }
        },
        {
          "database": "analytics",
          "status": "failed",
          "problem": {
            "kind": "connection",
            "message": "The server refused the password for postgres, or has no role by that name: check ANALYTICS_URL with bfloo env --env local."
          }
        }
      ]
    },
    {
      "name": "production",
      "connections": [
        {
          "database": "main",
          "status": "not_set_up",
          "variables": ["PROD_DB_HOST", "PROD_DB_USER", "PROD_DB_PASSWORD"]
        }
      ]
    }
  ]
}
```

| Field                            | Type             | Meaning                                                                             |
| -------------------------------- | ---------------- | ----------------------------------------------------------------------------------- |
| `environments[].name`            | string           | The environment's name.                                                             |
| `environments[].connections[]`   | array of objects | One per database checked, in the config's order.                                    |
| `database`                       | string           | The database's name in the config.                                                  |
| `status`                         | string           | `reachable`, `failed` or `not_set_up`.                                              |
| `target.host`, `target.port`     | string, number   | Where it connected, as the config says.                                             |
| `target.database`, `target.role` | string           | The database and user the config asked for.                                         |
| `server.version`                 | string           | The server's version, such as `16.16`.                                              |
| `server.superuser`               | boolean          | Whether the role is a superuser.                                                    |
| `tls.mode`                       | string           | `disable`, `require`, `verify-ca` or `verify-full`.                                 |
| `tls.default`                    | boolean          | `true` when the Bfloo CLI chose the mode, because the config wrote none.            |
| `tls.version`                    | string or null   | The TLS version of the session, `null` when the server reports none.                |
| `tls.allowed_unverified`         | boolean          | `true` when another machine's server is left unchecked, and the config allowed it.  |
| `problem.kind`                   | string           | `settings`, `weak_tls`, `connection` or `unsupported_version`.                      |
| `problem.message`                | string           | What went wrong and what to do, as a sentence or two.                               |
| `problem.fix`                    | array of strings | What to write to fix it, when there is a fix, such as `allow_unverified_tls: true`. |
| `variables`                      | array of strings | The variables with no value. Only with `not_set_up`.                                |

`target`, `server` and `tls` are only with `reachable`, and `problem` only with `failed`. In the
text line, the database and role are the server's own answer. In `target`, they are the config's.
A pooler can make them differ.

`problem.kind` here is not the `kind` of a refusal of the whole run in `problems` (see
[JSON output](json.md)).

## Examples

### Check everything

In a project with a local database that is up, a second one with a wrong password, and a
production that is set in CI only:

```bash
bfloo ping
```

```text
bfloo ping · 1 failed · 1 of 2 databases reached; 1 not set up here

  local
  ├─ ✓ main        PostgreSQL 16.16   127.0.0.1:54703/postgres   postgres (superuser)   no TLS, this machine
  └─ ✗ analytics   the server refused the password for postgres, or has no role by that name
                   Next: check ANALYTICS_URL with bfloo env --env local
  production
  └─ – main        not set up here: PROD_DB_HOST, PROD_DB_USER and PROD_DB_PASSWORD aren't set
```

The exit code is 1.

### One database

```bash
bfloo ping --db main
```

```text
bfloo ping · reached · the database reached; 1 not set up here

  local
  └─ ✓ main   PostgreSQL 16.16   127.0.0.1:54703/postgres   postgres (superuser)   no TLS, this machine
  production
  └─ – main   not set up here: PROD_DB_HOST, PROD_DB_USER and PROD_DB_PASSWORD aren't set
```

The exit code is 0.

### One environment, in CI

```bash
bfloo ping --env production
```

```text
bfloo ping · 1 failed · 0 of 1 database reached

  production
  └─ ✗ main   PROD_DB_HOST, PROD_DB_USER and PROD_DB_PASSWORD aren't set
              Next: bfloo env --env production shows where they're looked for
```

The exit code is 1.

### The connection is refused, the database does not exist, TLS is weak

```bash
bfloo ping
```

```text
bfloo ping · 5 failed · 0 of 5 databases reached

  check
  ├─ ✗ a   0.0.0.0:54703 doesn't encrypt connections, and bfloo asks for TLS by default
  │        Next: turn TLS on at the server, or, if the network between is yours, add sslmode=disable to OFF_HOST_URL and allow it with allow_unverified_tls: true
  ├─ ✗ b   REQUIRE_URL asks for sslmode=require: the connection is encrypted, but nothing checks it reaches your server. Use sslmode=verify-full, or allow it for this connection in the configuration file
  │        Fix:
  │        │ allow_unverified_tls: true
  ├─ ✗ c   PREFER_URL asks for sslmode=prefer, which may connect without encryption and never checks the server: use sslmode=verify-full.
  ├─ ✗ d   127.0.0.1:1 refused the connection
  │        Next: start PostgreSQL there, or check the host and port
  └─ ✗ e   127.0.0.1:54703 has no database shop
           Next: create it, or check the database's name
```

The exit code is 1.

Here `a` reaches a local server by `0.0.0.0`, which counts as another machine, so TLS is asked for.
`b` and `c` are refused before any connection is made.

### A connection with no password

A connection written in parts, with no `password` key, to a server that asks for one:

```bash
bfloo ping
```

```text
bfloo ping · 1 failed · 0 of 1 database reached

  local
  └─ ✗ main   the server asks for a password, and the connection gives none
              Next: add password: { env: … }
```

### A host that does not exist

```bash
bfloo ping --db a
```

```text
bfloo ping · 1 failed · 0 of 1 database reached

  check
  └─ ✗ a   nosuchhost.invalid can't be found
           Next: check the host's name, or the network
```

### A name the config does not have

```bash
bfloo ping --db nope
```

```text
✗ bfloo/config.yaml has no database 'nope'

  databases   main and analytics

  Next: bfloo env lists every database and what it reads.
```

This goes to stderr, with exit 2.

## See also

- [The config file](config.md): the connection's keys, and TLS.
- [`bfloo env`](env.md): where each variable comes from.
- [`bfloo init`](init.md): writes the config.
- [JSON output](json.md): how every command's `--json` is written.
- [Exit codes](exit-codes.md): every exit code.
