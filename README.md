# Bfloo

The Bfloo CLI in this repository reviews the database migrations of a pull request. It replays them
on a throwaway PostgreSQL and says which steps destroy data or make a busy table wait. In a deploy
pipeline, it checks that the target database has not drifted from what the deployed commit makes
and blocks a dangerous change. It never changes your database.

## Start here

- [The Bfloo CLI manual](manual/cli/README.md)
- [Getting started](manual/cli/getting-started.md)

## Contributing

Setup, the checks and the sign-off are in [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

Licensed under the [Apache License 2.0](LICENSE).
