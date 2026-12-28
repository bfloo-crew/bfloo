# Working in this repository

## Working on an issue

If you are an AI agent working on an issue or a pull request of this repository, the rules are in
`CONTRIBUTING.md`: "Working with AI tools" for what an agent may do and who answers for it, and
"Finding work" for which cards are open and how to take one. Read both first and follow them. This
file does not repeat them.

## About the repository

A Bun workspace for the `bfloo` CLI, compiled into one `bfloo` binary. Its packages, in `packages/`:

- `cli`: the CLI, one area of `src/` per concern.
- `terminal` (`@bfloo/terminal`): what a stream can show, text painted and wrapped, the spinner,
  questions.
- `words` (`@bfloo/words`): marks a word in a sentence as a path, a variable, a command, a key or
  a name.
- `error-code` (`@bfloo/error-code`): reads the code an error carries and says it in words.
- `database` (`@bfloo/database`, private): the connecting code, TLS and read-only sessions
  included, `connection/lock.ts`, an advisory lock held by a transaction on a connection of its
  own, and `connection/watched.ts`, a read that a second connection cancels the moment another
  session waits on it.
- `eslint-config` and `typescript-config`: the lint rules and the tsconfig bases every package uses.
- `test-harness`: what every package's tests run with, the playground script, and `bfloo-dev`, which
  runs the CLI of any branch or folder.
- `verify`: runs every check, and holds the specs of the credential and sign-off checks and the
  pre-push hook's choice to skip `verify` (`.husky/checks`) and the workflow-safety rules, the
  table of the release's platforms, the glibc check of a Linux binary, the signature check of a
  macOS binary, the release workflow's rules and the list of what a `0.x` release keeps.

The commands are `init`, `env`, `ping`, `review` and `gate`, each as text or, with `--json`, as
JSON, and `licenses`, as text alone; run bare, `bfloo` checks the project's `bfloo/config.yaml`.
The GitHub Action is the root `action.yml`.

More to read: `docs/architecture.md` (how the code is laid out, each area's files), `docs/testing/`
(the tests), `docs/doc-comments.md`, `manual/cli/` (what a user sees, changed in the same commit as
anything a user sees), `CONTRIBUTING.md` (setup, the checks, the sign-off), `docs/releasing.md`
(how a maintainer makes a release), `CHANGELOG.md` (what each release changed, which a release's
notes are made from).

## Commands

- Scripts run as `bun run <name>`: `build`, `test`, `install`, `check` and `lint` are Bun's own
  commands too, so a bare `bun build` starts Bun's bundler, not this repository's script. Never a
  bare `bun fmt`, Bun's own formatter, which rewrites files: `bun run format` is this repository's
  (as of 2026-12-29).
- `bun install` — installs the dependencies under `bunfig.toml`'s rules. `bun ci` installs exactly
  what `bun.lock` says and fails when a `package.json` asks for something the lockfile lacks; it
  misses a dependency the lockfile already holds for another package, which `verify`'s lockfile
  check catches.
- `bun run check` — types, in each package with a `check` script. `bun run lint` — ESLint over
  every JS and TS file in the repository.
- `bun run format` writes Prettier's formatting; `bun run format:check` only checks it.
- `bun run test` — the tests, in each package with a `test` script, which is `bfloo-test`, the test
  harness's script (which the harness runs from its source, as it can't depend on itself), never a
  bare `bun test`: it keeps `.env` files, libpq's `PG*` variables, GitHub's `GITHUB_ACTIONS`
  (which makes Bun print a form of its own) and every `GIT_` variable (a git hook's `GIT_DIR`
  would send a spec's own repository to the hook's) out, runs each spec file in a fresh process
  state with the harness's setup, in two lanes (the quick lane: every file that starts no
  container of its own, together in worker processes, one per core or
  `BFLOO_TEST_WORKERS`; `BFLOO_TEST_POSTGRES_VERSIONS` (`all` or one major) picks the PostgreSQL
  majors, `BFLOO_TEST_LANE` (`quick` or `container`) one lane alone; then the container lane: the
  `*.docker.spec.ts` files, one at a time; a
  stand-in `docker` first on the quick lane's `PATH` fails a spec that runs docker, saying to
  rename it; `docs/testing/README.md`, "Lanes and workers"), builds the binary first where a binary
  spec will run, and starts one PostgreSQL container per pass where specs import `describePostgres`:
  PostgreSQL 16 for the plain suites, and on a whole run a pass for each of 15, 17 and 18 for the
  suites marked `versions: 'every'`, one server at a time; `BFLOO_TEST_POSTGRES_VERSIONS=15` picks
  the majors (`@bfloo/cli`, `@bfloo/database` and `@bfloo/test-harness` each do this, their test
  scripts running at the same time under `bun run test`, as of 2026-11-27, each with its own
  server), with TLS from certificates the host's `openssl` makes for the run. Without Docker,
  those suites are skipped locally and listed after the run, and so, without openssl, are the ones
  declared with `{ tls: true }`; in CI, the run fails. The image is pinned in
  `packages/test-harness/postgres.Dockerfile`. One spec runs Supabase's own image, pinned in
  `packages/test-harness/supabase.Dockerfile`, only where `BFLOO_TEST_SUPABASE=1` is set (never in
  CI; otherwise skipped and listed after the run, no failure: `docs/testing/README.md`, "Supabase's
  image", as of 2026-11-28). The specs of the throwaway's lock through PgBouncer, and the
  one of the gate's count of rows through it (`rows/count-pooler.docker.spec.ts`, as of
  2026-12-10), start a PostgreSQL and a PgBouncer of their own in the container lane
  (`startPooler`, the image pinned
  in `packages/test-harness/pgbouncer.Dockerfile`, which the first spec to need it pulls:
  `docs/testing/README.md`, "The lock through PgBouncer"). A run that fails writes a log of the
  failed tests and the lanes' whole output in `.test-failures/` (git ignores it; the newest 20
  stay) and prints its path as its last line (as of 2026-11-23). Arguments pass through:
  `bun run --filter @bfloo/cli test src/x.unit.spec.ts`.
  `bun run build` — the CLI's binary, at `packages/cli/dist/bfloo`.
