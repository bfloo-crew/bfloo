# Testing

Each kind of test here answers one question, and none of them can answer another's. This page is
the map: what each kind is for, what deserves a test, where its files live, when it runs, and which
guide says how to write one.

The commands these guides take their examples from are `bfloo init`, `bfloo env` and `bfloo ping`;
`bfloo review` and `bfloo gate` are the others, and a bare `bfloo` checks the project's
`bfloo/config.yaml`.

## The kinds of test

- **Unit tests** ask: **is this logic right?** One module's behaviour, in one process, with nothing
  outside it: no file written, no child process, no database, no network, no real time, and no
  environment the test didn't build. Milliseconds each. [How to write one](unit.md).
- **Integration tests** ask: **does our code agree with the real thing?** Our modules against real
  files in a throwaway folder, a real git, and a real PostgreSQL in Docker (15 to 18 for the specs that depend on the version). A test takes
  milliseconds once the real things are up; starting them costs seconds, once per run.
  [How to write one](integration.md).
- **Binary tests** ask: **does `bfloo`, as it ships, do what a person sees?** The compiled binary,
  run as a process: arguments, a folder and an environment in; an exit code, stdout and stderr out.
  [How to write one](integration.md#binary-tests).
- **Smoke tests** ask: **does what we ship start on the machines it ships to?** A released binary,
  installed the way a user installs it, on each system it's built for. They are jobs of the release
  workflow (`verify` on each platform's runner before publishing, `verify-install` from the real
  address after it), of the tap workflow it calls (`gate` before the formula is pushed, `confirm`
  after) and the WSL workflow; `v0.1.0-rc.1` ran the release workflow's, and the tap workflow's
  first run is the next release's (as of 2026-12-07). [What they are](smoke.md).
- **Drift checks** ask: **do two things that must agree still agree?** They test no behaviour; they
  keep a second source of truth in step with the first, and name what is out of step:
  - the Bun version against `packageManager`, and the lockfile against every `package.json`
    (`bun run verify`);
  - the credential check run over every file in the repository, so the repository passes its own
    rule (`no-secrets.integration.spec.ts`);
  - the install script's platforms against the release table (`install.integration.spec.ts`, in
    `packages/verify`: every platform of `release-targets.ts` is one the script can choose, and
    the script names no asset the table lacks);
  - the three readers of a release's version against one table of texts, each marked a tag or not
    (`release-tag.integration.spec.ts`, in `packages/verify`: `parseReleaseTag`, the build script's
    check of `--version` and the install script's `valid_tag`, which is run with no download,
    each take and refuse the same texts);
  - every GitHub Actions file, found by its name in either spelling (a `.yaml` workflow is refused),
    against the workflow-safety rules (`workflow-safety.integration.spec.ts`);
  - the release workflow against its own rules, and the verify matrix against the release table
    (`release-workflow.integration.spec.ts`, in `packages/verify`; the rules are held to small
    examples by `release-workflow.unit.spec.ts`), and the one workflow it calls, the tap workflow;
  - the tap workflow (`.github/workflows/tap.yml`) against its own rules, no other workflow
    calling it but the release's, and the formula template its push checks run in bash on the formula the generator writes and on altered ones
    (`tap-workflow.integration.spec.ts`, in `packages/verify`; the rules are held to small
    examples by `tap-workflow.unit.spec.ts`);
  - the pull request's checks (`.github/workflows/ci.yml`) against their own rules: the required
    job `Checks` needs every other job, runs however they ended and fails on any result but
    success, every job skips a draft, and the Tests jobs run the five parts
    (`ci-workflow.integration.spec.ts`, in `packages/verify`; the rules are held to small examples
    by `ci-workflow.unit.spec.ts`);
  - the WSL workflow (`.github/workflows/wsl.yml`): its triggers and `paths` filter, its runners,
    no secret, the WSL 2 proof and the exact version (`wsl-workflow.integration.spec.ts`, in
    `packages/verify`);
  - the pull request comment's images: the files in `assets/comment/` against the CLI's table of
    them (`COMMENT_IMAGES`), in both directions and in size, and each file against the rules of an
    image GitHub serves to every reader (`comment-images.integration.spec.ts`);
  - the licence texts of what is inside Bun (`packages/cli/licences/bun.json`) against the Bun
    `packageManager` pins, and the parts whose licence asks for more than its text against a table
    (`src/test/bun-licences.unit.spec.ts`, in `packages/cli`);
  - the manual (`manual/cli/`): each command page's options against the command's help
    (`commands/options-docs.unit.spec.ts`), each help's exit codes against its page and
    `exit-codes.md` (`commands/exit-codes-help-docs.unit.spec.ts`), `exit-codes.md` against the
    exit codes (`output/exit-codes-docs.unit.spec.ts`), the findings page and its contents against
    the finding codes and their severities, every page's links, anchors and headings
    (`manual.integration.spec.ts` in `packages/verify`), every action in a `yaml` block against the
    pin the repository's workflows give it (`manual-workflows.integration.spec.ts`, in
    `packages/verify`), and the install page's two checksum commands, run as written against a
    made-up release, and its `brew` commands against the tap and formula the release writes
    (`install-docs.integration.spec.ts`, in `packages/verify`), the guard the
    migrate command page shows for a base with no migrations yet, read from the page in both of
    its forms and run through `sh` (`migrate-guard-docs.integration.spec.ts`, in
    `packages/verify`), the link a failed command's error gives for that case against a
    heading of the page (`pipeline/first-migrations-docs.unit.spec.ts`), every link the CLI can
    give (each page it names, each command's page, each finding's section, the steps for a changed
    Bun) against the files and headings of the manual at this commit, which a release's tag keeps
    (`manual/links-docs.unit.spec.ts`), and every address of the manual a page holds, code blocks
    included: none on `main`, and each at a release's tag to a page and heading that exist, and
    every version of Bun a page names against `packageManager` (both in
    `manual.integration.spec.ts`, in `packages/verify`);
  - each quick start of the manual (`quick-start-<tool>.md`, held by
    `quick-start.integration.spec.ts` in `packages/verify`). All of them have the same headings.
    Each has a config the CLI reads, and commands whose options the CLI takes. Its migrate command
    is the one `migrate-command.md` gives, and is the same in the shell, the Action and the gate.
    Its workflow and deploy job are those of `github-action.md` and `gate.md`, but for the tool's
    own lines. The tag and the secret a person types are the ones the job names, and the
    bookkeeping table it names is on the CLI's list;
  - what `manual/cli/versioning.md` says a `0.x` release keeps: the exit codes, the Action's inputs
    and outputs and the JSON record's fields, as a committed list against the code (the CLI's
    constants, `action.yml`, records the CLI's code builds), where a name the list has and the code
    lacks needs the changelog's words for it, and the Action page's input and output tables against
    `action.yml` (`kept-surface.integration.spec.ts`, in `packages/verify`).
    A check that reads the CLI's code lives in the CLI's package; one that reads only committed
    files lives in `packages/verify`. The kept-surface check is the exception: it reads the CLI's
    constants and builds its records, but also the changelog and `action.yml`, which only this
    package reads together.

  Others join when what they guard exists: the editors' JSON Schema against the config's zod
  schema, and the config reference against the schema. The file `bfloo init` writes is held to
  the reader by unit specs instead, as every config it can build is read back (as of 2026-10-20).

