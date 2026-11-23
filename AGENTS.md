# Working in this repository

A Bun workspace for the `bfloo` CLI. As of 2026-11-12 it holds `packages/cli`, compiled into one
`bfloo` binary. It answers `--help` and `--version`, checks the project's `bfloo/config.yaml` when
run bare (`packages/cli/src/project` finds it, `src/config` reads it), and has five commands, each
as text or, with `--json`, as JSON: `bfloo init`, which writes a project's first config from the
database address it already sets, never a value, and keeps its `.env` files out of git
(`packages/cli/src/commands/init`), asking on a terminal what it can't guess; `bfloo env`, which
shows where each variable the config reads comes from (`packages/cli/src/commands/env`, reading
`src/variables`); and `bfloo ping`, which connects to each database read-only and says whether
it can be reached, safely, on PostgreSQL 16 (`packages/cli/src/commands/ping`, through
`@bfloo/database`'s `connection`), a spinner on stderr while it connects; and `bfloo review`,
which replays a pull
request's migrations at its base and head on a throwaway database (the address in
`BFLOO_REPLAY_DATABASE_URL`, or, when none is given, a PostgreSQL bfloo starts with Docker itself
and removes after, from `--postgres-image`) and writes what they did as a PR comment and a review
record (`packages/cli/src/commands/review`, through `src/replay`, `src/diff`, `src/findings` and
`src/review`), needing no config, its text a verdict, a direction, counts and the findings as a tree by
table (as of 2026-11-20); and `bfloo gate`, which in a deploy pipeline replays on the same
kind of throwaway database (started with Docker when no address is given), reaches the target
first and reads it read-only after the replay, blocks when it differs from what the deployed
commit makes or a danger finding isn't accepted, its text a verdict, two direction lines, counts,
the drift and the findings as trees by table (as of 2026-11-20), and on a terminal both commands
show their steps as a checklist on stderr (`packages/cli/src/commands/gate`, sharing
`packages/cli/src/pipeline`
with `review`, which starts the throwaway database in `pipeline/throwaway.ts` through
`src/lib/docker.ts`; both replay and judge in `pipeline/judge.ts`, in two halves round the gate's
target read: the migrations replayed, then the snapshots compared, the findings and the accepted
dangers matched to them, as of 2026-11-23). `packages/cli/src/acceptance` reads and checks a project's
`bfloo/accepted-dangers.yaml` as the head commit holds it (`lib/git.ts`'s `showFile`), as the
config is checked, every problem with its place and the text that puts it right, and `review` and
`gate` do it before the throwaway database starts or a migration runs, ending with exit code 4 when
the file has problems (as of 2026-11-23); `bfloo review --db` names the database a run checks.
A danger an entry of that file names (its code, its database when it has one, and every key its
code takes, compared exactly: `acceptance/match.ts`) is accepted: a `review` whose every danger is
accepted passes, yellow, and a `gate` lets it through, each accepted row and the records saying how
(each finding's `accepted`: `null`, `by: 'file'` with the entry's path, line, reason and `new`, or
`by: 'flag'` for `bfloo gate --accept-danger`, `counts.accepted` and the run's `database`; no
top-level list, as of 2026-11-23); an entry is `new` when the file at the base (the merge base for
`review`, the commit deployed for `gate`, read by `pipeline/accepted-dangers.ts`, which also reports
`exists`, the head holding the file, and `uncommitted`, the working folder's file differing from the
head commit's through `lib/git.ts`'s `differsFromCommit`; as of 2026-11-23) holds no entry
with the same code, database and keys (`acceptance/earlier.ts`, one signature with the check for a
danger written twice, `dangerSignature`), and an earlier one is told `accepted earlier` with a note
(`report/review-words.ts`, as of 2026-11-23); a danger nothing accepts gets
the entry to paste as its next step, printed as the file holds an entry (after a blank line, two
spaces in, no bars, never wrapped; the next step adds `(a new file: start it with the line
dangers:)` when the head commit has none), an entry one key off a danger a note under its row, and
an entry for another database that names it exactly a note saying which database it is for and
which the run checks (`acceptance/accepting.ts`, as of 2026-11-23). The text of `review` and `gate`
hints, above the next step, that the working folder's file differs from the head commit's when the
head is the commit checked out (`lib/git.ts`'s `differsFromCommit`; never with `--json`, never in
the comment or the record). A reason is at most `REASON_MAX_LENGTH` (500) characters,
so the comment that shows every reason stays under GitHub's cap, and the file's manual page,
`manual/cli/accepted-dangers.md`, is held to the code by `acceptance/accepted-dangers-docs.unit.spec.ts`
(its table of codes and keys, its table of messages, the length; as of 2026-11-23).
`packages/cli/src/snapshot` reads a database's tables, columns,
constraints, indexes and enum types, with PostgreSQL's ids, for the gate, leaving out the built-in
list every comparison leaves out (bfloo's namespace, extensions' tables and enum types, the
migration tools' bookkeeping tables) and recording the tables; it reads at one moment (repeatable
read, read only) and pins the session settings that change how PostgreSQL prints
(`snapshot/constants.ts`). `packages/cli/src/diff` compares two
snapshots, telling a rename from a drop by PostgreSQL's ids. `packages/cli/src/findings` tells a pull request's
destructive and risky steps from the diff's changes (about a table or column, an enum type, a
constraint or an index; a constraint, index or partition change is a warning or a note, never a
danger, as of 2026-11-13); every finding code is one row of one table (`findings/registry.ts`, as
of 2026-11-23: its severity, or that the facts decide it, and whether it can be a danger), and the
types of the codes, the dangers included, are read from it. `packages/cli/src/review` builds the
review record and the gate's record from the changes and findings, each finding with its sentence
and its link to the findings page, and the records' JSON (`record-json.ts`); it holds only what a
record and its JSON are built from, and imports nothing that shows text (no `output`, `report` or
`@bfloo/terminal`; as of 2026-11-23). `packages/cli/src/report` shows them: it tells every change,
constraints, indexes and enum types included, and gate's drift in words of a comparison of two
databases for every kind of difference that can appear across two databases, as sentences
(`drift-words.ts`) and as the tree's short parts (`drift-parts.ts`; as of 2026-11-20), and holds
what the texts of `bfloo review` and `bfloo gate` share, which commands may not share between
them: the tree of findings, changes or drift by table, its cut, the counts line, the footer (as of
2026-11-20), and, as of 2026-11-22, the PR comment (`comment.ts`) in the design of the terminal's
report: a heading with the verdict (`❌`/`✅`, `⚠️` for a pass that accepted dangers), the
direction, the counts as a table, the findings or changes by table with their marks (`❌` `⚠️`
`ℹ️`) and, as of 2026-11-23, each accepted danger's entry with its reason made safe for Markdown
(`markdownText`), a line for the reviewer, `**Next:**` with the entries to paste in a `yaml` block,
and the rest in collapsed blocks, every name in a code span (`inlineCode`) and every bullet
wrapped (`markdown-wrap.ts`); its words
(the verdict's sentence, the next step, the note under the direction) are the terminal's, from
`review-words.ts`, and a finding's or a change's parts are the terminal tree's (`findingParts`,
`changeParts`, in `report`) told with the code-span `Marks` (`review/finding-marks.ts`). The
GitHub Action's comment for a review that could
not be made has the heading `## ⚠️ bfloo review: could not review this pull request` and the
error's text in a block. The
records' fields are camelCase in the code; their JSON (`--json`, `--record`) has snake_case keys at
every depth, made once by `recordJson` (`record-json.ts`), as every command's JSON has (as of
2026-11-19). `packages/cli/src/manual` holds the one address every link to a page of the manual starts with
(`MANUAL_FOLDER`; as of 2026-11-23), so `review`, which imports nothing that draws, can link a
finding. `packages/cli/src/replay` runs a team's migrate command at a
pull request's base and head on a throwaway database and reads a snapshot after each.
`packages/terminal` (`@bfloo/terminal`), bundled into the binary
and shared with the tooling, holds what a stream can show (colour, how many colours, motion,
links, width), the looks text is painted in (dim, underline and the accent blue among them, one
span with several), labels and links, text made safe for a terminal and wrapped to its width, that
spinner (as a checklist, each task's time ticking at the right edge while it runs, as of
2026-11-21), and the questions a command asks a person at a terminal. Colour (`wantsColour`, as of
2026-11-20): `NO_COLOR` set to anything but nothing turns it off, always; `FORCE_COLOR` set to `0`
or `false` turns it off; `CLICOLOR_FORCE` set to anything but nothing or `0`, or `FORCE_COLOR` set
to anything but nothing, `0` or `false`, turns it on even for a pipe (256 colours when
`FORCE_COLOR` is `2` or `3` or the terminal's variables say so); otherwise a terminal whose `TERM`
isn't `dumb`. Forcing colour never turns on motion or clickable links, though a link's text is
painted as a link (underline, accent blue) wherever there is colour (as of 2026-11-22), and the
spinner is off in CI (`CI` set to anything but nothing, `0` or `false`) even on a terminal.
`packages/words` (`@bfloo/words`, one file, `words.ts`), bundled into the binary and meant to be shared with other
programs, holds what marks a word in a sentence as a path, a variable, a command, a key or a name
(`say`, `asPath`, `asName`, `plain`). `packages/error-code` (`@bfloo/error-code`, one file,
`error-code.ts`), bundled likewise, reads the code an error carries and says the system's codes
for a file in words (`errorCode`, `reason`). `packages/database` (`@bfloo/database`, private, bundled likewise and
meant to be shared with other programs) holds the connecting code: `src/connection` (an address
taken apart, the settings a database is reached with, every decision about TLS, a read-only
session, a failure in words: a short phrase and what to do, `explain` and `failureSentence`, as of
2026-11-21; and `hideSecrets`, the one rule a password is hidden by) and `src/lib/postgres.ts`
(what PostgreSQL and libpq define); a file is imported by its subpath, as `@bfloo/database/connection/session`, and its test-only fixtures
as `@bfloo/database/test/postgres.fixtures`. Every command's text marks what a word is, never
what colour it is: paths cyan, variables purple, commands (never broken across lines) and config
keys bold, a thing's name (`name`: a table, a column, a branch) bold and whole, a code or
secondary text (`code`, `dim`) dim, and the five marks `✗` `⚠` `•` `✓` `–`, one meaning each
(`output/terminal.ts` is the one table of looks, `OUTPUT_MARKS` in `output/constants.ts` the
marks). A command builds its output from the shared pieces in `packages/cli/src/output`, as of
2026-11-20: the verdict line (`verdict.ts`), the direction (`direction.ts`), the counts
(`counts.ts`), the tree (`tree.ts`), the error block (`error-block.ts`), the next step
(`next-step.ts`), the footer (`footer.ts`) and links (`links.ts`). `review`, `gate`, `ping`,
`env`, `init` and a bare `bfloo` build their text from them (`ping`, `env`, `init` and a bare
`bfloo` as of 2026-11-21: a verdict line, one tree for what belongs to something, a note under a
row, the next step last, and no summary line at the end). The wrong calls (an unknown command or
option with its nearest, a value left out, given twice or to a switch, an argument no option
takes, the options `review` and `gate` need, an `--env` or `--db` the config lacks, `init`'s
names and `--dir`), a missing project, a config or a folder that can't be read, `init`'s refusals
and the crash are drawn with the error block too, in our own words (`program/wrong-call.ts`,
`program/parse.ts`), as of 2026-11-21, and so are a config's problems, counted and numbered, each
with its place, its message and the text that puts it right (`output/problem-list.ts`, as of
2026-11-21), and so is a `review` or `gate` that could not be made (`pipeline/refusal.ts`, as of
2026-11-21): each area that finds the cause builds one `RunProblem` (`pipeline/types.ts`: a short
summary, labelled fields, a tool's output, one next step), the replay as data
(`replay/types.ts`'s `ReplayProblem`, worded by `pipeline/replay-problem.ts`). The help is drawn in
the design too (`program/help.ts`, as of 2026-11-21): a first line (`bfloo review: replay ...`, each
command's summary in one lowercase imperative voice), `Usage` with the required options spelled
out, `Required` and `Options` as two columns (a description wraps under its own column on a
terminal), `Examples`, `Exit codes` on one line and `Manual` with the command's page whole; the
examples, exit codes and summary are declared on each `Command` (`program/types.ts`) and a spec
holds the examples to the command's options; the usage and each example are never broken across
lines, and an exit code with its meaning is one unbreakable unit. The rest is shared tooling:
`packages/eslint-config`, `packages/typescript-config`, `packages/test-harness` (what every
package's tests run with, and the playground script, `bun run playground`) and `packages/verify`,
which runs every check and holds the specs of the scripts in `.husky/checks`, and the
workflow-safety rules (pinned third-party actions, no script injection) that every GitHub Actions
file passes. The GitHub Action (as of 2026-11-12) is the root
`action.yml`, self-tested by `.github/workflows/action.yml` and documented in
`manual/cli/github-action.md`: it runs `bfloo review` on a pull request on a throwaway PostgreSQL,
writes the job summary and one PR comment kept up to date, and fails the check on a danger no entry of `bfloo/accepted-dangers.yaml` accepts, and takes `--db`
from its `database` input.
`CONTRIBUTING.md` covers setup, the checks and the sign-off.

## Commands

- Scripts run as `bun run <name>`: `build`, `test` and `install` are Bun's own commands too, so a
  bare `bun build` starts Bun's bundler, not this repository's script.
- `bun install` — installs the dependencies under `bunfig.toml`'s rules. `bun ci` installs exactly
  what `bun.lock` says and fails when a `package.json` asks for something the lockfile lacks; it
  misses a dependency the lockfile already holds for another package, which `verify`'s lockfile
  check catches.
- `bun run check` — types, in each package with a `check` script. `bun run lint` — ESLint over
  every JS and TS file in the repository.
- `bun run format` writes Prettier's formatting; `bun run format:check` only checks it.
- `bun run test` — the tests, in each package with a `test` script, which is `bfloo-test`, the test
  harness's script (which the harness runs from its source, as it can't depend on itself), never a
  bare `bun test`: it keeps `.env` files and libpq's `PG*` variables out, runs each spec file in a
  fresh process state with the harness's setup, in two lanes (the quick lane: every file that
  starts no container of its own, together in worker processes, one per core or
  `BFLOO_TEST_WORKERS`; then the container lane: the `*.docker.spec.ts` files, one at a time; a
  stand-in `docker` first on the quick lane's `PATH` fails a spec that runs docker, saying to
  rename it; `docs/testing/README.md`, "Lanes and workers"), builds the binary first where binary
  specs need it, and starts one PostgreSQL 16 container where specs import `describePostgres` (as
  a package's own run does: `@bfloo/cli`, `@bfloo/database` and `@bfloo/test-harness` each start
  one, one after the other), with TLS from certificates the host's `openssl` makes for the run. Without
  Docker, those suites are skipped locally and listed after
  the run, and so, without openssl, are the ones declared with `{ tls: true }`; in CI, the run
  fails. The image is pinned in `packages/test-harness/postgres.Dockerfile`. Arguments pass
  through: `bun run --filter @bfloo/cli test src/x.unit.spec.ts`.
  `bun run build` — the CLI's binary, at `packages/cli/dist/bfloo`.
- `bun run playground` — a project in `~/bfloo-playground/<n>` with a PostgreSQL 16 container of
  its own, bfloo built first, to try the binary by hand; development only, never in the binary
  (`packages/test-harness/src/playground.ts`). `bun run playground --clean` removes every
  playground's container and deletes the folders it marked as its own.
- `bun run verify` — the checks of the code and the lockfile, one at a time: the Bun version
  against `packageManager`, the lockfile (`bun.lock` only, every package from the npm registry, in
  step with each package.json), formatting, types, lint and the tests. A line per check, and on a
  terminal a spinner with its time and, for the tests, the count passed so far (this run's own,
  never one remembered from an earlier run). The output of a failed check is trimmed to the
  failing tests and 150 lines. `-v` shows everything, `-q` only the verdict and the failures (the
  form for an agent). Check names run some: `bun run verify types lint`, from `bun`, `lockfile`,
  `formatting`, `types`, `lint` and `tests`, the Bun version always first. The pre-push hook runs
  it bare. CI runs it with the checks that need the registry or the pull request's commits:
  `bun audit`, the age of every package version the pull request adds, and the credential and
  sign-off checks (`.github/workflows/ci.yml`). Its files are listed in `docs/architecture.md`.
- One package: `bun run --filter <name> <script>`.

## Conventions

- Comments: one for every step, so the code reads as a walk-through.
  - Files. Every file opens with a `//` overview of what it is for, then a blank line (after a
    shebang, if any). Each area's files, in the order the work flows through them, are listed in
    `docs/architecture.md`. A `*.fixtures.ts` or `src/test/` file's overview is its
    `// Test only:` line.
  - Declarations. Every top-level declaration has a comment directly above it: a doc comment when
    exported (`docs/doc-comments.md`), a `//` line saying what it is for when not. A data table (a
    `Map`, rows, a schema's fields, a private type's fields) takes one comment above it, none per
    row.
  - Steps. Inside a body, each step (the few lines that achieve one thing) has a `//` above it
    saying what it achieves, in the function's own terms, and why when that isn't obvious. Three
    or more steps are numbered (`// 1. The project's config`). About eight lines of code at most
    go without a comment.
  - Never: a comment that restates the line below it or carries a callee's contract (name the
    callee: its doc says it), import-group labels, section banners (a file that needs one holds
    two things, and is split), or commented-out code.
  - Specs carry the file's overview and a comment on each helper and shared value; titles and
    blank lines carry the steps.
  - Names. A comment names symbols and areas, which move less than files. A `// Test only:` line
    may name the specs that use it, and any comment a path outside the package's `src/` or its
    entry point.
  - Dates. A comment that will go stale carries its date: "(as of 2026-10-16)". A comment a change
    makes false is fixed in the same change.
  - Lint holds the overviews and the declaration comments (`bfloo/file-overview`,
    `bfloo/commented-declarations`); review holds the steps.
- Doc comments: how they are written here is in `docs/doc-comments.md`. Lint refuses an exported
  declaration without one (configs and specs aside), a parameter left out where others are
  documented, a tag other than `@typeParam`, `@param`, `@returns`, `@throws` and `@see` or one out
  of that order, and a doc on an enum member. Review checks that a doc is true, that its tables list
  every field and option, and what lint can't see, such as an object constant's keys and a
  factory's members.
- Tests: how they are written here, and what deserves one, is in `docs/testing/`.
- The user manual is `manual/cli/`: `README.md` (the index), `install.md`, `getting-started.md`,
  `how-it-works.md`, a page for each command (`init.md`, `env.md`, `ping.md`, `review.md`,
  `gate.md`), `config.md`, `github-action.md`, `findings.md`, `exit-codes.md`, `json.md` and
  `migrate-command.md`. Every page is for users, not contributors: `docs/` is for the people who
  work on the code. A change to what a user sees (an option, a message's meaning, an exit code, a
  JSON field, a finding, the config, the Action) changes its page in the same commit. A page says
  what is true today and holds no plan or TODO: what the manual is planned to gain is listed in
  `docs/manual-todo.md`, and an item leaves it in the commit that does it. Every CLI
  message about the config links to `config.md`, and each finding links to its section of
  `findings.md`. Specs hold the manual to the code: a command page's options against its help
  (`commands/options-docs.unit.spec.ts`), `exit-codes.md` against the exit codes
  (`output/exit-codes-docs.unit.spec.ts`), the findings page against the finding codes
  (`review/findings-docs.unit.spec.ts`), and every page's links, anchors and headings
  (`packages/verify`, `manual.integration.spec.ts`).
- Names under a package's `src/` are kebab-case, folders and files alike (`client-config.ts`),
  each named for its one topic or operation: never `helpers`, `misc`, `common`, `shared` or
  `core`. `lib` is only `src/lib`, the code that knows nothing of the product, and `utils` only
  `src/lib/utils`. Lint holds both (`bfloo/file-names`).
- Structure: `packages/cli/src` is one area per concern, a folder or a file: bfloo's at the top,
  those that know nothing of bfloo in `src/lib/`. What each area may import, and which modules, is
  the table in `packages/cli/eslint.config.js`, which lint holds. An import names the file that
  declares what it needs: there are no barrels, and an `index.ts` is only a package's entry,
  directly in its `src/`. A table of every command, or every rule, is a `registry.ts`. An area's
  named settings live in its `constants.ts`, its shared types in its `types.ts`.
  `docs/architecture.md` says where new code goes and lists each area's files; a new area is a
  decision made in both.
- Results: a person's mistake or the world's state comes back as a value, its failure side always
  `{ problem }` or `{ problems }` (`{ settings } | { problem }`), and a `found:`-tagged union for
  three outcomes or more (`LoadedConfig`). It is thrown only where a library's callback or a deep
  search must carry it out, and is caught and turned into a value at its area's edge
  (`ConfigSearchError`, in `loadConfig`), its class beside its thrower. A bug throws.
- Deferred work is `TODO(scope): …` with a scope.
- No type assertions, no non-null `!` and no `any`: narrow `unknown` at runtime instead. Lint
  refuses `as` and `<T>` casts (`as const` and `satisfies` stay), `!`, `any` and
  `@ts-expect-error`.
- Imports come in three groups, a blank line between each: what we don't own (the runtime's own,
  `node:*`, `bun` and `bun:*`, and npm's packages), the workspace's `@bfloo/*`, then relative
  paths, each sorted by where it imports from. Lint holds the order, and `eslint --fix` (the commit
  hook runs it) puts it right; no comment labels the groups. A side-effect import
  (`import './setup.ts'`) stays where it is, and the imports on each side of it are sorted apart.
- Test-only code lives in `src/test/`, a `*.fixtures.ts` file or `@bfloo/test-harness`, and opens
  with a `// Test only:` line saying what uses it; the harness's playground script and its
  machinery, used by no test, open with `// Development only:` instead. No other code under
  `src/` imports test-only files, `bun:test` or the harness, statically or with `import()`; specs
  and other test-only files may. A spec leaves no `.only` behind. `@bfloo/eslint-config` enforces both.
- The CLI is built by `packages/cli/scripts/build.ts`, never a bare `bun build --compile`. It
  passes `--no-compile-autoload-dotenv` and `--no-compile-autoload-bunfig`: a binary built with
  Bun's defaults reads `.env` and `bunfig.toml` from the folder it runs in, so a project's
  bunfig.toml `preload` would run inside `bfloo` and its `.env` would reach `bfloo`'s environment.
  The CLI's binary test holds both halves. The script also removes the full copy of the binary
  each compile leaves behind (oven-sh/bun#14020, open as of 2026-10-16).
- A dependency is added only once its version is seven days old: `bunfig.toml` holds the wait, and
  `trustedDependencies` stays empty, so no dependency runs an install script.
- TypeScript stays below 6.1: typescript-eslint supports versions below it (as of 2026-10-16), and
  Dependabot is told to propose no 6.1 or 7.
- Commits and PR titles are conventional commits of at most 75 characters, `type(scope): subject`,
  using the types in `.husky/commit-msg`. A breaking change adds `!`: `feat(cli)!: …`. Every commit
  made with `git commit` carries a `Signed-off-by` line (`git commit -s`, `CONTRIBUTING.md`).

## Branches

A branch is named `<type>/<topic>`, lowercase, after the commit type its PR title will have
(`chore/foundations`, `fix/hook-paths`). It branches from `main` and comes back through a
squash-merged PR: the title becomes the commit on `main` and the description its body, so the
description is written for `git log` and keeps none of the template's comments. `main` takes no
direct push; a PR needs the `Checks` and `PR policy` checks green and its conversations resolved,
and no approval (one maintainer, as of 2026-10-16). `.github/workflows/pr-policy.yml` holds the
title, branch and description rules, with the commit types read from `.husky/commit-msg`.
