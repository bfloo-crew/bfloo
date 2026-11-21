# Getting started

This tutorial takes you from an empty folder to a first review and a first gate with the Bfloo
CLI. You make a small Drizzle project, change its schema so a migration drops a column, and let
the Bfloo CLI review that change. Then you run the gate against a database that holds the
project's current schema. It takes about fifteen minutes.

You need:

- the `bfloo` command, from [Install](install.md)
- git
- Docker, running
- Node and npm

`bfloo review` (steps 1-4) needs no config. Step 5 adds one, because `bfloo gate` reads it.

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
scripts are not approved; neither stops the tutorial. It ends with `found 0 vulnerabilities`.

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

[✓] Your SQL migration file ➜ drizzle/0000_swift_marten_broadcloak.sql 🚀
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

[✓] Your SQL migration file ➜ drizzle/0001_third_killmonger.sql 🚀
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

Run the review. `--base` is the branch you would merge into. `--install` runs in each checkout
before the migration, and `--migrate` is the command that applies your migrations:

```bash
bfloo review --base main --install "npm ci" --migrate "npx drizzle-kit migrate"
```

```text
bfloo review: failed
The check fails until the danger findings are fixed.
Compared 93988a3 (merge base of main) with HEAD (751f309).
Changes: 1. Findings: danger 1, warning 0, note 0.

danger: `users.nickname` is dropped: its data is lost. (column-dropped)
What each finding means: https://github.com/Bfloo-App/bfloo/blob/main/manual/cli/findings.md

bfloo did not compare these tables.
  `drizzle.__drizzle_migrations`: named as a migration tool's own table (`Drizzle`).
```

It exits with code `1`: a danger fails the review. Your commit ids differ. The Bfloo CLI started a PostgreSQL container, replayed your migrations at
`main` and at your branch, compared the two schemas, and removed the container.

Why: the review runs your real migration tool, so it finds what the migrations do, not what the
schema file says.

## 4. Read the result

- `danger` is the most serious level. A danger finding fails the review: the exit code is `1`.
  [Exit codes](exit-codes.md) lists all of them.
- `column-dropped` is the finding's code. Its page, [Findings](findings.md#column-dropped), says why
  it matters and what to do instead.
- The last lines name tables the Bfloo CLI left out of the comparison on purpose: Drizzle's own
  bookkeeping table.

To keep the result, ask for the pull request comment and the review record. Both are files:

```bash
bfloo review --base main --install "npm ci" --migrate "npx drizzle-kit migrate" \
  --comment comment.md --record record.json
```

`comment.md` is what the GitHub Action posts on the pull request:

```text
<!-- bfloo:review -->
## ❌ bfloo review: failed: 1 danger blocks this pull request

`main` f47ebac → `drop-nickname` bb525e1

_from where `drop-nickname` branched off `main`_

| Changes | ❌ Dangers | ⚠️ Warnings | ℹ️ Notes |
| ------- | ---------- | ----------- | -------- |
| 1       | 1          | 0           | 0        |

### `users`

- ❌ **`nickname`**: dropped: its data is lost
  ([column-dropped](https://github.com/Bfloo-App/bfloo/blob/main/manual/cli/findings.md#column-dropped))

**Next:** fix the danger, or have a person accept it at deploy (`bfloo gate --accept-danger`).

...
```