- **End-to-end tests**, a browser driving a user interface, don't exist: this repository has no
  interface to drive yet (as of 2026-10-17), and whether it will need them is decided when it has
  one.

Where a behaviour is tested:

- a decision worked out from its inputs (which source a variable comes from, whether a host gets
  verified TLS, what a problem says and on which line): a unit test;
- what a folder, a file, git or PostgreSQL does with our code (finding the config from a folder
  below it, a read-only session refusing a write, a wrong certificate refused): an integration
  test;
- what a command prints, exits with and leaves behind, from its arguments: a binary test;
- whether a released binary starts where it's installed: a smoke test;
- whether a lock file, a document or a generated file still matches its source: a drift check.

## What we test, and why

A test is written for a promise the code makes: something it must do, or something it must refuse.
This section is how to find those promises, which come first, and where each is tested. How to
write the test is in each kind's guide.

### Start from the promises

A promise is what `--help` says a command does, what a doc comment says always or never happens,
what a command exits with, what a message tells a person to do. "`bfloo env` never prints a value"
is one: a test runs it with a password in a variable and checks the output for it. "This function
calls that one" is not: it is the code's shape, and a test of it breaks on every refactor while
catching nothing.

### Every promise to act has a promise to refuse

What a command must refuse is as much its behaviour as what it does, and it is where the harm is.
Ask each command seven questions, and each answer that names a refusal is a test:

- **Which database?** The one the user named and no other: `--env production` reaches production's
  database, and a variable from the shell that hides one in a `.env` file is used, and said so.
- **What input?** Malformed, unexpected, hostile: a YAML file with a key written twice, a key that
  doesn't exist, a password pasted where a variable belongs, a file whose aliases would expand into
  gigabytes, a `.env` line with odd quoting.
- **When?** Expired or out of date: a server certificate past its date, a server that runs
  PostgreSQL 14 when Bfloo supports 15 to 18.
- **How many?** Every environment and every database, each reported: one connection that fails
  doesn't hide the others, and doesn't stop them being checked.
- **Twice, or together?** `bfloo init` run a second time refuses, and leaves the first file as it
  was; two started at once in one folder leave one whole config, never a mix of both.
- **What could it give away?** A password in stdout, in stderr, in an error, in a file `init`
  writes; a value `bfloo env` was only meant to locate.
- **While what is down?** The database refuses the connection, never answers, drops it halfway,
  or wants TLS we can't verify: the command says which, exits non-zero, and never hangs.

### A refusal leaves nothing behind

A test of a refusal checks the answer and that nothing happened: no file written, none changed, no
row in the database, no connection left open, no temporary folder left behind. A refusal that
answers right and still writes half a config is the bug the test is for. Take `bfloo init` in a
project that already has a config: the test checks its message and exit code, and that the file
holds exactly what it held before.

### Most harm first

When choosing what to test next, start where a mistake does the most harm:

1. what can't be undone in a user's database: first, that the command that connects to one only
   reads it (`bfloo ping`, whose session is read-only, `readOnly`); then every change Bfloo makes
   to one;
2. what gives a secret away: a password printed, logged, or written to a file someone commits;
3. the wrong target: a command reaching a database the user didn't name;
4. the rest.

Copy that only has to read well is checked by reading it, not by a test.

### One behaviour, one place

