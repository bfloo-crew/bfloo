# Testing

Each kind of test here answers one question, and none of them can answer another's. This page is
the map: what each kind is for, what deserves a test, where its files live, when it runs, and which
guide says how to write one.

The commands these guides take their examples from are `bfloo init`, `bfloo env` and `bfloo ping`,
all three built as of 2026-10-20; a bare `bfloo` checks the project's `bfloo/config.yaml`.

## The kinds of test

- **Unit tests** ask: **is this logic right?** One module's behaviour, in one process, with nothing
  outside it: no file written, no child process, no database, no network, no real time, and no
  environment the test didn't build. Milliseconds each. [How to write one](unit.md).
- **Integration tests** ask: **does our code agree with the real thing?** Our modules against real
  files in a throwaway folder, a real git, and a real PostgreSQL 16 in Docker. A test takes
  milliseconds once the real things are up; starting them costs seconds, once per run.
  [How to write one](integration.md).
- **Binary tests** ask: **does `bfloo`, as it ships, do what a person sees?** The compiled binary,
  run as a process: arguments, a folder and an environment in; an exit code, stdout and stderr out.
  [How to write one](integration.md#binary-tests).
- **Smoke tests** ask: **does what we ship start on the machines it ships to?** A released binary,
  installed the way a user installs it, on each system it's built for. None exist yet: they come
  with the first release (as of 2026-10-17). [What they will be](smoke.md).
- **Drift checks** ask: **do two things that must agree still agree?** They test no behaviour; they
  keep a second source of truth in step with the first, and name what is out of step:
  - the Bun version against `packageManager`, and the lockfile against every `package.json`
    (`bun run verify`);
  - the credential check run over every file in the repository, so the repository passes its own
    rule (`no-secrets.integration.spec.ts`);
  - every GitHub Actions file against the workflow-safety rules
    (`workflow-safety.integration.spec.ts`);
  - the manual (`manual/cli/`): each command page's options against the command's help
    (`commands/options-docs.unit.spec.ts`), `exit-codes.md` against the exit codes
    (`output/exit-codes-docs.unit.spec.ts`), the findings page against the finding codes, and
    every page's links, anchors and headings (`manual.integration.spec.ts` in `packages/verify`).
    A check that reads the CLI's code lives in the CLI's package; one that reads only committed
    files lives in `packages/verify`.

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
  PostgreSQL 17 when Bfloo supports 16.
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

| File                    | What it is                                                   |
| ----------------------- | ------------------------------------------------------------ |
| `x.unit.spec.ts`        | a unit test of `x.ts`                                        |
| `x.integration.spec.ts` | an integration test of `x.ts`: real files, git or PostgreSQL |
| `x.binary.spec.ts`      | a binary test: the compiled `bfloo`, run as a process        |

- **The kind in the name is the house rule, and lint holds it:** a spec named anything else, or
  sitting outside `src/`, is refused. Bun itself would run any `*.spec.ts` or `*.test.ts` it
  finds, anywhere.
- **Test-only code** lives in a package's `src/test/` or in a `<name>.fixtures.ts` beside the specs
  that share it, and opens with a `// Test only:` line saying what uses it. Shipped code can't
  import it, nor `bun:test` or `@bfloo/test-harness`: lint refuses all three
  ([AGENTS.md](../../AGENTS.md)). A package may expose such a file to other packages' specs, in its
  `exports`: `@bfloo/database/test/postgres.fixtures` is the settings of a test's database.
- **What every package's tests share** lives in `@bfloo/test-harness`: the test script, the setup
  every spec file gets, and the helpers for temporary folders, PostgreSQL and the binary. When
  `bun run verify` runs the tests, the setup also adds a line to a file `verify` names
  (`BFLOO_TEST_PROGRESS`) as each test ends, so `verify` can show how many have passed; it writes
  nothing otherwise.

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
spec file a fresh process state and keeps `.env` files out; in a package whose specs need them, it
also builds the binary once and starts PostgreSQL once, before the first spec file
([integration.md](integration.md#where-tests-live-and-run)). A bare `bun test` skips all of that;
the PostgreSQL and binary specs notice and fail with one message saying so.

## When each runs

- **Before every push**, the pre-push hook runs `bun run verify`
  ([the git hooks](../../CONTRIBUTING.md#what-the-git-hooks-do)). The PostgreSQL specs run when
  Docker is running, and their TLS specs when openssl is there too; when either isn't, the specs
  that need it are skipped, and `verify`'s Tests line says how many and why even when everything
  else passes. `bun run test` lists them by name.
- **On every pull request**, CI runs `bun run verify` with Docker and openssl, and every
  PostgreSQL spec runs: in CI, a missing Docker or openssl fails the run instead of skipping.
- **Nothing is cached**: every run runs every test.
- **Once there are releases**, a smoke of each released binary joins these
  ([smoke.md](smoke.md)).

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
