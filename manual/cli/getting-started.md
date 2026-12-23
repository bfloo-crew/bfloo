# Getting started

This tutorial is a worked example with Drizzle. It takes you from an empty folder to a first review
and a first gate with the Bfloo CLI. You make a small Drizzle project, change its schema so a
migration drops a column, and let the Bfloo CLI review that change. Then you run the gate against a
database that holds the project's current schema. It takes about fifteen minutes.

You can skip this tutorial if you have a project of your own: follow the quick start for
[Drizzle](quick-start-drizzle.md), [Prisma](quick-start-prisma.md) or
[dbmate](quick-start-dbmate.md), or [pick your job](README.md#what-do-you-want-to-do).

You need:

- the `bfloo` command, from [Install](install.md)
- git
- Docker, running
- Node and npm

`bfloo review` needs the project's Bfloo config, which says which schemas to compare: step 3 writes
it. Step 5 gives it the address of the database `bfloo gate` reads.

The tutorial uses port `54329` and a container named `bfloo-tutorial`. Both are removed in the last
step.

## 1. Make the project

Make a folder and start a git repository on the branch `main`. A `.gitignore` keeps `node_modules`
out of it:

```bash
mkdir shop
cd shop
git init -b main
printf 'node_modules\n' > .gitignore
```

The tutorial makes git commits, so git needs your name and email. If `git commit` asks for them,
set them with `git config user.name` and `git config user.email`.

Write `package.json`. It pins exact versions, so the tutorial gives the same result each time:

```json
{
  "name": "shop",
  "private": true,
  "type": "module",
  "dependencies": {
    "drizzle-orm": "0.45.4",
    "pg": "8.23.1"
  },
  "devDependencies": {
    "drizzle-kit": "0.31.11"
  },
  "overrides": {
    "@esbuild-kit/core-utils": {
      "esbuild": "0.25.12"
    }
  }
}
```

The `overrides` entry is for a known advisory, not for the Bfloo CLI: drizzle-kit 0.31 pulls in an
old esbuild through its deprecated `@esbuild-kit` packages, and npm reports that esbuild as a
moderate vulnerability (GHSA-67mh-4wv8-2f99, about esbuild's development server, which this project
never runs). The entry gives those packages the esbuild drizzle-kit itself uses. Without it,
`npm install` reports four moderate vulnerabilities, all that one advisory; do not run
`npm audit fix --force`, which would downgrade drizzle-kit to 0.18.

Install the dependencies. This also writes `package-lock.json`, which `npm ci` needs later:

```bash
npm install
```

npm prints that the `@esbuild-kit` packages are deprecated, and may warn that esbuild's install
scripts are not approved; neither stops the tutorial. npm reports `found 0 vulnerabilities`.

Write `drizzle.config.ts`. It reads the database address from `DATABASE_URL`, the variable the Bfloo
CLI sets for your migration command:

```ts
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema.ts',
  out: './drizzle',
  dbCredentials: { url: process.env.DATABASE_URL! }
});
```

Write `src/schema.ts`, a `users` table with three columns:

```ts
import { pgTable, serial, text } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  email: text('email').notNull(),
  nickname: text('nickname')
});
```

Generate the first migration and commit everything:

```bash
npx drizzle-kit generate
```

```text
No config path provided, using default 'drizzle.config.ts'
Reading config file '~/shop/drizzle.config.ts'
1 tables
users 3 columns 0 indexes 0 fks

[✓] Your SQL migration file ➜ drizzle/0000_fuzzy_the_watchers.sql 🚀
```

The file name Drizzle picks is random, so yours differs.

```bash
git add -A
git commit -m "Add users"
```

Why: the review compares two commits, so `main` needs a migration to start from.

## 2. Change the schema

Work on a branch, as you would for a pull request:

```bash
git switch -c drop-nickname
```

Remove the `nickname` line from `src/schema.ts`:

```ts
import { pgTable, serial, text } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  email: text('email').notNull()
});
```

Generate the migration and commit it:

```bash
npx drizzle-kit generate
```

```text
No config path provided, using default 'drizzle.config.ts'
Reading config file '~/shop/drizzle.config.ts'
1 tables
users 2 columns 0 indexes 0 fks

[✓] Your SQL migration file ➜ drizzle/0001_black_nitro.sql 🚀
```

```bash
git add -A
git commit -m "Drop users.nickname"
```

Drizzle wrote this migration:

```sql
ALTER TABLE "users" DROP COLUMN "nickname";
```

Why: this is the change you want reviewed, a migration that deletes data.

## 3. Review it

A review needs the project's Bfloo config: it says which schemas to compare. `bfloo init` writes
it. The `users` table is in `public`, the one schema it offers, so `--yes` takes that without
asking (on a terminal, `bfloo init` asks, and Enter takes it):

```bash
bfloo init --yes
```

```text
bfloo init · done, with a warning · wrote bfloo/config.yaml

  ⚠ The schemas to compare, public, are a starting point, not read from your database (bfloo init never connects): check them in bfloo/config.yaml, and list every schema your migrations make

  database      shop
  schemas       public
  environment   local, reads DATABASE_URL from .env (not set yet)
  • No PostgreSQL address in .env.local, .env.development, .env or your shell
  ✓ .env added to .gitignore

  Next
  1. Add DATABASE_URL to .env:
     DATABASE_URL=postgres://user:password@localhost:5432/database
  2. bfloo ping   connect, read-only, and check it
```

`shop` is the database's name in the config: `bfloo init` took it from the project's folder. The
warning is about the schemas: `bfloo init` never connects to your database, so it cannot read them.
In a project of your own, list every schema your migrations make. The address comes in step 5; a
review does not need it. [The config file](config.md) tells every option.

Run the review. `--base` is the branch you would merge into. `--install` runs in each checkout
before the migration, and `--migrate` is the command that applies your migrations:

```bash
bfloo review --base main --install "npm ci" --migrate "npx drizzle-kit migrate"
```

```text
bfloo review · failed · 1 danger blocks this pull request

  main 6791f70 ──▶ drop-nickname 6987068
  from where drop-nickname branched off main

  Schemas
    ✓ compared (1)       public   (bfloo/config.yaml)
    – not compared (1)   drizzle

  1 change   ✗ 1 danger   ⚠ 0 warnings   • 0 notes

  users
  └─ ✗ nickname   dropped: its data is lost  column-dropped

  Next: fix the danger, or accept it: create bfloo/accepted-dangers.yaml with these lines.

  ──────────────────────────────
dangers:
  - code: column-dropped
    schema: public
    table: users
    column: nickname
    reason: <why it is safe>
  ──────────────────────────────

  How to accept a danger: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/accepted-dangers.md
  What each finding means: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md

  Replayed on PostgreSQL 16.16.

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: views, functions, triggers, rules, sequences, domains, composite types, range types, base types, casts and operators, collations and conversions, text search, languages and access methods, statistics objects, foreign data, publications and subscriptions, extensions, schemas, table options, column options, inheritance, comments and security labels, row security, owners, grants, default privileges, roles, cluster objects and rows.
```

It exits with code `1`: a danger fails the review. Your commit ids differ. The Bfloo CLI started a
PostgreSQL container, replayed your migrations at `main` and at your branch, compared the two
schemas, and removed the container.

To replay on another PostgreSQL major, from 15 to 18, give `--engine-version`, or write `version` in
the config; a database you give in `BFLOO_REPLAY_DATABASE_URL` sets it too ([which one it takes](review.md#which-postgresql-major-it-replays-on)).

If the drop is planned and safe, accept it in the pull request. The project has no
`bfloo/accepted-dangers.yaml` yet, so the next step says to create it with the lines between the two
rules: copy them as they are, `dangers:` first. Write why it is safe in `reason`, and commit the
file with the migration. (A project that has the file gets `add this entry to` it instead, and the
lines are only the entry, to paste under `dangers:`.) The review reads the file as the head commit
holds it, so commit it first (the review says so above the next step when the file has uncommitted
changes), and it then passes, in yellow, and whoever reviews the pull request approves the danger.
[Accepted dangers](accepted-dangers.md) tells every key of the file, and how to make GitHub's review
the approval.

Why: the review runs your real migration tool, so it finds what the migrations do, not what the
schema file says.

## 4. Read the result

- `danger` is the most serious level. A danger finding fails the review: the exit code is `1`.
  [Exit codes](exit-codes.md) lists all of them.
- `column-dropped` is the finding's code. Its page, [Findings](findings.md#column-dropped), says why
  it matters and what to do instead.
- The `Schemas` block says the Bfloo CLI compared only the schemas the config lists, `public`.
  Drizzle keeps its own bookkeeping table in a schema of its own, `drizzle`, which the config does
  not list, so it is never read: the block shows it as not compared, and so does the record's
  `schemas`.

To keep the result, ask for the pull request comment and the review record. Both are files:

```bash
bfloo review --base main --install "npm ci" --migrate "npx drizzle-kit migrate" \
  --comment comment.md --record record.json
```

If this is your project's first pull request with migrations, the base has none to run yet: see
[When the base has no migrations yet](migrate-command.md#when-the-base-has-no-migrations-yet).

`comment.md` is what the GitHub Action posts on the pull request:

````text
<!-- bfloo:review -->
<picture><source media="(max-width: 1219px)" srcset="https://raw.githubusercontent.com/bfloo-crew/bfloo/v0.2.0/assets/comment/banner-failed-narrow.svg" width="280" height="48"><img src="https://raw.githubusercontent.com/bfloo-crew/bfloo/v0.2.0/assets/comment/banner-failed.svg" width="720" height="48" alt="bfloo review failed"></picture>

**Failed:** 1 danger blocks this pull request.

<picture><img src="https://raw.githubusercontent.com/bfloo-crew/bfloo/v0.2.0/assets/comment/compared.svg" width="14" height="16" align="absmiddle" alt=""></picture> Compared `6987068` with `6791f70`

### <picture><img src="https://raw.githubusercontent.com/bfloo-crew/bfloo/v0.2.0/assets/comment/danger-title.svg" width="19" height="22" align="absmiddle" alt=""></picture> 1 Danger

#### Changes to `public` schema

1. Column **`users.nickname`** dropped: its data is lost. [`column-dropped`](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md#column-dropped)

**Next:** fix the danger, or accept it by creating `bfloo/accepted-dangers.yaml` with this entry ([how to accept a danger](https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/accepted-dangers.md)).

<details>
<summary>Entries to copy into <code>bfloo/accepted-dangers.yaml</code></summary>

```yaml
dangers:
  # Danger 1
  - code: column-dropped
    schema: public
    table: users
    column: nickname
    reason: <why it is safe>
```

</details>

---

<details>
<summary>Equivalent SQL</summary>

```sql
-- Written by the Bfloo CLI from the difference between the two schemas, in an order that runs.
-- These are not the statements the migrations ran.

-- Danger 1
ALTER TABLE public.users DROP COLUMN nickname;
```

</details>

<details>
<summary>What was checked: 1 of 2 schemas, on PostgreSQL 16.16</summary>

#### 1 schema compared

- `public`

#### 1 schema not compared

- `drizzle`

#### Checked

- tables: plain and partitioned tables, and their partitions
- columns: the type, default, NOT NULL, identity, generation and collation of each
- constraints: primary key, unique, foreign key, check and exclusion constraints
- indexes: the indexes of tables, not those of materialized views
- enum types: the labels and their order

<a name="bfloo-not-checked"></a>

#### Not checked

- views: views and materialized views, and the indexes of a materialized view
- functions: functions, procedures and aggregates
- triggers: triggers and event triggers
- rules: rewrite rules (CREATE RULE)
- sequences: a sequence's definition, also of the one behind an identity column, and its current value
- domains: a domain's base type, default, NOT NULL and checks
- composite types: the attributes of a composite type
- range types: range types and multirange types
- base types: types made in C with CREATE TYPE, and shell types
- casts and operators: casts, operators, operator classes and operator families
- collations and conversions: collations themselves, and encoding conversions
- text search: configurations, dictionaries, parsers and templates
- languages and access methods: procedural languages, transforms, and access methods themselves
- statistics objects: extended statistics (CREATE STATISTICS)
- foreign data: foreign-data wrappers, foreign servers, user mappings and foreign tables
- publications and subscriptions: what logical replication publishes and subscribes to
- extensions: the extension itself, its version and its schema
- schemas: a schema itself: that it is made, renamed or dropped, its owner and its privileges
- table options: a table's storage parameters, access method, replica identity and CLUSTER ON, unlogged or logged, and the tablespace of a table or an index
- column options: storage, compression, statistics target (an index's too), per-column settings, and the name of a NOT NULL constraint
- inheritance: INHERITS parents and typed tables
- comments and security labels: COMMENT ON and SECURITY LABEL
- row security: a table's two row-level security flags (enabled and forced) and its policies
- owners: who owns a table, a type or another object
- grants: privileges given by GRANT and taken by REVOKE
- default privileges: ALTER DEFAULT PRIVILEGES
- roles: roles and their memberships
- cluster objects: tablespaces, databases, the settings of the server, a role or a database, replication origins
- rows: the data in tables, large objects and planner statistics

#### How it was run

- PostgreSQL 16.16, the Bfloo CLI's default
- Image `postgres:16-alpine@sha256:f2f98726820d0342055351c6e9d36e705f5bfffb3dd53ff556325114b08afb6d`, the image the Bfloo CLI pins
- Schemas compared, from `schemas` in `bfloo/config.yaml`
- Commits `6987068` and `6791f70`
- Bfloo CLI 0.2.0

</details>
````

On GitHub it shows as a banner and a sentence that say the verdict, a line of what was compared
(the two commits, as no branch was named), and the findings numbered in groups, so the dangers are
the first thing a reviewer sees; under them the entry to copy is folded away. Below a rule come
three dropdowns, closed until opened: the SQL of the change, the Bfloo CLI's own, written from the
two schemas (`public`, and `drizzle`, which the config does not list, is not compared); the
references into schemas not compared, when the change adds any; and what was checked, which names
the schemas, the tables left out, what was and was not checked, and how the review was run.
[`bfloo review`](review.md#the-pull-request-comment) describes each part.

`record.json` is the same review for programs. Its start and end:

```json
{
  "format_version": 1,
  "bfloo_version": "0.2.0",
  "base": {
    "ref": "main",
    "commit": "6791f7005f40a5f4644d17e03ba6dde58715f1c1"
  },
  "head": {
    "ref": "HEAD",
    "commit": "6987068b9485941f22886f378753df41aad8fd90"
  },
  "database": null,
  "engine_version": "16.16",
  "submodules": false,
  "run": {
    "major_from": "default",
    "image": {
      "name": "postgres:16-alpine@sha256:f2f98726820d0342055351c6e9d36e705f5bfffb3dd53ff556325114b08afb6d",
      "digest": "sha256:f2f98726820d0342055351c6e9d36e705f5bfffb3dd53ff556325114b08afb6d",
      "from": "pinned"
    },
    "database": "started",
    "submodules_moved": [],
    "migration_files_changed": true,
    "migrations_removed": [],
    "migrations_edited": []
  },
  "schemas": {
    "compared": ["public"],
    "not_compared": ["drizzle"],
    "not_found": []
  },
  "references": [],
  "changes": [
    ...
  ],
  "findings": [
    ...
  ],
  "left_out": [],
  "checked": [
    "tables",
    "columns",
    "constraints",
    "indexes",
    "enum_types"
  ],
  "not_checked": [
    "views",
    "functions",
    "triggers",
    "rules",
    "sequences",
    "domains",
    "composite_types",
    "range_types",
    "base_types",
    "casts_and_operators",
    "collations_and_conversions",
    "text_search",
    "languages_and_access_methods",
    "statistics_objects",
    "foreign_data",
    "publications_and_subscriptions",
    "extensions",
    "schemas",
    "table_options",
    "column_options",
    "inheritance",
    "comments_and_security_labels",
    "row_security",
    "owners",
    "grants",
    "default_privileges",
    "roles",
    "cluster_objects",
    "rows"
  ],
  "counts": {
    "danger": 1,
    "warning": 0,
    "note": 0,
    "accepted": 0
  },
  "outcome": "failed"
}
```

`ref` is the name you gave on the command line, so `base` shows `main` and `head`, which you did not
give, shows `HEAD`. `commit` is the full hash each one pointed to. `engine_version` is the
PostgreSQL the migrations were replayed on, `schemas` the schemas the review compared (the ones
the config lists) and the ones it did not, `references` what the compared tables refer to in
those (nothing here), and `checked` and `not_checked` say what the review compared and what it did
not. [JSON output](json.md) describes every field.

Both files are written into the folder; delete them, or ignore them, before the next step.

Why: in a pull request you do not run the command by hand. The [GitHub Action](github-action.md)
runs it, posts the comment when there is something to say and fails the check on a danger.

## 5. Gate a deploy

A review looks at a change. The gate looks at a change and at the database it is going to. It also
fails when that database has drifted: when it no longer holds what the deployed commit makes.

Start the target database. It is a throwaway PostgreSQL 16 on port `54329`, never the usual `5432`:

```bash
docker run -d --name bfloo-tutorial -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=shop \
  -p 127.0.0.1:54329:5432 postgres:16
```

Wait a few seconds, then bring it to what `main` makes. Your branch is the change to deploy, so
apply `main`'s migrations and come back:

```bash
git switch main
DATABASE_URL=postgres://postgres:postgres@localhost:54329/shop npx drizzle-kit migrate
git switch drop-nickname
```

Put the same address in a `.env` file, which the config from step 3 reads. `bfloo init` already
keeps it out of git:

```bash
printf 'DATABASE_URL=postgres://postgres:postgres@localhost:54329/shop\n' > .env
```

The config holds the name of the variable, never its value. [The config file](config.md) tells
every option. In a project of your own you would commit `bfloo/config.yaml` and the changed
`.gitignore`. The tutorial leaves them uncommitted: the commands read the config from the folder.

Check where the variable comes from, then that the database can be reached:

```bash
bfloo env
bfloo ping
```

```text
bfloo env · all set · local reads 1 variable

  local   reads .env
  └─ ✓ DATABASE_URL   .env, line 1
```

```text
bfloo ping · reached · the database reached

  local
  └─ ✓ shop   PostgreSQL 16.16   localhost:54329/shop   postgres (superuser)   no TLS, this machine
```

Run the gate. `--env` names the environment in the config, and `--deployed` the commit deployed to
it now (it must be the commit running there; `bfloo review` has a `--base` instead, which a gate
refuses):

```bash
bfloo gate --env local --deployed main --install "npm ci" --migrate "npx drizzle-kit migrate"
```

```text
bfloo gate · blocked · 1 danger is not accepted

  local matches main 6791f70  ✓ no drift in what was checked
  main 6791f70 ──▶ drop-nickname 6987068

  Schemas
    ✓ compared (1)       public   (bfloo/config.yaml)
    – not compared (1)   drizzle

  1 change   ✗ 1 danger   ⚠ 0 warnings   • 0 notes

  users
  └─ ✗ nickname   dropped: its data is lost  column-dropped

  Rows in local
    ✓ users.nickname   no row holds a value (0 rows): dropping the column loses nothing

  Next: fix the danger, or accept it: create bfloo/accepted-dangers.yaml with these lines in a pull request.

  ──────────────────────────────
dangers:
  - code: column-dropped
    schema: public
    table: users
    column: nickname
    reason: <why it is safe>
  ──────────────────────────────

  Or accept it at deploy, in a job a person approved: bfloo gate --accept-danger
  How to accept a danger: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/accepted-dangers.md
  What each finding means: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md

  Replayed on PostgreSQL 16.16.

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: views, functions, triggers, rules, sequences, domains, composite types, range types, base types, casts and operators, collations and conversions, text search, languages and access methods, statistics objects, foreign data, publications and subscriptions, extensions, schemas, table options, column options, inheritance, comments and security labels, row security, owners, grants, default privileges, roles, cluster objects and rows.
```

It exits with code `1`: the deploy is blocked. `✓ no drift in what was checked` says the
tables, columns, constraints, indexes and enum types of the database are what `main` makes. The last
lines of the report list what the gate does not check, such as functions and triggers. The deploy is
blocked only by the danger finding. `Rows in local` is what the gate counted in the database itself:
the table is empty here, so the drop would lose nothing, but a count never lifts a block
([the rows it counts](gate.md#rows-it-counts-in-the-target)). The next step has the same lines as
the review's, for a pull request, and the way at deploy.

If you have decided the column's data is not needed, a person lets the deploy through with
`--accept-danger`:

```bash
bfloo gate --env local --deployed main --install "npm ci" --migrate "npx drizzle-kit migrate" \
  --accept-danger
```

```text
bfloo gate · passed · 1 danger accepted

  local matches main 6791f70  ✓ no drift in what was checked
  main 6791f70 ──▶ drop-nickname 6987068

  Schemas
    ✓ compared (1)       public   (bfloo/config.yaml)
    – not compared (1)   drizzle

  1 change   ✗ 1 danger (1 accepted)   ⚠ 0 warnings   • 0 notes

  users
  └─ ✗ nickname   dropped: its data is lost (accepted, --accept-danger)  column-dropped

  Rows in local
    ✓ users.nickname   no row holds a value (0 rows): dropping the column loses nothing

  What each finding means: https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/findings.md

  Replayed on PostgreSQL 16.16.

  Checked: tables, columns, constraints, indexes and enum types.
  Not checked: views, functions, triggers, rules, sequences, domains, composite types, range types, base types, casts and operators, collations and conversions, text search, languages and access methods, statistics objects, foreign data, publications and subscriptions, extensions, schemas, table options, column options, inheritance, comments and security labels, row security, owners, grants, default privileges, roles, cluster objects and rows.
```

It exits with code `0`: the deploy may go on.

> **Note:** Use `--accept-danger` only in a job a person approved. It stands for that person's
> decision. A script that sets it on its own turns the gate off. Drift is never let through.
> [`bfloo gate`](gate.md#letting-a-danger-through-with-a-persons-approval) shows a deploy workflow
> where a reviewer approves the job that sets it.

The gate only checks. It did not change the database: the `nickname` column is still there.

Why: the gate runs just before a deploy, so it is the last place a dropped column can be stopped.

## 6. Clean up

Remove the container, and the folder if you do not need it. `-v` removes the container and its data,
the volume Docker made for it; without it, the data stays on your disk after every run:

```bash
docker rm -f -v bfloo-tutorial
cd ..
rm -r shop
```

## 7. Where to go next

- Set up your own project, from the config to a gate in the deploy job: the quick start for
  [Drizzle](quick-start-drizzle.md), [Prisma](quick-start-prisma.md) or
  [dbmate](quick-start-dbmate.md).
- Run the review on every pull request: [the GitHub Action](github-action.md).
- Every option and exit code of the command: [`bfloo review`](review.md).
- Put the gate in a deploy pipeline: [`bfloo gate`](gate.md).
- Check that your migration command does what the Bfloo CLI expects:
  [Writing a migrate command](migrate-command.md).
