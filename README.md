# Bfloo

The Bfloo CLI in this repository reviews the database migrations of a pull request. It replays them
on a throwaway PostgreSQL and says which steps destroy data or make a busy table wait. In a deploy
pipeline, it checks that the target database has not drifted from what the deployed commit makes
and blocks a dangerous change. It never changes your database.

## Start here

What do you want to do?

- Set it up for a project on Drizzle, Prisma or dbmate, from the config to a gate in the deploy
  job: the quick start for [Drizzle](manual/cli/quick-start-drizzle.md),
  [Prisma](manual/cli/quick-start-prisma.md) or [dbmate](manual/cli/quick-start-dbmate.md).
- Review every pull request: [the GitHub Action](manual/cli/github-action.md).
- Stop a deploy when the database has drifted or a danger is in the way:
  [`bfloo gate` in a GitHub workflow](manual/cli/gate.md#a-gate-in-a-github-workflow).
- A pull request got a red comment: [Findings](manual/cli/findings.md).
- See what your branch's migrations do, on your own machine: [Install](manual/cli/install.md) the
  `bfloo` command, then run `bfloo review` with
  [the command for your tool](manual/cli/migrate-command.md#one-command-for-each-tool).

A review and a gate need a `bfloo/config.yaml` in your project. `bfloo init` writes it, once the
`bfloo` command is there.

More jobs, and the rest of the manual, are in [The Bfloo CLI manual](manual/cli/README.md). To
learn it step by step, see [Getting started](manual/cli/getting-started.md).

## Contributing

Setup, the checks, the sign-off and the rules for working with AI tools are in
[CONTRIBUTING.md](CONTRIBUTING.md). The work that is open to you is on the
[Bfloo roadmap board](https://github.com/orgs/bfloo-crew/projects/18), in its **Contribute** view.
Questions and ideas go to [Discussions](https://github.com/bfloo-crew/bfloo/discussions).

## Licence

Licensed under the [Apache License 2.0](LICENSE). The `bfloo` program also holds Bun and npm
packages, which have licences of their own: [`bfloo licenses`](manual/cli/licenses.md) lists them,
and with `--full` prints the text of each.
