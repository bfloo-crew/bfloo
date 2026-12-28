# How the CLI's code is laid out

`packages/cli/src` is one **area** per concern. Each area takes the shape its work has: a
pipeline whose files are its stages, a registry, or a few files by role. The names below mean the
same thing everywhere, and lint holds most of what this page says (as of 2026-10-19).

## Words

- **Area**: a folder or a file directly in `src/`, or directly in `src/lib/`, with one focus.
  `lib/` itself is no area, and neither is `test/`, which holds fixtures only.
- **Import**: names the file that declares what it needs
  (`import { readConfig } from '../config/read.ts'`), inside an area or across. There are no
  barrels: an `index.ts` is only a package's entry, directly in its `src/`, of named re-exports
  (the harness's `src/index.ts`); the CLI's entry is `main.ts`.
- **Registry**: a `registry.ts` that imports and declares one table, as `commands/registry.ts`
  declares `COMMANDS`.
- **Role files**: `registry.ts`, `types.ts` (the types an area shares that no single function
  makes), `constants.ts` (an area's named settings), and `index.ts` as a package's entry. Each
  exists only when it holds something, and lint keeps each to its role (`bfloo/role-files`).
- **`lib/`**: what knows nothing of bfloo. A part belongs there only if it holds no bfloo concept
  or word, imports only `lib/`, has one focus, and could be published as it is. `lib/utils/` holds
  small helpers, each pure, one topic a file, and used by two areas or more.

## The tree

```
src/
├── main.ts          the process boundary: argv, the shell, streams, signals, the exit code
├── program/         the shell: what a command is, how a call is parsed and answered
├── commands/        the registry, and one folder per command (command.ts, report.ts)
├── output/          what a run hands back, and how text or JSON reaches a terminal
├── config/          bfloo/config.yaml's format: YAML, then the schema, then the rules; a config
│   │                written out, and a project's first one built
│   └── schema/      the schema, file by file as the config nests
├── acceptance/      bfloo/accepted-dangers.yaml's format (as of 2026-11-23): the dangers a
│                    project accepts, read and checked as the config is, and read from a commit;
│                    which danger findings its entries accept, and the entry to paste for one
├── project/         the project on disk: its config found upward and loaded, targets chosen; a
│                    new one started, its first config written, its .gitignore given lines
├── variables/       where each { env: NAME } comes from: the shell, then .env files; and a first
│                    config's connection guessed from them; a connection made into settings
├── snapshot/        one database's structure, read from its catalogs with PostgreSQL's ids
├── replay/          a team's migrate command run at a base and a head commit on one throwaway
│                    database, a snapshot read after each
├── diff/            two snapshots compared: enum types, tables, columns, constraints and indexes added, removed, renamed, made again, changed
├── findings/        a diff's destructive and risky steps told: data lost, a deploy that can fail
├── manual/          where the user manual is (as of 2026-12-07): the address of a page of it at the
│                    ref of a version, and the folder at this build's own version
├── version/         the build's own version, and the git ref a version reads the repository's
│                    files at (as of 2026-12-07)
├── licences/        the licence texts of what is inside the program (as of 2026-12-28): the shape
│                    of the files that hold them, and the name of the one in the program
├── review/          what a record and its JSON are built from (as of 2026-11-23): a run's record
│                    (changes, findings, outcome), the gate's record (drift, what was accepted,
│                    blocked or passed), the sentence and the link each finding carries in it; it
│                    draws nothing, and imports no `output`, `report` or `@bfloo/terminal`
├── rows/            the rows of the target a gate's findings name, counted (as of
│                    2026-12-11): the questions under the target's names, what the role may
│                    read and how a key compares (and what its expressions refer to) asked
│                    first, one scan per table, one per unique key, over columns,
│                    expressions or a condition, and one per check and per foreign key
│                    added (as of 2026-12-12), the smallest first, in a read that gives way
├── report/          how a record is shown, in the texts of `bfloo review` and `bfloo gate` and in
│                    the pull request comment: the tree of findings, changes or drift by table,
│                    their parts and marks, how it is cut, the counts, the footer, how the parts
│                    are put together, what a text tells of the dangers a file accepts, and the
│                    comment's images (their table, the address one is read from, and how each
│                    is written) and the parts of the comment (its verdict, compared line, boxes,
│                    items, groups and what follows the dangers)
├── pipeline/        what `bfloo review` and `bfloo gate` share: options, repository, throwaway
│                    database (given, or started with Docker), commits, the accepted dangers
│                    read, the replay and its checklist, the judgment of its changes, refusals,
│                    files written
├── lib/
│   ├── command.ts   a shell command run with a time limit and bounded output, children stopped
│   ├── docker.ts    the docker command run with an argument list, never a shell: its output kept,
│   │                a time limit, Docker's absence and its stopped daemon told apart
│   ├── git.ts       what git says: a folder's repository, a ref's commit, the branch HEAD is on,
│   │                where two commits branched apart, whether a clone is shallow, a file tracked
│   │                or ignored, a file's text at a commit, whether a file of the working
│   │                folder differs from a commit's, the submodules a commit's tree holds, the
│   │                files that differ between two commits with the content of each side; a
│   │                commit as a person reads it
│   ├── process.ts   whether a run is over, which every sweep asks: by the place it ran in, its
│   │                process's id and the latest moment it can still be going; and the user bfloo
│   │                runs as
│   ├── programs.ts  where git and docker are on the PATH, found once and kept for the run
│   ├── worktree.ts  commits checked out as worktrees in a temporary folder named for the run,
│   │                removed after a run that ends by itself; and the sweep of those a run that is
│   │                over left
│   ├── problems.ts  the one shape every reader reports a problem in
│   ├── node-tree/   PostgreSQL's stored expressions (`pg_node_tree`) read, each node's fields per
│   │                major 15 to 18, and a tree walked into a value two databases can compare
│   ├── sql-names.ts a name as `quote_ident` writes it, a qualified name, a string literal (plain
│   │                or an escape string);
│   │                `sql-keywords.ts`, the keywords `quote_ident` quotes
│   ├── sql-on-one-line.ts a definition PostgreSQL printed on several lines, put on one
│   ├── yaml/        YAML 1.2 with places, refusing what isn't plain; and written, with comments
│   └── utils/       english, nearest
└── test/            Test only: fixtures shared across folders
```

The user manual is not in this tree (`src/manual/` holds only where it is and the address of its
pages): it is the folder `manual/` at the root of the repository,
Markdown for now, apart from `docs/` (for people who work on the code). Its CLI pages are in
`manual/cli/`, among them `manual/cli/findings.md`, one section and one line of its contents for
each finding code, which `review/findings-docs.unit.spec.ts` holds true to the code. More specs in
the CLI hold a page to the code they read (`commands/options-docs.unit.spec.ts`: a command page's options;
`commands/exit-codes-help-docs.unit.spec.ts`: the exit codes each help lists, in its page and in
`exit-codes.md`; `output/exit-codes-docs.unit.spec.ts`: `exit-codes.md`;
`report/scope-docs.unit.spec.ts`: what `how-it-works.md` says a snapshot reads and does not read,
as of 2026-11-23; `config/schema/databases-docs.unit.spec.ts`, with its
`databases-docs.fixtures.ts`: the keys `config.md`'s Databases section lists, against the keys a
database takes, as of 2026-11-25; `pipeline/first-migrations-docs.unit.spec.ts`: the link a failed
command's error gives for a base with no migrations yet, against a heading of
`migrate-command.md`, as of 2026-12-04; `manual/links-docs.unit.spec.ts`: every link the CLI can
give, each page of `MANUAL_PAGES`, each command's page, each finding code's section, the
first-migrations section, the section of what is not checked (the footer's link, as of
2026-12-23) and the steps for a changed Bun (as of 2026-12-28), against the files and headings of
the manual at this commit, since a release links its own tag, where a page missing stays missing,
as of 2026-12-07; the last two read a page's anchors with `test/manual.fixtures.ts`), and
`packages/verify` holds every page to the
rules that need no code (`manual.ts`, `manual.unit.spec.ts`, `manual.integration.spec.ts`: each
relative link leads to a file, each anchor to a heading, one H1 a page, no dated note, no address
of the manual on `main` in any of GitHub's forms, and each address of the manual at a release's
tag to a page and a heading that exist, code blocks included, as of 2026-12-07;
`install-docs.integration.spec.ts` runs the install page's two checksum commands, read from its
code blocks, against a made-up release, and holds its `brew` commands to the tap and the formula
the release writes; `migrate-guard-docs.integration.spec.ts` runs the guard
the migrate command page shows for a base with no migrations yet, read from the page in both of
its forms; `manual-workflows.integration.spec.ts` holds every action
in a page's `yaml` blocks to the pin the repository's workflows give it (`manual-workflows.ts`,
`manual-workflows.unit.spec.ts`), so a bump of a pin is followed in the pages in the same change,
and every example that runs `bfloo gate` to a job that can only read, with a deploy after it whose
first step, run as written, refuses a gate of an earlier attempt (as of 2026-12-24);
`quick-start.integration.spec.ts` holds each `quick-start-<tool>.md` to the others' headings, to
the config and the options the CLI reads, to the tool's command in `migrate-command.md`, to the
Action's inputs, to the workflow and the deploy job that `github-action.md` and `gate.md` show, to
the tag and the secret that job names, and to the CLI's list of bookkeeping tables
(`quick-start.ts`, with its table of the tools, `quick-start.unit.spec.ts`, and
`test/quick-start.fixtures.ts`, which hands the rules what they need of the CLI, as of
2026-12-04);
`kept-surface.integration.spec.ts` holds what `versioning.md` says a `0.x` release keeps, and the
Action page's input and output tables, to the code). What the manual is planned to gain is listed
in `docs/manual-todo.md`, never in a page.

`bun run verify` is `packages/verify`'s `main.ts` (as of 2026-11-21), which runs the checks of
`checklist.ts` in order and prints them; around it, in the order the work flows: `options.ts` (the
call: `-v`, `-q`, `-h` and the check names, a wrong call as a value), `workspace-scripts.ts` (the
rule the Tests check holds first: every package with a `test` script has a name and runs
`bfloo-test`, the harness's own package `bun --no-env-file` and its bin's file; it also gives the
names the lines are told by, as of 2026-11-27), `test-notes.ts` (the files the test script is
given: its notes and its progress, and verify's copies of the harness's words for the progress
lines, which `test-notes.integration.spec.ts` holds equal; the stand-in's lane names are
`test/lane-names.ts`), `test-progress.ts` (how far the tests have come,
read from the progress file the harness's `run.ts` and `setup.ts` add to, through its one writer,
`progress-notes.ts` (how many spec files both lanes will run, each test that ends, each file that
ends, and a line for each lane that ends, with its file count) and from the lines
`bun run --workspaces` carries, a package's summaries added up over its lanes; only what the run
itself knows, never a count remembered from an earlier run, so it reads the same locally and in
CI; a package's files done are those of its ended lanes plus its files ended since its last lane
line, never more than it announced, so a file that dies before its end is noted is counted when
its lane ends (as of 2026-11-27); its live line shows the run, not a package: the
percent, the files done out of the run's total and the tests passed, as
`56% · 170 of 302 files · 4,210 passed`, the same files and total as CI's tenths below, the
percent never going back when the total grows and never above 99 while the run goes on (the check's
own line ends it), and with no count the tests passed alone (as of 2026-11-28); and, for CI's
log, which can't redraw a line, each tenth of the run's spec files done across the counted packages, against a total that is, for each
package, what a count only run of the test script announced (`checklist.ts` makes it first, on
every run) until the package's real run announces its own files, so the total can move: one that
grows waits for the share to pass the next tenth, one that shrinks tells each tenth it crosses,
told once and never back, which `main.ts` prints as a line of the checklist's look;
`spec-count.ts` (what the count of spec files is held to: a count that could not be made, or one
that a package's real announcement differs from, fails the Tests check with the reason or a line
for each package; a package that counted but never announced is left out of a run that failed, its
own failure being shown, and named when the run passed; an outcome's
`after` holds what is added under the failure of tests that failed too); and the path of the log a
failed run wrote, from a `failure-log` line, which
`report.ts` puts at the end of the Tests failure, or, in CI, for a log it can read, makes a
collapsed group fenced by `::stop-commands::<token>` (`commandFence`, the one function that makes
a fence, for a token its text does not hold; in CI `main.ts` fences with it every text verify did
not write itself: each failure's report, `-q` too, with `-v` each check's streamed output, and what `-v` prints under a failed check that
did not stream),
which `main.ts` prints after the failures and before `Everything:`, as of 2026-11-28),
`failures-file.ts` (the reader of the JSON a failed run leaves beside its log, whose path the
harness writes as a `failures` line of the progress file: the file read, parsed and narrowed field
by field at run time, a version other than 1 or a field of the wrong shape refused as a
`{ problem }` naming it; verify's copy of the shape, which
`failures-file.integration.spec.ts` holds equal to what the harness's `failuresOf` makes, as of
2026-11-28) and `collect-failures.ts` (which packages failed, told by their `Exited with code N`
and their `failure-log` lines, and for each the JSON read, or why there is none to show: the
fallback never an empty failure), `failure-report.ts` (the report of a failed Tests check, in the
order the work flows: each package's results, or the package with none and why, made into pieces:
the package's name, each failed lane's line, each failed test as `✗ <title>`, its place, the
source lines around it and its error whole, a file that failed to load, a lane with no report,
a step, a `•` note of the files with no tests, all made safe by `plain-text.ts` and painted by
the look of the output; made twice, whole and cut; a console or an error block printed in it is
its last 400 lines at most, and the lines of a failure a cut leaves out say their package and
lane), `source-frame.ts` (the lines of source around a place, read only from a regular file
inside the package's folder, links resolved, and a folder only inside the repository),
`console-lines.ts` (what a package printed, but for its passing tests' lines, the file headers
left with nothing under them, Bun's list of failed tests and the runner's own lines, which stands
in for a package with no results), `failure-cut.ts` (the pieces joined, and cut between failures
to 150 lines, the failures left out named one line each, at most 30, then `… and N more`; the
first failure whole whatever its length; the notes that follow the last failure shown stay; in CI,
where nothing is cut, only the whole form is shown, as of 2026-11-28), `workspace-lines.ts` (the shape of what `bun run test`
prints, which it and `console-lines.ts`
read: a package's lines told by the names its manifest gives, which `checklist.ts` hands to both,
never by a pattern of what a name looks like, as of 2026-11-27), `plain-text.ts` (control codes
taken out of what a tool printed, and `runTool`'s reading of both of its pipes into one text,
each line after the line written before it, whichever pipe it came on), `trim.ts` (a tool's output
cut to 150 lines, for the checks that run one: types, lint, formatting; the Tests check's report is
cut by `failure-cut.ts` instead), `count.ts` (how many of something, in words) and
`report.ts` (the words of a check's line, the verdict, a failure's heading and `-q`'s lines, and
the run's plain decisions: why a check is not run, the exit code). `verified-trees.ts` holds what a
whole pass leaves for the pre-push hook: `recordPass` decides, from the working tree looked at as
the run starts and as it ends, and `recordVerified` appends the tree to `bfloo-verified` in git's
common folder, one hash a line, the last 20, which `.husky/checks/push-skips-verify.sh` reads
(as of 2026-12-11). Verify reads and draws with
`@bfloo/terminal`, and its other files check the lockfile, the manual, the release age of the
packages and the workflows, and hold the release's platforms: `release-targets.ts` (the table),
`glibc.ts` (what `objdump -T` says a Linux binary needs of glibc), `glibc-check.ts` (the entry that
runs it) and `src/test/objdump*` (the captured outputs its specs read), and
`release-signature.ts` (what `rcodesign print-signature-info` says a macOS binary is signed with),
`signature-check.ts` (the entry that runs it) and `src/test/signature-info*` (the captured outputs
its specs read), and the release's page: `release-tag.ts` (what a release tag is),
`release-notes.ts` (the changelog's section of a version, and the page made of it) and
`release-notes-write.ts` (the entry that writes it), described below, and the release workflow's
own files: `release-targets-list.ts` (the entry that prints the table as lines for the workflow)
and `release-workflow.ts` (the safety rules of `.github/workflows/release.yml`), with
`workflow-parts.ts` (the readers of a parsed workflow's jobs and steps they share with
`tap-workflow.ts`, the safety rules of `.github/workflows/tap.yml`, and `ci-workflow.ts`, the
rules of the pull request's checks, `.github/workflows/ci.yml`, with `ci-workflow.unit.spec.ts`
and `ci-workflow.integration.spec.ts`), described below;
the Homebrew formula: `homebrew-formula.ts` (the formula of a release, written from its tag,
`SHA256SUMS` and `LICENSE`) and `homebrew-formula-write.ts` (the entry the tap workflow runs),
described below; and what a `0.x` release keeps: `kept-surface-list.ts` (the committed names) and
`kept-surface.ts` (what reads the code's names and judges the list), described below.
Its own specs run the program in a throwaway repository
(`src/test/fake-repository.ts`: real workspace packages `@bfloo/fake-<n>`, each
`"test": "bfloo-test"`, and a root `node_modules/.bin/bfloo-test` that
runs `src/test/fake-tests.ts`, the stand-in for one package's test script, run in that package's
folder as the real one is, several at the same time). The harness's
`run.ts` and `setup.ts` add lines to the file named by `BFLOO_TEST_PROGRESS` when `verify` sets it,
and write nothing otherwise.

`packages/verify` also holds the specs of three scripts of `.husky/checks`, the credential check
(`no-secrets.integration.spec.ts`), the sign-off check (`sign-off.integration.spec.ts`) and the
pre-push hook's choice to skip `verify` for deletions, for tags of commits `main` holds and for
commits whose tree a whole run of `verify` passed on this machine
(`push-skips-verify.integration.spec.ts`, which runs the hook itself too, as of 2026-12-09), the
spec of the install script (`install.integration.spec.ts`, below, with the release table), and the
workflow-safety rules every GitHub Actions file passes (`workflow-safety.ts`, below, with the
Action), the release workflow's own rules (`release-workflow.ts`, below), the tap workflow's
(`tap-workflow.ts`, below), the rules of the pull request's checks (`ci-workflow.ts`: the required
job `Checks` needs every other job of `.github/workflows/ci.yml`, runs however they ended and
passes only when each succeeded, and every job is skipped on a draft), and
`comment-images.integration.spec.ts` (as of 2026-11-30), which holds the files of `assets/comment/`
to the CLI's table of the comment's images (`COMMENT_IMAGES` of `report`): every row a file, every
file a row, each file's size the row's, and each file an image whose title is the row's title and
that holds no script, `foreignObject` or reference to anything outside it.

The folder `assets/comment/`, at the repository's root, holds the SVG files the pull request
comment shows (the banners, the group titles' icons and the small icons). They are served from the
repository, not written into the comment, so the comment holds only an address: it links each at
the tag of the release that wrote it (`commentImageUrl`), and GitHub serves the files to every
reader of a pull request, which is why the spec above holds them to no script and no external
reference.

`packages/eslint-config` is the lint every package starts from (`base.ts`, and the guides it holds:
`areas.ts`, `entry-points.ts`, `test-only.ts`), and `packages/typescript-config` the two tsconfig
bases every package extends (`tsconfig.base.json`, `tsconfig.node.json`).

The connecting code, `connection/` and `lib/postgres.ts`, is not in this tree: it is the
workspace package `@bfloo/database` (`packages/database`, below).

## Each area's files

In the order the work flows through them; what each may import is the table below. Lint can't see
this list: a change that adds, moves or removes a file updates it.

- **`program`**: `types.ts` (what a command is), `options.ts` (the options `bfloo` itself takes,
  and those commands share, and how an option is written in a sentence), `parse.ts` (a call's
  arguments read against a command's options, every way they can be wrong said in our own words,
  never the runtime's: an unknown command or option with the name the command declares for it
  (`Command.misnamed`, as of 2026-11-23: a gate's `--base` is `--deployed`) or else its nearest, a
  value left out, given twice
  or to a switch, an argument no option takes, the options `review` and `gate` need, an `--env` or
  `--db` the config lacks, `init`'s names and `--dir`), `wrong-call.ts` (what a wrong call ends
  with: an error block for each problem, the next step once, or `--json` problems), `run.ts` (a
  call answered, through `parse.ts` and `help.ts`), `constants.ts` (what `bfloo --help` says of
  `bfloo` itself), `help.ts` (the help of `bfloo` and of each command, from their declared
  summary, options, examples and exit codes: a
  first line (each summary in one lowercase imperative voice, as in `bfloo review: replay ...`),
  `Usage` with the required options spelled out, `Required` and `Options` as two columns (a
  description wraps under its own column on a
  terminal), `Examples`, `Exit codes` on one line and `Manual` with the command's page whole; a
  spec holds the examples to the command's options, and the usage and each example are never
  broken across lines, nor is an exit code with its meaning; `help.fixtures.ts` holds what
  `bfloo --help` prints, for the specs), `without-config.ts` (what any command says without a
  sound config), `unknown-target.ts` (what any command says of an `--env` or `--db` the config
  lacks), `crash.ts` (what a run that throws ends with, as an error).
- **`commands`**: `registry.ts` (`COMMANDS`, in the order `bfloo --help` lists them),
  `options-docs.fixtures.ts` and its spec (each command page of the manual lists exactly the
  options of the command's help, with its `required` and value), `exit-codes-help-docs.fixtures.ts`
  and its spec (each exit code a help lists has a row in the command's page and in
  `exit-codes.md`), then a folder per command: `command.ts` (its run) and `report.ts` (what it
  shows, pure; `ping`'s takes each connection's `Checked`, whose `next` is what to do about a
  failure). A command that asks holds its questions too, as `init` does: `constants.ts` (its defaults and fallback), `types.ts` (the plan its
  files share), `database-name.ts` (the first database's name, made from the project's folder's
  name to fit the config's rule for a name), `questions.ts` (the questions, given `ask`: the
  address, the variable, the schemas to compare, the plan confirmed), then `report.ts` and
  `command.ts`. `review/` holds `options.ts` (the options
  checked, pure, on top of `pipeline`'s, among them, as of 2026-11-30, `--summary`, the comment's
  text for the job summary, and `--run-url`, which the comment's cut lists link to), `report.ts` (the text of a review, built from the
  `output` and `report` pieces: the verdict, the direction, the counts, the tree, the next step
  and the footer; and the exit code of its record), `not-run.ts` (`notRunOutcome`, as of
  2026-11-30: a run that could not be made from the moment the two commits are known ends
  through it, writing `report`'s `comment-not-run.ts` text to `--comment` and `--summary`, no
  record, and saying a file it could not write after the problem, `Refused.withUnwritten`) and
  `command.ts` (`bfloo review`: the repository and the two commits found through `pipeline`,
  their merge base, then the throwaway database's address (as of 2026-11-30, after the commits,
  so an address that can't be used is said in the comment too, and a ref that names no commit
  is told before it), where the replay starts, then the replay and the judgment (`diff`,
  `findings` and the accepted dangers, `pipeline`'s `judge.ts`) and the record (`review`), the
  files written; the problems from the address on (the database's variable, the accepted
  dangers' file, the replay, a migrate command that made no tables) end through `notRunOutcome`;
  the head's name shown is the current branch for a head given as `HEAD`; its checklist on
  stderr is `pipeline`'s). It needs the config, found from where it runs (as of 2026-11-28): it
  checks `--db` and the databases the accepted dangers name (as of 2026-11-23, with the option
  `--db` in `options.ts`) and supplies
  each database's `version`, which `pipeline`'s `review-major.ts` chooses the major from
  (`options.ts` also holds `--engine-version`; as of 2026-11-25), and its `schemas`, which
  `review-schemas.ts` chooses the list from, and which every snapshot of the run reads; a folder
  with no config, and a config with problems or that can't be read, end the run at once as a run
  that could not be made, exit code 4 as for the gate, said as every command says it
  (`program/without-config.ts`; as of 2026-12-04). The accepted dangers are read and checked after
  the commits are found and before the replay. What its text shares with the gate's is in `report`
  (as of 2026-11-20).
  `gate/` holds `constants.ts` (how many differences the text lists, the list of variables the
  team's commands start from, `GATE_ENVIRONMENT`), `options.ts` (the options checked, pure, on
  top of `pipeline`'s: `--env`, `--deployed`, `--pass-env`, `--accept-danger`, `--no-rows`,
  `--rows-time-limit`, `--record`),
  `environment.ts` (pure, as of 2026-11-23: `gateEnvironmentOf`
  makes the small environment the team's commands start from and says which names it gave and
  which `--pass-env` asked for that the shell does not set, `targetVariableProblems` the
  wrong call naming a variable the target is reached by, and `withoutTarget` the shell's
  environment less those variables, which git and docker run with, as of 2026-12-24),
  `target.ts` (the one database of the environment `--env` names: its settings made as `bfloo ping`
  makes them, the server checked first (`checkTarget`, which gives its major, the one the replay
  runs on, as of 2026-11-25, and its encoding, as of 2026-12-11) and its structure read through
  `@bfloo/database` and `snapshot` in a read-only transaction, with the display print, as of
  2026-12-11: the gate is the one command that asks for it), `steps.ts` (the words of the three
  steps the gate adds to the checklist: the target checked, the target read, its rows counted),
  `counting.ts` (the step that counts the rows the findings name, as of 2026-12-11: the questions
  read from the deployed commit's snapshot and the head's, none with
  `--no-rows` or when no finding is one a count settles, every question `drift` without connecting
  when the target has drifted, else `rows`' `countRows` as a line of the checklist),
  `rows-block.ts` (the block of the text under the findings, `Rows in <environment>`: a line for
  each finding counted, its mark, its name (a key's by its index or constraint alone, a check's
  and a foreign key's by table and constraint) and what was found (the values a drop loses, a
  partitioned table's partitions, the rows a check refuses, and the rows a foreign key refuses
  with the table it points at, as of 2026-12-12, and, as of 2026-12-20, the rows a narrower type
  does not fit, those it fails on and those it rounds or cuts, with the keys and checks PostgreSQL
  tries again on the converted values, which the line names as what it can fail on, the sequence
  of an identity column outside the new type, which fails a line with no row failing, a key's
  duplicates told as `1 value is held by 2 of 48,310 rows`, as of 2026-12-23, and the `⚠`
  line of an expression that can overflow when no row fails or changes), or why nothing was
  counted; the gate's own, as a review reads no row), `report.ts` (the text of a gate, built from
  the `output` and `report` pieces: the verdict, the two direction lines, the counts, the drift as
  a tree, the findings, the block of rows counted (`rows-block.ts`), the next step (with a warning
  above it when the dangers are blocked and the counts say the migration fails anyway, or a note
  when a refused danger was counted at 0 and no count says it fails, as of 2026-12-23) and the
  footer;
  the drift's words are `report`'s `drift-parts.ts`; and the exit code of its record) and `command.ts`
  (`bfloo gate`: the config's target, the repository, the throwaway database and the two commits
  through `pipeline`, the target checked first, before the throwaway database is started or a
  migration runs, the accepted dangers read next to it from the commit being deployed and, only
  to tell the earlier entries, from the deployed commit (as of 2026-11-23), the replay from the
  commit given in `--deployed` itself, the target read, the drift compared by name (a definition
  the comparison cannot read, or two servers it cannot compare, ends the run with exit code 4 and
  `compare-problem.ts`'s error, `compareProblem`, as of 2026-12-10, which names the part (a
  column's default or type, a partition's bound, a check, a constraint, an index, or a table's
  partition key) and the table, and for a definition that holds a value of a type that holds ids
  (`Unreadable.refused`) the type, what it holds and what to do instead, where any other
  definition is told as a gap to report, with `compare-problem.unit.spec.ts`), the findings of the
  deployed commit to the head (the replay and the judgment as the review's, `pipeline`'s
  `judge.ts`, which take their start commit without knowing which command named it), the record,
  whose `deployed` takes the place of the review record's `base`, each finding with its `rows`
  from the count of the rows the findings name (`counting.ts`, after the findings are judged, the
  last line of the checklist; as of 2026-12-10); a `version` the config
  gives the target's database that differs from the major the target runs is said in one note
  line under the report's footer, `gateMajorNoteLine` of `report`, as of 2026-11-25).
  It needs a config for its target, and never writes to it: its team's commands start from a small
  environment, not the whole shell of a deploy job (as of 2026-11-23), which holds none of the
  variables the target's connection reads, `target.ts` naming them (a `.env` file a tool reads
  itself can't be stripped, so production addresses stay out of the deploy job's checkout; as of
  2026-11-12), while bfloo's own programs, docker and git, keep the process's shell whole. The
  review gives its commands the whole shell less libpq's variables: the shared step is told the
  two as data (`shell`, `environment`) and has no switch on the command.
  `licenses/` (as of 2026-12-28) holds `report.ts` (`renderLicences`: the list, a tree of Bun, with
  each part whose licence asks for more than its text and a count of the others, and of the npm
  packages; and for `--full` every part's texts under it, line by line as they are) and `command.ts`
  (`bfloo licenses`: the file of the texts read from the program through its `Context`, an error
  where there is none, as in a run from source). It is the one command without `--json`, as the
  texts are for a person to read. The gate and the review
  write files of the person's choosing (`--comment`, `--summary`, `--record`), so `commands` may use `node:fs`
  and `node:path` (as of 2026-11-12). A command's folder is its own: what two commands share is in
  `pipeline`.
- **`pipeline`**: `constants.ts` (the variable the throwaway database's address is read from,
  `BFLOO_REPLAY_DATABASE_URL`, the defaults of the options left out, the time limit's bounds, the
  label and time limits of the throwaway PostgreSQL bfloo starts, and its images: `POSTGRES_IMAGES`,
  one pinned by digest for each major, 15 to 18, which a spec holds equal, digest for digest, to
  the test harness's Dockerfile (a Dependabot bump of it fails that spec until the table moves
  with it, on purpose), and `DEFAULT_POSTGRES_MAJOR`, 16 (the Action holds no image of its own, as
  of 2026-11-25: its `engine-image` defaults to empty, and a spec holds `action.yml` free of
  any `postgres:` image, so this table is the one place a digest lives); the `.gitmodules` file
  name and the key of the advisory lock on a given throwaway database, as of 2026-11-23; the lines of a tool's output an error shows,
  `LINES_SHOWN` and `DOCKER_LINES_SHOWN`, and the headings over them), `options.ts` (the options
  both commands take, declared once for the help and checked: the head, which each command words
  for itself, the team's commands, the time limit, the image, which is left out of the checked
  options when not given: `replayOrRefuse` chooses the pinned image of the major the replay needs;
  the long name of the option that
  gives the start commit, passed in (`startOption`: `base` for a review, `deployed` for a gate),
  which messages name that commit by; and the options a call left out,
  read from the command's own option table so an error says what the help says), `repository.ts`
  (the git repository, the throwaway database's settings from its variable, or that none is
  given, the commit each ref names, where the head branched off, the name a head is shown by, and
  a `.git` file that points nowhere, told from the file: `danglingGitFileOf`), `containers.ts`
  (pure: what bfloo reads of docker's answers, which labelled containers an earlier run left, the
  port Docker picked, the arguments of `docker run`), `throwaway.ts` (starts the throwaway
  PostgreSQL with Docker when no address is given: sweeps the containers labelled
  `bfloo.throwaway` whose run is certainly over (`lib/process.ts`'s `isOver`, the one rule the
  worktrees' sweep asks too, as of 2026-12-23: the label holds the run's place and its process's
  id, and `bfloo.until` its latest end), starts one with a random password given through
  docker's environment and its port published on `127.0.0.1` alone, waits until it answers, and
  hands back its address (`startedAddress`, which ends with `?sslmode=disable`, the container
  doing no TLS; a given address is never changed), a way to remove it and the repository digest
  Docker lists for its image, `imageDigestOf`, as
  of 2026-11-30; Docker missing or stopped is a problem with the image and both
  ways out; the database it hands back is chosen by `throwaway-database.ts`, as of 2026-12-11),
  `throwaway-database.ts` (`replayDatabaseOf`: the image's own database, or one made in the
  target's encoding by `makeDatabase`, which runs `CREATE DATABASE` and gives a refusal back as a
  value), `throwaway-encoding.ts` (pure: `targetEncodingOf`, the encoding a replay's expectation
  carries; `throwawayEncodingProblem`, a throwaway in another encoding as a `RunProblem`),
  `checklist.ts` (the checklist a person watches on stderr: started for the text format only, as
  a transient progress kept as a checklist, and `stepped`, one step of it ended as done or failed),
  `replaying.ts` (the database given or started, a database given locked first through
  `@bfloo/database`'s `takeLock` with `REPLAY_LOCK_KEY`, held by a transaction open on a
  connection of its own until the replay ends, so a second run on one address is refused as
  `no_database`, and a lock that can't be taken refuses the run the same way before any command
  (`lockFailedProblem`); its PostgreSQL version read through `@bfloo/database`'s `readServer`
  once it answers and before any command runs, and `replayMigrations` with a step of the
  checklist for each: the database, the migrations at the base, the migrations at the head; the
  started container removed and the lock released after on every path, a refused version
  included; it gives the version beside the two snapshots, as of 2026-11-23, and the database's
  encoding, which it holds to the target's with `throwawayEncodingProblem` as it holds the
  major (as of 2026-12-11). It hears the lock
  lost (`HeldLock.lost`) and stops the replay at its next step through `ReplayInput.stop`, asks
  the lock whether it is still held (`HeldLock.holds`) before it gives any outcome, a failed
  replay's too, and gives none for a lost lock (`lockLostProblem`, `replay_failed`); a failed
  migrate command on an address `poolerOf` recognises says the tool may need a direct address;
  as of 2026-11-28), `throwaway-lock.ts` (pure: `lockedProblem`, another run using the throwaway
  database as a `RunProblem` with its address, never its user or password, and the two ways out;
  as of 2026-11-23; `lockFailedProblem`, a lock that could not be taken, in the failure's own
  words, its own next step first when it has one (`givenDatabaseNext`, as of 2026-12-23); `lockLostProblem`, a lock lost during the run, by how the loss was found out,
  `LockLoss`; as of 2026-11-28), `pooler-address.ts` (pure: `poolerOf`, the transaction pooler
  an address is, Neon's pooled host or Supabase's pooler on 6543, from the host and the port
  alone, by `POOLER_ADDRESSES` in `constants.ts`; as of 2026-11-28), `submodules.ts`
  (`hasSubmodules`: whether the base or the head holds a
  `.gitmodules` file at its root, read through `lib/git.ts`'s `showFile`; the commands put the
  answer in the record, as of 2026-11-23; `submodulesMoved`: the submodules whose commit differs
  between the two commits' trees, read through `lib/git.ts`'s `submodulesAt`, as of 2026-11-30),
  `migration-files.ts` (`isMigrationFile`, pure: whether a path of a commit's tree is a migration
  file, a `.sql` file or one in a folder named for migrations, by `MIGRATION_FOLDER_WORDS` in
  `constants.ts`; and `areFirstMigrations`: whether the start commit holds none and the head holds
  some, read from the two trees through `lib/git.ts`'s `filesAt`; `replaying.ts` asks it only for
  a command that failed at the start commit with an exit code, once, and a run whose failed
  command made nothing takes the start commit as an empty database (`Replayed.baseTakenAsEmpty`,
  as of 2026-12-23), while one whose command made a table, an enum type or a listed schema first
  stops with the error, which then
  says the start commit may have none to run yet and links the manual's section on it, as of
  2026-12-04; and
  `migrationFilesChanged`: whether a migration file was added, changed, removed or moved between the
  two commits, read from the paths that differ through `lib/git.ts`'s `changedPaths`, and `true`
  when git can't say, so that the Action stays silent only when it is sure, as of 2026-12-04; and,
  as of 2026-12-23, `runsOnce`, pure: whether a path is a migration that a database runs once, by
  the number its name starts with, `NUMBERED_NAME` in `constants.ts`, and `mergedMigrations`: those
  of the start commit that the head removed or edited, read through `lib/git.ts`'s `changedFiles`,
  one that moved with its content unchanged left out),
  `run-facts.ts` (`runOf`, how a run was made, the record's `run`: `majorFromOf` says where the
  major came from, with the image the replay started, whether the database was started or given,
  the submodules moved, whether a migration file changed, which merged migrations were removed
  or edited and, as of 2026-12-23, whether the base was taken as an empty database; both commands
  use it, as of 2026-12-04), `throwaway-version.ts` (pure:
  the throwaway on another
  major than the replay is expected to run on, said as a `RunProblem` naming the cause (the database a gate checks, by its
  environment's name, the option, the config's key with the databases that say it, or the default,
  `becauseWords`) and the image bfloo started it from or the address it was
  given, never its password, and, for an image, who chose it (`ThrowawaySource`'s `from`: the
  option, the config or the pinned table, which words the next step, as of 2026-11-28); the one
  check of the major, the range stays in `versionProblem`, for
  targets and `ping`; and `followedMajor`, the major of a database given with none named, taken as
  the one expected unless bfloo has no image for it; as of 2026-11-25), `expected-major.ts` (pure:
  `postgresMajorOf`, a number
  read as one of the four majors with an image, and `replayImageOf`, the image given with
  `--engine-image` or else the table's; as of 2026-11-25), `review-major.ts` (pure: which major
  a review replays on, by the option, the config's keys, the database given or the default, the
  keys that disagree a wrong call, and where it came from as the footer's words;
  `chooseReviewMajor`, `databaseKeysOf`, `majorSourceWords`; as of 2026-11-25; and, as of
  2026-11-28, `disagreeingKeysCall`, the wrong call of keys that disagree, which the image's and
  the schemas' choices say too),
  `review-schemas.ts` (pure, beside it, the same shape: which schemas a review compares, the
  `schemas` of the databases it replays taken as sets, lists that differ a wrong call naming each
  database and its list; `chooseReviewSchemas`, `databaseSchemasOf`; as of 2026-11-28),
  `removed-schemas.ts` (the schemas a pull request took off the config's list, told from the config
  at the merge base, for the `taken off` row and the record's `schemas.removed`; as of 2026-12-24),
  `review-image.ts` (pure, beside them, the same shape: which image the throwaway starts from, the
  option, else the `image` of the databases a review replays, which must agree, a disagreement a
  wrong call naming each database and its image, else none, so the pinned image of the major
  stands; a gate reads its target's key itself; `chooseReviewImage`, `databaseImagesOf`; as of
  2026-11-28),
  `compared-schemas.ts` (what both commands say of the schemas compared as words: a list of names
  said whole with commas, `commaWords`, and `noneListedProblem`, the problem of a run in which none
  of the listed schemas is in any database it read, which `judge.ts`'s `noneListedRefusal` says for
  both commands; as of 2026-12-04), `types.ts`
  (`PostgresMajor`, the four majors; `ExpectedMajor`, the major a replay must run on and its
  `MajorCause`, a tagged union; `ReplayExpectation`, that or `follows` a database given, whose
  major is read when it answers; as of 2026-11-25; the gate's `MajorCause` also holds the
  target's encoding, as of 2026-12-11; `RunProblem`: a run
  that could not be made as a short summary, labelled fields, a tool's output, one next step and
  a closing `see` link, built where the cause is found, as of 2026-11-21, and, as of 2026-11-30,
  the `commit` it is about as a full hash, which the pull request comment links; `Refused`, a run
  that could not be made kept as data beside its outcome, so a review writes its problem in the
  comment too; `RunCommand`,
  `ReplayNames` and `EnvironmentGiven`, what a gate's commands were given, as of 2026-11-23),
  `replay-problem.ts` (says why a replay
  stopped, which `replay` gives as data, as a `RunProblem`: the failed command, the commit as
  `<hash> (<name>)`, how it ended, what a gate's command had (`environment`, the names and never
  a value; none for a review), the end of its output, and, as of 2026-12-04, for a command that
  failed at the start commit with an exit code when the migrations are first ones and the failed
  command made a table, an enum type or a listed schema
  (`ReplayContext.firstMigrations`, beside the pooler), a sentence saying so and the link, and,
  as of 2026-12-23, for a head command that failed after the start commit was taken as an empty
  database, one more sentence after the usual next step naming the start commit's failed step and
  exit code and saying that what it made is still in the throwaway database, and,
  as of 2026-12-23, for a throwaway given in `BFLOO_REPLAY_DATABASE_URL` that could not be read,
  the connection's own next step first;
  `noTablesProblem`, a migrate command
  that made no tables, as of 2026-11-23; and `limitWords`, a time limit in
  minutes), `refusal.ts` (a run that could not be made, each problem drawn with the error block or
  written as a `--json` message, exit code 4; a blank line first when a checklist was shown;
  `refused` is the same run kept as a `Refused`, with what it ends with when files could not be
  written, as of 2026-11-30),
  `write.ts` (a file written, or why not, as a problem of its own: never through a symbolic link,
  but for a device or a pipe; one of the run's own streams, such as `/dev/stdout`, is written as it
  is, never opened again by its name, as of 2026-12-24), `accepted-dangers.ts` (the project's
  accepted dangers read before anything slow runs, as of 2026-11-23: the project's folder
  in the repository, the folder of the config the command read for the gate and the review alike,
  the file read as the head commit holds it through `acceptance`, and a run ended with exit
  code 4 for a file with problems, as the numbered list of `output`'s `problem-list.ts` or as
  `invalid_acceptances` in `--json`; the base's file read too, only to tell which entries the head
  holds that the base already did, `earlier`, which never stops a run; it also reports `exists`
  (the head holds the file) and `uncommitted` (the working folder's file differs from the head
  commit's, through `lib/git.ts`'s `differsFromCommit`; as of 2026-11-23)), and `judge.ts`, the
  steps both commands take after they have found the commits, in the halves the gate's target
  read separates (as of 2026-11-23): `replayOrRefuse`, the migrations replayed through
  `replaying.ts` on the major it is given (`expected`: the major and why, the gate's database or
  the default for a review, as of 2026-11-25; it chooses the image: the person's, else the
  table's; and `display`, which only the gate gives, so the replay's snapshot at the base holds
  the display print, as of 2026-12-11) or the run ended as one that could not be made (a replay
  that stopped, or a throwaway on another major than expected), as a `Refused` (the ending and its problem, which `review`'s
  `notRunOutcome` writes into the comment; as of 2026-11-30, as `noTablesRefusal` and
  `accepted-dangers.ts`'s `acceptedDangersOf` return it too), with the checklist finished (it is given the shell bfloo's own
  programs run with and the environment the team's commands start from apart, and, for a gate,
  the names it gave as data, which an error that names a command says: `EnvironmentGiven`, in
  `types.ts`; as of 2026-11-23); `noneListedRefusal`, which each command asks once every database
  is read, for a run in which none of the listed schemas is in any database it read, as a
  `Refused` (the review's `notRunOutcome` writes it into the comment too; as of 2026-12-04);
  `noTablesRefusal`, which each command asks after it: a migrate command that made
  nothing to compare at either commit (`madeNothingToCompare`: neither snapshot holds a table, a
  left-out table or an enum type in the schemas compared that the throwaway did not hold before,
  and none of those schemas is one the migrations made, `schemasMade`, as of 2026-12-03; its
  words say too the schemas made that the config does not list, name every schema the config
  lists, and say to check that the command found the migrations before listing one), so the gate
  reads its target first (as of 2026-11-28); and `judge`, pure, the two snapshots compared as one database, the findings, the accepted dangers matched to them
  through `acceptance` (the gate asks for a match by the final type of a type change, as data
  given to `judge`; as of 2026-11-23), each snapshot's left-out tables, the two snapshots
  themselves (`Judged.snapshots`, which the SQL of each change is written from) and the server's
  version, which each command builds its record from. What differs stays in the command: the gate reaching
  its target first and reading it after the replay, and its drift; the review's merge base,
  comment and files; the accepted dangers are read in the command, as each reads them at another
  moment of its checklist.
  Docker's and git's problems are built in `throwaway.ts` and `repository.ts`, the gate's target's
  in `commands/gate/target.ts`. It sits between `commands` and `replay`, `diff`, `findings`,
  `acceptance` and `@bfloo/database` (as of 2026-11-12, `diff` and `findings` as of 2026-11-23), so
  `bfloo review` and `bfloo gate`, which never import each other, run the same steps up to the
  record.
- **`report`**: what the texts of `bfloo review` and `bfloo gate` share, as the two never import
  each other (as of 2026-11-20). Since 2026-11-23 it holds everything that only shows a record or
  a change, which `review` used to hold (the record is built there and imports none of this), in
  the order the work flows: `constants.ts` (how many findings, or changes when there are none,
  and left-out tables, a text lists, the order severities are told in, the comment's marker and
  size limit, and how the comment is marked and wrapped), `plain-marks.ts` (what a team wrote as
  plain text for the tree, `PLAIN_MARKS`, a printed text or definition on one line
  (`lib/sql-on-one-line.ts`), and a sentence without its closing stop, `unstopped`; the code-span
  marks are `review/finding-marks.ts`'s), `finding-parts.ts` (a finding
  in two parts for a row: the table or enum type and the column, constraint, index or label under
  it, and what happens to it with no name repeated, the names shown as the `Marks` given show
  them, plain for the terminal's tree and in code spans for the comment; the constraint and index
  findings' are in `constraint-finding-parts.ts` and `index-finding-parts.ts`, which share their
  effects with the record's sentences, `review/finding-words.ts`'s), `change-words.ts` (the words
  `change-parts.ts` and the gate's drift share: a list of labels, a table kind as a noun and as a
  phrase, the noun of a generated column's expression, a column shown whole with NOT NULL (NOT
  VALID) and generated, virtual, and what a changed constraint or index comes to, where each flag
  that differs says which way it moved, a constraint's enforcement by the state it ends in (NOT
  ENFORCED, enforced again), as of 2026-11-25),
  `change-parts.ts` (a change in short words with a sign `+`, `-` or `~`, for the terminal's tree
  of changes of a review with no finding and the comment's lists of changes, a constraint made
  again told as such, and as dropped and added again, with its earlier name, only under two
  names; a partitioned table's key changed, which only a comparison of two databases gives, is
  told too, as of 2026-12-10), `drift-clauses.ts`
  (the clauses the gate's drift is told in, from what the deployed commit makes to the target
  across two databases: what only the target has, what it lacks and where it differs from what is
  expected, one state per side for a constraint's enforcement and a column's NOT NULL and
  generation, as of 2026-11-25, and the key a partitioned table is split by on the target and as
  expected, as of 2026-12-10; as of 2026-12-11 each difference a change names is one clause,
  `differenceClause`, which begins with the word its kind has in `KIND_WORDS`, `uses` and `shape`
  told by clauses of their own, and a column's items are told under the noun of their `part`;
  keys and bounds that print alike say the print once, `on both`, and then each clause; so does
  any clause that tells two definitions, a default, an expression, a collation or a `shape`, that
  read alike on one line: `on both, stored differently`; two columns of one type that follow
  different collations of it, which print none, are told from the difference's words),
  `drift-parts.ts` (every type of change as drift in short parts for the terminal's tree, naming
  the environment, with no Markdown; the types that never appear across two databases are told as
  changes), `report-words.ts` (a left-out table told in short words for the footer: its
  name and why, a name several tools share as `a migration tool's own table` with no tool named,
  as of 2026-12-23; the comment words it in its own part, `comment-checked.ts`, as of
  2026-11-30),
  `tree-entries.ts` (the rows of a tree: the findings grouped by
  table and ordered gravest first, an accepted one ending with how it was accepted and the file's
  line (`accepted earlier` with a note under its row for an entry the base already held; a gate
  row ending `accepted by its final type` (`accepted earlier by its final type`), with what the
  entry says `from`), a danger an entry nearly names, or an entry for another database names,
  with a note under its row (for a near miss on a name key at the gate, the note naming the
  commit deployed's name), or the changes with their signs, or the drift marked as failures; as
  of 2026-11-23), `grouped-tree.ts` (those rows as the tree's nodes, a table or enum type a
  root), `listing.ts` (the first rows as that tree, and a line counting the rest, dim, with
  `--record` as a command, saying it writes them all, or, when the run writes the record, that the
  record holds them all, as of 2026-12-23),
  `counts.ts` (the changes and each severity, the dangers saying how many were accepted, from the
  record's `counts.accepted`),
  `accepting.ts` (as of 2026-11-23: how a text shows what a run tells of the file beyond the
  record, which `acceptance/accepting.ts`'s `acceptingOf` makes once from the file's entries and
  the findings (the file's path as a person is shown it, the entries to paste, the near misses and
  the skipped matches, whether the file is new and whether the working folder's has changes not
  committed); as of 2026-11-24, `acceptingAdvice`, the one place both commands take what to do
  about the dangers nothing accepts from: the next step, the entries as the block (`entryBlock`: a
  blank line, a dim rule, the lines as the file holds them with no bars and two spaces in,
  `dangers:` first at the margin for a new file, a rule, a blank line), for a gate the way at
  deploy, and the link to how to accept a danger; `fileLines`, the same lines for the comment's
  fence; and the hint of changes not committed, `uncommittedNote`),
  `accepted-dangers-link.ts` (the line to the page that tells how to accept a danger, as of
  2026-11-24), `plural.ts` (a count and its word), `findings-link.ts` (the line to the page that
  tells each finding; this one and `accepted-dangers-link.ts`, `accepting.ts`, `comment-dangers.ts`,
  `config-notes.ts` and `footer.ts` take the `version` of the record and link the manual of that
  version through `manualPage`, never the build's own, as of 2026-12-07), `footer.ts` (which
  PostgreSQL the replay ran on and where its major came from, the references not checked, the tables left out, what was checked and what was not, the
  files written and a gate's note, in groups a blank line apart with no title, dim but the
  references' tree, as of 2026-11-28; `FooterNotes`, what the command adds: the major's `source`,
  as of 2026-11-25, and, as of 2026-11-28, the `image` the config gave, said after the version, and
  the lines `after` the footer, `imageNotUsed`, the note of an image a given database left
  unused, carried as data (`ImageNotUsedNote`): the footer draws it last and the comment says it in
  "How it was run" (`comment-run.ts`), and, as of 2026-11-30, `variable`, the variable that gives
  the replay a database, which that part names; as of 2026-12-10, `rowsNotRead`, a gate given
  `--no-rows`, said in one dim note line after the files written; and, as of 2026-12-23, the line
  of what was not checked ends with a link to the manual's section that lists every kind, made
  with `manualPage` at the record's version and held to the page by `manual/links-docs.unit.spec.ts`),
  `reference-groups.ts` (the references into schemas not compared grouped by the schema and the
  parts of the target's name, sorted in byte order at every level, a table's own reference before
  its columns', with how a referrer and a kind are told: the one grouping both texts draw from, as
  of 2026-11-28), `references-lines.ts` (the references as the terminal's footer shows them: a
  dim heading and a tree for each schema, never cut; `gateReferencesLines` lists every reference
  and `reviewReferencesLines` the added ones and counts the rest), `references-markdown.ts` (the
  references the change adds as the comment's dropdown, rebuilt on 2026-11-30: grouped by what
  they refer to, each thing referred to written whole in bold code once and a line under it for
  each referrer in words that say what refers, for the eleven kinds, `referrerWords`; the closed
  line, `referencesSummary`, and the dropdown, `referencesFold`, an item for each reference so a
  cut keeps whole references),
  `config-notes.ts` (the line about the config's part in the major, with the link to every config
  option: `gateMajorNoteLine`, as of 2026-11-25; and, as of 2026-11-28, `schemaTypoLines`, the
  line of each listed schema that no database has and the link under them, and
  `imageNotUsedLine`, the note that a database given left the config's `image` unused, which the
  text's footer ends with, drawn from `FooterNotes.imageNotUsed`), `merged-migrations.ts` (as of
  2026-12-23: the merged migrations the head removed or edited, as the block both commands' text
  shows before the counts, `mergedMigrationsLines`, what a pass says of them in its first line,
  `mergedMigrationsClause`, and the advice and the cut list the comment's boxes use too),
  `empty-base.ts` (as of 2026-12-23: the note both commands' text shows right under the direction
  lines when the base had no migrations yet and was taken as an empty database, `emptyBaseLines`
  from `run.baseTakenAsEmpty`, naming the base as the report does, a gate's deployed commit
  included; the comment's note is in `comment-boxes.ts`),
  `schemas-block.ts` (the Schemas block
  of both commands' text, `schemasLines`: the schemas compared and the ones not, each list whole and
  wrapped under its first name, as of 2026-11-28), `scope-words.ts` (the sentences
  `Replayed on PostgreSQL 16.11.`, `Checked: ...` and `Not checked: ...`, the last two told from
  the words of the snapshot's two lists, never their covers, for the terminal's footer, which wraps
  them under themselves, as of 2026-12-04; as of 2026-12-23 the second names four kinds
  (`NOT_CHECKED_NAMED`), counts the others from the list and ends with a colon, for the footer's
  link to the manual's section of them all; and,
  as of 2026-11-25, the source after the version and `gateMajorNoteWords`; as of 2026-12-11, the
  encoding of a replay that was not in UTF8; as of 2026-11-28, the
  labels of the schemas compared, the words of a typo and the headings of the references not
  checked, the image the config gave after the version (`replayedWords`' third argument) and
  `imageNotUsedWords`, with its `ImageNotUsedNote`; as of 2026-12-10, `rowsNotReadWords`, the
  words of a gate given `--no-rows`) and
  `types.ts` (as of 2026-11-30: `CommentImage`, one image of the comment: its file, size, title and
  alternative text, `CommentImageFile`, a file of the table by its literal name, `CommentVerdict`
  and `CommentGroup`), `COMMENT_IMAGES` in `constants.ts` (the table of every image of the
  comment, the files of `assets/comment/` at the repository's root: a banner for each outcome in a
  wide and a narrow file, an icon for each group's title and a small icon for each severity, each
  change type and the comparison; with `COMMENT_BANNERS`, the two files of each verdict,
  `COMMENT_GROUPS`, the word and the icon of each group, and `COMMENT_GROUP_ORDER`), and
  `comment-image-url.ts` (`commentImageUrl`, the address an image is read from: GitHub's raw
  address at the ref `releaseRef` of `version` gives for the record's `bflooVersion`, as of
  2026-12-07: the tag of the release that made the record, `v<version>`, so a comment an old
  release wrote never changes when the images do, and `main` for a development build),
  `assemble.ts` (the verdict, then each part under it, set apart by a blank line, a line marked
  `flush` staying at the margin), `place.ts` (an end of the direction line, a name and the short
  hash of its commit, the hash once when the name is that hash, as of 2026-11-23). Added on
  2026-11-22: `review-words.ts`
  (what a review says, once, for both texts: the verdict's sentence, the next step after a
  failure, which for a danger says how to accept it (`acceptDangerWords`, and the gate's
  `deployWords`; a gate's words end `in a pull request`), the note under the direction, and, as
  of 2026-11-23, what a pass says it accepted: `acceptedWords`, the count and how many are by an
  earlier entry, with no file (as of 2026-11-24), `earlierNoteWords`, `skippedWords` for an entry
  for another database, `deployedNameWords` (the gate's note for a name near miss, naming the
  commit deployed), `uncommittedWords`), and the pull request comment, rebuilt on 2026-11-30 from
  the marker down to the next step and the entries to copy, and, as of the same day, its end, the
  three closed dropdowns, in files of its parts, in the order the comment reads: `comment.ts`
  (`commentOf`: the marker first, the banner, the verdict's sentence, the compared line, the
  warning boxes, the groups with what follows the dangers, then below a rule the Equivalent SQL,
  the references not checked and what was checked; cut to `COMMENT_MAX_CHARS` in the order of
  `COMMENT_CUT_ORDER`, or, with `CommentExtras.summary`, to `SUMMARY_MAX_BYTES` bytes for the job summary, whose cut
  lists only count), `comment-cut.ts`
  (`cutToFit`: the lists shortened from their end one after another, each only as far as the
  comment needs, until it fits), `comment-more.ts` (the closing line of a cut list, "and N more,
  in this run's job summary", a link to the run when its address is given, or only "and N more"
  in the summary), `comment-fold.ts` (a
  closed dropdown and the escape of its summary), `comment-sql.ts` (the Equivalent SQL: each line
  of the record's script, `review/sql-script.ts`'s `recordScript`, under the label of the item
  whose change wrote it, `-- Danger 1`, and the block cut to its first statements, a comment line
  of the script kept with the statement after it),
  `comment-not-run.ts` (not a part of `commentOf`: the whole comment of a review that could not
  run, `notRunComment`, from a `RunProblem`'s parts: the marker, the grey banner, "Could not
  review:" with what failed and the commit it failed at, the compared line, the error's fields
  as a list, the next step and the end of the output in a dropdown; `bfloo review` writes it
  once it has found the two commits, and the Action writes the same form for what is before),
  `comment-checked.ts` (the last dropdown, `What was checked`, a part for each count with its
  title and one name a line, the lists of schemas and tables not compared cut to their first
  names, "Checked" and "Not checked" a line for each name of the snapshot's two lists with its
  word and what it covers (`- views: views and materialized views, …`; a name the lists lack, from
  a record of another version, as the name alone), never cut, and an anchor before "Not checked",
  `notCheckedAnchor`, which the
  verdict's sentence for a pass with no change links to, as of 2026-12-04) and `comment-run.ts`
  (its last part, "How it was run": the version and where its major came from, the image and its
  digest or the database given, the schemas, the two commits and the CLI's version),
  `comment-place.ts` (what a comment is about, `CommentPlace`: the database the run named and the
  project's folder, as the words the compared line ends with, `placeMarkdown`, and in the name of
  the anchor, `notCheckedAnchor`, so two comments on one page never share it, as of 2026-12-04),
  `comment-images.ts` (a banner as a `<picture>` of a narrow and a wide file
  and a small icon as a `<picture>`, from the table of images), `comment-verdict.ts` (which
  banner a record gets, `commentVerdict`, and the sentence under it, `verdictMarkdown`: a failure,
  the three cases of dangers accepted, a pass with warnings or notes, a pass with changes and
  none, which links to the anchor of "Not checked"), `comment-compared.ts` (the compared line from
  the branches the run was given and the repository's address, `ComparedNames`, ending with what
  the comment is about; the shape of an
  address it links from,
  `REPOSITORY_URL`, is in `constants.ts`), `comment-boxes.ts` (the warning alerts for the merged migrations a pull request
  removes or edits, as of 2026-12-23, a listed schema no migration makes
  and the git submodules a pull request moves, `run.submodulesMoved`; and, as of 2026-12-23, the
  one note alert, `noteBoxes`, for a base with no migrations yet that was compared as an empty
  database, `run.baseTakenAsEmpty`, put before the warnings by `commentBoxes`), `comment-item-words.ts` (a
  finding or a change as one item's sentence, in `finding-parts.ts`'s and `change-parts.ts`'s
  words, the object's name in bold code and without its schema, what a dropped table or column
  takes with it told after `dropped`, and a partition added, removed or dropped told as a
  partition of its parent), `comment-items.ts` (the groups' items: each finding in the
  group of its severity, each change no finding takes in in Removed, Changed or Added, ordered by
  the config's schemas and then the diff's order, with the lines under an item: how a danger was
  accepted, a near miss, an entry for another database, and the changes the item stands for, which
  the Equivalent SQL puts its statements under), `comment-groups.ts` (the groups as
  Markdown: the title with its icon and count, a heading for each schema, one numbered list, the
  rule before the plain groups, and the first items of a group when it is cut), and
  `comment-dangers.ts` (the lines that tell the
  reviewer what the pull request accepts, the next step and the entries to copy, each under the
  number of its danger, cut to the first entries when nothing else is left to cut). A finding's `accepted` and the entry's file and line are told in its item
  (as of 2026-11-23; a review's comment only, so the gate's words for a type matched by its final
  type and for a name differing from the commit deployed's are in the terminal's tree alone),
  `markdown-words.ts` (marked
  words as Markdown, every marked word in a
  code span; a person's text made inert, `markdownText`; lines as a fenced block, `codeFence`). A
  `TreeEntry` carries the
  finding it is about, so the comment tells what the terminal's rows say in other words. It may
  import `output`, `review`, `findings`, `diff`, `snapshot` and `lib/git.ts` (a commit's short
  form): the rows are told in its own parts and in `review`'s record and sentences, and drawn with
  `output`'s pieces, or written as Markdown.
- **`manual`** (as of 2026-12-07): `constants.ts` (`BLOB_ADDRESS`, the repository's files on
  GitHub without a ref, `MANUAL_PATH`, the manual's folder from the repository's root, and
  `MANUAL_PAGES`, the file name of each page the CLI links to, `how-it-works.md` since 2026-12-23
  and `licenses.md` since 2026-12-28), `page.ts` (`manualFolder` and `manualPage`, the address of
  the folder and of a page, with an anchor if asked, at the ref of a version: the one place a link
  to the manual is made, so moving the links to the website's addresses is a change there) and
  `folder.ts` (`MANUAL_FOLDER`, the
  folder at this build's own `VERSION`, which the help's `Manual` lines are made from;
  `CONFIG_DOCS`, `ACCEPTED_DANGERS_DOCS` and the pipeline's links are made by `manualPage` at that
  `VERSION`). A link in a record or in
  what shows one is made by `manualPage` at the record's own `bflooVersion`, so an old record
  keeps opening the manual of the release that wrote it; `folder.ts` is apart from the rest of
  the area so that `report` and `review` cannot import it (the table below). The area imports
  only `version`, so `review`, whose record carries a link to the findings page, need not import
  `output`, which draws text.
- **`version`** (as of 2026-12-07): `version.ts` (`VERSION`, the version `bfloo --version` prints
  and the records and the crash report carry: what a release build stamped as `BFLOO_VERSION`,
  or `0.0.0-dev`), `constants.ts` (`DEV_REF`, `main`, the ref a development build reads from, and
  `DEV_VERSION_SUFFIX`, `-dev`, which marks a development build's version) and `release-ref.ts`
  (`releaseRef`, the one rule that tells a release from a development build: `main` for a
  version ending in exactly `-dev`, else the tag `v<version>`, which the manual's links and the
  comment's images are both read at). `version.ts` is listed apart from the area in the table
  below, so only the areas that say what the CLI is of itself can read the build's version.
- **`licences`** (as of 2026-12-28), the licence texts of what is inside the program: `schema.ts`
  (the shape of one part, with its name, version, licence, source, texts and what its licence asks
  besides its text; of the committed file of Bun's texts; and of the file a build puts into the
  program) and `constants.ts` (`LICENCES_FILE`, that file's name, by which `main.ts` finds it in the
  program, and `CHANGED_BUN_DOCS`, the manual's steps for a changed Bun). The scripts write both
  files in the one shape: "The licence texts" below.
- **`output`**: `types.ts` (the text, each span a piece of plain text, a styled word marked by
  what it is, a label, a link or a layout mark, and the outcome), `constants.ts` (how much is
  shown, the list of exit codes `ExitCode` is made from, the codes signals give, the exit code of a
  `review` or `gate` that could not be made, the five marks `OUTPUT_MARKS` with their one meaning
  each, and the spaces and branches the pieces are drawn with),
  `exit-codes-docs.fixtures.ts` and its spec (`manual/cli/exit-codes.md` lists exactly those
  codes), `layout.ts` (where a line's continuation lines start, a line never wrapped, text
  behind an edge, a line moved right: `hung`, `columnLine`, `verbatim`, `edged`, `indented`),
  `problem-list.ts` (a file's problems as one numbered error, ending with the `Next:` line and
  the line that leads to the file's options, its words and link given by the file's reader:
  `See every config option:` for the config, `See every option:` for the accepted dangers, as of
  2026-11-23), `fix.ts` (`Fix:` and the text to write, behind an edge),
  `json.ts` (the `--json` line, one file's problems as `--json` problems, `fileProblemsJson`, and
  `escapedJson`, JSON with every character that is not shown written as its code, which `--json`
  and the `--record` file share, as of 2026-12-24),
  `terminal.ts` (the look of each style, one table, and text
  rendered safely for a stream, each line wrapped to its width, and in a GitHub Actions log none
  that the runner would read as a command, as of 2026-12-24; how many colours it shows, how
  wide a line may be, the wrapping and the painting are `@bfloo/terminal`'s). Then the pieces every
  command's output is built from (as of 2026-11-20), each a pure function returning lines or
  spans, in the order a report reads: `spans.ts` (`asCode`, `asDim`, `asDimTogether`, and `mark`,
  one of the five marks; a name is `@bfloo/words`' `asName`, and a value the person typed that
  bfloo could not use is `@bfloo/words`' `asTyped`, between single quotes), `verdict.ts`
  (`bfloo <command>`, a label, one sentence), `direction.ts` (from and to, `──▶` for a change,
  `≠` for drift, a dim note under it, a part at the right), `counts.ts` (counted things, a zero
  dim, a mark before a count), `tree.ts` (nodes with a mark, a name that may keep a look of its
  own, with a version (as of 2026-12-28) and a root's count after it, a text, a code at the right,
  lines after them and children, drawn with `├─ ` and `└─ `, a wrapped text carrying the branch on,
  the names lined up among siblings or across a whole depth), `error-block.ts`
  (rustc's shape: what happened, labelled fields, the end of a tool's output behind a `│`, which
  takes the escapes out of it (`keptLines`), a next step and a closing `see` line, such as a link,
  hung under its own start), `next-step.ts` (the `Next:` line and the numbered `Next` list, of commands and of other
  steps such as a line to add to a file), `footer.ts` (secondary facts, dim) and `links.ts` (a URL
  as a link whose text is the URL). `review`, `gate`, `ping`, `env`, `init` and a bare `bfloo`
  use them (as of 2026-11-21: for `ping`, `env`, `init` and a bare `bfloo`, a verdict line, one tree
  for what belongs to something, a note under a row, the next step last, and no summary line at the
  end); the wrong calls, a missing project, a config or folder that can't be
  read, `init`'s refusals and the crash use the error block too (`program/wrong-call.ts`), and so
  do a config's problems (`problem-list.ts`, as of 2026-11-21) and a `review` or `gate` that could
  not be made (`pipeline/refusal.ts`, as of 2026-11-21); and the help is laid out from the same
  pieces (`program/help.ts`, as of 2026-11-21).
- **`config`**, pure, text in and a config or every problem out, and a config out as text:
  `constants.ts` (where every option is told, the words that lead to it at the end of a
  config's problems, and `POSTGRES_VERSIONS`, the majors a database's `version` takes,
  which the CLI's `SUPPORTED_VERSIONS` is, as of 2026-11-25), `schema/` (the shape, mirroring the
  file's nesting, with `databases-docs.unit.spec.ts` (and its `databases-docs.fixtures.ts`)
  holding every key a database takes to the manual's Databases section, as of 2026-11-25:
  `said`, `mappings` (`strict`, `named`, and `unknownKeys`, what a mapping says of a key it doesn't
  know), `renamed` (the fix that renames an unknown key), `values`, `connection`, `file`, and
  `issues`, a schema's issues as problems placed where a person looks, which the accepted dangers'
  reader uses too, as of 2026-11-23), `rules/` (what the schema can't see, as of 2026-11-28: a
  `registry.ts`, the table of the rules in the order `readConfig` runs them, `types.ts` (what a row
  is) and one file a rule: `unlisted-databases.ts`, `listed-schemas.ts`, among it the schema names
  a database may not list, read from the snapshot's `OWN_SCHEMAS` so the two are one rule,
  `reserved-keys.ts` and `addresses-with-passwords.ts`),
  `read.ts` (YAML, then the schema, then the rules), `first.ts` (a project's first config, built
  from its names and connection), `write.ts` (a config as the file's text, with its comments).
- **`acceptance`** (as of 2026-11-23), the file of dangers a project accepts,
  `bfloo/accepted-dangers.yaml`, read and checked as the config is, text in and its entries or
  every problem out: `types.ts` (the keys an entry names an object by (`EntryKey`, `EntryField`) and an
  entry as checked; the codes come from `findings/types.ts`), `constants.ts` (where
  the file sits, where its options are told and the words that lead to it, the longest reason
  (`REASON_MAX_LENGTH`, 500 characters, so the comment that shows every reason stays under GitHub's
  cap), the
  keys each of the seven dangers' entries takes, built once as data, and the words for each key;
  `DANGER_KEYS` typed by `DangerCode`, `KEY_TEXT` by `EntryField`, so a missing row does not
  compile),
  `schema.ts` (the file's shape: a mapping with `dangers`, a list of mappings), `rules.ts` (what
  the schema can't see: each entry by its code's keys, its values, its database against the
  config's, its reason, and the same danger written twice), `read.ts` (YAML, then the schema, then the rules) and
  `load.ts` (the file as one commit holds it, through `lib/git.ts`'s `showFile`: none, the
  entries, the problems, or what git said; a file over `ACCEPTED_DANGERS_MAX_BYTES`, 1 MiB, is one
  problem of its own at its top and is not parsed, as of 2026-11-23), `finding-keys.ts` (a danger finding as the file names
  it: its code and the value of each key its code takes, the one place a finding's namespace,
  table, column, enum type, label and types become an entry's values), `match.ts` (`matchDangers`,
  pure: which danger findings the entries accept, by code, database and every key compared
  exactly, or, for the gate, which the caller asks for as data (`matching`: `final_type`), a type
  change compared without `from` (`FINAL_TYPE_UNCOMPARED` in `constants.ts`, the one place the keys
  the gate does not compare are named; as of 2026-11-23), an entry that matches exactly winning
  over one that matches by its final type, the first entry in file order the one named, each
  accepted danger saying how it matched, which an entry nearly names, one key apart (without the
  keys the way leaves out), and which an entry for another database names on every key the way
  compares, a skipped match that wins over a near miss), `earlier.ts` (which entries of the
  head's file were there before the pull request, `earlierSignatures`, and which the base branch
  has removed since, `withdrawnSignatures`, which accept nothing, as of 2026-12-24; both by the
  signature `rules.ts`'s `dangerSignature` gives a danger, which also tells a danger written twice;
  as of 2026-11-23), `entry-text.ts` (the entries to paste for the dangers nothing accepts, each value
  written through `lib/yaml/write.ts`'s `yamlScalar` so the file reads it back as the same text),
  `accepting.ts` (what a run makes of the entries and its findings, once, as of 2026-11-23: the
  dangers the file accepts with how each matched and their entries, for the record (the entry
  holding its own `from` for a match by the final type), and `Accepting`, what the texts add:
  the file as a person is shown it, the entries to paste, the near misses, the skipped matches,
  whether the file is new or has changes not committed; it matches and draws nothing, so it is
  here and `report` only shows it; `pipeline/judge.ts` calls it) and `match.fixtures.ts` (test only: a danger finding of each code),
  `accepted-dangers-docs.fixtures.ts` and `accepted-dangers-docs.unit.spec.ts` (test only, and the
  spec that holds `manual/cli/accepted-dangers.md` to the code: its table of codes and keys to
  `DANGER_KEYS`, its table of messages to a case of each message, the reason's length to
  `REASON_MAX_LENGTH`; as of 2026-11-23), and
  `real-findings.unit.spec.ts` (the spec that takes the findings from `findingsOf` over real
  changes, `findings/danger-changes.fixtures.ts`, so a fact a rule renames breaks matching there).
  It uses `config`'s schema helpers, so a file's problems read as the config's do, and
  `pipeline/accepted-dangers.ts` finds the project's folder and ends a run with the problems.
- **`project`**: `constants.ts` (the folder a project keeps its files in, and where the config
  sits), `find.ts` (the config found upward from
  the folder bfloo runs in, what a path in it means, and a path as a person is shown it),
  `load.ts` (the config read through `config`), `targets.ts` (the environments and databases a
  command covers, as `--env` and `--db` choose), `in-repository.ts` (where a project's folder is
  in a repository by real paths: a folder's path from the root with `/`, as of 2026-11-23),
  `create.ts` (a new project on disk:
  where it may start, its first config written whole or not at all, and the `.env` files of the
  folders above it), `gitignore.ts` (what git says of a project's file, and the `.gitignore` given
  lines, through `lib/git.ts`), `file-origin.ts` (as of 2026-12-24: whose a file the config lists
  is, `FileOrigin`: one that came with the project, as git tracks it, or one of the person's own,
  told by the file's identity on disk). `find.ts` uses a config in a folder above the one bfloo
  runs in only when it belongs to the user running it or to root (as of 2026-12-24).
- **`variables`**: `constants.ts` (the `.env` files a guess looks in, and the names it looks
  for; and what the CLI hands `@bfloo/database`: its time limits, the PostgreSQL versions it
  works with, and the config's key words for messages), `env-files.ts` (the `.env` files a config
  lists, read with the line of each value), `resolve.ts` (where each variable's value comes from,
  the shell first), `guess.ts` (a first config's connection guessed from the variables a project
  already sets, by name only),
  `destination.ts` (pure, as of 2026-12-24: whether a connection's values may go to its host: a
  value of the person's own, from the shell or a file of theirs, goes only to a host that is theirs
  too, or to this machine, and to no host that only the project's files name),
  `connection-settings.ts` (a config's connection made into the settings a database is reached
  with, its variables filled in and `destination.ts` asked before anything connects, as of
  2026-11-18; and `passwordVariable`, the variable a
  connection's password is read from), and `version-range.ts` (the PostgreSQL versions bfloo works
  with as a person reads them, `16` or `15 to 18`, as of 2026-11-23, for the gate's target and the
  throwaway's version).
- **`snapshot`**: `types.ts` (the snapshot's shape: tables, columns, constraints, indexes and enum
  types as plain data, each with the ids PostgreSQL gives it, which tell a rename from a drop, and
  each column's type, collation, default and expression, each constraint's columns, reference and
  check, and each index's columns, expressions and condition, also as PostgreSQL stores them, which
  a printed text does not keep when another object is renamed; and, since 2026-11-25, how a
  generated column holds its value (`generatedKind`, stored or virtual, with the expression read
  for both), whether a column's NOT NULL is validated (`notNullValidated`, from the NOT NULL row
  PostgreSQL 18 keeps in `pg_constraint`, which is never a constraint of the snapshot) and whether
  a constraint is enforced (`enforced`, `conenforced`, read so one query text runs on 15 to 18);
  and, since 2026-12-10, each table's `trees` (`StoredTrees`: the parsed tree of every stored
  expression, or why it could not be read, the ids of the operators, operator classes and
  collations of its constraints, indexes and partition key, the options of each index key's
  operator class (`classOptions`), whether a constraint is over a period (`period`), the names of
  a foreign key's referenced columns (`referencedColumns`) and the index behind a primary key,
  unique or exclusion constraint (`backing`, its storage options too), which the comparison across
  two databases reads and the JSON record never shows; and, since 2026-12-11, each index's keys
  and condition printed under the pinned path with what they refer to (`printed`, `PrintedKeys`
  and `PrintedReference`, with `PrintedCatalog` and `PrintedIds`), which a later run sends to
  another database and no comparison reads; and, since 2026-12-12, the names of the columns a
  constraint, a reference and an index hold, beside their numbers (`columnNames`,
  `onDeleteColumnNames`, `keyNames`, `includeNames`), which the JSON record writes in place of the
  numbers, and each constraint's check printed and each foreign key's equality types per key
  column, with what they refer to (`printed`, `PrintedConstraint` and `PrintedEquality`), never
  compared either, and in no JSON record; a constraint and an index are compared by
  these trees and by what each database names what they refer to, never by their printed
  definitions), the server's `byteOrder` and `server` (its major and its version,
  `SnapshotServer`, which picks the table of nodes a tree is read by and which the refusal's
  message names) and the `identities` of every id the trees, the rows, the columns' types and
  collations and the constants hold (`Identities`: a name for each id by catalog, an extension's
  member by the extension and a built-in by `pg_catalog`, and the facts a constant's bytes are
  read by, `TypeFacts`)),
  `catalog.ts` (the eight set-based queries over the catalogs, and the rows they answer with: six
  read the schemas they are given, as one parameter of exact names, the seventh reads the schemas
  the database has, and the eighth, `REFERENCES`, reads the references from the objects of the
  given schemas onto objects in schemas not given: PostgreSQL's dependency records of kinds `n`
  and `a`, a foreign key's two records as one reference with its target columns from `confkey`, a
  column's type followed through arrays and compared schemas' domains, and the parents of a
  partition and an `INHERITS` child from `pg_inherits`, as of 2026-11-28; the stored expressions
  themselves, the `adbin`, `conbin`, `indexprs`, `indpred` and `relpartbound` the other queries
  select as raw text, and the key of `pg_partitioned_table`, with the ids `indclass`,
  `indcollation`, `indoption`, `conpfeqop`, `conppeqop`, `conffeqop` and `conexclop` hold, as of
  2026-12-10; for each index key column the options of its operator class, read from the index's
  own `pg_attribute.attoptions`, the only place PostgreSQL keeps them; for a foreign key the names
  of the columns it points at (`confkey` through the referenced table's columns), and for a
  primary key, a unique and an exclusion constraint the index behind it (`conindid`: its access
  method, `INCLUDE` columns, `NULLS NOT DISTINCT`, operator classes, collations, key options,
  operator class options, storage options, expressions and condition), and whether a constraint
  is over a period (`conperiod`, from PostgreSQL 18, read as `conenforced` is so that one query
  text runs on 15 to 18, false before), as of 2026-12-10; for an index and the index behind a
  constraint, each key expression printed alone (`pg_get_indexdef(index, n, true)`, null for a
  plain column) and the condition printed (`pg_get_expr`), under the path the read pins, as of
  2026-12-11; for a check its expression printed (`pg_get_expr(conbin, conrelid, true)`) and for a
  foreign key the types on each side of each equality operator of `conpfeqop` (`format_type` of
  `oprleft`, the referenced column's, and `oprright`, the referencing column's), as of 2026-12-12;
  and three more, `BYTE_ORDER`, the stored rule of the system view `pg_roles`,
  `IDENTITIES`, which names every id asked for, by catalog, as of 2026-12-10, and
  `PRINTED_REFERENCES`, which names the functions, operators, types and collations an index's
  printed keys and a constraint's printed check and foreign key equality refer to, each by its
  real schema, its signature and, for a function or an operator, every candidate of its schema
  and name, as of 2026-12-11 and, for a constraint's, 2026-12-12),
  `byte-order.ts` (`readByteOrder`: the server's byte order, told from the header of the one
  `text` constant that rule holds, `BYTE_ORDER_PROBE`, `unknown` when it is neither, which no
  constant is then read under) with `byte-order.unit.spec.ts`,
  `trees.ts` (`readExpression`: a stored expression's text parsed once and walked once with
  `lib/node-tree`, into the tree for a comparison across two databases and the string
  `bfloo review` compares within one, which keeps every id, attribute number, byte and argument of
  a row; a text that
  cannot be read is compared as it is with its `:location` fields removed; `partitionTreesOf`)
  with `trees.unit.spec.ts` and `trees.integration.spec.ts` (which pin the form of each kind of
  node by hand), `trees-by-name.ts` (`treesByName`: a table's trees found by the name of the
  column, constraint or index that holds them, never by position) with
  `trees-by-name.unit.spec.ts`,
  `identities.ts` (`readIdentities`: every id the trees, the rows and the constants hold, named
  by `IDENTITIES`: the first statement is always sent, a second only for the ids its answer
  brought to light and a third only for those of the second, `MAX_IDENTITY_READS` (3) at most, so
  a snapshot makes 14, 15 or 16 statements in all (17, 18 or 19 with the display print, as of
  2026-12-11), and an id still unnamed after the last is a problem (`not read: …`); an
  extension's member by the extension, its kind and its name, anything else by its kind, schema
  and name, with its argument types for a function and an operator, an array by its element and a multirange by its range, and a type by its kind (base,
  enum, composite, range, domain) and, for a domain, the base type and modifier it is made over
  (`type_base_modifier` in `IDENTITIES`'s first statement), so a domain over `integer` is not one
  over `bigint`, nor an enum of the name, and a composite's attributes as an empty list when it
  has none; `buildIdentities`, the pure
  half; `IdentityClient`, the one method of a connection it needs; `idsOfTrees`, every id some
  trees hold, named or not) with `identities.unit.spec.ts`,
  `printed-references.ts` (`readPrintedReferences`, as of 2026-12-11: what each index's printed
  keys and condition refer to, an index's own and the one behind a primary key, unique or
  exclusion constraint, `printed` of its trees: the functions, operators, types and collations
  its trees hold and its key columns' collations (`printedIdsOf`), and, as of 2026-12-12, what each
  constraint's printed check and foreign key equality refer to, `printed` of the constraint's
  trees: the functions, operators, types and collations its check's tree holds and the operators of
  `conpfeqop` (`printedIdsOfConstraint`), all named in one statement, `PRINTED_REFERENCES`, under
  the pinned path, each with its real schema, its signature and, for a function or an operator,
  every candidate of its schema and name (`printedReferencesFrom`, the pure half;
  `PrintedReferenceClient`); the gate's count reads them (as of 2026-12-11), and no comparison
  does) with `printed-references.unit.spec.ts` and `printed-references.integration.spec.ts`,
  `printed-constraints.integration.spec.ts` (what a check and a foreign key print on every major,
  partitions and `INHERITS` children included),
  `datums.ts` (`decodeDatum`: a constant's bytes read as the value they hold under the server's
  byte order and memory layout (8-byte `Datum`, `MAXALIGN` 8), with the ids in it named, which
  `identities.ts` calls for every constant to find the ids it holds; a type whose values are ids
  or attribute numbers is refused, `ID_HOLDING_TYPES`, as is `aclitem`, each with `refused`
  beside the sentence: the type that holds the ids, what they are, whether a name can replace
  them and the constant's own type) with `datums.unit.spec.ts` and `datums.fixtures.ts` (test
  only: the constants that spec writes by hand, in both byte orders),
  `stored.fixtures.ts` (test only: for the specs that build a snapshot by hand, the trees of a
  table's columns from the printed text its columns hold (`treesOfColumns`), those of its
  constraints and indexes (`treesOfConstraints`, `treesOfIndexes`, with the plain index behind a
  key, `PLAIN_BACKING`), the identities that name each column's type and collation by that text
  and the table a foreign key points at (`identitiesOfTables`) and the byte order, server and
  identities of a snapshot (`nothingRead`)),
  `references.ts` (the references query's rows made into the snapshot's `references`, for the kept
  tables, sorted in byte order), `added-references.ts` (which of a head's references its base
  lacks, matched by name, for a review's "added"), `references.fixtures.ts` (test only: the
  objects of the schemas not compared and a reference said as a line, which the references' specs
  share),
  `column-names.ts` (`namesOf`: the names a catalog row gives beside its column numbers, one for
  each and in their order, refused as a bug when they do not fit), `constraints.ts` (a constraint
  row made into the snapshot's constraint and its trees, with the names of its columns beside
  their numbers), `indexes.ts` (an index row made into the snapshot's index and its trees, with
  the names of its key and `INCLUDE` columns beside their numbers), `enums.ts` (the enum rows, one
  per label, made into the snapshot's enum types), `constants.ts` (what a snapshot reads and does not read, as two lists,
  `SNAPSHOT_CHECKED` (5 items) and `SNAPSHOT_NOT_CHECKED` (29 items, one for each group of kinds,
  by theme), each item with the word a person reads, a stable machine name (the word with
  underscores) and what it covers, which the terminal says as words only, the comment and the
  manual with the covers, and the records name; a kind under neither list is not checked either,
  as of 2026-12-04; bfloo's namespace, the migration tools' bookkeeping tables, the schemas no one
  lists (`OWN_SCHEMAS`: the names and the prefix), the kinds of a reference with their words
  (`REFERENCE_KINDS`), the session settings the read pins, `PRINT_SETTINGS`, the `search_path` it
  pins, `PINNED_SEARCH_PATH`, and `RUN_SETTING`, JIT compilation off, as of 2026-12-11; and, as
  of 2026-12-10, `BYTE_ORDER_PROBE` (the constant a
  server's byte order is told from), `REGISTERED_TYPES` (the types whose values are one object's
  id, each with its catalog), `ANONYMOUS_RECORD_TYPE` and `ACL_ITEM_TYPE` (the two types a constant
  is read by rules of their own, `aclitem` with its `ACL_ITEM_HOLDER`), `ID_HOLDING_TYPES` (the
  types whose values are ids or attribute numbers a database does not share, which a constant is
  refused for, each an `IdHolder`: what its numbers are and whether a name can replace them),
  `IDENTITY_CATALOGS` (the catalogs an id is named from) and `MAX_IDENTITY_READS` (the most
  statements that name the ids of one snapshot); and, as of 2026-12-11, `PRINTED_CATALOGS` (the
  catalogs a printed key's references are from)),
  `catalogs.fixtures.ts` (test only: every catalog of PostgreSQL 15 to 18, each with the names of
  the items of `SNAPSHOT_CHECKED` or `SNAPSHOT_NOT_CHECKED` it belongs to, or, for a catalog that
  belongs to none, why; and the letters of `relkind`, `typtype` and `prokind` the same way, as of
  2026-12-04) and `catalogs.integration.spec.ts` (holds that list to the four servers: a catalog
  of `pg_catalog` that is in no item fails the spec, naming it, so a new catalog of a later major
  is placed when it appears),
  `left-out.ts` (which table is left out and why),
  `read.ts` (the snapshot of the schemas it is given, read in a session already open, read-only
  and at one moment, which it checks with the server first and refuses otherwise, with
  `search_path` and the settings of `PRINT_SETTINGS` pinned so the role's, the database's and the
  server's do not change the text, and JIT compilation off (`RUN_SETTING`); from settings on a
  connection opened and ended there; and the schemas the database has, `readSchemasIn`, which the
  snapshot also records in `schemas`: every one PostgreSQL does not own and bfloo does not, empty
  ones included, as of 2026-11-28; and the references, in `references`.
  `readSnapshot` and `readSnapshotIn` have no every-schema path: the list is their argument; a
  name PostgreSQL owns in it reads nothing; and, since 2026-12-10, each table's `trees` and the
  snapshot's `byteOrder`, `server` and `identities`, and since 2026-12-11 each index's printed
  keys and what they refer to, and since 2026-12-12 each constraint's printed check and foreign
  key equality too: fifteen statements however many tables there are (the twelve of
  a snapshot without them, the byte order's, the identities' first and the printed references',
  both always sent), and a sixteenth and a seventeenth only when an answer brought more ids to
  light; with `options.display`, three more, eighteen, nineteen or twenty in all, as of
  2026-12-24). Only the gate asks for it: its target's snapshot and the replay's snapshot at the
  base, the two it compares across databases, so a gate run makes six statements more than the
  same run without them, and a review none. The cost is honest, not small: the one statement that
  holds the definitions reads every definition of every covered table, a second time (as of
  2026-12-11).
  `display.ts` (`readDisplayPrints`: the definitions a person is shown where two databases differ,
  read in three statements however many tables there are: a `search_path` of `pg_catalog`, the
  schemas that hold an extension, the covered schemas not yet listed and `pg_temp`, set from the
  schemas the read was given (`DISPLAY_PATH`), `DISPLAY` (the default and the generation
  expression of each column, the definition of each constraint and index, the partition key and
  the bound, by the same printing functions as the printed fields), and the pinned path put back;
  `noPrints`; the prints are a table's `display`, never compared and never in the record's own
  fields, as of 2026-12-11) with its cases in `read.integration.spec.ts`,
  `order.ts` (`byBytes`, the byte order names are sorted in, which the diff, the review and the
  references use),
  What a change committed during the read can still do is in `readSnapshotIn`'s doc. Every read of
  a run takes the config's list and bfloo's own namespace beside it (`replay` and the gate's
  target read); the every-schema read of the specs that make schemas of their own is
  `test/snapshot.fixtures.ts`'s (as of 2026-11-28). The snapshot leaves out the built-in list every
  comparison leaves out (bfloo's namespace, the tables and enum types extensions created, the
  migration tools' bookkeeping tables) and records the tables in `leftOut` (as of 2026-11-12). An
  index that
  a primary key, a unique or an exclusion constraint made is left out, as the constraint tells it
  (the constraint keeps the oid of that index, so a diff within one database tells an index
  adopted by `ADD CONSTRAINT ... USING INDEX` from one dropped),
  and so is a partition's attached copy of its parent's index, which is read once on the table
  that declares it (as of 2026-11-12). Those copies, and the constraints PostgreSQL keeps as
  copies of another table's, are not described: each table's oids and names of them are read apart
  (`clonedConstraints`, `clonedIndexes`) and it names the partitioned table it is a partition of
  (`partitionOf`, with the partition's bounds as PostgreSQL prints them), so a diff tells a
  partition attached, detached or with other bounds, not the copies that became a table's own or
  the other way (as of 2026-11-13). A partition whose `DETACH PARTITION ... CONCURRENTLY` is half
  done (`inhdetachpending`) counts as detached. A partitioned table also carries the key it is
  split by (`partitionKey`, `pg_get_partkeydef`), which the SQL of a table added needs (as of
  2026-11-30). It sits after `@bfloo/database`'s
  connection in the flow: `replay` reads one after the base and one after the head, and the gate
  reads its target's, through `commands/gate/target.ts`, both with the display print (as of
  2026-12-11).
- **`replay`**: `constants.ts` (the milliseconds in a minute and a second, the variable the address
  goes in, the output kept, the variables left out), `types.ts` (what a replay is given and gives
  back, and why one stopped as data: `ReplayProblem`, and `Ended`, how a command ended),
  `environment.ts` (the environment the team's commands run in, built from the environment the
  caller says they start from, never from the shell git and docker run with, as of 2026-11-23, and
  the address and password blanked out of their output by `@bfloo/database`'s `hideSecrets`, as of
  2026-11-21), `step.ts` (one command run in a checkout, and a failure told as data: which command,
  where, how it ended, its output; `pipeline/replay-problem.ts` says it in words, as of
  2026-11-21), `failed-at-start.ts` (`failedAtStartWithExit`: whether a problem is the install or
  the migrate command of the start commit ending with an exit code, the one case a replay and its
  caller ask whether the start commit has no migrations yet, as of 2026-12-23), `latest-end.ts` (`latestEndOf`: until when a run that starts now can be going at the
  very most, which its container and its checkouts carry, as of 2026-12-23), `replay.ts`
  (`replayMigrations`: the database checked to hold no tables in the schemas compared, every one
  named in the problem, a migration tool's and an extension's included, as of 2026-11-28, and
  the schemas and enum types it held kept as `Replayed.existed`, so what the migrations made is
  told from what a database given had, as of 2026-12-03; the base and head checked out, the
  team's install and migrate commands run at each, a snapshot read after each, of the schemas
  compared and bfloo's own namespace (the one after the base with the display print where the
  caller asks, `ReplayInput.display`, which only the gate does, as of 2026-12-11); a table in
  another schema, a type, view or function the database holds besides is not looked for; an
  `onStart` the caller gives is told as each commit's run begins, which is how `pipeline` shows a
  step of the checklist for each; the checkouts of a killed run swept first, by
  `lib/worktree.ts`'s `sweepCheckouts`, as of 2026-11-23). A start commit's command that ended
  with an exit code is asked about once through `ReplayInput.firstMigrations` (as of 2026-12-23):
  when the caller answers that the start commit has no migrations yet and the throwaway, read after
  the failure, shows that the failed command made no table in the schemas compared, no enum type
  and none of the schemas the config lists (`madeNothingToCompare` holds a whole run to the same
  rule), the snapshot read then is the start commit's, `onBaseEmpty` tells the caller, the head is
  replayed on the same database and `Replayed.baseTakenAsEmpty` is `true`; a head command that
  then fails with an exit code, a signal or a time limit carries the start commit's failed step
  and exit code (`CommandProblem.baseTakenAsEmpty`); any other case ends as `command`. It sits
  after `snapshot` and before `diff` in the flow: the gate replays the pull request's migrations on
  one throwaway database, at the base and then the head, so only the head's new migrations run on
  the second pass, and compares the two snapshots with `sameDatabase` true; `bfloo review` and
  `bfloo gate` call it, through `pipeline` (as of 2026-11-12). An `AbortSignal` in its input stops
  the running command and ends the replay with its checkouts removed. A `stop` function in its
  input is asked at each step's edge (after each run begins, between the install and migrate
  commands, before each snapshot read), and when it answers `true` the replay ends there as
  `stopped`, a running command let finish and its result not used: `pipeline/replaying.ts` stops it
  when the throwaway's lock is lost (as of 2026-11-28). The two commands pass no
  signal (a `TODO(review)` in `pipeline/replaying.ts`): a signal ends bfloo through `main.ts`
  (whose handlers are set as the program starts, so under `--json` too, as of 2026-12-04), and
  `lib/command.ts` stops the running children as the process ends.
- **`diff`**: `types.ts` (the changes as plain data: an enum type added, removed, renamed or
  moved, an enum label added, removed, renamed, or the kept labels reordered, a table added,
  removed, renamed, moved or of another kind or split by another partition key (across two
  databases only, as of 2026-12-10), a partition attached, detached or with other
  bounds, a column added,
  removed, renamed or changed, a constraint added, removed, renamed, made again or changed, an
  index added, removed, renamed or changed; a constraint made again, or a constraint or an index
  changed, holds the whole object before and after (two oids for one made again under its name),
  and, for a change, the fields that differ; and, across two databases and as of 2026-12-11, a
  column, constraint, index, partition bound or partition key changed also holds `differences`,
  `Difference` items of a `DifferencePart` and a `DifferenceKind` with `before` (the replay) and
  `after` (the target) in words, `Said` being an item not yet placed in a part),
  `same-across.ts` (as of 2026-12-11, the one rule that tells two stored trees the same in two
  databases: `sameAcross` walks each with its own snapshot's names, `identityAcross` for an id,
  a column's name for an attribute number, a decoded constant, and for the arguments of a typed
  row the places of the type's live attributes (the place of a dropped attribute is left out,
  whatever it holds, and a live place the row lacks is a NULL of the attribute's type), and
  compares the two plain values; a tree that cannot be read, an id no name was read for, a number
  of a dropped column, a row with more arguments than its type has attributes, a row of a type
  with no attributes read (not one with none) or a constant `decodeDatum` refuses is a problem, never a guess; `sameStoredAcross` is the one place
  that compares the stored tree of a part on both sides, treating a part one side lacks as
  different without reading the other, and makes the problem of the side that cannot be read into
  the `Unreadable` a comparison ends with, naming the part, the column or none, the table and the
  side, and the `refused` of a constant refused on purpose, with `unreadable`;
  `sameIdentitiesAcross` tells two lists of ids of one catalog the same by identity, and
  `sameColumnNamesAcross` two lists of column numbers by the names of the columns; every rule
  answers `Told`, `same` or `same: false` with the `differences` it names, or a problem, and
  `differsAs` answers a part told by its whole definition; each takes a `shape`
  parameter, the `Shape` that makes the part's `shape` difference (`shapeAcross`) and is called
  only where the part differs, whose `part` every item of the rule is stamped with) with
  `same-across.unit.spec.ts` (hand-made snapshots: what the rule tells the same and the way a
  tree is refused), `compare-refusal.unit.spec.ts` (hand-made snapshots: every part a
  comparison across two databases cannot read, of a column, a partition, a check, a constraint, an
  index or a partition key, what it never reads (the default of a column whose type differs, the
  check of a constraint of another kind, a constraint or an index one side lacks, the expressions
  of a partition key whose strategy or columns differ, the bounds of the partitions of a table
  whose key differs), and two servers of two byte orders, one unknown, or two majors),
  `hand-snapshots.fixtures.ts` (test only: the one-table snapshots those specs build, with the
  parent of a partition and the key of a partitioned table when a spec asks, the facts of a
  composite type with a dropped attribute (`compositeFacts`) and a typed row (`rowOf`)) and
  `same-across.docker.spec.ts`
  (two fresh clusters of one major, whose first objects have one oid in both, which the spec
  holds equal first: a default, a check, a foreign key, an index or a partition key that refers
  to another object is drift; and whose oids it holds apart: a serial column, an enum default and
  a check, a foreign key, an index or a partition key that refers to one object are none; and a
  typed row of a type one cluster dropped an attribute of, which is none),
  `across.fixtures.ts` (test only: `changesAcross`, the changes across two databases for a spec
  that expects the comparison to be made, and `withoutDifferences`, which leaves each change's
  `differences` out for the specs that hold what a stack's migrations change, not how it is told),
  `differences-of.ts` (as of 2026-12-11, `differencesOf`: two stored trees that `sameAcross` told
  different, walked again by the table of nodes (`nodeFieldsOf`) to the leaves that differ, one
  `Said` for each (`distinct` drops a repeat), each position of an id list that differs and each
  argument of a row that differs, as the places a row keeps line up; a
  tree with another tag, or a part it cannot place, gives none, and the part is one `shape` item
  whose sides are the display print) with `differences-of.unit.spec.ts` (hand-built trees),
  `difference-words.ts` (`sideWords`, `columnSides`: how an object is said in a difference: a
  person's own as `schema.name(args)`, an extension's as `name(args) of extension`, a built-in as
  PostgreSQL's, every name as `quoteIdent` writes it, and `uses` where both sides print alike, each
  side as the function with its owner) with `difference-words.unit.spec.ts`, `constant-words.ts`
  (`constantSides`: a decoded constant as the value it prints, for the types it knows, a float in
  the form the server writes it, a text only when both servers are `UTF8` or its bytes are ASCII,
  and no words for another, which the caller makes a `shape`, never its bytes) with
  `constant-words.unit.spec.ts` and `constant-words.integration.spec.ts` (the words of a float
  held against the server's own on every major), and `shape-across.ts` (what a `shape` item holds
  for each part of a table, the display print of the column, the constraint, the index, the key
  or the bound on each side, else the printed field, `shapeAcross`) with
  `shape-across.unit.spec.ts`,
  `columns.ts` (one table's columns compared, matched by attnum or by name, a type, default,
  expression or collation told changed by the ids of its stored form within one database and,
  across two, by what it names: the type by its identity and modifier, the collation by its
  identity, within one database only where a side names one of its own, and across two only where
  one does or the type is the same (two columns of two types that follow their types' collations,
  0 for `ltree` and 100 for `text`, have none to differ by; two of one type that follow different
  ones of it, a domain's, are told as the type's), a default and a generation expression by
  `sameStoredAcross` of their trees, with the
  printed text kept in the change, except in a column whose type differs, where they are told by
  their printed text, as a tree of a constant changes with its type; `diffColumns` gives the
  changes, or, across two, the problem of a part it could not read, said only for a column both
  sides hold; a generation kind and a NOT NULL are
  plain values, and the NOT NULL's validity is compared only while the column stays NOT NULL, a
  NOT NULL added NOT VALID being the change's own fact, `notNullNotValid`, as of 2026-11-25; a
  change whose later column is generated also carries `generation`, its kind, expression and NOT
  NULL as the later snapshot has them, as `fields` lists only what moved and a finding about a
  column that stayed virtual needs them, as of 2026-11-26), `constraints.ts` (one table's
  constraints compared, matched by oid or by name, a field told changed by its stored form in one
  database and, across two and as of 2026-12-10, by what each database says it is
  (`constraint-across.ts`'s `sameConstraintAcross`: the printed definition is shown and never
  compared), the flags (`deferrable`, `deferred`, `enforced`, `validated`) told as fields of
  their own beside it, so a state is never also a `definition` change; `enforced` and `validated`
  are never both told, a constraint being in one of three states; one dropped and added again
  under its name, as a drop and an add, `ALTER COLUMN ... TYPE` (also with the type the column has,
  which Rails' `change_column` writes) or a Prisma model rename does, is one
  `constraint-made-again` when it is the same rule (nothing when PostgreSQL made it again for a
  retyped column, or for a retyped column a foreign key points at, which the column's own change
  tells), else one `constraint-changed` (marked `retyped` for a check made again for a retyped
  column whose only difference is its stored form, which PostgreSQL re-parses for the new type);
  one dropped and added again under another name as the same rule, as Django does to a foreign key
  after a table rename, is one `constraint-made-again` too, each removal pairing with the first
  addition of the same rule in name order; a rename in place (the same oid under another name)
  stays `constraint-renamed`; the three states of a constraint (enforced and validated, NOT VALID,
  NOT ENFORCED) are told as of 2026-11-25. `compare.ts` passes the retyped columns down, their
  attnums by table oid),
  `constraint-across.ts` (as of 2026-12-10, `sameConstraintAcross`: whether a constraint of one
  name is the same in two databases, told as far as the first difference and so read only as far
  as it compares: its kind, columns by name (a check's as a set), whether it is over a period
  (`conperiod`, read from PostgreSQL 18, false before), flags and actions, a foreign key's
  referenced table by identity and referenced columns by name, its operators by identity, a
  check's expression by `sameStoredAcross`, and the index behind a key or an exclusion constraint
  by `sameKeysAcross`, its storage options (`reloptions`) included),
  `index-across.ts` (`sameIndexAcross`: the same for an index, its uniqueness as a value, its
  other parts by `sameKeysAcross`), `index-keys-across.ts` (`sameKeysAcross`: the keys an index
  and the index behind a constraint share, by column name (a 0 stands for an expression, told by
  its place), the access method, operator classes and collations by identity (an operator class
  with its access method), storage options, key options, operator class options as values,
  `NULLS NOT DISTINCT`, `INCLUDE` columns by name, and the expressions and the condition by
  `sameStoredAcross`), `partition-key-across.ts` (as of 2026-12-10, `samePartitionKeyAcross`:
  whether a partitioned table is split by the same key in two databases, told by the same rule as
  an index's keys, the strategy standing for the method: the strategy, the number of parts, each
  part's column by name, operator classes and collations by identity, then the expressions by
  their trees, as far as the first difference, so a key whose strategy or columns differ is drift
  whatever its expressions hold) with `partition-key-across.unit.spec.ts` (hand-made snapshots),
  `indexes.ts` (one table's indexes compared the same way; one dropped and created again under its
  name is no change when it is the same one, else one change of it; across two databases an index
  is the same by what each database says it is (`index-across.ts`, as of 2026-12-10), the printed
  definition shown and never compared), `enums.ts` (the enum types compared, matched by oid
  or by schema and name, their labels by label oid or by text; one change kind per event, as a
  label added, renamed, removed or reordered each means something else to a reviewer. In one
  database a type dropped and made again under its name, as Prisma removes a label, is one kept
  type, its labels compared by text, and the columns moved to it, or to its array type, have not
  changed their type: a snapshot's enum type carries the oid of its array type for that),
  `domains-made-again.ts` (in one database, a domain dropped and made again under its name over
  the same types is the same type to the columns moved to it, told by the snapshots' identities
  and type facts; a composite, a range or a multirange under it is never paired, as what it holds
  is not compared),
  `stored-columns.ts` (as of 2026-12-24, `sameColumnsRead`: whether two stored expressions of one
  database read the same columns, by the numbers in their trees, so a definition whose text is the
  same over another column of that name is told),
  `numbers.ts` (two lists of attnums told the same, as a list or as a
  set), `strings.ts` (two lists of strings, as an index's storage options, told the same),
  `compare.ts` (two snapshots compared: tables matched by oid or by schema and name, the changes
  in a fixed order: the enum types' first, as a type is made before a column uses it, then each
  table's own, including its kind, its partition key (across two databases, told once for every
  table partitioned in both by `samePartitionKeyAcross`, so a key that cannot be read is that
  problem whether the table or one of its partitions is reached first; a key that differs makes
  the bounds of its partitions not told, as the key says it, though a partition attached or
  detached still is), the partition it leaves and the one it joins, or its bounds, its columns,
  its constraints and its indexes; the clones of either snapshot are left out of the constraints
  and indexes compared; the byte order names are sorted in is the snapshot's,
  `snapshot/order.ts`; `diffSnapshots` is overloaded by its option: within one database it gives
  the changes, across two it gives the changes or the problem (`Across`: a definition that cannot
  be read, two servers of two majors, or two servers whose byte orders differ or one of which is
  not known), and a partition's bound is told the same across two by `sameStoredAcross` of its
  trees, the printed bound staying in the change, as of 2026-12-10). It sits after `replay` in the
  flow: the gate reads a snapshot at the base and at the head, then compares them; with both read
  from one database the ids tell a rename from a drop (as of 2026-11-12). Beside them,
  `stack-prisma.integration.spec.ts`, `stack-drizzle.integration.spec.ts`,
  `stack-rails.integration.spec.ts`, `stack-django.integration.spec.ts` and
  `stack-plain-sql.integration.spec.ts` each hold the snapshot and the diff to a schema written the
  way one tool writes it (Prisma Migrate, Drizzle Kit, Active Record, Django's `sqlmigrate`, plain
  SQL migration files; a stack test, `docs/testing/integration.md`).
- **`findings`** (the table of codes, as of 2026-11-23): `registry.ts` (`FINDINGS`, the one
  table of every finding code, in the order of the findings page: what each is about (a table or
  column, an enum type, a constraint, an index), its severity or that the facts decide it
  (`depends`), and whether it is or can be a danger; written `as const`, so the types are read
  from it and no list of codes is written by hand), `types.ts` (a finding as plain data: a stable
  code, a severity of danger, warning or note, the changes it comes from, the facts behind it; a
  `TableFinding` has the table and column, an `EnumFinding` the enum type and neither of those, a
  `ConstraintFinding` the table and the constraint, an `IndexFinding` the table and the index; and
  the types read from the table: `FindingCode`, the four groups of codes, `DangerCode`,
  `DependentCode`),
  `codes.fixtures.ts` (test only: every code as a list at run time, read from the table, for the
  specs that hold a section of the findings page and a link for each:
  `review/findings-docs.unit.spec.ts` and `review/finding-docs.unit.spec.ts`),
  `danger-changes.fixtures.ts` (test only: real changes that give a danger of each of the seven
  codes a file of accepted dangers can name, for `rules.unit.spec.ts` and the acceptance specs),
  `severity.ts` (a code's severity read from the table, `isFindingCode`, and the rules of the
  codes whose severity depends on a fact: a type change by what PostgreSQL does, a constraint or
  an index replaced by whether a rule is enforced, a constraint made again by whether its name
  changed, a virtual column's type change by whether a read can fail, a column dropped or replaced
  by whether it was virtual, a virtual expression changed by whether it is NOT NULL),
  `type-changes.ts` (what PostgreSQL 15 to 18 do when a column's type changes: whether it rewrites the
  table and whether it can fail on a row, for the pairs measured, else unknown; and, as of
  2026-12-20, `narrowingOf`, what a narrowing pair comes to for the count of the rows that do not
  fit, held by a spec to every pair that can lose data, and `narrowingOfFacts`, which reads the
  pair from a finding's facts), `new-columns.ts`
  (the columns a diff adds with nothing to fill them, which a new foreign key or unique key over
  only them cannot be broken by, assuming the migration does not fill them first, which the diff
  cannot see, as of 2026-11-13), `dropped-with.ts` (the constraints and indexes PostgreSQL drops
  with a column or table the same diff drops, which tell no finding of their own: the finding of
  the drop holds their changes, as of 2026-11-30), `constraint-rules.ts` (a
  constraint added (a note when NOT VALID or NOT ENFORCED, the latter even over only new columns,
  as no new row is checked either), removed, changed in when it is checked or replaced (a rule
  replaced by a NOT ENFORCED one is a note, as by a NOT VALID one), or made again as the same rule
  (a warning under two names, for the wait a drop and an add causes: PostgreSQL checks its rows or
  builds its index again; a note under one name, which may be PostgreSQL making it again by itself
  with no wait, as a column set to the type it has does, and says the wait as a condition; none
  for a NOT VALID or NOT ENFORCED foreign key or check). A constraint is in one of three states
  (enforced and valid, enforced and NOT VALID, NOT ENFORCED), and one table, `STATE_MOVES`, says
  what a move from one state to another is: `constraint-validated`, `constraint-not-valid`,
  `constraint-not-enforced` (a note), `constraint-enforced` (a warning, as every row is checked),
  as of 2026-11-26; a change marked `retyped` is a `constraint-retyped` note of its own, not a
  replaced rule; a rename in place is no finding; whether a unique key added over only new columns
  treats NULLs as equal is asked of `findingsOf`'s caller, which reads it from the head's index
  behind the key, never from the definition's text, as of 2026-12-11),
  `index-rules.ts` (an index added, removed, made INVALID
  or replaced), `rules.ts` (`findingsOf`: a table or column dropped, a column replaced (a danger,
  but a warning or a note for a virtual generated column, which stores no data), a NOT NULL added
  (on an existing column, or on a column added with no default or identity to fill it, a generation
  expression filling nothing; told as the note `not-null-added-not-valid` when added NOT VALID, and
  a NOT NULL validated later as the warning `not-null-validated`), a type changed (a virtual
  column's is never `type-changed-unknown`: a note, or a warning where a later read can fail), a
  rename or a move to another schema, identity or generation added or removed, a virtual column's
  expression changed (`generated-changed`; a stored column's is not told yet), a default taken away,
  as of 2026-11-26; an enum label removed or renamed, an enum type renamed or moved, labels
  reordered; a partition attached, detached or with other bounds; the constraint and index rules
  above. None of the constraint, index or partition findings is a danger, as of 2026-11-13). It sits
  after `diff` in the flow: replay the migrations, read a snapshot, compare, then tell the
  destructive and risky steps (as of 2026-11-12).
  **Adding a finding: the files to touch** (as of 2026-11-23; found by adding a pretend danger to
  the table and listing what the compiler and the specs refused, then undoing it). The compiler
  names the first group and the specs the second; a danger adds the third.
  1. A row in `findings/registry.ts`; the rule that makes the finding (`rules.ts`,
     `constraint-rules.ts` or `index-rules.ts`), and where its severity depends on a fact, its
     rule in `findings/severity.ts`, its rows in `findings/registry.unit.spec.ts` and its words in
     `findings-docs.unit.spec.ts`.
  2. By the compiler, a `Record` over every code: its sentence in `review/finding-words.ts` (or
     `constraint-finding-words.ts`, `index-finding-words.ts`), its parts in `report/finding-parts.ts`
     (or `constraint-finding-parts.ts`, `index-finding-parts.ts`), its finding in
     `review/review.fixtures.ts`, its row in `findings/severity.unit.spec.ts` and its parts in
     `report/finding-parts.unit.spec.ts`.
  3. By the specs: its section of `manual/cli/findings.md` (with its `- Severity:` line) and its line in the
     "All findings" contents, in the order of the sections and with the same severity, the
     counts in `findings/registry.unit.spec.ts` (the total and each group's). The specs that run over every code
     (`FINDING_CODES`) read the table, so they need no edit.
  4. A danger only: its keys in `acceptance/constants.ts` (`DANGER_KEYS`, the compiler), its
     finding and values in `acceptance/match.fixtures.ts` (the compiler), its row of the table in
     `manual/cli/accepted-dangers.md` (`accepted-dangers-docs.unit.spec.ts`) and a real change in
     `findings/danger-changes.fixtures.ts` (`acceptance/real-findings.unit.spec.ts`); a key an
     entry never had adds to `EntryKey` and `KEY_TEXT`, which the compiler holds to each other.
- **`review`**: what a record and its JSON are built from, and nothing that shows one (as of
  2026-11-23: it draws no text, imports no `output`, `report` or `@bfloo/terminal`, so a program
  that only builds and reads records, such as the delivery worker later, can take it whole), in
  the order the work flows: `constants.ts` (the record's format version, the severities that fail
  the check, the longest definition a sentence shows, the phases the SQL of the changes runs in
  and the line a change that cannot be written gets),
  `finding-docs.ts` (`findingDocs`: a finding's
  link, the findings page of the manual at the version that made the record, as of 2026-12-07,
  and the finding's code as the anchor), `types.ts` (the review record as
  plain data, JSON underneath: the pull request's base and head, the database checked, the
  changes, the findings, each with its `sentence` and `docs` and how it was accepted, or `null`
  (`RecordFinding`; `AcceptedWay`), what
  the snapshots left out, what the snapshot checks and does not check (`checked` and `notChecked`,
  the names of `SNAPSHOT_CHECKED` and `SNAPSHOT_NOT_CHECKED`, as of 2026-12-04), the counts per
  severity and how many were accepted (`RecordCounts`) and the outcome; the gate's input, record
  and outcome: `GateInput`, `GateRecord`, `GateOutcome`; its fields are camelCase; and the forms
  a change's column, constraint, foreign key's reference and index take in the JSON record:
  `ColumnRecord`, `ConstraintRecord`, `ReferenceRecord`, `IndexRecord`), `record.ts`
  (`reviewRecordOf`: the record built, both left-out lists merged, each finding given its sentence
  and link: the one place the words of a finding are made, which the comment and the terminal
  text read; and the dangers the file accepts, each finding saying so itself with how it matched
  (`match`), its entry's path, line, reason, whether it is new and, for a final-type match, the
  entry's `from`, and the database the run checked, as of 2026-11-23;
  `countsOf`, the counts including how many were accepted, which the gate's record reuses),
  `schemas.ts` (`schemasOf`: which schemas a run compared (the listed ones some database has),
  which the databases it read have and it did not compare, and which listed ones none has
  (`notFound`), the record's `schemas`, as of 2026-11-28 and 2026-11-30; `listedOf`, the listed
  ones whole, for the texts, which show them all),
  `references.ts` (`recordReferencesOf`: the head's references in the record's shape, `added` true or
  false in a review and `null` in a gate, as of 2026-11-28), `record-json.ts`
  (`recordJson`: either record as the JSON document of `--json` and `--record`, every key at
  every depth in snake_case, `formatVersion` as `format_version`, values untouched but for a
  change's column, constraint and index, written as `ColumnRecord`, `ConstraintRecord`,
  `ReferenceRecord` and `IndexRecord` of `types.ts` with their columns by name and no ids, column
  numbers or stored trees, and a rename without its `oid` or `attnum`; the record's format version
  stays 1, as of 2026-11-19), `inline-code.ts` (what a team wrote, in a code span nothing can break
  out of), `names.ts` (a table, column or enum type as the comment names it,
  without `public.`), `finding-words.ts` (a sentence for every finding code; the constraint and
  index findings' sentences are in `constraint-finding-words.ts` and `index-finding-words.ts`, and
  the finding's facts are read by `finding-facts.ts`),
  `constraint-words.ts` (a constraint kind as a noun, and why a constraint's stored form or an
  index's differs, which both a change's parts and a finding's sentence tell),
  `shown-definition.ts` (a definition or a partition bound, cut to `DEFINITION_MAX_CHARS` for a
  finding's sentence, or as plain text for the tree), `finding-marks.ts` (`Marks`, how the words of
  a finding or a change show what a team wrote, and `CODE_MARKS`, every name in a code span, for the
  sentence and the comment; the terminal's plain text is `report/plain-marks.ts`'s), `gate-record.ts`
  (`gateRecordOf`: the review record's fields plus the gate's environment, the target's drift, the
  danger findings the file accepts and those `--accept-danger` lets through, each saying which, and
  its own outcome, `blocked` or `passed`, and, as of 2026-12-10, each finding's `rows`
  (`GateFinding`), what the gate counted for it, given by the finding's place among the findings;
  the records only gained fields, so their format version stays 1). The equivalent SQL of each
  change (as of 2026-11-30), which the Bfloo CLI writes
  itself as it never sees the migrations' statements, is made by `change-sql.ts` (`changeSql`: the
  statements of one change, each piece with the phase it runs in, `SQL_PHASES` of `constants.ts`;
  `inRunningOrder`), one file for each kind of object, `table-sql.ts` (tables and partitions),
  `column-sql.ts` (columns), `constraint-sql.ts` (constraints and indexes) and `enum-sql.ts` (enum
  types, with the type made again for a label dropped or the labels reordered), with
  `column-definition.ts` (a column as `CREATE TABLE` and `ADD COLUMN` write it, `serial` for what
  `serial` makes), `table-order.ts` (a table after its parent, a table dropped after what depends on
  it), `sql-steps.ts` (a step, the comment line for what cannot be written, the lookups in the later
  snapshot, the PostgreSQL major of the replay), which write a name with `lib/sql-names.ts`;
  `record.ts`
  gives each change of the record, and each change of a finding, its `sql`, written from the two
  snapshots the run diffed (`ReviewInput.snapshots`, which `pipeline/judge.ts` gives), and
  `sql-script.ts` (`sqlScript`) puts the statements of many changes in the order that runs, which
  the diff's order, by table and name, does not always (a foreign key dropped after the table it
  points at); `sqlScriptLines` gives each line the place of the change that wrote it, and
  `recordScript` the script of a whole record, which the pull request comment's Equivalent SQL
  draws (as of 2026-11-30); `review/change-sql.integration.spec.ts` runs the SQL of every kind on 15 to 18 and
  finds the head's snapshot (`docs/testing/integration.md`). `sql.fixtures.ts` (test only) builds
  the tables, enum types and contexts of the SQL specs. It sits after `findings` in the flow:
  replay the migrations, read a snapshot, compare, tell the risky steps, then record the run; the
  comment is rendered from the record by
  `report/comment.ts` (as of 2026-11-22; before that `review/comment.ts`), and the changes' and
  drift's words and parts, the marks of the terminal and the left-out tables' words, which were
  here until 2026-11-23, are in `report`. `review.fixtures.ts` (test only) builds changes,
  findings and records for the specs of both areas. The version of bfloo is an input, as
  `program` is not imported.
- **The GitHub Action** (as of 2026-11-12), outside `packages/cli/src`: `action.yml` at the root
  (a composite action: build bfloo, start a throwaway PostgreSQL only when its `engine-image`
  input names an image (else the Bfloo CLI starts its own, of the major it replays on), run
  `bfloo review` (with `--engine-version` from its `engine-version` input), write the
  job summary, keep one PR comment up to date, remove the database, fail the job on a danger nothing accepts, `--db` from its
  `database` input; a review the CLI wrote no comment for (a wrong call, no config or a config with
  problems, a crash) gets the form of a review that could not run, as of 2026-11-30: the marker, the grey banner, a
  sentence naming its step, a link to the run and the end of stderr in a dropdown, a password of an
  address in it masked as the CLI masks it; the banner, built once by the first step,
  `Read the release the Action is at`, from `github.action_repository` and `github.action_ref` (this
  repository's release tag, or the release whose tag names a full hash, read with
  `git ls-remote --tags`, as of 2026-12-07; else main), which also outputs the release's version,
  empty for any other ref or another repository: the build step passes it as
  `--version` (through the CLI's own `build` script, `bun run --cwd packages/cli build --version`),
  so a release's CLI is stamped with its version; and the last
  step before the outcome's, `Replace a stale comment`, which runs after a failure but not when the
  run was cancelled (a newer run may have posted already), on a pull request of
  the repository with `comment` true, replaces the earlier comment, or posts one, when this run
  posted none, naming the step before the review that failed; which comment is this run's is
  chosen by the second step, `Choose the comment of this run`, from the `working-directory` and
  `database` inputs alone: the comment's first line, `COMMENT_MARKER` with the two before its end,
  which the Action puts in the place of the CLI's and finds an earlier comment by, whole, as of
  2026-12-04),
  self-tested by `.github/workflows/action.yml` (its runs name no image, so each uses the Bfloo
  CLI's own throwaway, one with `engine-version: '17'`; as of 2026-11-25) and documented in `manual/cli/github-action.md`.
  `packages/verify` holds it to the workflow-safety rules (`workflow-safety.ts`: pinned actions,
  no script injection; every GitHub Actions file passes them, a workflow found by its name in
  either spelling, `.yml` or `.yaml`, and a `.yaml` one refused: the repository spells it `.yml`)
  and runs its shell steps under
  bash with stand-ins (`action.integration.spec.ts`); `dependabot.integration.spec.ts` holds that
  Dependabot watches the Docker images the test harness pins and leaves their majors to a
  decision (as of 2026-11-28).
- **`rows`**: the rows of the target that a gate's findings name, counted (as of 2026-12-11), in
  the order the work flows: `constants.ts` (the rows the query to copy lists, the default time
  limit of all the counts and its range, how long a count waits for a lock, how often the watcher
  asks), `types.ts` (`RowQuestion`: what one finding asks, under the target's names: the NULLs of a
  column, every row of a table, or the duplicates of a new unique key over columns, expressions
  and a condition, as of 2026-12-11; and, as of 2026-12-12, what a drop loses: the values a
  dropped column holds, every row of a dropped table, each with the partitions the count leaves
  out and, once read, how it is read, `DropReading`: `FROM ONLY` the table, or over its
  partitions; and the rows a new check refuses, `CheckQuestion`, with its print, what it refers
  to, the columns it reads and the name its table is read under, and, once the catalog has said
  how the table is read, `CheckReading`: through the table, `FROM ONLY` it, or over its
  partitions or tables, as of 2026-12-12; and the rows a new foreign key refuses,
  `ForeignKeyQuestion`, with its key's columns, its match, the table it points at, which the
  change may add (`ForeignKeyTarget`), and the equality of each column, and, once the catalog has
  said how both tables are read, which of them is read `ONLY` and under which collations),
  `question-guards.ts` (as of 2026-12-12:
  `isDropQuestion` and `isDroppedTable`, each kind of drop told by a required tag, never by a
  field that happens to be there, and `isCheckQuestion`, `isForeignKeyQuestion` and
  `isReferringQuestion`, a check, a foreign key, and a key, a check or a foreign key whose prints
  the target is asked about, told by their tags the same way),
  `table-name.ts` (a table as one key and as a name, as of 2026-12-12), `questions.ts` (pure: `questionsOf`, a question for each finding a count settles, a rename or
  move walked back through the diff's `table-renamed`, `table-moved` and `column-renamed` to the
  deployed commit's names, which are the target's when there is no drift; a key's columns,
  operator classes, collations, expressions, condition and NULL rule read from the head's
  snapshot, with the objects its prints refer to and the columns they read (`lib/node-tree`'s
  `columnsReadBy`), and the reason a key is not asked: a new column, a column its expression or
  condition reads that the change renames, or what the head's identities could not name or the
  trees could not be read; and, as of 2026-12-12, the drop questions: a dropped column by its own
  name and a dropped table by its own, neither walked back through a rename of its name, a
  virtual column skipped, and the partitions a count leaves out, those the change detaches and,
  for a column, those it drops as tables of their own; and, as of 2026-12-12, the check
  questions: a check added, validated or enforced, by the head's print of it and the columns its
  stored tree reads, under the head's name of its table, with the reasons it is not asked, a new
  column, a renamed one, a column given another type or generation expression, or a tree that
  could not be trusted; and the foreign key questions, as of 2026-12-12: a key added, validated or
  enforced, by the columns of both tables walked back through renames, the equality operator of
  each column found among the key's printed references, and the table it points at, a table the
  change adds, or one the gate does not compare, read by the head's names; and, as of
  2026-12-12, a unique key, a primary key, a check or a foreign key whose rule the change
  replaces, asked as one added when its new rule is validated and enforced), `sql.ts` (pure: one
  scan per table for all
  its NULL questions, one per key for its duplicates, one per check for the rows whose print is
  false and one per foreign key for the rows whose key matches no referenced row (as of
  2026-12-12), each under a pinned search path with the
  key's expressions and condition guarded by `CASE`, `FROM ONLY` a plain table for a key and for a
  leaf, as of 2026-12-11, and the query a person copies, which always pins the path first; as of
  2026-12-12, a value counted as `IS DISTINCT FROM NULL`, so a composite of NULL fields is one, a
  plain table's drop read `FROM ONLY`, and a partitioned table's drop listed through the table;
  a check's table read `AS` the head's name of it, which its print has for the whole row; and, as
  of 2026-12-20, the values a narrower type would not fit, counted in the table's own scan, under
  the pinned path, as `q<n>` for the rows that fail and `q<n>_changed` for those it changes
  without failing), `fitting-sql.ts` (pure, as of 2026-12-20: for each kind of pair
  `findings/type-changes.ts`'s `narrowingOf` gives, a range, a text made an integer, a length and
  a precision with its scale, the test that says a value fails the conversion and the one that
  says it changes without failing, written with PostgreSQL's own functions and an exact bound, and
  `canChange`, whether a pair can change a value at all; `questions.ts`'s `notFittingQuestionOf`
  asks for them and `rows-block.ts` of `commands/gate` words them), `checked-again.ts` (pure, as of
  2026-12-20: `checkedAgainOf`, what PostgreSQL tries again over the converted values of a
  narrower type, read from the head's snapshot alone, never from a row: the keys, exclusion
  constraints, validated checks and foreign keys (of the table, and of any table that points at the
  column) and the indexes whose key, expression or condition holds or reads the column, in the
  table's partitions at any depth too, without what the same change adds or replaces; and, among
  them, the checks and indexes whose arithmetic with the column comes out in a narrower integer than
  the column had, which can overflow; it is carried on the question and in `CountedRows`, never in
  the record or the verdict) and `trusted-tree.ts` (`trustedTreeOf`, a stored tree taken only when
  every id in it is named by the head's identities, which `questions.ts` and `checked-again.ts`
  share), `printed-text.ts` (`mayBeSent`, pure, as of 2026-12-24: whether a text PostgreSQL printed,
  a check's expression or a key's expression or condition, is one expression that may be sent to
  the target: read as PostgreSQL's scanner reads it, with balanced brackets, no `;`, comment,
  query word, parameter or character PostgreSQL never prints outside quotes, and every function,
  operator, type and collation it names one the stored tree refers to; a text it refuses is a
  question not asked, as an unreadable tree is, in `questions.ts`),
  `rights.ts` (one query of the
  catalog before any count: the tables and columns the target has, each column a question reads,
  a key's own, those its expressions and condition read and, as of 2026-12-12, those a check
  reads and, for a foreign key, its own columns and the referenced columns of the table it points
  at, with their collations, what the role may read, whether row
  security applies, each table's estimated size, its kind and whether a foreign table is among its
  partitions or children at any depth, whether a plain table has children and, as of 2026-12-20,
  whether the target has `pg_input_is_valid` (PostgreSQL 16 and later, found by its signature)
  and its major, which a count of a text made an integer needs: where it is lacking the count is
  `no_safe_test`), `leaves.ts` (a
  second query of the catalog, only when a question of NULLs or of every row is about a table with
  a foreign descendant, as of 2026-12-11, or a question of a drop is about a partitioned table, as
  of 2026-12-12: the table's local tables, itself and its partitions and children at any depth,
  each with the role's rights on it, row security and size, and whether its detach is pending
  (read only for a dropped table, which loses such a partition with it; a dropped column does not),
  which are read one by one and summed so that no foreign table is ever read; a check on such a
  table is read the same way, as of 2026-12-12, each leaf with the role's right on every column
  the check reads),
  `same-on-target.ts` (one query of the catalog before a count of duplicates, of a check that
  refers to something or of a foreign key (its equality operators), as of 2026-12-12: each key
  place's operator class and collation found on the target by its identity, the class's input type, and whether its equality is the default
  btree class's, and every function, operator, type and collation a print, a key's or a check's,
  refers to found by its signature, with its candidates compared as a set and, as of 2026-12-23,
  whether a function (or an operator's function) is volatile and PostgreSQL's own or an
  extension's, which a count does not run), `not-counted.ts`
  (pure: a read that gave no rows as the reason a count was not made, and a scan that failed on a
  row as the SQLSTATE alone, never the server's message, a check's too as of 2026-12-12),
  `finding-rows.ts` (pure: a question's `FindingRows`, counted or not, with `changed` beside the
  count as of 2026-12-20, and its `sequenceValue`, null but for a counted identity column whose
  sequence is outside the new type), `fails-migration.ts`
  (pure: whether a finding's count says the migration fails, which the gate's verdict reads, as
  of 2026-12-18; a `sequenceValue` fails it whatever `count` is, as of 2026-12-20), `answer.ts`
  (what one question came to, and a scan's row read as numbers, `orphanAnswerOf` for a foreign
  key's, with the table it points at as `referenced`, as of 2026-12-12, and, as of 2026-12-20, the
  rows changed without failing, `changed`, beside the count), `leaf-sum.ts` (the count of a
  question over its leaves, summed, `changed` too: which leaves it has and may be read, a partition
  of a table the gate does not compare, `partition_not_compared`, the sum and the partitions
  counted, as of 2026-12-12), `label-columns.ts` (as of 2026-12-18: one query of the catalog,
  just before the scans, for the columns of the target that hold the enum type of a label the change
  removes, through arrays and domains, and inside a range or a composite, with what the role may
  read of each, the root of a partition, a pending detach and the table's size; read apart from
  `rights.ts`, as a label names a type and no table) and `label-sum.ts` (as of 2026-12-18: what a
  label's question comes to: the first reason that applies, a column in a schema the gate does not
  compare, a nested one, no column at all, or none the change keeps, a column that may not be
  read, then the tables to scan, each once for every label that reads it, and the sum of their
  counts, each row once, by column, by partitioned table's root, with the query to copy that lists
  the tables that hold the label), `identity-sequence.ts` (as of 2026-12-20: for a question of a
  narrower integer on a column that is an identity in the deployed and in the head snapshot, one
  query of the catalog, just before the scans, for the sequence the column owns and whether the
  role may read it, then one read of the sequence's own last value as text, never through
  `pg_sequence_last_value` or `pg_sequences`, which give NULL for a sequence nothing was taken from;
  `readSequences` gives the values outside the new type's range, which `count.ts` puts on the
  count as `sequenceValue`, and a sequence the role may not read is `no_read_right`; `sequenceSide`
  and `sequenceSetting` say which way a value is outside and which way it is set, for
  `rows-block.ts` and `report.ts`) and `count.ts` (`countRows`: one session of `@bfloo/database`'s
  `connection/watched.ts`, the rights first, then the leaves of a table with a foreign
  descendant, then how each key compares, then, as of 2026-12-20, the sequences of identity
  columns whose type narrows, then the scans, the smallest table first, inside one
  time budget; every failure a value, the server's words for a failed count kept apart from the
  record, and the leaf a count is owed to kept apart too; as of 2026-12-20, a text made an
  integer on a target with no `pg_input_is_valid` is `no_safe_test`; as of 2026-12-12, the tables the gate
  compares as an input (`compared`), a plain table's drop with children read in a scan of its own
  `FROM ONLY`, and the queries a drop's count gives; and, as of 2026-12-12, one scan for each
  check, a check on a table with a foreign descendant summed over its local tables, which says
  how many it summed, `partitions` or `tables`; and, as of 2026-12-12, one scan for each foreign
  key, never shared, with the table it points at and whether the change adds it told apart
  (`referenced`), for the line of the gate to name). Its specs run the counts on every major
  (`count.integration.spec.ts`, the duplicates of a key and the drops included, and
  `questions.integration.spec.ts`, the questions read from two real snapshots) and through
  PgBouncer (`count-pooler.docker.spec.ts`); `rows.fixtures.ts` is test only.
- **`lib/command.ts`**: a shell command run in a folder with a given environment, its combined
  output kept to the last bytes, the command and its children stopped at a time limit, when an
  `AbortSignal` aborts and when bfloo ends; a process that leaves the group is abandoned, not
  stopped. **`lib/process.ts`**: whether a run of bfloo is over (`isOver`), the one rule every sweep
  of what a killed run left asks (as of 2026-12-23). A process's id means something only in its own
  place (`processPlace`: this start of the machine and, on Linux, the PID namespace, hashed), so
  what a run leaves carries its mark (`ownMark`: the place, the id and the latest end), and it is
  over when its process is gone from the sweep's own place (`isRunning`) or its latest end has
  passed. A sweep never takes a run in another container or on another machine for one that is
  gone. It also says which user bfloo runs as (`currentUser`, as of 2026-12-24), for what is used
  or removed only when it is that user's.
  **`lib/programs.ts`** (as of 2026-12-24): where git and docker are (`programPath`), looked for on
  the PATH the first time each is run and kept for the rest of the run, so no program that turns up
  on the PATH after the team's commands ran is taken for one of them.
  **`lib/worktree.ts`**: commits checked out as git worktrees in a temporary folder
  (`worktrees-of-<place>-<process id>-<end>-…`) for the length of one piece of work, and removed
  after it whether it worked or threw (a signal ends the process first); and `sweepCheckouts`,
  which removes from the repository and the disk the checkouts this repository lists in such a
  folder of the temporary one for a run that is over, at the start of a replay, touching no other
  worktree (as of 2026-11-23); it never runs `git worktree prune`, which forgets every worktree
  whose folder can't be seen from here (as of 2026-12-23); git is run through `lib/git.ts`.
  **`lib/docker.ts`**: `docker` run as a program with an argument list (no shell, so no argument is
  read as anything else), its output kept to the end, stopped at a time limit, and told apart
  when there is no `docker` on the PATH or its daemon isn't running; a secret goes in the
  environment (`--env NAME`), never in an argument, which the list of processes shows
  (as of 2026-11-12).
- **`test`**, test only: the fixtures shared across folders, such as `stacks.fixtures.ts`
  (what every stack's spec shares: a stack's SQL read as text, and a listing of what a database
  holds, made from the catalog and from a snapshot), `snapshot.fixtures.ts` (the snapshot of every
  schema a test's database has, for the specs that make schemas of their own; a run never reads
  every schema), `server-version.fixtures.ts`
  (the version of the run's server for the command specs, masked out of their expected texts),
  `lock.fixtures.ts` (`alwaysHeld`, a stand-in for `takeLock` that holds the lock on a made-up
  address for `judge.unit.spec.ts`, as of 2026-11-28),
  `supabase.fixtures.ts` with `supabase-image.unit.spec.ts` (the image the harness's
  `supabase.Dockerfile` pins, read from it, and the migrations of a platform project that the
  Supabase spec replays on that image and the review command's integration spec on the plain one,
  on every major), `role.fixtures.ts` (a script a migrate command runs to write down the role it
  ran as, for the Supabase spec), `pooler.fixtures.ts` with `pooler-image.unit.spec.ts` and
  `pooler.docker.spec.ts` (`startPooler`: a PostgreSQL and a PgBouncer on a Docker network of their
  own, labelled with the run and removed however the test ends, and what a killed run left swept by
  the process's first start, which the lock's specs in
  `pipeline/pooler-lock.docker.spec.ts`, `commands/review/pooler.docker.spec.ts` and the count's
  `rows/count-pooler.docker.spec.ts` run through;
  the PgBouncer image is read from the harness's `pgbouncer.Dockerfile`; as of 2026-11-28),
  `lock-holder.fixtures.ts` (a program that holds the lock until it is killed, for the spec that
  kills a holder), and
  `node-trees.fixtures.ts` with `node-trees.unit.spec.ts` (`onServer`: a node tree written on 16
  rewritten to read on another major and turned into the string `bfloo review` compares, for the
  specs that pin stored forms through the snapshot; the walk's own form is pinned by hand in
  `snapshot/trees.unit.spec.ts`, not here; and `parsedForms`, the forms in a value read as the
  structures they are, for a form that holds an id a run decides). A stack's two SQL files, its schema at a
  pull request's base and its migration, are in `test/stacks/<tool>/` (folders `prisma/`,
  `drizzle/`, `rails/`, `django/` and `plain-sql/`, each with `base.sql` and `migration.sql`, as of 2026-11-12).
- **`lib/yaml`**: `constants.ts` (the depth limit), `refusals.ts` (what is never read), `keys.ts`
  (where each key is written), `yaml-errors.ts` (the `yaml` package's error codes said in our
  words, as of 2026-11-21), `read.ts` (the reading), `write.ts` (a value as text, with comments).
- **`lib/node-tree`** (as of 2026-12-10): the stored form of an expression, which PostgreSQL keeps
  as text (`pg_node_tree`: `pg_attrdef.adbin`, `pg_constraint.conbin`, `pg_index.indexprs` and
  `indpred`, `pg_class.relpartbound`, `pg_partitioned_table.partexprs`), and knows nothing of
  bfloo; the snapshot reads each stored expression with it (`snapshot/trees.ts`). In the order the work flows: `constants.ts` (the depths it reads),
  `types.ts` (a parsed tree, the kind of each field, the table, what a normalized tree is made
  of, the keys a caller gives, why a key refuses a value on purpose (`KeyRefusal`), and what the
  key of a row's arguments answers: every place, or the live ones with the type of each live
  attribute), `parse.ts` (`parseNodeTree`: the text read as `outfuncs.c`
  writes it and `pg_strtok` cuts it, bytes taken modulo 256 so an x86 server's `-1` and an ARM
  server's `255` read alike, a problem and never a throw for a text that is no tree),
  `fields.ts` (`nodeFieldsOf`: for each of PostgreSQL 15, 16, 17 and 18 every node a stored
  expression can hold, each field with its kind: a plain value, ignored, a child, a column, a
  constant's bytes, a field number, the arguments of a typed row (read with the row's type), an id
  of a catalog or a list of ids; written from that major's
  `primnodes.h` and `parsenodes.h`, with `leftOutOf` listing the nodes of those headers it leaves
  out and why, and `NODE_TREE_MAJORS`, the one list of the majors), `normalize.ts`
  (`normalizeTree`: the walk, which asks the caller's keys what an id, a column, a constant, a
  field number and the places of a row's arguments mean, drops what is ignored, leaves out the
  places of a row the key says are dropped attributes, fills the live places a row lacks and
  reads a NULL written for a live place (a NULL constant, or one inside casts) as the same record,
  `{ nullOf }` the attribute's type, and refuses a node or field the table lacks, carrying out
  beside a key's problem the `refused` that key gave, if it did;
  `sameNormalized`), `guards.ts` (`isList` and `isRecord`: what a normalized value is, told at run
  time, as of 2026-12-11, for the walk and for the comparison across two databases that reads
  what it made), `columns-read.ts` (`columnsReadBy`: the columns of the table a stored tree
  reads, by attribute number, whether it reads the whole row, never a column of an outer query;
  the `rows` area asks it, as of 2026-12-11) and `find-nodes.ts` (as of 2026-12-20: the nodes of
  given tags in a tree at any depth, found without recursion, a node's whole-number field, its
  arguments and the values it holds directly, which `columns-read.ts` and the `rows` area's
  `checked-again.ts` share). Test only: `header-fields.fixtures.ts` (the fields
  and C types of every
  node struct of those headers, generated by `packages/cli/scripts/node-fields-from-headers.ts`
  from headers fetched by hand at the commits it records, which no check regenerates; its
  script says how a new major is added and `scripts/header-structs.ts` is its parsing, held by
  `src/test/header-structs.unit.spec.ts`; `fields.unit.spec.ts` holds each table and its nodes
  left out to the fixtures) and `coverage.fixtures.ts` with
  `coverage.integration.spec.ts` (every node of a major's table made in a real server of each
  major and read back).
- **`lib/sql-names.ts`** and **`lib/sql-keywords.ts`** (as of 2026-12-11): a name as PostgreSQL's
  `quote_ident` writes it (`quoteIdent`), a schema-qualified name (`qualified`) and a string
  literal (`literal`; `escapedLiteral`, an escape string that reads the same on every server,
  as of 2026-12-11; and `portableLiteral`, the plain one where that reads the same everywhere and
  the escape string where not, as of 2026-12-24), which `review` and `rows` write SQL with and
  `diff` tells differences with; the keywords `quote_ident` quotes are a list held against
  `pg_get_keywords()` on 15 to 18 (`sql-keywords.integration.spec.ts`).
- **`lib/sql-on-one-line.ts`**: a definition PostgreSQL printed on several lines
  (a generated column's `CASE`, from `pg_get_expr`) put on one (`sqlOnOneLine`): each run of blank
  space outside a quoted string or name becomes one space, and inside quotes nothing changes. The
  terminal's tree shows every printed default, expression and definition through it
  (`report/plain-marks.ts`, the marks `printed` and `definition`); the comment keeps its own form.
- **`lib/utils`**, one topic a file: `constants.ts` (their settings), `english.ts` (text written as
  a sentence is), `mapping.ts` (a value read from a file that is a mapping), `nearest.ts` (what a
  mistyped word meant), `nodes.ts` (every value of a document with its path).

## What each area may import

The table is in `packages/cli/eslint.config.js`, and `bfloo/area-imports` holds it. `import type`
keeps to the areas, but is free of the modules column.

| Area                     | May import                                                                                                                                                                     | Runtime modules                                                                                                                  |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `lib/utils`              | nothing                                                                                                                                                                        |                                                                                                                                  |
| `lib/problems.ts`        | nothing                                                                                                                                                                        |                                                                                                                                  |
| `lib/yaml`               | lib/problems.ts, lib/utils                                                                                                                                                     | `@bfloo/words`, `yaml`                                                                                                           |
| `lib/node-tree`          | nothing                                                                                                                                                                        |                                                                                                                                  |
| `lib/sql-names.ts`       | lib/sql-keywords.ts                                                                                                                                                            |                                                                                                                                  |
| `lib/sql-keywords.ts`    | nothing                                                                                                                                                                        |                                                                                                                                  |
| `lib/sql-on-one-line.ts` | nothing                                                                                                                                                                        |                                                                                                                                  |
| `lib/programs.ts`        | nothing                                                                                                                                                                        | `@bfloo/error-code`, `node:fs`, `node:path`                                                                                      |
| `lib/git.ts`             | lib/programs.ts                                                                                                                                                                | `@bfloo/error-code`, `node:child_process`, `node:fs`, `node:path`                                                                |
| `lib/command.ts`         | nothing                                                                                                                                                                        | `node:child_process`, `node:process`                                                                                             |
| `lib/docker.ts`          | lib/programs.ts                                                                                                                                                                | `node:child_process`                                                                                                             |
| `lib/process.ts`         | nothing                                                                                                                                                                        | `node:process`                                                                                                                   |
| `lib/worktree.ts`        | lib/git.ts, lib/process.ts                                                                                                                                                     | `node:fs`, `node:os`, `node:path`, `node:process`                                                                                |
| `output`                 | lib/problems.ts                                                                                                                                                                | `@bfloo/terminal`, `@bfloo/words`                                                                                                |
| `version`                | nothing                                                                                                                                                                        |                                                                                                                                  |
| `version/version.ts`     | nothing                                                                                                                                                                        |                                                                                                                                  |
| `manual`                 | version                                                                                                                                                                        |                                                                                                                                  |
| `manual/folder.ts`       | manual, version/version.ts                                                                                                                                                     |                                                                                                                                  |
| `config`                 | manual, version/version.ts, output, lib/yaml, lib/problems.ts, lib/utils, snapshot                                                                                             | `@bfloo/database`, `@bfloo/words`, `zod`                                                                                         |
| `acceptance`             | config, findings, review, project, manual, version/version.ts, output, lib/git.ts, lib/yaml, lib/problems.ts, lib/utils                                                        | `@bfloo/words`, `zod`                                                                                                            |
| `project`                | config, lib/problems.ts, lib/git.ts, lib/process.ts, lib/utils                                                                                                                 | `@bfloo/error-code`, `@bfloo/words`, `node:fs`, `node:path`                                                                      |
| `variables`              | config, project                                                                                                                                                                | `@bfloo/database`, `@bfloo/error-code`, `@bfloo/words`, `node:fs`, `node:util`                                                   |
| `snapshot`               | lib/node-tree                                                                                                                                                                  | `@bfloo/database`, `@bfloo/words`                                                                                                |
| `replay`                 | snapshot, lib/command.ts, lib/git.ts, lib/worktree.ts                                                                                                                          | `@bfloo/database`, `@bfloo/terminal`, `@bfloo/words`                                                                             |
| `diff`                   | snapshot, lib/node-tree, lib/sql-names.ts                                                                                                                                      |                                                                                                                                  |
| `findings`               | diff                                                                                                                                                                           |                                                                                                                                  |
| `review`                 | diff, findings, snapshot, manual, lib/sql-names.ts                                                                                                                             |                                                                                                                                  |
| `rows`                   | findings, diff, snapshot, review, lib/node-tree, lib/sql-names.ts                                                                                                              | `@bfloo/database`, `@bfloo/error-code`, `@bfloo/words`                                                                           |
| `licences`               | manual, version/version.ts                                                                                                                                                     | `zod`                                                                                                                            |
| `report`                 | output, review, findings, diff, snapshot, acceptance, manual, version, project, lib/git.ts, lib/sql-on-one-line.ts                                                             | `@bfloo/terminal`, `@bfloo/words`                                                                                                |
| `program`                | project, config, manual, manual/folder.ts, version/version.ts, output, lib/utils                                                                                               | `@bfloo/error-code`, `@bfloo/words`, `node:util`, `node:path`                                                                    |
| `pipeline`               | program, manual, version/version.ts, variables, replay, diff, findings, review, project, acceptance, output, lib/docker.ts, lib/git.ts, lib/process.ts, lib/utils              | `@bfloo/database`, `@bfloo/error-code`, `@bfloo/terminal`, `@bfloo/words`, `node:crypto`, `node:fs`, `node:path`, `node:process` |
| `commands`               | program, version/version.ts, project, variables, config, snapshot, replay, diff, findings, acceptance, review, rows, licences, report, pipeline, output, lib/git.ts, lib/utils | `@bfloo/database`, `@bfloo/terminal`, `@bfloo/words`, `node:fs`, `node:path`                                                     |
| `main.ts`                | program, commands, licences, output                                                                                                                                            | the `process` global, `@bfloo/error-code`, `@bfloo/terminal`                                                                     |

- `@bfloo/terminal` is the workspace's own package for what a stream can show (colour, motion,
  width), text made safe for a terminal and wrapped to its width, the spinner, and questions. A
  line says how it wraps through `output/layout.ts`, so `program` needs none of it. A command
  never writes to a stream or reads one: it shows progress through the `progress` its `Context`
  gives it, which `main.ts` starts on stderr and stops when the run is cut short: a signal
  (Ctrl+C, SIGTERM, SIGHUP), a crash, or the process ending any other way; and it asks through
  the `ask` its `Context` gives it, only where a person can answer (stdin and stderr terminals,
  outside CI), `main.ts` reading stdin and letting it go as the run ends. A command run with
  `--json` starts no progress and asks nothing; the signals are handled for it all the same, as its
  migrate command is stopped by the process ending (`lib/command.ts`).
- `@bfloo/words` is the workspace's own package for a sentence whose paths, variables, commands and
  keys are marked (`Words`, `say`, `plain`), so a terminal shows each its own way and any other
  program reads it plain. It holds no bfloo concept, so the areas that call it at runtime list it in
  the modules column, and an `import type` of it is free of that column like any other; which
  messages are built with its `say` is under "Messages".
- `@bfloo/database` is the workspace's own package for reaching a database: an address taken
  apart, the settings, the TLS decisions, a read-only session, a failure in words, and what
  PostgreSQL and libpq define. The areas that call it at runtime list it in the modules column,
  like `@bfloo/words`; a file of it is imported by its subpath
  (`@bfloo/database/connection/session`), and lint reads every such import as the one module.
  The package keeps its own table, in `packages/database/eslint.config.js`.
- `@bfloo/error-code` is the workspace's own package for reading the code an error carries
  (`errorCode`), the system's codes for a file in words (`reason`) and the SQLSTATE's condition
  names (`conditionOf`, never the server's message). It holds no bfloo concept,
  so the areas that call it at runtime list it in the modules column, like `@bfloo/words`.
- Command folders never import each other: what two share moves up into an area.
- `program` never imports `commands`: `main.ts` hands it `COMMANDS`.
- Only `main.ts` reads `process` or `Bun`; every other area is given what it needs.
- Only `lib/git.ts`, `lib/docker.ts` and `lib/command.ts` start another program
  (`node:child_process`): git, with the environment its caller gives it, docker for the throwaway
  database, and the team's own commands, with an environment built for them.
- Below `program`, an area returns values and messages, never styled `Text`: a message is text,
  or words with its paths, variables, commands and keys marked (`Words`); `output`, `program` and
  the commands lay out what is printed.
- Specs and fixtures sit outside the table, and import what they test from the file that declares
  it.

## Where things live

| Looking for                                     | Home                                                           |
| ----------------------------------------------- | -------------------------------------------------------------- |
| libpq's schemes, TLS modes, the default port    | `@bfloo/database` (`lib/postgres.ts`)                          |
| Where TLS is decided                            | `@bfloo/database` (`connection/tls.ts`)                        |
| A connection's name, local hosts, neutral words | `@bfloo/database` (`connection/constants.ts`)                  |
| A connection's time limit, config key words     | `variables/constants.ts` (`CONNECTION_LIMITS`, `CONFIG_NAMES`) |
| The PostgreSQL version bfloo works with         | `variables/constants.ts`, checked by `versionProblem`          |
| Those versions in words, `16` or `15 to 18`     | `variables/version-range.ts`                                   |
| What `--env` and `--db` cover                   | `project/targets.ts`                                           |
| Where the config is found, read, and checked    | `project/find.ts`, `project/load.ts`, then `config/read.ts`    |
| A config message                                | beside its rule: `config/schema/`, or `config/rules/`          |
| How many problems are shown                     | `output/constants.ts`                                          |
| The address of a manual page, at a version      | `manual/page.ts` (`manualPage`, `manualFolder`)                |
| The manual's folder at this build's version     | `manual/folder.ts` (`MANUAL_FOLDER`)                           |
| The version, and the ref a version reads at     | `version/version.ts` (`VERSION`), `version/release-ref.ts`     |
| What an exit code means                         | `output/types.ts`                                              |
| The exit code of a review or gate not made      | `output/constants.ts` (`COULD_NOT_BE_MADE`)                    |
| What a command is                               | `program/types.ts`                                             |
| An error's code, in words                       | `@bfloo/error-code` (`packages/error-code`, `error-code.ts`)   |
| The spinner, colour and safe text               | `@bfloo/terminal` (`packages/terminal`)                        |
| Where a line's continuation lines start         | `output/layout.ts`, wrapped by `@bfloo/terminal` (`wrap.ts`)   |
| Marking a path, variable, command, key or name  | `@bfloo/words` (`packages/words`, `words.ts`)                  |
| The look of those five                          | `output/terminal.ts` (`LOOK_OF`), marked by `@bfloo/words`     |
| The look of a code, dim text, a mark            | `output/terminal.ts` (`LOOK_OF`), marked by `output/spans.ts`  |
| A wrong call, a missing project, a crash        | `program/wrong-call.ts`, `without-config.ts`, `crash.ts`       |
| What a mark means: `✗` `⚠` `•` `✓` `–`          | `output/constants.ts` (`OUTPUT_MARKS`), one table              |
| The verdict, direction, counts, tree, error     | `output/*.ts`: `verdict`, `direction`, `counts`, `tree`, ...   |
| A question, and whether one can be asked        | `@bfloo/terminal`: `questions/`, `wantsQuestions`              |

**Values.** Every named setting of an area (a limit, a default, a name, a code, a list of hosts
it treats one way) lives in its `constants.ts`, from the first one. Three kinds of value stay where
they are used instead: a lookup table that is part of how one function works (the YAML refusals,
the failure words by code, the parameters an address may hold), a fact of a format (the byte-order
mark, TCP's 65535), and a message, which sits beside its rule. What PostgreSQL and libpq define is
in `@bfloo/database`'s `lib/postgres.ts`. `version/version.ts` holds the version alone, as the
seam a release build stamps: `VERSION` is `BFLOO_VERSION` when `bun build --define` replaced it,
and `0.0.0-dev` when it did not (as of 2026-11-30). What a version reads the repository's files at
(the manual's pages, the comment's images) is `releaseRef` of `version/release-ref.ts`: the tag
`v<version>` for a release, `main` for a version ending in `-dev`; a link made for a record is
made at the record's own `bflooVersion`, never at `VERSION`, which only what the CLI says of
itself reads.

**The build script.** `packages/cli/scripts/build.ts` compiles the binary, and takes
`--version <x.y.z>` (or `x.y.z-rc.N`), the version stamped as `BFLOO_VERSION`, `--outfile
<path>`, where the binary goes instead of `dist/bfloo`, `--target <name>`, Bun's name for the
platform to compile for (checked only for its form, `bun-` and lowercase words, since it is written
into the flag `--target=<name>`: the script does not know the release table), and
`--compile-executable-path <path>`, the pinned Bun executable the binary is built on, passed on as
Bun's flag of the same name, resolved against the folder the script started in. The executable is
refused without `--target` (without the matching target the compile fails or builds on another
runtime, measured with Bun 1.4.4) and when the path is no existing file
(`resolveCompileExecutable`). `scripts/build-options.ts` reads and checks them as a value
(`{ options }` or `{ problem }`); its spec is `src/test/build-options.unit.spec.ts`, as a spec
outside `src/` is refused by lint. A compile that fails ends the script with the compile's own exit
code and removes what it wrote at the outfile (`main.binary.spec.ts` holds it, and both flags built
on the Bun that runs the spec). A target alone builds on the running Bun or downloads a runtime,
so a release always gives both flags. With no argument it compiles the same as it always has, but
a failed compile now leaves no file at `dist/bfloo`. Bun's own command line is left out of the
binary (`--trim`) and its code is parsed ahead (`--bytecode`), as of 2026-12-29. Only the Buns that Bun
publishes can be trimmed, so on another one, Homebrew's or one a person built, `compileTrimmed` makes
the whole binary and says so; the release workflow refuses such a one. Before the compile it bundles the CLI once, to
learn from the bundler's own list which npm packages go in, gathers their licence texts, and puts
them into the program (as of 2026-12-28, "The licence texts" next).

**The licence texts** (as of 2026-12-28). The program holds npm packages and a whole Bun, which is
made of more than 300 pieces of other people's software, and whoever passes the program on passes
their licence texts on with it. So every build puts the texts into the program, as one file
(`LICENCES_FILE`, given to the compile with `--asset`) that `bfloo licenses` shows. That way each
way of getting `bfloo` gives them, and a release's archive still holds the one file.

The npm packages come from the build itself, on every build: the bundler's list (`--metafile`) says
which have code in the program (`packagesInside`), `package.json` their name, version and licence,
and their folder the texts, or the README where a package has them only there (`licenceTexts`). A
package without the text of the licence it names (`holdsLicence`), or under another licence than
MIT, ISC, BSD or Apache 2.0, ends the build with exit code 1 and its name, and leaves no binary:
`programLicences` in `licence-texts.ts` holds both rules. The list of the compile is held to the bundle's afterwards, so nothing goes in unseen.

Bun's own texts can't be found on each build. `packages/cli/licences/bun.json` is the committed file
of them, for the version of Bun that `packageManager` pins, and
`packages/cli/scripts/bun-licences.ts` writes it. It is run by hand when that version changes
(`bun scripts/bun-licences.ts` in `packages/cli`), as it downloads about 100 MB and asks GitHub's
API through `gh`. What is inside comes from Bun's own source at that version, not from a list kept
here: the libraries its build pins, its licence page, its lockfiles, and the comments of its files.
`bun-lists.ts` reads those, `bun-crates.ts` tells which Rust packages of a lockfile are in the
program (none that only Windows, the compiler or a test needs), `licence-texts.ts` finds the texts
in a package's folder and keeps each different one once, and `downloads.ts` downloads, and holds a
package to the checksum its lockfile has. What Bun's source can't say, such as a text that lies in
an unusual place or a copied file that says nothing of where it is from, is in the tables of
`bun-licences.ts`, which a move to another Bun is a moment to read again. A file that has moved, or
a part without the text of its licence, stops the script, which names it. The specs are in
`src/test/`: one for each of the three readers, on made-up inputs, and `bun-licences.unit.spec.ts`,
a drift check: it fails when the file is for another Bun than the pinned one, when a part lacks the
text of its licence, and when a part asks for more than its text and the spec has no row for it.
`main.binary.spec.ts` reads every text back from the built program, and holds the refusal.

**The release table.** `packages/verify/src/release-targets.ts` is the one table of the platforms
a release is built for (`darwin-arm64`, `darwin-x64`, `linux-x64`, `linux-arm64`) and of the Bun
version they are pinned to (`RELEASE_BUN_VERSION`, which `release-targets.unit.spec.ts` holds equal
to `packageManager`): per platform the release asset's name, Bun's zip, its folder and sha256, Bun's
`--target` name, the runner that runs the binary and, for Linux, the glibc floor, 2.17 and, for
macOS, whether the signature may keep the hardened-runtime flag (`signatureAllowsRuntime`: the x64
one may, the arm64 one may not). It is data and small pure functions, for the release workflow and
the install script's spec to read (`releaseTargetLines` writes the rows as tab-separated lines,
which the workflow reads through the entry `release-targets-list.ts`); nothing in it downloads. Beside it, `glibc.ts` reads the output
of `objdump -T` (the highest `GLIBC_` version, a `GLIBCXX_` or `CXXABI_` name) and says the problems
against a floor, and the entry `glibc-check.ts <binary> <platform>` runs `objdump -T` itself and
ends non-zero on any (listed in the root `eslint.config.js` as an entry point, like `main.ts` and
`release-age-check.ts`). The specs of `glibc.ts` run over real captured outputs of both Linux
builds, `src/test/objdump-linux-x64.txt` and `objdump-linux-arm64.txt`, read by
`src/test/objdump.fixtures.ts`.

**The install script** (as of 2026-11-30). `install.sh` at the root is how a team installs a
release: `curl -fsSL <its address> | sh`, or with `--version <tag>`. It is POSIX `sh` with its steps
in one function, `main`, called on its last line with `--end-of-script` as its last argument, which
`main` refuses to run without (`main ` alone is a complete command), so a download cut short runs
nothing (its helpers above it are only definitions), and it reads no standard input, which the
script itself may be arriving on. It picks the platform from `uname` (one of the four rows of
`release-targets.ts`; a shell under Rosetta gets arm64; musl, a Windows shell and any other system
or processor are refused, each in words that say what to do), takes the newest release from one
request to `releases/latest` (a tag with a `-`, a release candidate, only when `--version` names
it), downloads `SHA256SUMS` and the archive with `curl -q --proto '=https' --tlsv1.2 --proto-redir
'=https' -fsSL` (`-q`: no `~/.curlrc`) and nothing else, and installs nothing unless exactly one
line of `SHA256SUMS` names the archive (the name field compared whole, never a pattern; a `*` before
it, binary mode's way, counts) and its sha256 is the archive's. It unpacks the member `bfloo` into a
temporary folder inside the install folder (`$BFLOO_INSTALL_DIR`, default `$HOME/.local/bin`), runs
it with `--version`, requires the tag's version, and renames it into place (one filesystem, so
atomic); a trap removes the temporary folder on every way out. `BFLOO_INSTALL_BASE_URL` (`https://`
or `file://`, with `--version` required) replaces the release's address for the specs and the
release's own checks, and the script says so on a line of its own. It uses no `sudo` and edits no
start-up file. Its words (`error: …` lines on standard error) pass the control characters of a value
through `tr`, so a problem stays one line. It takes a tag of exactly the shape `release-tag.ts`
reads (no number with a leading zero, a candidate's from 1). `install.integration.spec.ts` in
`packages/verify` runs it, as described in `docs/testing/integration.md`, and `release-targets.ts`
is the table its platform names are held to.

**The signature check.** `release-signature.ts` reads the YAML of `rcodesign print-signature-info`
on a macOS binary, with the `yaml` package (the catalog's, the version the CLI already uses), and
refuses any shape it does not know. A binary passes only with exactly one entry, a code directory,
the identifier `com.bfloo.cli`, the flag `ADHOC`, no `LINKER_SIGNED`, no team and `RUNTIME` only
where the platform's row allows it; each condition that fails is its own problem. The entry
`signature-check.ts <binary> <platform>` runs `rcodesign` itself, ends 0 for the release's
signature, 1 for a problem or an `rcodesign` that is missing or fails and 2 for a platform that is
no macOS row (listed in the root `eslint.config.js` as an entry point). Its specs run over real
captured outputs, `src/test/signature-info-*.txt`, read by `src/test/signature-info.fixtures.ts`:
each binary as Bun made it, each re-signed with `rcodesign sign --binary-identifier com.bfloo.cli`,
and one with no signature.

**The release's notes** (as of 2026-11-30). `release-tag.ts` reads a release tag,
`v<MAJOR>.<MINOR>.<PATCH>` or the same with `-rc.<N>` (numbers without a leading zero, `N` from 1;
nothing before or after, so a second line, a command after the tag or build metadata is refused), as
`{ tag }` holding the tag, the version the binary prints, the base version and the candidate's
number (`null` for a final release), or as `{ problem }`, one sentence that echoes the text.
`release-notes.ts` finds a version's section in the changelog (`changelogSection`: the lines after
the heading `## <base>` or `## <base> - <YYYY-MM-DD>` up to the next `## ` heading, a heading inside
a fenced code block not counting, no heading, two and an empty section each a problem of its own)
and makes the release page of it (`releaseNotes`: a release candidate's line, the section (as it is
for a final release; for a candidate with this repository's `/blob/v<base>/` and `/tree/v<base>/`
addresses moved to its own tag, as of 2026-12-23), and the install footer, whose addresses all
carry the tag). The entry `release-notes-write.ts <tag> <changelog file> <out file>` ties them
together: exit code 0 with the `version=` and `prerelease=`
lines on standard output, and nothing else there, for the release workflow to append to
`$GITHUB_OUTPUT` (the line saying what was written goes to standard error), 1 with the problem on
standard error and nothing written, 2 for a wrong call (listed in the root `eslint.config.js` as an
entry point). A candidate uses the section of its base version. Its specs are
`release-tag.unit.spec.ts`, `release-notes.unit.spec.ts` and
`release-notes-write.integration.spec.ts`. The shape of a tag is written in three places, which
`release-tag.integration.spec.ts` holds to one table of texts (`src/test/release-tags.fixtures.ts`):
`release-tag.ts`, the build script's check of `--version` (without the `v`) and the install
script's `valid_tag`.

**The Homebrew formula** (as of 2026-12-09). `homebrew-formula.ts` writes `Formula/bfloo.rb` for
the tap `bfloo-crew/homebrew-tap` (`TAP_REPOSITORY`; users type `bfloo-crew/tap`, `TAP_NAME`, and
the formula `bfloo`, `FORMULA_NAME`). `parseSums` holds a release's `SHA256SUMS` to the release's
files: one `sha256sum` line for each archive of `release-targets.ts` and one for `install.sh`, each
checksum 64 lowercase hexadecimal characters, no other line and no name twice. `licenseId` reads
the SPDX id from the licence file's first two lines, from a table of the licences it knows
(Apache-2.0), and never guesses. `homebrewFormula` checks the tag with `release-tag.ts` and its
mode (`final` for a release, `rehearse` for a candidate, the other kind refused), so no text a
release's files hold reaches the Ruby but the checked tag, checksums and asset names. The formula
has an `on_macos` and an `on_linux` block, each with an `on_arm` and an `on_intel` address and
checksum, and the table may hold no platform without its block (a bug, thrown). It writes a
candidate's version out, as Homebrew would read `64` from `arm64` in its archives' names (tried
2026-12-07), and no final release's, which Homebrew reads from the tag in the addresses and whose
strict audit refuses one written beside it (2026-12-09). The
entry `homebrew-formula-write.ts <tag> <SHA256SUMS file> <LICENSE file> --mode final|rehearse`
prints the formula on standard output: exit code 0, 1 with the problem on standard error and
nothing on standard output, 2 for a wrong call (listed in the root `eslint.config.js` as an entry
point). Its specs are `homebrew-formula.unit.spec.ts` and
`homebrew-formula-write.integration.spec.ts`, over a formula written out in
`src/test/homebrew-formula.fixtures.ts`.

**The release workflow** (as of 2026-12-07). `.github/workflows/release.yml` runs only for a pushed
tag `v*`, and makes a release in six jobs: `plan` (the tag read by `release-notes-write.ts`, the
notes, and for a final release the `IMMUTABLE_ON` variable and the whole `bun run verify`), `build`
(the four binaries built once on Linux, each on the pinned Bun zip checked against its sha256, the
Linux ones through `glibc-check.ts`, the macOS ones signed with `rcodesign` and through
`signature-check.ts`, the archives and `SHA256SUMS`, whose digest is the job output `sums_digest`),
`verify` (a matrix over the four runners: the files downloaded, the digest compared, `install.sh`
run from a local folder, the version, `--help` and `init --yes`, and each platform's own checks),
`publish` (the only job with `contents: write`, no checkout and no action but the download; a draft
release, the uploads, then public), `verify-install` (the real address, when the repository is
public) and `tap` (the call of the tap workflow, below, when the repository is public). The build
job never holds a copy of the table: `release-targets-list.ts` prints `release-targets.ts`'s rows as tab-separated lines (`releaseTargetLines`) and each step reads them.
The `verify` matrix is written out, as a matrix is read before any step runs, and
`release-workflow.ts` holds it equal to the table. `release-workflow.ts` is the workflow's rules, a
pure function of the parsed file and the table (`releaseWorkflowProblems`): the top-level
`permissions: {}`, `contents: write` in publish alone, publish's environment, its steps and its
one action, no cache (and `no-cache: true` on `setup-bun`), only a tag push as trigger, what
publish and each verify job wait for, nothing that lets publish run after a failure (an `if`
but the public-repository one on a job that needs publish, `continue-on-error`, a matrix
`exclude`), the digest taken into a
step's `env` and read by its script in each verify job and in publish, a time limit on each job
but one that calls a workflow (GitHub refuses one there), a called workflow that is the tap's alone,
runs after publish and is passed the App's key by its name and no other secret, `persist-credentials: false` on each checkout, the matrix and the runners
(none larger or retired), no expression in a script (a value reaches it through `env`) and the
token in the publish job's steps alone. It reads the parsed file with `workflow-parts.ts`, which
`tap-workflow.ts` shares. Its specs are `release-workflow.unit.spec.ts` (small
examples, one rule broken each) and `release-workflow.integration.spec.ts` (the real file, and its
shape: no copy of the table, the order of the release's steps). `docs/releasing.md` is the
maintainer's page for it.

**The tap workflow** (as of 2026-12-09). `.github/workflows/tap.yml` is called by the release
workflow's job `tap` alone (`workflow_call`, with the version, whether it is a candidate and
`sums_digest`) and writes the release's Homebrew formula to the tap `bfloo-crew/homebrew-tap`. Four
jobs: `formula` (no credential: the release's files from their public address checked against the
digest, `gh release verify` for a final release with the run's read-only token, the formula written
by `homebrew-formula-write.ts`, then `ruby -c`, `brew style` and `brew audit --strict --online` in a
trusted local tap; for a candidate, the final release's formula too, written under the final tag
and checked offline, as a final release's formula alone has no `version` line; and the formula
kept as an artifact), `gate` (the formula installed and tested from a local tap on Linux x64 and both kinds of Mac, the version compared, and on macOS the missing
quarantine mark and the ad-hoc signature; arm Linux has no Homebrew on its runner), `push` (the
`tap` environment, no checkout: the tag's kind against the call's `prerelease`, and the formula
byte for byte against a fixed template, before the token,
a token of the GitHub App for the tap's contents alone, and the file written through GitHub's
contents API to the tap's `main` for a final release, which then deletes `rehearsal`, or to the
branch `rehearsal`, made again from `main`, for a candidate) and `confirm` (`brew install
bfloo-crew/tap/bfloo` from the tap itself on Linux and macOS, a candidate's from `rehearsal`, then
the uninstall). `tap-workflow.ts` is its rules, a pure function of the
parsed file (`tapWorkflowProblems`): `workflow_call` as the only trigger, taking one secret, the
App's key, required (its name is `TAP_KEY_SECRET`, which `release-workflow.ts` reads), `permissions: {}` at the
top and stated on each job with no write, a time limit on each job, a secret, a variable, the
App's token action and an environment in `push` alone (in the `tap` environment), the run's token
in the step that verifies the release alone, `push` using only the download and the token action,
its template check before its one token step, the token's inputs exactly, each step after the
token writing `main` under the final release's condition or `rehearsal` under the candidate's
(and a candidate's never changing `main`), no run token in `push`, `push` waiting for `formula`
and `gate` and every other job waiting for `push`, and no kept checkout credentials, cache or
expression in a script.
Its specs are `tap-workflow.unit.spec.ts` (small examples, one rule broken each) and
`tap-workflow.integration.spec.ts` (the real file, no workflow but the release's calling it, and
the template check's script taken from it and run on formulas written by `homebrew-formula.ts` and
on altered ones).

**What a `0.x` release keeps** (as of 2026-11-30). `manual/cli/versioning.md` says the exit codes,
the Action's inputs and outputs and the fields of the JSON record stay within `0.x`, and that a name
is removed or renamed only with a note in the changelog. `kept-surface-list.ts` holds those names,
committed (`KEPT_SURFACE`; the exit codes in `KEPT_EXIT_CODES`, whose names `done`, `no`,
`wrong-call`, `crash` and `could-not-be-made` are labels for the sentences, only the signal names
being checked against the code (`exitCodeNameProblems`); a record's fields as
paths such as `findings[].code`). `kept-surface.ts` reads what the code has: the exit codes from the
text of the CLI's `output/constants.ts` (this package does not depend on the CLI's, so it reads the
text: `exitCodesOf`), the Action's names from `action.yml` (`actionNamesOf`), and a record's fields
from records the CLI's own code builds (`test/record-fields.fixtures.ts` imports the CLI's
`recordJson` and its review fixtures by path, builds a review and a gate record holding every
change kind, finding code, way of being accepted and kind of table left out, and lists the paths with
`fieldPaths`, which leaves out a change's shape beyond its `type`, the names of its table and
column and, as of 2026-12-11, what differs (`differences` of a gate's drift, each item's `part`,
`kind`, `before` and `after`), and the keys of a finding's `facts`, as `json.md` does not promise
them). `keptSurfaceProblems` judges the list against them: a name the code has and the list lacks
is a fault to put right by adding it (an addition is allowed), and a name the list has and the code
lacks is a fault until the newest section of `CHANGELOG.md` (`newestSection`: the first section,
which a release commit dates) says in one item that the name, in a code span, was removed or
renamed. `kept-surface.integration.spec.ts` runs it over the repository, holds the
signals' names to the constants' and the Action page's Inputs and Outputs tables to `action.yml`;
`kept-surface.unit.spec.ts` holds each reader and rule to small examples. The exit codes against
`exit-codes.md` are the CLI's own spec's (`output/exit-codes-docs.unit.spec.ts`). Not held, so not
promised in `versioning.md`: the fields of the problem documents and of the `init`, `env` and `ping`
documents, the keys of `facts`, and the shape of a change beyond what is listed.

**The WSL workflow** (as of 2026-11-30). `.github/workflows/wsl.yml` proves the route a Windows
user takes, the Linux binary installed with `install.sh` inside WSL 2, and is no part of a
release. It runs on a pull request to `main` that changes `install.sh`, `release-targets.ts`,
`release-targets-list.ts`, `packages/cli/scripts/` or the workflow itself, and by hand (a path
filter is per workflow, which is why it is not a job of `ci.yml`). Two jobs: `build` (ubuntu-24.04) makes the `linux-x64`
binary as the release workflow does, from the table's row read through `release-targets-list.ts`
and stamped `0.0.0`, and lays out a folder as a release's address is (`v0.0.0/` with the archive,
`install.sh` and `SHA256SUMS`); `wsl` (windows-2025, after `build`) sets up WSL 2 with Ubuntu
24.04 (`Vampire/setup-wsl`, pinned by its commit), shows `wsl -l -v` and `uname -r` and fails
unless both say WSL 2, runs `install.sh` there from the folder (`BFLOO_INSTALL_BASE_URL=file://…`,
the folder's Windows path handed over by `WSLENV` as the path WSL sees) and requires
`bfloo --version` to print `0.0.0` exactly. It has no secret, a read-only token in `build` and none
in `wsl`. The workflow-safety rules hold it with every other workflow, and
`wsl-workflow.integration.spec.ts` (one of `packages/verify`'s files) holds its shape (the `paths`
filter, the runners, the WSL 2 proof, the exact version). It has no rules module of its own:
nothing in it needs more than a spec reading the file.

**Types.** A type sits beside the function that makes it, and other files import it from there
(`Settings`, `LoadedConfig`). An area's `types.ts` holds the types it shares that no single
function makes (`Command`, `Outcome`). zod types are written `z.infer<typeof X_Schema>` where used,
never aliased. A union another file names gets a name (`LoadedConfig`).

**Results.** A person's mistake or the world's state comes back as a value, its failure side always
`{ problem }` or `{ problems }`, and a `found:` union for three outcomes or more. It is thrown only
where a library's callback or a deep search must carry it out, and is caught and turned into a
value at its area's edge (`ConfigSearchError`, in `loadConfig`). A bug throws.

**Messages.** A message sits beside its rule; there is no `messages.ts`. One that names a path, a
variable, a command or a key a person reads is `Words`, built with `say` (`@bfloo/words`),
so the terminal shows each its own way: what connection, project, program and the commands say,
and every problem a file has (`Problem`), its place a path and its key path a key. zod carries a
message as text alone, so a schema rule registers its words where it stands (`said`, in
`config/schema/said.ts`) and `readConfig` finds them again by the text, and with them the fix that
puts the problem right: lines, or a function of the value written for a fix that keeps it (an
unknown key renamed). A key in a message is marked, never quoted. The `yaml` package's error codes are
said in our words in `lib/yaml/yaml-errors.ts`. Where text must be plain,
it is read with `plain`: `--json`, an `Error`'s message, the spinner's words, and what
`@bfloo/terminal` takes as text (a question's answer problem); a question's default takes a look
of its own (`lookOf`).

**Output.** A command's result is a value (`Outcome`), rendered as text for a person, or, given
`--json`, as one compact line of JSON on stdout for scripts and agents (`json`). The JSON holds
every outcome, a problem included (`{ "problems": [{ "kind", "message", … }] }`, `JsonProblem`,
every one of them, where the text stops at `SHOWN_PROBLEMS`), with the same exit codes; a failure
that is part of a report, such as one database `bfloo ping` couldn't reach, is a `problem` inside
it instead (`PingJson`). stderr is left for a crash or a deprecation warning. A call refused before
its options are known is a problem too, where `--json` is among its arguments (`formatAsked`); a
misspelt `--json` asks for nothing, so its error is text. Keys are snake_case, as the config's are, at every depth: the
review and gate records keep camelCase fields in the code and are written in snake_case once, at
the edge, by `recordJson` (`review/record-json.ts`), for `--json` and `--record` alike. A field
retires as a config key does: deprecated in one major, with that warning, removed in the next;
there is no version marker. A command builds its JSON field by field from its result, into named
types (`EnvJson`, `PingJson`, `InitJson`), so no value it must keep back can slip in; `review` and
`gate` give their record, which holds no such value, through `recordJson`. A command that gives
JSON lists `JSON_OPTION` and reads it with `formatOf`.

**Wrapping.** On a terminal, every line a person reads is wrapped to its width, at most
`MAX_WIDTH` (100) columns (`widthOf`); piped or redirected, no line is, so a script or `grep`
reads each whole. A line breaks only at spaces, and a word is never cut. Its continuation lines
start under its text: after its leading spaces, or at its `HANG`, which a line puts after a
mark (`✓`), after a label padded into a column (`main  ✗`, `environment`) or after a number
(`1.`), built with `hung` and `columnLine` (`output/layout.ts`). Text to copy (a fix, the
`--dry-run` config, an example line, the `--json` line, a crash's stack) is `verbatim`, never
wrapped. The spinner's moving lines are cut to the width instead, as they must stay one line
(`ProgressOutput.columns`).

`@bfloo/terminal` gives a line more than `HANG` and `VERBATIM` (as of 2026-11-20): a
`continuation` prefix, shown dim, that each continuation line starts with before the hang, so a
tree's branch goes on where its text wraps; a span marked `whole`, never broken at its spaces
unless it alone is wider than the line (the `name` and `command` styles); a `RIGHT` mark, after
which text goes to the right edge, or, in a pipe or where it doesn't fit, after the rest with
two spaces between; a `Label`, a badge in colour and `· word ·` without; and a `Link`, clickable
on a terminal in colour and its text alone anywhere else. The shared pieces of `output` build
these into the verdict line, the tree and the rest (`output/tree.ts`, `output/verdict.ts`,
`output/links.ts`); the texts of `bfloo review` and `bfloo gate` are built from them and from
`report`'s (as of 2026-11-20).

**Colour, motion and links.** Colour is decided by `wantsColour`, in this order: `NO_COLOR` set to
anything but nothing turns it off; `FORCE_COLOR` set to `0` or `false` turns it off;
`CLICOLOR_FORCE` set to anything but nothing or `0`, or `FORCE_COLOR` set to anything but nothing,
`0` or `false`, turns it on even for a pipe (in 256 colours when `FORCE_COLOR` is `2` or `3` or the
terminal's variables say so); otherwise a terminal whose `TERM` isn't `dumb`. Forcing never turns on
motion or clickable links. Motion (the spinner) takes a terminal whose `TERM` isn't `dumb`, outside
CI (`CI` set to anything but nothing, `0` or `false`); clickable links (`wantsLinks`), a terminal in
colour. A link's text is painted as a link (underline, accent blue) wherever there is colour, a
pipe with colour forced included, and is wrapped in the clickable sequence only where `wantsLinks`
says so (as of 2026-11-22).

## Adding

- **A command**: a folder in `commands/` with `command.ts` (its `Command` and its run) and
  `report.ts` (what it shows, pure), and a row in `COMMANDS`. A slow step shows a spinner in a
  line or two: `const shown = context.progress?.()`, then `const task = shown?.task('Pulling…')`,
  `task?.succeed('Pulled in 14 s')`, and `await shown?.finish()` before the command returns. A
  question is one line too: `await context.ask?.(textQuestion({ text: 'Name', default: 'main' }))`,
  `undefined` where no one can answer, so the command takes its option or its guess instead.
- **A config rule**: a file in `config/rules/` named for it, and a row in its `registry.ts`, which
  `readConfig` runs (four since #70: the databases a connection names, the schemas a database
  lists, the reserved keys and the passwords).
- **An area**: a decision, made in the table of `packages/cli/eslint.config.js` and on this page
  together. Code moves up into an area only when a second area needs it, and no folder exists
  before its first file.

## Reserved homes

Named here only; none exists before its first file (as of 2026-10-20).

- **`bfloo dev`**: the areas `watch/`, `canvas/` and `live/`.

## Code copied across packages

A decision, not an oversight: each package stays free of the others' code until a piece earns a
package of its own, as `@bfloo/terminal` did once the spinner was needed by the CLI and the
tooling alike, the colour check moving there with it (2026-10-19). Copied as of 2026-10-20:
`isRecord`/`isMapping` (verify's `lockfile.ts`, the CLI's `lib/utils/mapping.ts`), CI detection (the
harness, verify's `main.ts`, the terminal's `wantsQuestions`) and the `PG*` scrub (the CLI's
`main.ts`, the harness's `runner/environment.ts`). Reading an error's code was on this list until 2026-11-18,
when a second package came to need it: it is `@bfloo/error-code` now, as the marked words are
`@bfloo/words`. The connecting code followed the same day (2026-11-18): it is
`@bfloo/database` now. The test harness read an error's code inline until 2026-12-05; it
reads it with `@bfloo/error-code` now, a dependency of the same kind as its dependency on
`@bfloo/terminal` (below): the package's own specs run with the harness, and the package's source
never needs the harness.

## @bfloo/terminal

`packages/terminal`, bundled into the binary and shared with the tooling. Its files, in the order
the work flows through them: `constants.ts` (the looks text is shown in, the marks a line is
laid out by and how wide it may be, the spinner's look, its marks and its pace, and a question's
marks), `types.ts` (how many colours, a look or several, a label, a link, a layout mark, how a
task ends, what a question is), `capabilities.ts` (whether a stream shows colour, forced or not,
and how many, motion, links, how wide a line may be, and whether a person can be asked),
`layout.ts` (the layout marks that carry something, `continuation`), `spans.ts` (which kind a
span is), `label.ts` (how a label shows, a badge or between dots), `link.ts` (which URLs may go
in a hyperlink, and the OSC 8 sequence), `printable.ts` (text made safe for a terminal: every control written as its code, and
`withoutEscapes`, which takes a tool's escape sequences out of its output and is the one grammar of
them: the CLI's error output, the replay's kept output and `@bfloo/verify`'s `withoutControlCodes`
use it),
`width.ts` (text's width in a terminal's columns, and padding by it), `wrap.ts` (a line wrapped
to a width at its hang, with a continuation prefix, whole spans and a right part, pure layout),
`paint.ts` (text and lines in their looks, as a stream's
colours show them: the one painter, the spinner's, and a line made safe, wrapped and painted,
a question's and the CLI's output alike), `snake.ts` (the snake's frames, pure), `slot.ts` (a
mark padded to the spinner's slot), `duration.ts` (how long a step took, in words),
`progress.ts` (the spinner drawn on a stream, and kept as a checklist when told: each task's time
at the right edge, ticking while it runs, as of 2026-11-21),
`progress-on.ts` (a spinner on a stream as it is, in one line); then the questions: `questions/` (one file per kind: `text.ts`, `confirm.ts`,
`choose.ts`, each making a `Question`, pure), `prompt.ts` (the prompter, which asks any kind and
asks again while the answer won't do), `prompt-on.ts` (a prompter reading a stream such as stdin,
in one line). A new kind of question is a file in `questions/`, nothing in the prompter. Its code
imports nothing of the workspace; its specs run with the test harness, which uses it in turn for
the playground's spinner. The two
packages know of each other that way only: the harness's tests never need the terminal's
source, and the terminal's source never needs the harness (as of 2026-10-19).

## @bfloo/words

`packages/words`, bundled into the binary, moved out of the CLI's `lib/utils` (as of 2026-11-18) so
that a second program and a package the connecting code moves to next can use the same words
without a copy. One file, `words.ts` (a sentence whose paths, variables, commands and keys are
marked, so a terminal shows each its own way, a program or a log reads it plain), which is the
package's entry (`exports` is `{ ".": "./src/words.ts" }`), so an import reads `@bfloo/words`: the
entry is the file that declares what an import needs, and there is no `index.ts` to hold a barrel. Its code imports nothing; its specs run with
the test harness.

## @bfloo/error-code

`packages/error-code`, bundled into the binary, moved out of the CLI's `lib/utils` (as of
2026-11-18) so that a second program can read an error's code without a copy. One file,
`error-code.ts` (`errorCode`, the code an error carries, read from anything thrown, `reason`, the
system's codes for a file in a few words, and `conditionOf` with its table of SQLSTATE condition
names, the words of an error raised on a row, never the server's message), which is the package's entry (`exports` is
`{ ".": "./src/error-code.ts" }`), so an import reads `@bfloo/error-code`. Its code imports nothing;
its specs run with the test harness.

## @bfloo/database

`packages/database`, bundled into the binary, moved out of the CLI's `connection/` and
`lib/postgres.ts` (as of 2026-11-18) so that a second program can reach a database with the same
code and the same words. Its `src/` is two areas: `connection` and `lib/postgres.ts`. Its table is
in `packages/database/eslint.config.js`, held by `bfloo/area-imports` as the CLI's is: `connection`
may import `lib/postgres.ts`, and its runtime modules are `@bfloo/error-code`, `@bfloo/words`,
`node:fs`, `node:tls` and `pg`. It reads neither the process nor Bun: its caller gives it what it
needs.

- **`connection`**: `url.ts` (an address taken apart), `tls.ts` (every decision about encryption),
  `settings.ts` (the settings a database is reached with, where its server is and whether two
  name one database; no config in it, and it holds the time limits and the words for messages
  that its program gives, with `namesOf` falling back on the neutral words, as of 2026-11-18),
  `client-config.ts` (the settings as `pg`'s options), `open.ts` (the certificate authority's file
  read, the connection opened), `session.ts` (what the server says of itself, its encoding
  too as of 2026-12-11, read in a
  transaction that changes nothing and sees the database at one moment: repeatable read and read
  only, as of 2026-11-13; `majorOf`, the major a server runs, the one place in product code that
  reads it from `server_version_num`; and whether bfloo works with a version, among the versions
  it is given),
  `lock.ts` (an advisory lock tried for, never waited for, held by a transaction kept open on a
  connection of its own until it is released, so two runs of a program keep off one database,
  and a transaction pooler keeps it on one server connection (run through PgBouncer in transaction
  mode by the CLI package's `*.docker.spec.ts` files that start a pooler, not through Supabase's or
  Neon's); the transaction is read committed and turns off the settings that end an idle one, in the
  one simple query that begins it, so it holds no snapshot and no idle limit of the server ends
  it (the settings are named, not read from `pg_settings`, as `transaction_timeout` counts the
  server's own work from the moment the query arrives), and holds besides the advisory lock only
  its own virtual transaction id, and share locks of its own checks, which no migration waits on;
  the holder hears the lock lost through
  `HeldLock.lost`, which the replay reads, and asks the server whether it is still held through
  `HeldLock.holds` (one simple query on the lock's own connection, `pg_locks` showing this backend
  holding the advisory lock of the key, which gives up after `HOLD_CHECK_LIMIT_MILLIS`), a release
  never waiting more than `RELEASE_LIMIT_MILLIS` for a connection that answers nothing; as of
  2026-11-28),
  `watched.ts` (a read that gives way, as of 2026-12-10: `openWatchedSession` opens two
  connections, one that reads and one that watches; each read is one statement in a read-only
  transaction of its own with `lock_timeout`, `statement_timeout` and, where the server takes it,
  `client_connection_check_interval` set for it alone, so a program that dies leaves no statement
  running; as of 2026-12-24 each is also kept to tables (`restrict_nonsystem_relation_kind` and
  `row_security`), so a view or a policy that came since the caller looked is refused and never
  run, and a server with no such setting (before 15.8 and 16.4) gets no session; the watcher asks
  about every interval whether any session waits on the read, through
  `pg_stat_activity` for a role that sees other roles' waits and through `pg_locks` for any other,
  and cancels the read by its server process and its transaction's start in one statement, so
  behind a transaction pooler nothing else is cancelled; `close` cancels a read in flight first),
  `explain.ts` (a failure as a `Failure`: a short phrase, what to do and the code that told it
  apart, with every name marked and never quoted; and `failureSentence`, which makes one a
  sentence for a `--json` message, as of 2026-11-21), `close.ts` (`closeConnection`: every
  connection asked to end, and its socket dropped when the server has not answered within
  `CLOSE_LIMIT_MILLIS`, as of 2026-12-24), `secret.ts` (`hideSecrets`: the one rule a
  secret is hidden by, for `explain`'s messages and the replay's output: four characters or more
  wherever it appears, a shorter one only where it stands alone, as of 2026-11-21),
  `constants.ts` (the name, the local hosts, the neutral words for messages when the settings give
  none, the code PostgreSQL refuses a password with, the length from which a secret is hidden
  anywhere, the settings that end an idle transaction, how long a held lock's check and its release
  wait for a connection that answers nothing, the largest time limit PostgreSQL takes, and a
  watched read's margins: the client's wait beyond the server's limit, a watcher's check, a close,
  and the interval of the server's check of a client that has gone).
- **`lib/postgres.ts`**: what PostgreSQL and libpq define: the TLS modes, channel binding, the
  schemes of an address and the default port.
- **`test`**, test only: `postgres.fixtures.ts` (a test database's settings, a port nothing
  listens on, and a relay that cuts a connection when a client says a given text, or when told
  to, or that silences the connections open, as a network that drops packets does, answering
  no end of theirs either), which other packages' specs and `connection/lock.integration.spec.ts`
  import, and the specs of its own, `closed-port.integration.spec.ts` and
  `cutting-relay.integration.spec.ts`.

**What a package exposes.** `exports` in its `package.json` has one key for each file another
package imports, extensionless (`"./connection/session": "./src/connection/session.ts"`), as
`@bfloo/eslint-config` does; there is no `index.ts` and no barrel, and a file nothing outside
imports (`client-config.ts`) has no key. The fixtures file is exposed as
`./test/postgres.fixtures`, for specs and test-only files, which lint lets import it as it lets
them import any test-only file.

**Its tests.** `bun run --filter @bfloo/database test` starts its own PostgreSQL container for each major its specs ask for,
as the CLI's does, because `connection/session.integration.spec.ts` imports `describePostgres`
(and has a `{ tls: true }` suite); each package whose specs import `describePostgres` starts its
own container when its tests run, and `bun run test` runs the packages' test scripts at the same
time (as of 2026-11-27, under `bun run --workspaces`), each with its own server; the passes and
lanes inside one package's script run one at a time.

## @bfloo/test-harness

`packages/test-harness`, test and development only: the `bfloo-test` script every package's `test`
script runs, what its specs share (docs/testing/), and the development scripts that try the CLI by
hand, the playground and bfloo-dev. Its files, the script's first, in the order the work flows:

- **The script**: `run.ts` (builds the binary where a binary spec will run, works out the passes
  over the PostgreSQL majors, starts the package's PostgreSQL container for each pass in turn, runs
  the spec files in two lanes, removes the container; its overview lists the steps and the exit
  codes), `runner/plan.ts` (what it decides from facts: the spec files
  found, the lane of each by its name, the person's path filters and flags, the `bun test`
  commands, the number of workers, the PostgreSQL specs found by their import of
  `describePostgres`, the path of the Dockerfile that pins the images, the skip report, the
  report of the opt-in suites skipped),
  `runner/versions.ts` (which majors and which lane a run takes, the files that hold a suite for
  every major, the passes and the files of each, the flags of each pass, the list of waiting
  suites),
  `runner/docker-guard.ts` (the stand-in `docker` first on the quick lane's `PATH`),
  `runner/environment.ts` (the environment the build and the tests get, with no `PG*`,
  `GITHUB_ACTIONS` or `GIT_` variable, and the one the script's own git calls get, with no `GIT_`
  variable),
  `runner/lane-end.ts` (whether a lane's `bun test` ran to its end, from Bun's summary line),
  `runner/container.ts` (the PostgreSQL container through the
  `docker` command, started with 300 connections), `runner/tls.ts` (the run's certificates),
  `runner/junit.ts` (the reader of the JUnit report each lane is asked for: the files it holds and
  the tests that failed, each with its file, line, describes and place, read with Bun's own XML
  parser and refusing what it does not know as a `{ problem }`; `junit.fixtures.ts`, test only,
  holds real reports for its spec), `runner/lane-result.ts` (what a lane makes of its run: its
  report, exit code, files and console made into the failed tests under their own files, the files
  that failed to load told by the console's own block for each when the blocks can be paired to
  files for certain, and else by what the report names of them, the files with no tests, why a
  report is missing or refused, and the console without its passing tests' lines; pure, so its spec needs no Bun run; `lane-result.fixtures.ts`,
  test only, holds consoles Bun printed),
  `runner/failure-log.ts` (the log of a failed run in `.test-failures/`: what each lane's result
  says, the seed read from the console, the file's name, its text, the pruning to the newest 20, the
  commit and the root; a log and the JSON beside it are one run to the pruning),
  `runner/failure-json.ts` (the JSON of a failed run's failures beside its log, for `verify` to
  read: the package and its folder, each step that failed and is no lane, each lane that failed
  with its result, as plain JSON values, its shape stated in one doc comment; its own file because
  it is written apart from the log, and it reads the log's name and pruning from
  `runner/failure-log.ts`, never the other way), `package-name.ts` (the package's name, which the
  progress lines begin with), `progress-notes.ts` (the one writer of the progress file: `run.ts` and `setup.ts` add every line
  through it, one short append each, which holds whole where the specs run, so the lines of
  processes writing at once do not mix) and the playground's own `playground.ts` with
  `runner/playground.ts`.
- **bfloo-dev** (`dev-cli.ts` and `dev-cli/`, development only: the CLI never imports it, only
  its own specs in `dev-cli/` do, and it is independent of `runner/`): the command that runs the
  CLI of any branch or folder (CONTRIBUTING.md). `dev-cli.ts` is the launcher's entry, the only file that sets an exit code
  (125 for a call it cannot carry out): `install` and `uninstall`, `resolve` (what the installed
  shell script asks for), `use`, `which`, `clean` and `--dev-help`. In `dev-cli/`, in the order the
  work flows: `args.ts` (the words and a target's shape, pure), `target.ts` (a target located,
  checked against the repository, and kept in `$XDG_CONFIG_HOME/bfloo-dev`), `fingerprint.ts` (the
  key of a build, a SHA-256 of Bun's version, the platform and every non-ignored file's hash, from
  git's read-only plumbing, and `readGit`), `build.ts` (a tree made in the cache, installed from
  the frozen lockfile, built by the repository's own `bun run build`, the binary published; the
  process runner injected), `cache.ts` (`$XDG_CACHE_HOME/bfloo-dev`: finding, publishing by
  rename, pruning to the 5 last used, sweeping old trees, emptying; it removes only inside its
  cache), `shim.ts` (the shell script's text, `install` with the bundled launcher and its
  bunfig.toml, `uninstall`), `words.ts` (every message, in the CLI's look through
  `@bfloo/terminal`), with `constants.ts` and `types.ts`; `checkout.fixtures.ts` (test only) is
  the specs' throwaway checkout.
- **What the specs import** (`index.ts`): `setup.ts` (the hooks every file gets, and the lines it
  adds to the progress file), `harness-env.ts` (the variables between the script, the specs and
  verify, the lane names, how a pass names its lane (`laneOfPass`) and the line a lane's start
  says, the role prefix, the TLS group and the PostgreSQL majors), `test-state.ts`,
  `temp-folder.ts`, `postgres.ts` (`describePostgres`, `forMajor`, `freshDatabase`, which can make
  its database in an encoding, `testRole`),
  `opt-in.ts` (`describeOptIn`: a suite that runs only where its own variable is `1`, and is
  otherwise skipped and listed by the script, no failure; the Supabase spec's),
  `stand-in.ts` (a server that refuses TLS), `process.ts`, `git.ts`, `eventually.ts`, and
  `test/project.fixtures.ts` (a throwaway project on disk). Beside `src/`, `postgres.Dockerfile`
  pins the four PostgreSQL images the specs run against, `supabase.Dockerfile` the one image of the
  local-only Supabase spec, and `pgbouncer.Dockerfile` the PgBouncer of the lock's specs: a single
  `FROM` line each that its spec or helper reads, never built, and pulled by no test lane (the
  PgBouncer helper pulls its own image when a spec first starts it). A spec in `packages/verify`
  (`dependabot.integration.spec.ts`) holds every `FROM` of every Dockerfile there to a digest.
- **The specs** that run docker are `*.docker.spec.ts`, the container lane's:
  `run.docker.spec.ts` (the script run as a package runs it) and `runner/container.docker.spec.ts`.
  The quick lane's own: `run.integration.spec.ts` (the log the script keeps of a failed run, on
  throwaway projects), `runner/failure-log.unit.spec.ts` with
  `runner/failure-log.integration.spec.ts`, `runner/failure-json.unit.spec.ts` with
  `runner/failure-json.integration.spec.ts`, `runner/environment.unit.spec.ts`,
  `runner/lane-end.unit.spec.ts`,
  `runner/versions.unit.spec.ts` with
  `runner/versions.integration.spec.ts`, `postgres-suites.integration.spec.ts` (which suites
  `describePostgres` runs on a server of each major, read from a throwaway spec's report) and
  `opt-in-suites.integration.spec.ts` (the same for `describeOptIn`: it runs with its variable
  at `1`, and is skipped and logged without).
  The CLI's are `pipeline/throwaway.docker.spec.ts`, `commands/review/throwaway.docker.spec.ts`,
  `commands/gate/throwaway.docker.spec.ts`, `lib/docker.docker.spec.ts`,
  `pipeline/pooler-lock.docker.spec.ts` (the lock through PgBouncer),
  `commands/review/pooler.docker.spec.ts` (a review on a pooled address),
  `rows/count-pooler.docker.spec.ts` (a count and its watcher through PgBouncer, as of 2026-12-10),
  `test/pooler.docker.spec.ts` (the pooler helper's own) and
  `commands/review/supabase.docker.spec.ts` (Supabase's own image, run only with
  `BFLOO_TEST_SUPABASE=1`: docs/testing/README.md, "Supabase's image").
