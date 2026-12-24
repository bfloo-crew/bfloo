# What the manual still lacks

This page is for the people who work on the Bfloo CLI. It lists what the user manual
(`manual/cli/`) is planned to gain, so that no plan is written into a page a user reads: a page
says what is true today, and only that. When an item is done, its page changes in the same commit
and the item leaves this list.

## Installing

- One more way to install, once it exists: a package for npm users (#94). Homebrew, the prebuilt
  binaries and the install script are on the page.
- Docker inside WSL 2, which `install.md` says is not tested: it changes when it is.

## Versions (`versioning.md`)

- What `1.x` keeps, which the `1.0.0` release writes onto the page.
- The fields of the problem documents and of the documents of `init`, `env` and `ping`, none of
  which `0.x` keeps: each joins the page and `kept-surface-list.ts` when it is promised.

## The website

- The manual as a website, from these same files. The pages keep to the portable subset for this
  (plain CommonMark and tables, relative links, no HTML, notes as `> **Note:**`).
- An index for agents (`llms.txt`) on the website.
- The links the CLI prints moved to the website's addresses: every link is made by `manualPage`
  (and the folder by `manualFolder`) of `manual/page.ts`, so moving them is a change there.

## Findings (`findings.md`)

- A "Safe way" for `enum-moved`, `identity-added` and `partition-detached`.
- The long paragraphs of `constraint-added-on-new-columns` and `partition-attached` split, with the
  safe ways as SQL blocks.
- "Its second transaction" explained in `partition-detached`.
- Whether `DETACH PARTITION` taking a SHARE lock on tables that reference the partitioned table
  belongs on the page.
- How to run a statement outside a transaction with Prisma, once a Prisma source says how; the page
  tells readers to run it by hand until then.
- The Rails recipe (`disable_ddl_transaction!`) checked again at its source.
- The keys of each finding's `facts` (`json.md` says they are not listed yet).

## JSON (`json.md`)

- The full shape of each change kind, once it is promised.

## Migrate commands (`migrate-command.md`)

- Prisma 8 and Drizzle 1.0, once the CLI is tried with them. npm's `latest` for Prisma has been 8
  since 2026-12-22, so a reader who installs it plain gets a version the pages do not cover (they
  say to keep `prisma@7`).
- A quick start for Rails and for Django, each run as written, with a workflow in this repository
  that runs every quick start.
- Examples for more tools (Flyway, Liquibase, Knex, Kysely, goose, Alembic, Sequelize), whose
  bookkeeping tables the CLI already leaves out.

## The CLI's own words

The pages quote the CLI's messages as they are. When these change, the pages that quote them
change in the same commit:

- "No Bfloo project here", "Bfloo supports PostgreSQL 15 to 18": the product named as the Bfloo
  CLI. ("Bfloo could not review this pull request" is now the comment's sentence "Could not
  review:", under the grey banner "bfloo review could not run", as of 2026-11-30; "bfloo did not
  compare these tables" left the comment with its rebuilt last dropdown, as of 2026-11-30.)
- Derive the accepted dangers page's cases (`MESSAGE_CASES`) from the `say` templates of
  `acceptance/rules.ts` and `schema.ts`, so a new rule with no case fails the spec.