On GitHub it shows as a heading, a table of counts and one list of findings under each table, so
the dangers are the first thing a reviewer sees. [`bfloo review`](review.md#the-pull-request-comment)
describes each part.

`record.json` is the same review for programs. Its start and end:

```json
{
  "format_version": 1,
  "bfloo_version": "0.0.0-dev",
  "base": {
    "ref": "main",
    "commit": "93988a3f8ea7369b01f91fb97bc45e6e299e44ec"
  },
  "head": {
    "ref": "HEAD",
    "commit": "751f309f67c86198971eab48df152efce3b5771c"
  },
  "changes": [
    ...
  ],
  "findings": [
    ...
  ],
  "left_out": [
    ...
  ],
  "counts": {
    "danger": 1,
    "warning": 0,
    "note": 0
  },
  "outcome": "failed"
}
```

[JSON output](json.md) describes every field.

Both files are written into the folder; delete them, or ignore them, before the next step.

Why: in a pull request you do not run the command by hand. The [GitHub Action](github-action.md)
runs it, posts the comment and fails the check.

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

Put the same address in a `.env` file. The Bfloo CLI reads it, and `bfloo init` keeps it out of git:

```bash
printf 'DATABASE_URL=postgres://postgres:postgres@localhost:54329/shop\n' > .env
```

Start the project's Bfloo config. `bfloo init` finds `DATABASE_URL` in `.env` and writes the
config. On a terminal it asks only about what it cannot guess:

```bash
bfloo init
```

```text
✓ Wrote bfloo/config.yaml
  engine       PostgreSQL 16
  database     main
  environment  local reads DATABASE_URL from .env
✓ Added .env to .gitignore

Next:
  bfloo env     where each variable comes from
  bfloo ping    connect, read-only, and check it
```

It made the folder `bfloo/`, holding `config.yaml`. The config names a `main.yaml` that the Bfloo
CLI does not read yet, so it is not created. `database main` is the database's name in the config,
not a git branch.

The config holds the name of the variable, never its value. [The config file](config.md) tells
every option.
Check where the variable comes from, then that the database can be reached:

```bash
bfloo env
bfloo ping
```

```text
local
  DATABASE_URL  .env, line 1
```

```text
local
  main  ✓ PostgreSQL 16.15 · localhost:54329/shop, role postgres, superuser · no TLS (this machine)

1 connection is reachable.
```

Run the gate. `--env` names the environment in the config, and `--base` the commit already deployed
to it:

```bash
bfloo gate --env local --base main --install "npm ci" --migrate "npx drizzle-kit migrate"
```

```text
bfloo gate: blocked
Blocked: 1 danger finding. --accept-danger, set only in a job a person approved, lets them through.
Checked the local database against main (93988a3), deploying HEAD (751f309).
Drift: 0. Changes: 1. Findings: danger 1, warning 0, note 0.

danger: `users.nickname` is dropped: its data is lost. (column-dropped)
What each finding means: https://github.com/Bfloo-App/bfloo/blob/main/manual/cli/findings.md

bfloo did not compare these tables.
  `drizzle.__drizzle_migrations`: named as a migration tool's own table (`Drizzle`).
```

It exits with code `1`: the deploy is blocked. `Drift: 0` says the database holds exactly what
`main` makes. The deploy is blocked only by the
danger finding.

If you have decided the column's data is not needed, a person lets the deploy through with
`--accept-danger`:

```bash
bfloo gate --env local --base main --install "npm ci" --migrate "npx drizzle-kit migrate" \
  --accept-danger
```

```text
bfloo gate: passed
Nothing blocks this deploy.
Checked the local database against main (93988a3), deploying HEAD (751f309).
Drift: 0. Changes: 1. Findings: danger 1, warning 0, note 0.

danger (accepted): `users.nickname` is dropped: its data is lost. (column-dropped)
What each finding means: https://github.com/Bfloo-App/bfloo/blob/main/manual/cli/findings.md

bfloo did not compare these tables.
  `drizzle.__drizzle_migrations`: named as a migration tool's own table (`Drizzle`).

--accept-danger let 1 danger finding through; the approval of the job that set it stands for them.
```

It exits with code `0`: the deploy may go on.

> **Note:** Use `--accept-danger` only in a job a person approved. It stands for that person's
> decision. A script that sets it on its own turns the gate off. Drift is never let through.
> [`bfloo gate`](gate.md#letting-a-danger-through-with-a-persons-approval) shows a deploy workflow
> where a reviewer approves the job that sets it.

The gate only checks. It did not change the database: the `nickname` column is still there.

Why: the gate runs just before a deploy, so it is the last place a dropped column can be stopped.

## 6. Clean up

Remove the container, and the folder if you do not need it:

```bash
docker rm -f bfloo-tutorial
cd ..
rm -r shop
```

## 7. Where to go next

- Run the review on every pull request: [the GitHub Action](github-action.md).
- Every option and exit code of the command: [`bfloo review`](review.md).
- Put the gate in a deploy pipeline: [`bfloo gate`](gate.md).
- Check that your migration command does what the Bfloo CLI expects:
  [Writing a migrate command](migrate-command.md).
