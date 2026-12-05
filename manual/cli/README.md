# The Bfloo CLI

The Bfloo CLI reviews the database migrations of a pull request. It replays them on a throwaway
PostgreSQL and says which steps destroy data or make a busy table wait. In a deploy pipeline it
checks that the target database has not drifted from what the deployed commit makes, and blocks a
danger nothing accepts. It never changes your database.

## What do you want to do?

- **Set it up for a project on Drizzle, Prisma or dbmate, from the config to a gate in the deploy
  job:** follow the quick start for [Drizzle](quick-start-drizzle.md),
  [Prisma](quick-start-prisma.md) or [dbmate](quick-start-dbmate.md).
- **Review every pull request:** copy the workflow in [the GitHub Action](github-action.md).
- **Stop a deploy when the database has drifted or a danger is in the way:** copy the job in
  [a gate in a GitHub workflow](gate.md#a-gate-in-a-github-workflow).
- **A pull request got a red comment:** read [Findings](findings.md) for what it means and the
  safe way to write the step.
- **See what your branch's migrations do, on your own machine:** [Install](install.md) the `bfloo`
  binary, then run [`bfloo review`](review.md) with the command for your tool, which
  [the migrate command](migrate-command.md#one-command-for-each-tool) gives.
- **Learn it step by step:** [Getting started](getting-started.md) is a worked example in Drizzle.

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

## Reference

- [The config file](config.md): every option of `bfloo/config.yaml`.
- [A Supabase project](review.md#a-supabase-project) and
  [a Neon database](review.md#a-neon-database): how to review on a platform's own image, or on a
  branch of the database.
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
