# What the manual still lacks

This page is for the people who work on the Bfloo CLI. It lists what the user manual
(`manual/cli/`) is planned to gain, so that no plan is written into a page a user reads: a page
says what is true today, and only that. When an item is done, its page changes in the same commit
and the item leaves this list.

## Installing

- Ways to install that need no clone and no Bun: prebuilt binaries for each platform on a release
  page, an install script, a Homebrew formula, and a package for npm users. Each needs a release
  first; `install.md` then leads with them, and building from source moves to the end.
- A version that means something: `bfloo --version` prints `0.0.0-dev` until the first release.
- Which platforms are supported: CI builds and tests on Linux and the CLI is used on macOS; Windows
  is not tested. `install.md` says so; it changes with the first decision on Windows.
- The GitHub Action pinned by a released version instead of a commit, once the repository is public
  (`github-action.md`).

## The website

- The manual as a website, from these same files. The pages keep to the portable subset for this
  (plain CommonMark and tables, relative links, no HTML, notes as `> **Note:**`).
- An index for agents (`llms.txt`) on the website.
- The links the CLI prints (`CONFIG_DOCS`, `FINDINGS_DOCS`) moved to the website's addresses.

## Findings (`findings.md`)

- A "Safe way" for `enum-moved`, `table-moved`, `identity-added` and `partition-detached`.
- The long paragraphs of `constraint-added-on-new-columns` and `partition-attached` split, with the
  safe ways as SQL blocks.
- "Its second transaction" explained in `partition-detached`.
- Whether `DETACH PARTITION` taking a SHARE lock on tables that reference the partitioned table
  belongs on the page.
- How to run a statement outside a transaction with Prisma, once a Prisma source says how; the page
  tells readers to run it by hand until then.
- The Rails recipe (`disable_ddl_transaction!`) checked again at its source.
- A check added on a partitioned table, told for the table and each partition: confirmed by a run.
- The keys of each finding's `facts` (`json.md` says they are not listed yet).

## JSON (`json.md`)

- The full shape of each change kind, once it is promised.
- What a wrong call prints with `--json`: text on stderr today. A JSON problem document instead is a
  change to the CLI, not yet decided.

## Accepting a danger

- The page `accepted-dangers.md` for the file `bfloo/accepted-dangers.yaml` (feature 2c, commit 4):
  the keys each danger takes, how a team sets up the approval (CODEOWNERS, required reviews), what
  happens to old entries; linked from `review.md`, `gate.md`, `github-action.md`, `findings.md`
  and the next steps the CLI prints. `review.md` and `gate.md` already say in a paragraph that an
  accepted danger passes.

## Migrate commands (`migrate-command.md`)

- Prisma 8 and Drizzle 1.0, once the CLI is tried with them.
- Examples for more tools (Flyway, Liquibase, Knex, Kysely, goose, Alembic, Sequelize), whose
  bookkeeping tables the CLI already leaves out.

## The CLI's own words

The pages quote the CLI's messages as they are. When these change, the pages that quote them
change in the same commit:

- "No Bfloo project here", "Bfloo supports PostgreSQL 16", "bfloo did not compare these tables":
  the product named as the Bfloo CLI. ("Bfloo could not review this pull request" is now the
  comment's heading `bfloo review: could not review this pull request`, as of 2026-11-22.)
- The left-out line that puts a list of tools in one code span.
