# Quick start with Drizzle

This page sets up the Bfloo CLI for a project that already uses Drizzle Kit's migrations. When you
are through it:

- every pull request from a branch of your repository that changes a migration gets a comment that
  says what the migration does to your database, and its check fails on a danger: a step that loses
  data or can fail a deploy;
- your deploy stops when production has drifted, which means it no longer holds what the deployed
  commit's migrations make, or when the migrations about to run hold a danger that nobody accepted.

You add three files: the config, a workflow for pull requests and a deploy job. The Bfloo CLI never
changes your database: it runs your migrations on a throwaway PostgreSQL that it starts and
removes, and only reads production.

The commands were run with drizzle-kit 0.31.11 on macOS, and the two workflows on GitHub's
`ubuntu-24.04` runner, with a test database in place of production. The Bfloo CLI is not tried with
Drizzle Kit 1.0.

If you have no project yet, [Getting started](getting-started.md) makes one from an empty folder.

## Before you start

Check four things:

- **Production runs PostgreSQL 15 to 18.** The gate refuses any other version.
- **Drizzle Kit reads its address from `DATABASE_URL`.** The Bfloo CLI gives your migrate command
  the throwaway's address in that variable. `drizzle-kit migrate` takes no address on its command
  line (its only option is `--config`), so the file `drizzle.config.ts` must read the variable. If
  it holds an address, or reads another variable, change it first: an address written there is the
  database your migrations would run on. The file, reading the variable:

  ```ts
  import { defineConfig } from 'drizzle-kit';

  export default defineConfig({
    dialect: 'postgresql',
    schema: './src/schema.ts',
    out: './drizzle',
    dbCredentials: { url: process.env.DATABASE_URL! }
  });
  ```

- **Drizzle Kit and your PostgreSQL driver are in `package.json` and in the lock file.** The page
  was run with the driver `pg`. Your migrations run in a checkout of committed files, which has no
  `node_modules` and no `.env` you did not commit. `npm ci` installs there what the lock file
  names, so `npx drizzle-kit` runs your version; without it, `npx` downloads the newest Drizzle
  Kit, which may be another major version. With another package manager, write its command that
  installs from the lock file wherever this page says `npm ci`.
- **Your migrations are committed:** the SQL files and the journal, `drizzle/meta/_journal.json`. A
  review reads commits, never the files in your folder.

