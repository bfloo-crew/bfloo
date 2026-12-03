# Bfloo

The Bfloo CLI in this repository reviews the database migrations of a pull request. It replays them
on a throwaway PostgreSQL and says which steps destroy data or make a busy table wait. In a deploy
pipeline, it checks that the target database has not drifted from what the deployed commit makes
and blocks a dangerous change. It never changes your database.

## Start here

- [The Bfloo CLI manual](manual/cli/README.md)
- [Getting started](manual/cli/getting-started.md)

## Contributing

Setup, the checks, the sign-off and the rules for working with AI tools are in
[CONTRIBUTING.md](CONTRIBUTING.md). The work that is open to you is on the
[Bfloo roadmap board](https://github.com/orgs/bfloo-crew/projects/18), in its **Contribute** view.
Questions and ideas go to [Discussions](https://github.com/bfloo-crew/bfloo/discussions).

## Licence

Licensed under the [Apache License 2.0](LICENSE).
