# Quick start with dbmate

This page sets up the Bfloo CLI for a project that already uses dbmate, with its SQL files in
`db/migrations`. When you are through it:

- every pull request from a branch of your repository that changes a migration gets a comment that
  says what the migration does to your database, and its check fails on a danger: a step that loses
  data or can fail a deploy;
- your deploy stops when production has drifted, which means it no longer holds what the deployed
  commit's migrations make, or when the migrations about to run hold a danger that nobody accepted.

You add three files: the config, a workflow for pull requests and a deploy job. The Bfloo CLI never
changes your database: it runs your migrations on a throwaway PostgreSQL that it starts and
removes, and only reads production.

The commands were run with dbmate 2.38.2 on macOS, and the two workflows on GitHub's `ubuntu-24.04`
runner, with a test database in place of production.

If you have no project yet, [Getting started](getting-started.md) makes one from an empty folder.

## Before you start

Check four things:

- **Production runs PostgreSQL 15 to 18.** The gate refuses any other version.
- **dbmate reads its address from `DATABASE_URL`.** That is its default, so a project that runs
  `dbmate up` with no `--url` and no `--env` needs no change. The Bfloo CLI gives your migrate
  command the throwaway's address in that variable. If your own command has `--url` or `--env`,
  leave both out of the one you give the Bfloo CLI, so that dbmate reads `DATABASE_URL`: an address
  written with `--url` is the database your migrations would run on.
- **dbmate is on the `PATH` of the machine that runs the review.** That is yours for the run on
  your machine, and the runner's, which the workflows below install it on. Your migrations run in a
  checkout of committed files, which has no `.env` you did not commit.
- **Your migrations are committed.** A review reads commits, never the files in your folder.

A project in a subfolder needs one thing more: read [What to watch for](#what-to-watch-for) before
you copy the files.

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
command ([Install](install.md)), dbmate, git and Docker, running. On a branch that adds a migration,
with the config and the migration committed:

```bash
bfloo review --base main --migrate 'dbmate up'
```

The Bfloo CLI starts the throwaway PostgreSQL in Docker, runs the command at the commit where your
branch left `main` and again at your branch's newest commit, and compares the two results. The first
line is the verdict. A migration that only adds a column reads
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

      - name: Install dbmate
        run: |
          mkdir -p "$HOME/.local/bin"
          curl -fsSL -o "$HOME/.local/bin/dbmate" https://github.com/amacneil/dbmate/releases/download/v2.38.2/dbmate-linux-amd64
          echo "4c6059e4e52558605d39e8c8075f3b15f96cac293043c0c71bb464d8950f235c  $HOME/.local/bin/dbmate" | sha256sum --check
          chmod +x "$HOME/.local/bin/dbmate"
          echo "$HOME/.local/bin" >> "$GITHUB_PATH" # so the next steps find dbmate

      - uses: bfloo-crew/bfloo@v0.2.0
        id: bfloo
        with:
          migrate: dbmate up
```

The step Install dbmate downloads the release the page was run with, and stops when the file is
not that one: the SHA-256 is of the file as GitHub served it when the page was run. It is for the
x86-64 runner the example names. If your workflows already install dbmate, keep your own step and
leave this one out, here and in the deploy workflow.

Commit it with `bfloo/config.yaml`. The job sets no address and needs no secret: the Action starts
the throwaway PostgreSQL itself.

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

         - name: Install dbmate
           run: |
             mkdir -p "$HOME/.local/bin"
             curl -fsSL -o "$HOME/.local/bin/dbmate" https://github.com/amacneil/dbmate/releases/download/v2.38.2/dbmate-linux-amd64
             echo "4c6059e4e52558605d39e8c8075f3b15f96cac293043c0c71bb464d8950f235c  $HOME/.local/bin/dbmate" | sha256sum --check
             chmod +x "$HOME/.local/bin/dbmate"
             echo "$HOME/.local/bin" >> "$GITHUB_PATH" # so the next steps find dbmate

         - name: Gate
           run: >-
             bfloo gate --env production --deployed deployed-production
             --migrate 'dbmate up'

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

   `./deploy.sh` stands for your own deploy, which runs `dbmate up` with production's address in
   `DATABASE_URL`. That step alone gets the address in the variable dbmate reads. The job `deploy`
   has a machine of its own, so it needs dbmate too: where `./deploy.sh` runs it there, copy the
   step Install dbmate into that job, before the step Deploy.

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

- **dbmate's own table.** dbmate records what it applied in `schema_migrations`. The Bfloo CLI
  leaves that table out of every comparison
  ([tables it leaves out](how-it-works.md#tables-it-leaves-out)). If you gave it another name, with
  `--migrations-table` or `DBMATE_MIGRATIONS_TABLE`, it is compared like a table of yours.
- **TLS.** dbmate's driver asks for TLS unless the address says otherwise. The throwaway's address
  already ends with `?sslmode=disable`, so the migrate command needs nothing, and a command that
  adds it again fails
  ([a tool that asks for TLS, or rejects `sslmode`](migrate-command.md#a-tool-that-asks-for-tls-or-rejects-sslmode)).
  What production's own address needs is in step 1 of [Gate the deploy](#gate-the-deploy).
- **A base with no migrations yet.** The pull request that adds your first migrations has a base
  with none to run, and dbmate ends with an error when `db/migrations` is not there. The Bfloo CLI
  takes that base as an empty database, and you write nothing. The report says
  `main has no migrations yet: compared with an empty database`.
- **A project in a subfolder.** The command runs in the root of a checkout, wherever your project's
  folder is. In a monorepo it changes folder itself, in the workflow and in the gate alike:
  `cd packages/api && dbmate up` ([the rules](migrate-command.md#the-rules)).
- **The schema file.** `dbmate up` also writes `db/schema.sql` with `pg_dump` when it finds one. In
  a review and a gate that happens in a checkout that is removed afterwards. A `pg_dump` that is
  missing, or older than the throwaway's server, does not stop a review or a gate, so
  `--no-dump-schema` is not needed. Both were run.

## See also

- [The GitHub Action](github-action.md): every input, the comment, and pinning the Action.
- [`bfloo gate`](gate.md): every option, and what the gate reads and writes.
- [Writing a migrate command](migrate-command.md): what the command must do, for any tool.
- [The config file](config.md): every key of `bfloo/config.yaml`.