A project in a subfolder, or one that installs from a private registry, needs one thing more:
read [What to watch for](#what-to-watch-for) before you copy the files.

## The config

Save this as `bfloo/config.yaml` and commit it. It names one database, the schemas to compare, and
an environment `production` whose address is read from a variable that the gate's job sets. The
file holds no address ([the config file](config.md)):

```yaml
databases:
  main:
    schemas: [public]

environments:
  production:
    connections:
      main:
        url: { env: PRODUCTION_DATABASE_URL }
```

List every schema your migrations make tables in, `public` unless yours make others: a schema left
out is not compared.

A review replays on PostgreSQL 16 unless told. If production runs another major, add `version: 17`
(your major) under `main`, beside `schemas`
([`version`](config.md#databases)). The gate does not need it: it always uses the major that
production runs.

## Try it on your machine

This step is optional: it shows you a review before any workflow runs. You need the `bfloo`
command ([Install](install.md)), git and Docker, running. On a branch that adds a migration, with
the config and the migration committed:

```bash
bfloo review --base main --install 'npm ci' --migrate 'npx drizzle-kit migrate'
```

The Bfloo CLI starts the throwaway PostgreSQL in Docker, runs both commands at the commit where
your branch left `main` and again at your branch's newest commit, and compares the two results. The
first line is the verdict. A migration that only adds a column reads
`bfloo review · passed · no destructive or risky steps found in what was checked`; one that drops a
column reads `bfloo review · failed · 1 danger blocks this pull request`, with each change listed
under its table ([`bfloo review`](review.md), [Findings](findings.md)).

## Review every pull request

Save this as `.github/workflows/bfloo.yml`:

```yaml
name: Bfloo

on:
  pull_request:
    types: [opened, synchronize, reopened, edited] # edited: the base changed

permissions:
  contents: read
  pull-requests: write # to post the comment

jobs:
  review:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0 # the base commit's history is needed
          persist-credentials: false

      - uses: bfloo-crew/bfloo@v0.2.0
        id: bfloo
        with:
          migrate: npx drizzle-kit migrate
          install: npm ci
```

Commit it with `bfloo/config.yaml`. The job sets no address and needs no secret: the Action starts
the throwaway PostgreSQL itself. It uses the Node the runner has; if your project needs another, add
your own setup step before the Action's.

Copy both `uses:` lines whole, the long hash of the first and the release's tag of the second. They
name exact versions, so what runs in your repository changes only when you change it
([pinning the Action](github-action.md#pinning-the-action)). The deploy job below has the first of
them too.

The pull request that adds these two files changes no migration, so its check is green and it gets
no comment. The comment comes on a pull request, from a branch of this repository, that changes a
migration ([when it comments](github-action.md#when-it-comments)). The check fails when a step is a
danger ([what it does](github-action.md#what-it-does)). When the comment is red,
[Findings](findings.md) has the safe way to write each step, and
[Accepted dangers](accepted-dangers.md) says how to let one through on purpose. A check that fails
with no finding could not make the review, and the comment says why.

**Make the check required.** Until you do, GitHub lets a pull request merge while the check is red.
The pull request that adds the workflow runs the check for the first time. After that, require the
check `review` for `main` in the repository's settings
([the steps](github-action.md#making-it-a-required-check)). In a private repository, GitHub offers
this on its paid plans only. On the free plan, read the check before you merge.

## Gate the deploy

The gate is the command [`bfloo gate`](gate.md). It runs in a job of its own, just before the deploy.
Steps 1 and 2 need what only a person has, the production address and the commit that production
holds. Do them before the workflow reaches `main`: without them, the gate fails every deploy.

1. **Create a role that only reads, and two secrets.** The gate reads production and never writes to
   it, so give it a role that cannot. Run this once on production
   ([more](gate.md#the-role-the-gate-reads-with)):

   ```sql
   CREATE ROLE bfloo_gate LOGIN PASSWORD '<a long random password>';
   GRANT pg_read_all_data TO bfloo_gate;
   ```

   Then store two addresses of production as secrets of the repository, in its settings or with
   `gh`, which asks for each value. The first is the address with that role, for the gate. The
   second is the one with the role your migrations run as, for the deploy:

   ```bash
   gh secret set PRODUCTION_READONLY_DATABASE_URL
   gh secret set PRODUCTION_DATABASE_URL
   ```

   The runner must be able to reach the database: one that only your own network reaches needs a
   runner in that network, with Docker on it. A database on `localhost`, `127.0.0.1` or `::1` is
   reached without TLS and needs no certificate ([TLS](config.md#tls)). For a server on another
   machine the Bfloo CLI checks the server's certificate, and refuses an address that turns the
   check off, as `sslmode=require` and `sslmode=disable` do.
   [When the Bfloo CLI refuses a connection](config.md#when-the-bfloo-cli-refuses-a-connection) says
   what to write for your server. The gate gives neither address to your commands.

2. **Make the tag, once.** The workflow finds the deployed commit by a tag, `deployed-production`,
   which its last step moves after each deploy. Before the first run the tag does not exist. Make
   it at the commit production holds now, the one your last successful deploy put live, and never
   at a guess: a wrong commit reads as drift ([First deploy](gate.md#first-deploy) says how to find
   it, and what to use when production is still empty):

   ```bash
   git fetch origin
   git tag --no-sign deployed-production <commit>
   git push origin deployed-production
   ```

3. **Add the two jobs.** If you have no deploy workflow, save this as `.github/workflows/deploy.yml`.
   If you have one, do not add a second: add the job `gate` to it as it stands here, and give the job
   that runs your migrations `needs: gate`, the permission `contents: write`, the step Refuse a gate
   of an earlier attempt first and the step Move the tag last. Move any secret in the workflow's own
   `env:` to the job that needs it, as every job gets those. Each job has a machine of its own, so
   the commands the gate runs never sit beside what deploys
   ([why](gate.md#a-gate-in-a-github-workflow)):

   ```yaml
   name: Deploy

   on:
     push:
       branches: [main]

   permissions:
     contents: read

   concurrency: deploy-production # one deploy at a time

   jobs:
     gate:
       runs-on: ubuntu-24.04
       permissions:
         contents: read # and nothing else, whatever the workflow gives
       env:
         PRODUCTION_DATABASE_URL: ${{ secrets.PRODUCTION_READONLY_DATABASE_URL }} # a role that only reads
       outputs:
         attempt: ${{ github.run_attempt }} # which the job deploy checks
       steps:
         - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
           with:
             persist-credentials: false
             fetch-depth: 0 # the tags and the history the gate needs

         - name: Install the Bfloo CLI
           run: |
             curl -fsSL https://github.com/bfloo-crew/bfloo/releases/download/v0.2.0/install.sh | sh -s -- --version v0.2.0
             echo "$HOME/.local/bin" >> "$GITHUB_PATH" # so the next steps find bfloo

         - name: Gate
           run: >-
             bfloo gate --env production --deployed deployed-production
             --install 'npm ci' --migrate 'npx drizzle-kit migrate'

     deploy:
       needs: gate # starts only when the gate passed
       runs-on: ubuntu-24.04
       permissions:
         contents: write # to move the tag
       steps:
         - name: Refuse a gate of an earlier attempt
           run: |
             if [ "$GATE_ATTEMPT" != "$GITHUB_RUN_ATTEMPT" ]; then
               echo '::error::The gate did not run in this attempt. Choose "Re-run all jobs", so it does.'
               exit 1
             fi
           env:
             GATE_ATTEMPT: ${{ needs.gate.outputs.attempt }}

         - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1

         - name: Deploy
           run: ./deploy.sh # yours: what deploys your project, its migrations included
           env:
             DATABASE_URL: ${{ secrets.PRODUCTION_DATABASE_URL }}

         - name: Move the tag
           run: git tag --no-sign -f deployed-production "$GITHUB_SHA" && git push -f origin deployed-production
   ```

   `./deploy.sh` stands for your own deploy, which runs `npm ci` and then
   `npx drizzle-kit migrate`, with production's address in `DATABASE_URL`. It needs its own
   `npm ci`: the gate installed on another machine. That step alone gets the address in the variable
   that `drizzle.config.ts` reads.

The gate also counts, on production, the rows some findings are about, and prints them in a block
`Rows in production`. A count never blocks: it is made before the migration runs, so a count alone
leaves the exit code at 0 ([the rows it counts](gate.md#rows-it-counts-in-the-target)).

When the gate blocks, its job fails, so the job `deploy` does not start, and the tag stays where it
was. The output says what blocks: where production differs from what the deployed commit
makes, or a danger in the migrations about to run
([when the gate blocks](gate.md#when-the-gate-blocks)). To let a danger through with a person's
approval, see
[Letting a danger through, with a person's approval](gate.md#letting-a-danger-through-with-a-persons-approval).

## What to watch for

- **Drizzle's own table.** Drizzle records what it applied in `__drizzle_migrations`, kept in a
  schema of its own, `drizzle`. The config does not list that schema, so it is not compared, and
  the output says `not compared (1)   drizzle`. In a schema you list, the table is still left out
  of every comparison ([tables it leaves out](how-it-works.md#tables-it-leaves-out)), unless
  Drizzle is told another name for it: then it is compared like a table of yours.
- **A migration Drizzle skips.** Drizzle Kit 0.31.11 skips, with no error, a migration whose time
  in the journal is older than the newest one already applied. The review then passes with no
  changes, whatever the migration does, and Drizzle would skip it on production too. It can happen
  when two branches each add a migration and the one with the older time merges second. Before you
  merge, bring `main` into your branch and generate your migration again, so that its time is the
  newest.
- **An index built CONCURRENTLY.** Drizzle Kit runs every waiting migration in one transaction, and
  PostgreSQL refuses `CREATE INDEX CONCURRENTLY` inside one. `drizzle-kit migrate` then ends with
  exit code `1` and prints no reason. Build the index in the deploy job instead, after the gate and
  before your migrations
  ([how to write both](findings.md#building-the-index-in-the-deploy-job)).
- **A base with no migrations yet.** The pull request that adds your first migrations has a base
  with none to run, and `npm ci` or Drizzle Kit may end with an error there. The Bfloo CLI takes
  that base as an empty database, and you write nothing. The report says
  `main has no migrations yet: compared with an empty database`.
- **A project in a subfolder.** Both commands run in the root of a checkout, wherever your
  project's folder is. In a monorepo each changes folder itself, in the workflow and in the gate
  alike: `cd packages/api && npm ci`, and `cd packages/api && npx drizzle-kit migrate`
  ([the rules](migrate-command.md#the-rules)).
- **A private registry.** A token that `npm ci` needs goes in the `env` of both jobs. In the review
  your commands get the job's environment. In the gate they get a small one, so name the token there
  too, with `--pass-env NPM_TOKEN`
  ([what your commands are given](gate.md#what-your-commands-are-given)).

## See also

- [The GitHub Action](github-action.md): every input, the comment, and pinning the Action.
- [`bfloo gate`](gate.md): every option, and what the gate reads and writes.
- [Writing a migrate command](migrate-command.md): what the command must do, for any tool.
- [The config file](config.md): every key of `bfloo/config.yaml`.
