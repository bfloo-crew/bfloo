# The Bfloo CLI

The Bfloo CLI reviews the database migrations of a pull request. It replays them on a throwaway
PostgreSQL and says which steps destroy data or make a busy table wait. In a deploy pipeline it
checks that the target database has not drifted from what the deployed commit makes, and blocks a
danger nothing accepts. It never changes your database.

New here? Start with [Getting started](getting-started.md). Only `bfloo init` and `bfloo review`
are needed to start.

## Start

- [Install](install.md): get the `bfloo` binary.
- [Getting started](getting-started.md): review a pull request's migrations from start to finish,
  then gate a deploy.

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
- [The GitHub Action](github-action.md): run `bfloo review` on every pull request.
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