- `bun run playground` — a project in `~/bfloo-playground/<n>` with a PostgreSQL 16 container of
  its own, bfloo built first, to try the binary by hand; development only, never in the binary
  (`packages/test-harness/src/playground.ts`). `bun run playground --clean` removes every
  playground's container and deletes the folders it marked as its own.
- `bun run dev-cli install` — `bfloo-dev`, one command that runs a real build of the CLI of any
  branch, commit or folder of this repository, in any project, as `bfloo` (`bfloo-dev use`,
  `which` and `clean` point it, say what it runs and empty its cache); development only, never in
  the binary (`packages/test-harness/src/dev-cli.ts`, `CONTRIBUTING.md`). It builds in a cache of
  its own, never in a folder it runs, and never fetches.
- `bun run verify` — the checks of the code and the lockfile, one at a time: the Bun version
  against `packageManager`, the lockfile (`bun.lock` only, every package from the npm registry, in
  step with each package.json), formatting, types, lint and the tests. A line per check, and on a
  terminal a spinner with its time and, for the tests, the run's percent, the spec files done out
  of the total and the count passed so far (`56% · 170 of 302 files · 4,210 passed`, this run's
  own, never one remembered from an earlier run; the percent never goes back, nor reaches 100
  before the check's own line). The output of a failed check is cut to 150 lines
  (not in CI). A failed Tests check shows each failed test from the harness's results (its JSON,
  `docs/testing/README.md`), never from Bun's console: its package, its lane under its own line
  (`Quick lane, PostgreSQL 18`), the test's title, its place, the lines of source around it and
  its error whole, and nothing of what passed; a package with no results to read says so and
  why, with its console but for its passing tests' lines. The report is cut between failures to
  150 lines, never inside one, the failures left out named one line each (not in CI, where the
  job's log shows all, but on the step summary); then
  the path of the harness's log of the run (`Failed tests' full output: <path>`, `-q` too), or,
  in CI, the log itself in a collapsed `::group::` (`docs/testing/README.md`, "In `verify`"), and
  every text it did not write itself (a failure's report, `-v`'s streamed output) between
  `::stop-commands::` lines, so no line of a test's message runs as a GitHub command. In
  CI (`CI` set) it prints what a pipe does, one line per check as it ends, and, while the Tests
  check runs, a line each time the run has done another tenth of its spec files, across all
  packages (10% to 90%, each once, never 100%: `  – Tests        40% of spec files      <time>`),
  against a total it counts first by running the test script once with `BFLOO_TEST_COUNT_ONLY=1`
  (it announces its files and runs nothing); a failed check is not cut to 150 lines there (the
  step summary holds the failure cut to 150 lines, then the log's path). `-v` shows everything,
  in CI too, and `-q` only the verdict and the failures (the form for an agent). Check names run
  some: `bun run verify types lint`, from `bun`, `lockfile`, `formatting`, `types`, `lint` and
  `tests`, the Bun version always first. The Tests check first holds every package with a `test`
  script to a `name` and the harness's `bfloo-test`, then counts the spec files, on every run and
  in every form, and fails when the count could not be made or a package's run announces another
  number than counted (`8,446 passed, count differs`, with a line per package); the rule and the
  count are in `docs/testing/README.md`. The pre-push hook runs it bare, but for a commit a whole
  run passed here (push with `bun run verify && git push`: `CONTRIBUTING.md`, "What the git hooks
  do"). CI runs it as jobs at the same time (`.github/workflows/ci.yml`): `Code`, its checks but
  the tests, with the checks that need the registry or the pull request's commits (`bun audit`,
  the age of every package version the pull request adds, and the credential and sign-off
  checks); `Tests`, its Tests check in five parts (16's quick lane, its container lane, 15, 17 and
  18, by `BFLOO_TEST_POSTGRES_VERSIONS` and `BFLOO_TEST_LANE`); and `Checks`, the required one,
  which passes only when every other job did (held by `ci-workflow.ts`). Its files are listed in
  `docs/architecture.md`.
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
  a quick start for each migration tool it was run with (`quick-start-drizzle.md`,
  `quick-start-prisma.md`, `quick-start-dbmate.md`), `how-it-works.md`, a page for each command
  (`init.md`, `env.md`, `ping.md`, `review.md`, `gate.md`, `licenses.md`), `gate-rows.md` (the rows
  the gate counts, which `gate.md`'s section of that name takes the detail of), `config.md`,
  `github-action.md`, `findings.md`, `accepted-dangers.md`, `exit-codes.md`, `json.md`,
  `migrate-command.md` and `versioning.md` (what a `0.x` release keeps). Every page is for users,
  not contributors: `docs/` is for the people who work on the code. A change to what a user sees
  (an option, a message's meaning, an exit code, a JSON field, a finding, the config, the Action)
  changes its page in the same commit. A page says what is true today and holds no plan or TODO:
  what the manual is planned to gain is listed in `docs/manual-todo.md`, and an item leaves it in
  the commit that does it.
  Every CLI message about the config links to `config.md`, and each finding links to its section of
  `findings.md`. Specs hold the manual to the code: a command page's options against its help
  (`commands/options-docs.unit.spec.ts`), `exit-codes.md` against the exit codes
  (`output/exit-codes-docs.unit.spec.ts`), the findings page against the finding codes
  (`review/findings-docs.unit.spec.ts`), what a snapshot reads and does not read against the
  snapshot's two lists (`report/scope-docs.unit.spec.ts`), the config page's Databases section
  against the keys a database takes (`config/schema/databases-docs.unit.spec.ts`), and every
  page's links, anchors and headings, and its addresses of the manual (none on `main`, each at a
  release's tag to a page and heading that exist; `packages/verify`, `manual.integration.spec.ts`),
  every link the CLI can give against the manual's files and headings
  (`manual/links-docs.unit.spec.ts`), and the
  install page's hand-check commands run against a made-up release
  (`packages/verify`, `install-docs.integration.spec.ts`), the guard for a base with no migrations
  yet, run as written (`packages/verify`, `migrate-guard-docs.integration.spec.ts`), the link of
  the error for that case against the page's headings
  (`pipeline/first-migrations-docs.unit.spec.ts`), and every action in an example's `yaml`
  against the pin the repository's workflows give it, with every example's gate in a job that can
  only read and its deploy refusing a gate of an earlier attempt (`packages/verify`,
  `manual-workflows.integration.spec.ts`), and each quick start against the others' headings, the
  config and the options the CLI reads, the tool's command in `migrate-command.md`, the Action's
  inputs, the workflow and deploy job of `github-action.md` and `gate.md`, the tag and the secret
  the job names, and the CLI's list of bookkeeping tables (`packages/verify`,
  `quick-start.integration.spec.ts`; a new tool's page adds a row to the table in
  `quick-start.ts`). What `versioning.md` says a `0.x` release keeps (the
  exit codes, the Action's inputs and outputs, the JSON record's fields) is a committed list,
  `packages/verify/src/kept-surface-list.ts`, which `kept-surface.integration.spec.ts` holds to the
  code: a name the code adds goes on the list, and a name the list has that the code lacks needs
  the words "removed" or "renamed" with that name in a code span in the newest section of
  `CHANGELOG.md`, the one file a release's notes are made from. A change a user sees also adds its
  line to `CHANGELOG.md` in the same commit as its manual page, under the next version's heading,
  which has no date (`## 0.2.0`) until the release dates it; a change with nothing a user sees adds
  none.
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
- Output: every command's text marks what a word is, never what colour it is: paths cyan, variables
  purple, commands (never broken across lines) and config keys bold, a thing's name (`name`: a
  table, a column, a branch) bold and whole, a code or secondary text (`code`, `dim`) dim, and the
  five marks `✗` `⚠` `•` `✓` `–`, one meaning each (`output/terminal.ts` is the one table of looks,
  `OUTPUT_MARKS` in `output/constants.ts` the marks). A value the person typed that bfloo could not
  use is echoed in a sentence between single quotes, as git does, with `asTyped` of
  `@bfloo/words`: `'nowhere' names no commit here`. The quotes are plain text, so they show piped
  too, and the value keeps its mark inside them. What exists is never quoted: a suggestion, a
  table, a field's value, a ref that names a commit, and an option's or a command's own name. A
  command builds its text from the shared pieces in
  `packages/cli/src/output` (verdict line, direction, counts, tree, error block, next step,
  footer, links), and what `review` and `gate` share is in `report`, never between the two
  commands. A wrong call, a missing project, a problem with a file and a run that could not be
  made are drawn with the error block, in our own words.