A rule is tested once, where it is decided ([where a behaviour is tested](#the-kinds-of-test)):
which source wins when a variable is in the shell and in a `.env` file is a unit test of the
resolver. The level above tests what only it can show: that the rule is wired in, what the real
thing does, the whole answer. A binary test of `bfloo env` checks that the override is reported
and the value isn't printed, not again every order the resolver knows. A bug found at a higher
level gets its test at the lowest level that reproduces it.

The refusals each kind is best placed to catch:

- **unit tests:** a decision's every branch and both sides of its boundaries, and what must hold
  for every input, hostile ones included ([property tests](unit.md#property-tests));
- **integration tests:** what PostgreSQL, TLS, the file system or git refuse, and that our code
  reads their refusal right ([what an integration test covers](integration.md#what-an-integration-test-covers));
- **binary tests:** a command's refusals as a whole: the exit code, which stream the message goes
  to, and an output that gives nothing away;
- **smoke tests:** none: a smoke proves that what we ship runs, which no behaviour test can, and
  doesn't stand in for one.

### A test that can't fail goes

A test earns its place by failing for a plausible bug ([seen failing](#what-well-tested-means)).
One that no plausible bug could fail, or that tests what another at the same level already does,
is deleted. Mutation testing, which breaks the code in many small ways and counts what no test
noticed, would measure this; none runs here yet (as of 2026-10-17).

## Where the files live

A test sits beside the code it covers, under `src/`, and its name says which kind it is:

| File                    | What it is                                                                    |
| ----------------------- | ----------------------------------------------------------------------------- |
| `x.unit.spec.ts`        | a unit test of `x.ts`                                                         |
| `x.integration.spec.ts` | an integration test of `x.ts`: real files, git or PostgreSQL                  |
| `x.docker.spec.ts`      | an integration test that runs `docker` itself, to start containers of its own |
| `x.binary.spec.ts`      | a binary test: the compiled `bfloo`, run as a process                         |

- **The kind in the name is the house rule, and lint holds it:** a spec named anything else, or
  sitting outside `src/`, is refused. Bun itself would run any `*.spec.ts` or `*.test.ts` it
  finds, anywhere.
- **`.docker.spec.ts` says which lane the file runs in** ([Lanes](#lanes-and-workers)): a spec that
  runs the `docker` command, or code that does, to start a container of its own (the throwaway
  database `bfloo review` and `bfloo gate` start, the harness's own container) is named so, and
  runs one file at a time after the others. A spec that only uses the run's PostgreSQL
  (`describePostgres`) is not one: that server is the harness's, started once before every file. A
  spec named any other way that runs `docker` fails, saying to rename it.
- **Test-only code** lives in a package's `src/test/` or in a `<name>.fixtures.ts` beside the specs
  that share it, and opens with a `// Test only:` line saying what uses it. Shipped code can't
  import it, nor `bun:test` or `@bfloo/test-harness`: lint refuses all three
  ([AGENTS.md](../../AGENTS.md)). A package may expose such a file to other packages' specs, in its
  `exports`: `@bfloo/database/test/postgres.fixtures` is the settings of a test's database.
- **What every package's tests share** lives in `@bfloo/test-harness`: the test script, the setup
  every spec file gets, and the helpers for temporary folders, PostgreSQL and the binary. When
  `bun run verify` runs the tests, the test script writes to a file `verify` names
  (`BFLOO_TEST_PROGRESS`) how many spec files the lanes of all passes will run, once, before the
  first pass starts, and a `lane` line with the lane's file count after each lane's `bun test`
  ends (on every pass and both lanes, also when the lane failed, crashed or a signal stopped it,
  so after every `file` line of its files), and the setup adds a line as each test ends and as
  each spec file ends. Every line goes through one writer, `progress-notes.ts`: one short append,
  which keeps whole the lines of processes writing at once, such as the workers of a lane and the
  packages' test scripts, which run at the same time (as of 2026-11-27); a spec holds it with 16
  processes. So `verify` can show the run's percent, the files done out of the total and the
  tests passed (`56% · 170 of 302 files · 4,210 passed`, of the whole run, never of one package),
  and the path of the log of a failed run ([the log of a failed run](#the-log-of-a-failed-run)); they write nothing otherwise. What
  `verify` reads from the file: `files` and a number, once as a package's run starts, which it
  holds to the count it made before (below); `test` as each test ends; `file` as each spec file
  ends; `lane` and a number after each lane's `bun test` ends, which it counts as that many files
  done, so a spec file that dies before it notes its end is still counted when its lane ends: a
  package's files done are those of its ended lanes plus its `file` lines since its last `lane`
  line, never more than it announced (as of 2026-11-27); `failure-log` and a path, the log of a
  failed run; and `failures` and a path, the JSON of its failures beside the log, which `verify`
  reads (as of 2026-11-28). Packages
  run at the same time, so their lines interleave in the file; each package's own are in order.
  **`BFLOO_TEST_COUNT_ONLY=1`** makes the script announce those files and exit 0 before it builds,
  pulls, starts a container or runs a test (a package with no spec files exits 1 before
  announcing; a part of the run with nothing to run announces 0 and exits 0: "Lanes and
  workers"), which `verify` runs on every run, right after the rule below, to know each
  package's files. `verify` then holds that count to the run: the Tests check fails when the count
  could not be made (its run exited non-zero, or a package with a test script announced nothing in
  it), and when a package's real run announces another number of files than it was counted at
  (`@bfloo/cli   203 counted, 205 run`); a package that counts but never announces its real run,
  as when its build fails, is left out of the comparison of a run that failed, its own failure
  being the one shown, and named (`@bfloo/cli   203 counted, none announced`) in a run that passed.

## Commands

```sh
bun run test                                        # every package's tests, all kinds
bun run --filter @bfloo/cli test                    # one package
bun run --filter @bfloo/cli test src/config/read.unit.spec.ts   # one spec file
bun run --filter @bfloo/cli test --test-name-pattern 'password' # tests whose name matches
bun run verify                                      # format, types, lint, lockfile, every test
bun run verify types lint -q                        # only those checks, only the verdict
```

A package's `test` script is the harness's test script, never a bare `bun test`: it gives each
spec file a fresh process state and keeps out `.env` files, libpq's `PG*` variables, GitHub's
`GITHUB_ACTIONS` (with it Bun prints `::group::` and `::error` lines of its own, so the output is
the same on every machine) and every `GIT_` variable (a git hook, such as the pre-push hook that
runs `bun run verify`, exports `GIT_DIR` and its kin, which would send a spec's own temporary
repository to the hook's; as of 2026-12-01); in a package whose specs need them, it also builds
the binary once and starts PostgreSQL once, before the first spec file
([integration.md](integration.md#where-tests-live-and-run)). A bare `bun test` skips all of that;
the PostgreSQL and binary specs notice and fail with one message saying so. `bun run verify` holds
the rule (as of 2026-11-27): the Tests check fails before it counts or runs anything when a package
with a `test` script has no `name` or a script other than `bfloo-test`, alone or with arguments (no
`&&`, `||`, `;`, `|`, `&`, redirection or substitution in them); the harness's own package, which
provides `bfloo-test`, runs `bun --no-env-file` and its bin's file instead. `verify` also tells a
package's lines in `bun run test` by those names, so a package off the harness would be read as
nobody's.

### Lanes and workers

The script lists the package's spec files itself and runs them in two lanes, each as its own
`bun test`, saying on stderr which starts and how many files it runs:

- **The quick lane** holds every file that starts no container of its own, and runs them
  **together**, in worker processes, each file in a fresh process state of its own. The workers
  are as many as the machine has cores (`availableParallelism()`: about 12 on a laptop, 2 on
  GitHub's runner), or the number in **`BFLOO_TEST_WORKERS`**, a positive whole number, such as
  `BFLOO_TEST_WORKERS=2` to try CI's setting at home. Anything else is refused before anything
  starts, with exit code 1. The results never depend on the number, only the time. The number is
  the only way to set the workers: a `--parallel` flag, with or without a number, is refused the
  same way, as it would reach both lanes and parallelise the container lane too.
- **The container lane** holds the `*.docker.spec.ts` files, and runs after the quick lane, **one
  file at a time**, so Docker never boots more than one file's containers at once. It runs also
  when the quick lane failed, so one run shows every failure.
- **A lane that ends without Bun's summary fails.** A test that calls `process.exit(0)` ends its
  lane's `bun test` with exit code 0 and no summary, and the files after it never run (with
  `--parallel` Bun reports a crashed worker and exits 1, so the container lane is the one at risk).
  So a lane that exits 0 must have printed Bun's summary (`Ran N tests across M files.`), or the
  line saying a test name pattern matched nothing, with the lane's own count of files; otherwise it
  fails with code 1, and the script says why on stderr and in the log. A test that prints such a
  line itself and then exits is not caught.
- **A lane with no file is not run.** The script's exit code is the first lane's that failed; a
  signal stops the run, and no lane starts after it. The primary pass's container is removed
  however its lanes end; each other pass's container is removed before the next starts.
- **Passes over PostgreSQL majors.** The lanes above are the pass over the primary major (16). A
  run also makes a pass over each other major (15, 17, 18), with a server of that major, one at a
  time, when a spec file holds a suite declared `describePostgres(…, { versions: 'every' })`: that
  pass runs the quick-lane files that hold one, named `Quick lane, PostgreSQL 17`, and in them
  only the tests of the suites whose title ends with its version (it adds a test name pattern,
  joined to the person's own `-t` when there is one), so the file's other suites run on 16 only; a
  pass with no such file is skipped, with no Docker call. A whole run (no path and no `-t`) takes
  all four majors; a run given a path or `-t` takes 16, and says so when a selected spec file holds
  an `every` suite; **`BFLOO_TEST_POSTGRES_VERSIONS`**, `all` or one major (`15` to `18`),
  overrides both (empty counts as unset), and any other value is refused with exit code 1. A
  failing lane does not stop the next pass. A suite with a `waits` option runs on 16 only, and the
  run lists it at its end. A suite with a `from` option is skipped, unlisted, on the majors before
  it.
- **One lane alone.** **`BFLOO_TEST_LANE`**, `quick` or `container`, takes that lane only: the
  other lane's files are left out of every pass in the plan, before anything is built or started,
  so a count only run announces what the real run of that part runs. Unset or empty takes both
  lanes; any other value (`Quick` too) is refused with exit code 1, as a wrong
  `BFLOO_TEST_POSTGRES_VERSIONS` is. With the variable for the majors, each part (a lane, a major)
  is a run of the same script, so CI can give each a job of its own. The container lane runs on 16
  only, so `BFLOO_TEST_LANE=container` takes no other major's pass.
- **A part with nothing to run succeeds, and announces 0 files.** A pass is made only for a major
  that has files in the lane. So `BFLOO_TEST_LANE=container` in a package with no
  `*.docker.spec.ts` file, or a major other than 16 in a package with no `every` suite, has no
  pass: the script says why in a line on stdout, names the variable that made the part empty,
  writes `0` as the files it announces to `verify` (with `BFLOO_TEST_COUNT_ONLY=1` or without),
  and exits 0, starting nothing. A path filter that matches no file is another case, a mistake:
  exit code 1.
- **The binary is built only for a run that will run a binary spec.** The script builds it when one
  of the files its passes run is a `*.binary.spec.ts`, so a part that runs the container lane
  alone, or another major's pass, builds nothing.
- **A guard keeps docker out of the quick lane.** The quick lane runs with a stand-in `docker` first
  on its `PATH`, made in a temporary folder for the run and removed after it, which writes "This
  spec runs docker: name it \*.docker.spec.ts, so it runs in the container lane." to stderr and
  exits with 1. A spec that sets its own `PATH`, or brings its own fake `docker`, is unaffected.
  The stand-in is a shell script, and on Windows a `docker.cmd` beside it, so it stops docker found
  through a shell (Git Bash) and the command line; a program that starts `docker.exe` without a
  shell is not stopped there (nothing here runs on Windows yet, as of 2026-11-21).
- **The arguments pass on.** A word that is not a flag filters the files by Bun's own rule, in each
  lane: a substring of the file's path, except a word that starts with `./` or `/`, which names
  one file exactly (or, for a folder, the files under it). A filter that selects no file ends the
  run with exit code 1, running nothing. The flags (`--test-name-pattern`, `--randomize`,
  `--timings=…`) go to both lanes, but for these, refused with a sentence that says why:
  `--parallel`, as above; `--reporter`, `--reporter-outfile` and `--reporter-junit-suites` (the
  script asks for each lane's JUnit report itself, see
  [the log of a failed run](#the-log-of-a-failed-run)); `--files-from`, whose files would run in
  both lanes; and `--isolate` with a value, which keeps the files less apart. A test name pattern
  (`-t`, `--test-name-pattern`) usually matches in one lane only, so the script adds
  `--pass-with-no-tests` to both lanes: a lane the pattern matches nothing in passes. The cost: a
  pattern that matches no test anywhere also exits with 0, so read the counts Bun prints.
- **Every spec file runs at the same time as others**, so it shares nothing with them but the
  package's PostgreSQL server of the pass and the machine: see
  [integration.md](integration.md#speed-and-flakiness) for what that asks of a spec.

### Supabase's image

One spec starts Supabase's own PostgreSQL image, the platform's `auth`, `storage` and `vault`
schemas and its roles as they are (as of 2026-11-28): `commands/review/supabase.docker.spec.ts`,
in the container lane. It runs `bfloo review` as a person runs it, on a project whose
`bfloo/config.yaml` names the image in its `image` key, and holds what a Supabase team relies on:
the image is ready within the CLI's limit; migrations that refer to `auth.users`, turn on
row-level security with a policy that calls `auth.uid()` and add a `citext` column replay on it;
the review passes and compares no table of the platform; the record says `auth`, `extensions` and
`vault` were not compared and holds the foreign key and the column type as references the change
adds; and the replay runs as the image's `postgres` role, which is no superuser there.

- **It runs only where `BFLOO_TEST_SUPABASE=1` is set**, exactly `1`: `describeOptIn` of the
  harness declares it. Without the variable the suite is skipped, and the test script lists it
  after the run, with the variable that runs it, under a line that counts it ("1 opt-in suite
  skipped"), and notes it for `verify`'s Tests line. A skipped opt-in suite is no failure, in CI
  or at home.
- **CI never runs it**: the image is large, and pulling it on every pull request is time spent on
  one spec. CI proves the same paths on the plain image instead, on PostgreSQL 15 to 18: the
  review command's integration spec makes an `auth` schema with `users` and `uid()` by hand, and
  an `extensions` schema, and replays the same migrations (`test/supabase.fixtures.ts` holds
  them, for both specs). What only the real image can show, that its roles and schemas are as the
  spec holds them, is what the local run is for.
- **How to run it**, with Docker running, after a change to the `image` key's code, to the
  throwaway's start or to the references, and when Dependabot proposes a new build or tag of the
  image. The first run pulls it:

  ```sh
  BFLOO_TEST_SUPABASE=1 bun run --filter @bfloo/cli test src/commands/review/supabase.docker.spec.ts
  ```

- **Its image is written once**, in `packages/test-harness/supabase.Dockerfile`, one `FROM` line
  pinned by the digest of the tag's multi-platform index; the spec reads it
  (`test/supabase.fixtures.ts`), so there is no second constant to keep equal. Nothing is built
  from the file and no test lane pulls it; Dependabot watches the folder (`.github/dependabot.yml`).

### The lock through PgBouncer

The throwaway database's lock is a transaction kept open for the whole run, which a transaction
pooler must keep on one server connection (as of 2026-11-28). Three spec files in the CLI package
run it through PgBouncer, in the container lane, so they need Docker and, in CI, run:
`pipeline/pooler-lock.docker.spec.ts` (`takeLock` through the pooler),
`commands/review/pooler.docker.spec.ts` (`bfloo review` on a pooled address) and
`test/pooler.docker.spec.ts` (the helper itself). A fourth runs the gate's count of rows and the
connection that watches it through the pooler, which must never cancel another client's work on
the same server connection: `rows/count-pooler.docker.spec.ts` (as of 2026-12-10).

- **What they hold:** through PgBouncer in transaction mode, a second take is told the lock is
  taken, through the pooler or straight; a holder killed (a process of its own, with SIGKILL) or
  cut off (`cuttingRelay`) leaves no lock, said by `pg_locks` on PostgreSQL directly, never
  through the pooler, and the cut one is heard (`HeldLock.lost`); a pooler that ends an idle
  transaction (`idle_transaction_timeout`) ends the lock, heard the same way; a concurrent index
  build (`CREATE INDEX CONCURRENTLY`) through the pooler finishes beside the lock; a pool of one
  server connection, which the lock's transaction holds, ends what comes next (a second take, the
  review's read of the server) in a stated failure after PgBouncer's wait limit
  (`query_wait_timeout`, set to three seconds in the spec), never a hang; a review on a pooled
  address passes, and a second review started while it replays is refused as another run using the
  database. In statement mode, which forbids a transaction of several statements, the take is a
  problem, never a lock, and a review stops before any migration, saying the throwaway database
  could not be locked, exit 4 (as of 2026-11-28). A review on a pooler that ends an idle
  transaction before the migrate command finishes stops with no verdict, exit 4, and the head's
  migrations never run: the migrate command waits for a file the test makes once the pooler has
  ended the lock, never for a clock. Supavisor and Neon's pooler are not run live.
- **Beside them, with no pooler** (the run's PostgreSQL, a relay in the middle, as of 2026-11-28):
  `pipeline/replaying-lock.integration.spec.ts` and `commands/review/lock.integration.spec.ts` hold
  a lock that can't be taken (refused before any command), a lock cut while a command runs (no
  verdict, though the command finished or failed), and a lock the network dropped with no word
  (caught by the check before the outcome, a failed command's too); the command waits for a file
  the test makes after the cut, and the test waits until the server holds no lock before it does,
  so no sleep decides a result. `pipeline/replaying-pooler.integration.spec.ts` and
  `commands/review/pooler-hint.integration.spec.ts` hold the hint of a direct address (with a fake
  recogniser, as no Neon or Supabase pooler can be reached), and
  `pipeline/pooler-address.unit.spec.ts` the host and port `poolerOf` reads, from the address as
  written.
- **The helper** is `startPooler` (`test/pooler.fixtures.ts`): a Docker network of its own, a
  PostgreSQL of the harness's pinned images (the primary major unless given) and a PgBouncer on it,
  its mode, pool size and any other setting given by the spec, each published on `127.0.0.1` alone,
  and a wait until a query goes through PgBouncer. Every container and the network carry the label
  `bfloo-test.pooler-run` with the run (`<host>/<pid>`) and one of the start's own. It is called
  inside a test, which removes everything as it ends, whether it passed, failed, threw or timed out;
  a start that fails removes what it made before it throws, and a start the test's end cuts removes
  what it makes after it (`test/pooler.docker.spec.ts` holds each, naming an image that does not
  exist, a PgBouncer that stops and one that never answers). A run that is killed, or whose
  machine stops, runs no removal, so the first start of the next process sweeps the containers and
  networks of runs of this machine whose process has ended (`sweepPoolerLeftovers`, held by the
  same spec on containers and networks it plants), and keeps a live run's. The image pulls of one
  start share two minutes, so a slow registry ends in the pull's own error, and every query has a
  limit, so a server that takes a connection and stalls ends in an error, not the test's timeout.
  `test/pooler-image.unit.spec.ts` holds the reading of `pgbouncer.Dockerfile`, in the quick lane,
  with no Docker.
- **Its image is written once**, in `packages/test-harness/pgbouncer.Dockerfile`, one `FROM` line
  pinned by the digest of the tag's multi-platform index (linux/amd64 and linux/arm64). The helper
  reads it and pulls the image the first time a spec starts it: the test script pulls only the
  PostgreSQL images. Dependabot watches the folder (`.github/dependabot.yml`), and a spec in
  `packages/verify` holds every `FROM` of every Dockerfile in it to a digest.
- **How to run them,** with Docker running:

  ```sh
  bun run --filter @bfloo/cli test src/pipeline/pooler-lock.docker.spec.ts
  ```

### The log of a failed run

A run that fails leaves a log, because what a terminal or a hook printed is gone once it scrolls,
and `verify` shows each failed test from the run's results, cut between failures to 150 lines
(as of 2026-11-28). The script
shows each lane's output as it comes and keeps all of it; when the run fails, it writes one file
and says its path as its last line:

```text
Log of this failed run: /path/to/repo/.test-failures/2026-11-23T141502Z-bfloo-cli-4242.log
```

- **Where.** `.test-failures/` at the repository's root, which git ignores: one log a run, named
  by the UTC date and time, the package and the process, so two packages, and two runs at once,
  never overwrite each other. Beside each log is a `.json` of the same name, the run's failures
  for `verify` to read (below). The newest 20 runs stay, a log and its JSON together; older ones
  are removed. A JSON whose log is gone (it could not be written, or someone removed it) is a run
  of its own, kept or removed by its age by the same count, as is a log with no JSON. Only files
  named as a run's are looked at. Outside a repository the folder is the package's own. The script
  asks git for the root without its `GIT_` variables, so inside a git hook, which exports
  `GIT_DIR`, the folder is still the repository root's, not the package's.
- **The JSON of the failures.** `.test-failures/<the log's name, with .json>`, written for a failed
  run only, as the log is, and written apart from it: one that cannot be written is said, with
  why, and the other is still written and still noted in the progress file. It is plain JSON (every
  field present, `null` where a value is absent), `version` 1, with every string as the harness
  has it and none cut, so a reader that prints one makes it safe and cuts it first. It holds the package's name and its folder relative to the
  repository's root (`.` for the root), `steps`, each step that failed and is no lane (the build,
  the built binary's start, PostgreSQL, Docker or openssl in CI, the script breaking itself) with
  its name, exit code and the harness's sentence, and `lanes`, each lane that failed with its name,
  the line the script printed as it started, its exit code and its result as the log says it: the
  failed tests (file, line, describes, name, type, message, text and place), the files that failed
  to load and the errors outside tests with the console's block for each, the files with no test,
  why no report was read, the harness's sentence, the console shown when nothing names the
  failure, and the notes. The shape is stated, field by field, in the doc comment of
  `FailuresFile` (`runner/failure-json.ts`).
- **What it holds.** The date, the commit (`abc1234, clean`, or `with uncommitted changes`), the
  package, the worker count, the order (the seed when it was random, which runs it again, the one
  thing still read from Bun's console), each step's command and exit code, then what each lane
  that failed says (below), then the **whole** output of each step that failed, untrimmed and
  without colour codes.
- **How the failed tests are found: Bun's JUnit report, not its console.** Each lane is run with
  `--reporter=junit --reporter-outfile=<file>`, beside the console, in a folder of the run's own
  in the system's temporary folder (removed with the run's other logs; a `--reporter` or
  `--reporter-outfile` flag of your own is refused, as `--parallel` is). With several workers Bun
  prints an error wherever a worker's message lands, at times under another file's header, so the
  console cannot say for certain which file a failure belongs to; the report holds one suite for
  each file Bun came to, each test with its file, line and describes, and each failure's whole
  text, where it happened (its first stack frame, which may be a helper's file) included.
  `runner/junit.ts` reads it with Bun's own XML parser and refuses, as a `{ problem }`, whatever it
  does not know (an element, a count that differs from the root's, a file in two suites); the
  `<properties>` Bun opens each file's suite with when the run has a CI job's or a commit's
  variables (`GITHUB_SHA`, which every GitHub Actions job has, and other CIs' commit and job
  address variables, which `runner/junit.ts` lists), the job's address and the commit,
  it checks and leaves aside (as of 2026-12-01); and
  `runner/lane-result.ts` makes one **result** for the lane of the report, the lane's exit code,
  its files and its console. What it says, by rule (as of 2026-12-29, Bun 1.5.0):
  - **The failed tests**, each once under its own file, with its place: the error's first frame
    (`file:line:col`), else the test's own line. A failed `beforeAll` or `afterAll` is `(unnamed)`
    in the report, and the log says `(a beforeAll or an afterAll)`.
  - **Files that failed to load** (a syntax error, a missing import, a helper that throws as the
    file loads): the console's own block for the file (`# Unhandled error between tests`), under its
    header, is kept whole. The report alone would not do: it names most such errors, as a case
    `(unhandled error)`, but a file with several syntax errors has an empty suite there, as one with
    no test has. The blocks are used only when they can be paired to files for certain: the count of
    blocks must be the one Bun's summary states, every block must sit under the header of a file of
    the lane, none may be cut short, every error the report names must have its block under that
    file, and a block the report doesn't name, under a file that ran, must not leave a file with no
    block of its own (it could be that file's, printed under another's header). Otherwise the errors
    are those the report names, the lane's console is shown beside them, and a note says why.
  - **Files with no test in the report and no error of their own**: such a file is a note, never a
    failure. It registered no test, or never ran: a lane
    that bailed out (`--bail`) stops before its later files, and the log cannot tell the two apart.
  - **A title may differ from the test's name**: Bun's writer drops control characters from a name
    instead of escaping them, and an empty name is written `(no name)`.
  - **No report** (`Bun wrote no report`: a lane run one file at a time that a test ended with
    `process.exit(0)`) or **a refused report** (`Bun's report could not be read: <why>`, for
    instance a report naming a file the lane was not given): the log says so, and
    the lane's whole output below is all there is to go by. A lane that exited 0 is a pass
    whatever its report, and writes no log. The result also keeps the lane's console, Bun's own
    output without the sentence the script adds (which the log has), without its passing tests'
    lines (`(pass)`, `(skip)`, `(todo)`, and the list of failed tests
    Bun ends a long run with), for what reads the result, and so does a lane that failed with
    nothing named. A lane that exits 0 while its report names a failure is made one.
  - Each lane's report is deleted before the lane runs, so a stale one is never read.
- **A failure with no test's name** (a build that broke, the runner crashing, no Docker in CI) gets
  a log too, with what it printed: `Failed tests: none named.` A wrong `BFLOO_TEST_WORKERS`, a
  wrong `BFLOO_TEST_POSTGRES_VERSIONS` or `BFLOO_TEST_LANE`, a flag the script refuses (above), a
  suite for every major declared outside a spec file or in a
  `*.docker.spec.ts` one, or no spec file ends the run with a message and writes no log.
- **One form of output.** The script runs Bun without `GITHUB_ACTIONS`, so Bun prints the same
  form on every machine (no `::group::` or `::error` lines of its own): a `(pass)` line for each
  test, unless an AI agent's variable such as `CLAUDECODE` is set, where Bun leaves those lines
  out. `verify` shows only what failed, the same in both.
- **A passing run, or one a signal stopped, writes nothing and prints nothing about a log.**
- **In `verify`.** A failed Tests check shows what the harness's JSON says (`failures-file.ts`
  reads it, `failure-report.ts` lays it out), never what Bun's console says, which no rule of
  where its lines sit could tell to a file when workers print at once. For each package that
  failed, in the order its results came, its name; for each lane that failed, its line as the
  script printed it; and for each failed test `✗ <title>` (its describes and name joined by `>`,
  the name bold and whole; a failed `beforeAll`, which Bun calls `(unnamed)`, said in words), on
  the next line its place in cyan (the error's first frame, `file:line:col`, which may be a
  helper's file, else the test's own `file:line`, else its file), then the lines of source around
  the place (five before it, the line, a caret under the column; dim), read from the file the
  place names but only from inside the package's folder (a place that resolves outside it, by a
  path or a link, shows no source, and neither does a file that can't be read or is over 2 MB),
  then the error's whole text as Bun wrote it, with Expected and Received or the diff, two errors
  included. A file that failed to load is `✗ <file> failed to load` and the console's block for it,
  whole; an error outside a test under a file that ran, its own line and block; a lane that
  ended with no report or whose report could not be read, the harness's sentence, the reason and
  the console it kept (dim); the files with no tests, one `•` note line; a step that failed (the
  build, PostgreSQL, Docker), `✗ <step>: <sentence>`. Everything a test wrote is made safe first
  (control codes removed). A package whose results can't be read (none written, a file of another
  version or with a wrong field, another package's) says so, with the reason, then shows what
  the script printed of it but for its passing tests' lines, the list of failed tests Bun ends a
  long run with and the runner's own lines (`Exited with code N`, the log's
  `Log of this failed run`): never an empty failure. A passing lane and a passing test show nothing.
  The report is cut, outside CI and on the step summary, to 150 lines, between failures and never
  inside one (the first is always whole); the failures it leaves out are named one line each
  (`✗ title  place`, at most 30, then `… and N more`), and a console shows its last 40 lines. In CI
  nothing is cut. Then comes the log, after the failures and before `Everything:`: the line
  `Failed tests' full output: <path>`, also with `-q` and for a log that cannot be read; in CI,
  which has no folder to keep,
  `verify` prints the log instead in a collapsed `::group::` of the job's log with that title,
  between `::stop-commands::<token>` and `::<token>::` (a token its text does not hold), so that
  nothing in it can end the group or make an annotation. In CI the whole report is fenced
  the same way, and with `-v` each check's streamed output (which the fence also keeps from making
  its own annotations and groups): GitHub reads a line as a command when it starts with `::` after
  any spaces, so indenting never stops one. The script tells `verify` the path through the
  progress file (`BFLOO_TEST_PROGRESS`), as a `failure-log` line, and the path of the JSON as a
  `failures` line, which `verify` reads (as of 2026-11-28).

The log is for naming the test that failed. A test that fails once and passes on the next run is a
flaky test, and that is a bug: [name it in the log, find its cause and fix it](unit.md#speed-order-and-flakiness),
the day it is found.

## When each runs

- **Before every push**, the pre-push hook runs `bun run verify`
  ([the git hooks](../../CONTRIBUTING.md#what-the-git-hooks-do)), but for a push of deletions
  alone, of tags alone whose commits `main` already holds, or of commits a whole `bun run verify`
  passed here (push with `bun run verify && git push`). The PostgreSQL specs run when
  Docker is running, and their TLS specs when openssl is there too; when either isn't, the specs
  that need it are skipped, and `verify`'s Tests line says how many and why even when everything
  else passes. `bun run test` lists them by name.
- **On every pull request**, CI runs the tests with Docker and openssl, and every PostgreSQL spec
  runs: in CI, a missing Docker or openssl fails the run instead of skipping. It runs them in five
  parts at the same time, a job each, `bun run verify tests` with the part's
  `BFLOO_TEST_POSTGRES_VERSIONS` and `BFLOO_TEST_LANE`: PostgreSQL 16's quick lane, its container
  lane, and the passes on 15, 17 and 18. Together they run what one whole run does, and each
  counts its own spec files. `Checks` passes only when every part and the `Code` job did
  (`.github/workflows/ci.yml`; `ci-workflow.ts` of `packages/verify` holds it).
- **Nothing is cached**: every run runs every test.
- **On a release tag**, the release workflow's `verify` jobs run each platform's binary before it is
  published, and `verify-install` the published one ([smoke.md](smoke.md)); a pull request that
  changes the install route also runs the WSL workflow.

## What well tested means

- **Every behaviour the code promises has a test that fails when it breaks.** Not every line: a
  test with weak assertions runs as many lines as a good one.
- **A bug gets a failing test before its fix**, and stays fixed.
- **Refactoring doesn't rewrite tests.** Tests that break while the result stays right were testing
  how the code works, not what it does.
- **A failure points at its cause**, from its name and its message alone.
- **The suites are fast and never flaky** ([unit.md](unit.md#speed-order-and-flakiness)).
- **Coverage is a map of what never ran, not a score**, and Bun's map has holes: no branches, and
  no file that no spec loads ([unit.md](unit.md#coverage)).
- **Every new test has been seen failing.** Break the code it covers once, and watch it say so.
