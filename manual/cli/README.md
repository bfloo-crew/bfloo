# The Bfloo CLI

The Bfloo CLI reviews the database migrations of a pull request. It replays them on a throwaway
PostgreSQL and says which steps destroy data or make a busy table wait. In a deploy pipeline it
checks that the target database has not drifted from what the deployed commit makes, and blocks a
danger nothing accepts. It never changes your database.

## What do you want to do?

In the order of a project's life.

**Set up**

- **Set it up for a project on Drizzle, Prisma or dbmate, from the config to a gate in the deploy
  job:** follow the quick start for [Drizzle](quick-start-drizzle.md),
  [Prisma](quick-start-prisma.md) or [dbmate](quick-start-dbmate.md).
- **Install a fixed version inside the project's own folder:**
  [install it into a folder of the project](install.md#into-a-folder-of-your-project).
- **See what your branch's migrations do, on your own machine:** [Install](install.md) the `bfloo`
  binary, then run [`bfloo review`](review.md) with the command for your tool, which
  [the migrate command](migrate-command.md#one-command-for-each-tool) gives.
- **Learn it step by step:** [Getting started](getting-started.md) is a worked example in Drizzle.

**The first pull request**

- **Review every pull request:** copy the workflow in [the GitHub Action](github-action.md).
- **The first pull request with migrations, when the base has none:** there is usually nothing to
  do. The Bfloo CLI compares with an empty database
  ([when the base has no migrations yet](migrate-command.md#when-the-base-has-no-migrations-yet)).
- **A pull request got a red comment:** read [Findings](findings.md) for what it means and the
  safe way to write the step.
- **Let a danger through, and take its entry out later:** write the entry as
  [Accepted dangers](accepted-dangers.md) says, and remove it as
  [old entries](accepted-dangers.md#old-entries) says.

**The first deploy**

- **Stop a deploy when the database has drifted or a danger is in the way:** copy the job in
  [a gate in a GitHub workflow](gate.md#a-gate-in-a-github-workflow). The rows the gate counts
  never stop a deploy by themselves; a `jq` step on the record does
  ([to stop one on rows](gate.md#rows-it-counts-in-the-target)).
- **Deploy for the first time, to a production that is empty:** make the tag once, as
  [First deploy](gate.md#first-deploy) says.
- **Put the gate in a deploy script that is not a GitHub workflow:** see
  [the gate in your deploy](gate.md#the-gate-in-your-deploy).
- **Read the `Rows in ...` block of a gate:** see
  [Rows it counts in the target](gate.md#rows-it-counts-in-the-target).

A review and a gate need a `bfloo/config.yaml` in your project. [`bfloo init`](init.md) writes it,
once the `bfloo` command is there ([Install](install.md)), or you write it by hand
([the config file](config.md)). On your own machine it is read from your folder; commit it, so that
the Action and your deploy job have it too. Your migrations, and your migration tool's settings, are
always read from commits: what you have not committed is not in the review.

## Commands

- [`bfloo init`](init.md): start a project's `bfloo/config.yaml` from the database address it
  already sets.
- [`bfloo env`](env.md): show where each variable the config reads comes from, never its value.
- [`bfloo ping`](ping.md): check that each database the config lists can be reached, read-only.
- [`bfloo review`](review.md): on every pull request, replay its migrations and report what they
  do.
- [`bfloo gate`](gate.md): just before a deploy, block a target that has drifted from the commit
  deployed to it (`--deployed`) or a danger nothing accepts.
- [`bfloo licenses`](licenses.md): list the licences of the Bfloo CLI and of everything inside it,
  and with `--full` print the text of each.

## Reference

- [The config file](config.md): every option of `bfloo/config.yaml`.
- [A Supabase project](review.md#a-supabase-project) and
  [a Neon database](review.md#a-neon-database): how to review on a platform's own image, or on a
  branch of the database.
- [The rows `bfloo gate` counts](gate-rows.md): how each count is made, what the gate's role needs
  and when a count is not made.
- [Findings](findings.md): every finding the review reports, and the safe way to write the step.
- [Accepted dangers](accepted-dangers.md): let a danger through in the pull request itself, with
  `bfloo/accepted-dangers.yaml`, and make GitHub's review approve it.
- [Exit codes](exit-codes.md): what each exit code means, for every command.
- [JSON output](json.md): what `--json` prints, and the problem documents.
- [The migrate command](migrate-command.md): what the command that runs your migrations must do.
- [What each version keeps](versioning.md): what stays the same within `0.x`, what may change in
  any release, and how to pin a version.

## Background

- [How it works](how-it-works.md): the replay, the snapshot, the findings, the gate, and what the
  Bfloo CLI never does.