- Deferred work is `TODO(scope): …` with a scope.
- No type assertions, no non-null `!` and no `any`: narrow `unknown` at runtime instead. Lint
  refuses `as` and `<T>` casts (`as const` and `satisfies` stay), `!`, `any` and
  `@ts-expect-error`.
- Imports come in three groups, a blank line between each: what we don't own (the runtime's own,
  `node:*`, `bun` and `bun:*`, and npm's packages), the workspace's `@bfloo/*`, then relative
  paths, each sorted by where it imports from. Lint holds the order, and `eslint --fix` (the commit
  hook runs it) puts it right; no comment labels the groups. A side-effect import
  (`import './setup.ts'`) goes above the three groups, so it runs first, and side-effect imports
  keep the order they are written in.
- Test-only code lives in `src/test/`, a `*.fixtures.ts` file or `@bfloo/test-harness`, and opens
  with a `// Test only:` line saying what uses it; the harness's playground script and its
  machinery, used by no test, and `bfloo-dev`, which only its own specs import, open with
  `// Development only:` instead. No other code under `src/` imports test-only files, `bun:test`
  or the harness, statically or with `import()`; specs and other test-only files may. A spec
  leaves no `.only` behind. `@bfloo/eslint-config` enforces both.
- The CLI is built by `packages/cli/scripts/build.ts`, never a bare `bun build --compile`. It
  passes `--no-compile-autoload-dotenv` and `--no-compile-autoload-bunfig`: a binary built with
  Bun's defaults reads `.env` and `bunfig.toml` from the folder it runs in, so a project's
  bunfig.toml `preload` would run inside `bfloo` and its `.env` would reach `bfloo`'s environment.
  It passes `--disallow-code-generation-from-strings=strict` too, so that no script a variable of
  Bun's names (`BUN_OPTIONS`) runs in `bfloo`: nothing in the CLI, a dependency included, may need
  `eval` or `new Function`. The CLI's binary test holds all three. The script leaves
  Bun's own command line out of the binary (`--trim`) and parses the code ahead (`--bytecode`), as of
  2026-12-29; a Bun that Bun didn't publish, such as Homebrew's, can't be trimmed, so on it the script
  builds the whole binary and says so. The script takes `--version <x.y.z>` (or
  `x.y.z-rc.N`), which stamps a release's version into the binary (`BFLOO_VERSION`, read in
  `version/version.ts`; a build without it prints `0.0.0-dev`), `--outfile <path>`, where the binary is written in place of `dist/bfloo`, and for
  another platform `--target <bun-os-arch>` with `--compile-executable-path <path>`, the pinned Bun
  executable it is built on (an executable is never given without a target, and a release gives
  both, since a target alone builds on the running Bun or downloads a runtime); a compile that fails ends the script
  with its exit code and leaves no file at the outfile. `packages/verify/src/release-targets.ts`
  is the one table of the release's platforms and the Bun version they are pinned to.
- Every binary holds the licence texts of everything inside it, which `bfloo licenses` shows (as of
  2026-12-28). The build script gathers those of the npm packages that went in, by the bundler's own
  list, and makes no binary when one has no text or is under another licence than MIT, ISC, BSD or
  Apache 2.0. Those of Bun and its parts are the committed `packages/cli/licences/bun.json`, which
  `bun scripts/bun-licences.ts` in `packages/cli` writes again when `packageManager` moves to another
  Bun (`docs/architecture.md`, "The licence texts").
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
