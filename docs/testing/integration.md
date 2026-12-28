# Integration tests

An integration test answers one question: **does our code agree with the real thing?** That means
real files in a real folder, a real git and a real PostgreSQL. It runs our code against
throwaway copies of each on this machine, so a run pays seconds to start them, once, and the
PostgreSQL specs need Docker. In return it proves what no unit test can: that the file system, git,
the driver, TLS and the server do what our code expects of them.

How a test is shaped (names, exact assertions, no logic) is the same as in [unit.md](unit.md). This
page is what changes when a real thing is in the loop. The other kinds of test, the question each
answers, and which promises deserve a test are in [the overview](README.md).

## Two levels

This page is the guide for two kinds of test, which share the real things and the harness, and
answer different questions ([the overview](README.md#the-kinds-of-test)):

- **Integration tests** call one package's code directly against the real thing: the config
  finder in a real folder, the `.env` reader on real files, a ping against a real server, a
  `packages/verify` check in a real git repository.
- **Binary tests** run the compiled `bfloo` as a process and drive it the way a person does:
  arguments, a folder and an environment in; an exit code, stdout and stderr out
  ([Binary tests](#binary-tests)).

## What an integration test covers

- **Files and folders:** the config found from a folder below the project, and not from beside
  it; a file missing, unreadable, empty, or not YAML at all; a problem's line and column right in a
  file with Windows line endings or a byte-order mark; only the `.env` files the config lists read,
  and a listed one that is missing named in the message.
- **PostgreSQL, for real:** each error the code maps (a wrong password, `28P01`; a database that
  doesn't exist, `3D000`) is what the server really reports; the session a ping opens refuses a
  write; a ping leaves no session behind.
- **TLS:** a certificate from the right authority is verified; one from another authority, or for
  another host name, is refused; a server that won't speak TLS is refused when TLS is required; an
  expired certificate is refused.
- **Outages:** a port nothing listens on, a server that accepts and never answers, a connection
  dropped halfway: each said plainly, within its time limit ([Outages](#outages)).
- **git:** the checks in `.husky/checks`, run in throwaway repositories, as `packages/verify`'s
  specs do.
- **The install script** (`install.sh` at the root, as of 2026-11-30): `packages/verify`'s
  `install.integration.spec.ts` runs it under every POSIX shell the machine has (`sh`,
  `bash --posix`, `dash`), with the script on standard input as `curl … | sh` gives it, against a
  made-up release in a temporary folder (archives, a `SHA256SUMS`, served through
  `BFLOO_INSTALL_BASE_URL=file://…`). The PATH of each case holds stand-ins for `uname`, `sysctl`,
  `ldd` and `curl`, and links to the few real tools the script needs, so a case can have no sha
  tool. Each stand-in copies its standard input to a log that must stay empty, which holds the
  script to never reading it. A failed install is compared whole with what it must leave: the
  install folder as it was, with no temporary folder in it. The same spec holds the script's
  platforms to `release-targets.ts` and runs `shellcheck` over it: on a machine without
  `shellcheck` the case is skipped, but in CI, where it fails (ubuntu-24.04 ships the tool, as of
  2026-11-30).
- **The release workflow** (`.github/workflows/release.yml`, as of 2026-11-30): `packages/verify`'s
  `release-workflow.integration.spec.ts` parses the real file and holds it to the rules of
  `release-workflow.ts` and to the parts of its shape the rules do not say: the six jobs, no copy
  of a row of `release-targets.ts`, the sha256 checks before a download is opened, and the order of
  the draft, the uploads and the publish. `release-workflow.unit.spec.ts` breaks each rule once, on
  a small sound workflow. Nothing runs the workflow: only a pushed tag does, and each run is the
  proof of what the specs cannot see (a runner's tools, qemu, rcodesign's tarball); `v0.1.0-rc.1`
  was the first (as of 2026-12-07).
- **The tap workflow** (`.github/workflows/tap.yml`, as of 2026-12-07): `packages/verify`'s
  `tap-workflow.integration.spec.ts` parses the real file and holds it to the rules of
  `tap-workflow.ts`, its four jobs and their runners, no workflow but the release's calling it, and
  runs the push job's template check, taken from the file, with bash on the formula
  `homebrew-formula.ts` writes and on altered ones (a line added or changed, a NUL byte, a tag of
  the other kind). `tap-workflow.unit.spec.ts` breaks each rule once, on a small sound workflow.
  Nothing runs the workflow but the release's call of it, and its first run is the next release's:
  the proof of what the specs cannot see (Homebrew on the runners, the App's token, the tap's API).
- **The pull request's checks** (`.github/workflows/ci.yml`, as of 2026-12-11): `packages/verify`'s
  `ci-workflow.integration.spec.ts` parses the real file and holds it to the rules of
  `ci-workflow.ts` (the required job `Checks` needs every other job, runs however they ended and
  fails on any result but success, and every job skips a draft) and its Tests jobs to the five
  parts. `ci-workflow.unit.spec.ts` breaks each rule once, on a small sound workflow. Nothing runs
  the workflow but a pull request, and each run is the proof of what the specs cannot see.
- **The WSL workflow** (`.github/workflows/wsl.yml`, as of 2026-11-30): `packages/verify`'s
  `wsl-workflow.integration.spec.ts` parses the real file and holds the parts of its shape that
  make it a proof: it runs for a pull request that touches the install route and by hand only, has
  no secret and no write permission, runs its second job on `windows-2025` after the build, sets up
  WSL 2 with Ubuntu 24.04 by a pinned commit, fails unless `wsl -l -v` and the kernel say WSL 2,
  passes the folder's path to WSL, and compares the installed binary's version exactly. It has no
  rules module and so no unit spec: nothing in it is a rule to break on an example. Nothing runs
  the workflow: only GitHub does, and each run is the proof that WSL 2 works on the runner
  (GitHub does not document nested virtualisation for it, as of 2026-11-30).
- **Processes:** the commands bfloo runs for a team (`lib/command.ts`) are real shell commands in a
  real folder: how each ends, the environment it gets, the output kept, and a time limit that
  stops the command with its children. A test that starts a process is an integration test even
  for a lib file, as [unit.md](unit.md#what-a-unit-test-may-touch) keeps child processes out of
  unit tests.
- **The replay** (`replay/`, as of 2026-11-12): a small migrator in `src/test/` stands in for a
  team's own tool, run against `freshDatabase()` in a repository made with `createRepo()`. The
  migrator, and each command a test writes (`pwd >> "$WHERE"`), records the folder it runs in in
  the file `$WHERE` names; each test then looks for what the replay left behind (those folders and
  their temporary folder, worktrees git still lists), and a refusal test shows nothing ran by that
  file not existing. Each problem the replay gives is compared whole.
- **The SQL of each change** (`review/change-sql.integration.spec.ts`, as of 2026-11-30): the
  Bfloo CLI writes the equivalent SQL of a change itself, so the proof is PostgreSQL's. A case is a
  base schema and the head's changes as SQL, on PostgreSQL 15 to 18 (`versions: 'every'`; the
  statements of PostgreSQL 18 only, `from: 18`). The head's changes are made for real and both
  snapshots read; the diff's changes must be the kinds the case lists; the SQL written for them
  (`sqlScript`) is run on a fresh copy of the base, a statement at a time; and the copy's snapshot
  must equal the head's, by `diffSnapshots` of two databases with nothing found. The cases are
  grouped (enum types, tables and partitions, columns, constraints and indexes, and the two the
  gate reads from two databases), many kinds to a group, so the suite makes a handful of
  databases, and between them they hold all 30 kinds. A kind PostgreSQL cannot change in place
  (a table between plain and partitioned, a partitioned table's key) is checked as the comment line
  it gets.

- **The throwaway database bfloo starts with Docker** (`lib/docker.ts` and `pipeline/throwaway.ts`,
  as of 2026-11-12): the specs run in `describePostgres`, so they need Docker as every PostgreSQL
  spec does, and start the harness's pinned image (`PINNED_IMAGE`, read from
  `packages/test-harness/postgres.Dockerfile` by `src/test/docker.fixtures.ts`) so they pull none
  of their own. Each test removes the container it started, and looks for what is left with
  `throwawayContainers()` (those labelled `bfloo.throwaway`); a command's migrate command writes
  down what a person could see while the database runs (the containers, `docker inspect`'s image
  and command, the address the tool was given). The password is checked against what docker
  shows of the container's command and against everything the command printed or wrote; Docker's
  absence is a `PATH` with git alone.

## Where tests live and run

An integration test sits beside the code it covers, under `src/`, as `x.integration.spec.ts`. One
spec file runs on its own through its package's test script, which sets up what it needs
([the overview](README.md#commands)):

```sh
bun run --filter @bfloo/database test src/connection/session.integration.spec.ts
```

**PostgreSQL.** A spec that needs the server wraps its tests in `describePostgres(…)` from
`@bfloo/test-harness`, instead of `describe`: one per spec file, around everything that needs the
server, with `describe` blocks inside for the situations; a second, `{ tls: true }`, when some of
its tests need TLS, so a run without openssl skips only those. Tests that need no server stay in
a plain `describe`, so they run without Docker too. Lint knows a suite by `describe` alone, so the
titles and the tests are checked there.

- the test script of a package whose specs use `describePostgres` starts **one PostgreSQL
  container** per pass for that package's run, before the pass's first spec file, and removes it
  after its last, also when the run fails or is interrupted (a run that has suites for every major,
  `{ versions: 'every' }`, then starts a server for each other major in turn, one at a time, as
  README.md's "Lanes and workers" says); a package with no such spec starts nothing;
- the image is `postgres:16-alpine`, pinned by digest in
  `packages/test-harness/postgres.Dockerfile`, the primary major's stage (`pg16`) of the four it
  pins, PostgreSQL 15 to 18, which the harness reads with `imagesFrom` and which Dependabot keeps
  current; once the server answers, the script checks that it reports that major, and a pull is
  tried up to three times; the container listens on a port Docker picks on `127.0.0.1`, never
  5432, so a development database there is never touched;
- a spec reaches it only through the harness ([Every test starts from empty](#every-test-starts-from-empty)),
  never through `.env` or a fixed port;
- **locally, without Docker**, the specs inside `describePostgres` are skipped and everything else
  runs: `bun run test` lists the skipped ones by name, and `verify`'s Tests line says how many and
  why, even when everything else passes; **without openssl**, so are the suites declared with
  `describePostgres(…, { tls: true })` ([TLS](#tls)), and the other PostgreSQL suites still run,
  against a server without TLS;
- **in CI**, Docker and openssl are required: without either, the run fails before the first
  spec, it doesn't skip;
- **a bare `bun test`**, which bypasses the test script, makes `describePostgres` fail with a
  message naming the script to run, so a run that never started PostgreSQL can't pass as one that
  skipped it.

The container is labelled with the run that owns it, and the test script removes a labelled
container only when the run that started it is gone: a crashed run's leftover goes, another run's
live server stays. The image is pulled in a step of its own, with its own time limit (tried up to
three times, each with five minutes), so a slow first download isn't mistaken for a server that
won't start. A playground's container (`bun run playground`, CONTRIBUTING.md) carries a label of
its own, so the sweep never touches it.
The scripts' machinery is the harness's `src/runner/`, which of the harness's code only the two
scripts and runner's own specs import. In the order a test run goes through it: `plan.ts` (what
the run decides from facts), `versions.ts` (which PostgreSQL majors it takes, and the files each
pass runs), `tls.ts` (the certificates made for the run) and `container.ts` (the PostgreSQL
container it starts). Beside them, `playground.ts` holds the playground script's
folders.

**Files and git** need no Docker: their specs always run.

## Choosing the versions a spec runs on

Most specs do not care which PostgreSQL major answers, so a suite runs once, on 16. A spec whose
result depends on the server's version says so, and the test script runs it on 15 to 18, each pass
on a server of its own and under the same lane rules:

```ts
// Plain: runs once, on 16
describePostgres('what a pooled connection does', () => { … });

// Every major: runs on 15 to 18, its title ending with the version
describePostgres('what the catalog holds', () => { … }, { versions: 'every' });

// Every major in principle, but waiting: runs on 16 only, and is skipped and logged on the others
describePostgres('what a report names', () => { … }, {
  versions: 'every',
  waits: 'TODO(postgres-versions): the CLI reads this on PostgreSQL 18 wrongly'
});

// Every major from one on: runs on 18 and later (the title ends with its version), and is skipped
// without a word on 15, 16 and 17
describePostgres('what 18 does with a virtual column', () => { … }, {
  versions: 'every',
  from: 18
});
```

On 15, 17 and 18 a pass runs only the suites for every major: the other suites of the file,
server-less ones included, run on 16 only. Each pass's lane line names its version
(`Quick lane, PostgreSQL 17: 12 spec files`), and a failing test's suite title ends with it, as
only failures print titles.

`from` is for a suite that states what a feature does that only that major and later ones have:
on an older server it is skipped and written nowhere (it is no missing-Docker skip and no waiting
suite), so a run lists nothing for it. It is allowed only with `versions: 'every'`, never with
`waits`, and must be one of the harness's majors; a suite declared otherwise fails and says why.

When the expected value itself differs by major, a test states each one with `forMajor`, called
inside the test body (the connection exists only there), never in a `test.each` table, which is
built before any server is up:

```ts
test('names the clones of a foreign key', async () => {
  const { connection } = await freshDatabase();

  expect(await clonesOf(connection)).toEqual(
    forMajor(connection, {
      15: ['src_t_fkey1'],
      16: ['src_t_fkey1'],
      17: ['src_t_fkey1'],
      18: ['src_t_fkey_1']
    })
  );
});
```

The cost: a whole run starts three more servers, one after another, and runs the version suites
again on each. A run given a path or `-t` takes one pass, on 16, and says so when a file it runs
has `every` suites. To see one version's result,
name it (or `all` for the four):

```sh
BFLOO_TEST_POSTGRES_VERSIONS=15 bun run --filter @bfloo/cli test <file>
```

When a test fails on one major, there are three cases, and no fourth:

- **The expected value differs by version and the code is right:** state each version's value with
  `forMajor`.
- **The code reads or tells something wrongly on that version:** move the test into its own suite
  declared `{ versions: 'every', waits }`, so it runs on 16 only until the code is fixed. The
  `waits` is a `TODO(scope): …`: `TODO(postgres-versions)` for whatever the code reads or tells
  wrongly on one major.
- **A feature that exists only from a major on:** `from`, not `waits`.

Never weaken an assertion to make it pass on every major, and never skip a test any other way.

## Every test starts from empty

Each test gets a fresh copy of every real thing it uses, made **before** it runs. Before, not after:
a test that crashes skips its own clean-up, and the next one must not inherit it. Every test can
then assume an empty folder and an empty database, so its values are plain literals, with no
counters or random suffixes to keep them apart.

- **A folder of its own:** `tempFolder()` makes an empty folder for the test and removes it when
  the test ends, passed or failed. The test writes its files there as literal text. A path is
  compared after `realpathSync`: on macOS the temporary folder lives under a link
  (`/var` is `/private/var`).
- **A database of its own:** `freshDatabase()` creates an empty database on the run's server for
  the test, and drops it when the test ends; `freshDatabase({ encoding: 'LATIN1' })` makes it in
  that encoding (from `template0`, with locale `C`), for a test of a target that is not in UTF8.
  It returns `connection`, what the code under test is given to reach it, and `sql`, the
  harness's own open connection to it. A test that needs a role
  makes it with `testRole(connection, sql, kind)`, which drops it the same way; another object that
  belongs to the whole server, not one database, is created under a name of its own and dropped
  the same way, as files run at the same time share the server.
- **A repository of its own:** `createRepo()` makes an empty git repository with a fixed
  identity, and nothing from the developer's git configuration reaches it.
- **Arrange the database with SQL** in the test, through the connection the harness gives it, with
  a comment saying what state each statement makes. The CLI reads databases; it has no API of its
  own to write one.
- **Every connection is closed by whoever opened it.** The harness closes `sql`, the connection it
  gives the test; the code under test closes its own, and a test that opens one closes it before
  it ends. A connection still open to the test's database when the test ends fails the test, so a
  session the code leaves behind is caught.
- **No shared data.** Nothing seeds the server for every test; each makes what it needs.
- **Shared helpers** follow [unit.md](unit.md#readable-on-its-own): one a spec uses stays in it, and
  a shared one goes in a `<name>.fixtures.ts`, beside the specs of one folder or in the package's
  `src/test/` for specs across folders.

## Asserting

The rules of [unit.md](unit.md#writing-a-test) hold. On top of them:

- **The result is the behaviour.** A check's report, a list of problems, a resolved value: compared
  whole.
- **What the test chose is a literal; what the real thing made is matched by type.** A port the
  harness picked is read from the harness. A timestamp the server made is `expect.any(Date)`. A
  temporary path is read back from the folder the test was given.
- **Read the effect back:** after a ping, the server has no session left from it
  (`pg_stat_activity`, read through the harness's own connection); after `bfloo init`, the file it
  wrote reads back with the real reader. The read-back is part of the assertion: the act is still
  the one call.
- **Read a refusal back too:** the file a refused command would have changed is as it was, and
  nothing else moved ([a refusal leaves nothing behind](README.md#a-refusal-leaves-nothing-behind)).
- **PostgreSQL's errors are matched by their code,** never their wording, which changes between
  versions: `rejects.toMatchObject({ code: '28P01' })`. What our code makes of the error (the
  message a person reads) is compared whole.
- **A refusal is proved by its own code.** A read-only session is shown to refuse a write with
  `25006` (a write in a read-only transaction), as a role that owns the table, so nothing but the
  session could stop the write. Match the code: a bare "it threw" would also pass on a missing
  grant (`42501`) or a typo in the table's name.

## Stack schemas

A **stack test** holds the snapshot and the diff to a schema as a migration tool writes it, since
teams' schemas are long and written by tools, not by hand in a test. A stack is one tool, and there
are five (as of 2026-11-12), each an invented app with what its schema adds that the others lack:

- **Prisma** (Prisma Migrate, `prisma/`): a veterinary clinic. Quoted mixed-case names, text ids,
  a `billing` schema, enums whose labels hold spaces and symbols, and Prisma's own bookkeeping
  table.
- **Drizzle** (Drizzle Kit, `drizzle/`): a climbing gym. Statements split at `statement-breakpoint`
  comments, enums in two schemas, identity and generated columns, `NULLS NOT DISTINCT` indexes, an
  `INCLUDE` index, and the migrator's bookkeeping schema.
- **Rails** (Active Record, `rails/`): a public library. `bigserial` keys, `NOT VALID` checks and
  foreign keys, deferrable keys, an exclusion constraint, a column collation, a generated column,
  and a table in a second schema.
- **Django** (`manage.py sqlmigrate`, `django/`): a museum. A transaction around the file, identity
  keys, deferrable initially deferred foreign keys, unique constraints that treat nulls as equal,
  trigram indexes, an exclusion constraint, a user-made collation, and a table in a second
  schema.
- **Plain SQL** (Flyway, dbmate, golang-migrate, goose; `plain-sql/`): a parcel delivery service.
  Partitioned tables with their partitions, a mix of index methods (hash, GiST, BRIN, GIN), a
  domain, a view, a function and a trigger the snapshot does not read, quoted reserved-word
  names, and a sequence of its own.

- **Where it lives.** Two SQL files in `src/test/stacks/<tool>/`: `base.sql`, the database a pull
  request's base has, and `migration.sql`, the pull request's migration on it. Their spec is
  `src/diff/stack-<tool>.integration.spec.ts`, and what every stack's spec shares is
  `src/test/stacks.fixtures.ts`: a stack's SQL read as text and run in a fresh database, its
  snapshot, a listing of what a database holds, from the catalog (with queries of its own) and
  from a snapshot, the facts of its columns, constraints, indexes and enums said as strings, and
  builders of the whole column, foreign key, index and other constraint a diff names.
- **Written for bfloo's tests, never copied.** The schema is an app of our own (the Prisma stack's
  is a veterinary clinic), in the tool's style: the statements, names and types the tool leaves in
  a database. It copies or renames no real project's schema, whatever its licence. What
  the tool would not write, and teams add by hand, carries a `-- by hand:` comment. Each file
  opens with a `--` comment saying it is test only.
- **Applied as the tool applies it:** a file's whole text as one query through the harness's
  `sql`, so a migration is one multi-statement query. Where the tool differs: Prisma's and
  Django's files carry the `BEGIN;` and `COMMIT;` the tool writes, so a transaction holds them;
  Drizzle's keep their `--> statement-breakpoint` markers, which are comments to PostgreSQL, where
  `drizzle-kit migrate` sends each statement on its own; Rails' statements are the ones its
  migrations send, in order; plain SQL runs as the migration file is written.
- **The tests every stack's spec has**, each on fresh databases:
  1. the snapshot holds what the catalog holds (the listings equal, the tables as a literal list,
     and literal counts, so neither side can be short);
  2. what the tool writes is read as PostgreSQL holds it: exact facts for columns, keys, uniques,
     foreign keys, indexes and enums;
  3. the tool's bookkeeping table is left out, and said so;
  4. a database read twice shows no change, at the base and after the migration;
  5. two databases made from the same SQL show no difference (`sameDatabase: false`);
  6. the migration told exactly by PostgreSQL's ids (one database, one literal list, its length
     pinned), with the changes that must tell nothing in the SQL (an index or a foreign key
     dropped and made again unchanged, a default set to the value it has);
  7. the same migration told by name across two databases, its own literal list.
- **When the snapshot or the diff answers wrongly or noisily,** the stack test is not changed to
  fit: the statement comes out of the SQL and the fault is reported with the smallest SQL that
  shows it, to be fixed in the product. A test never pins a wrong answer.
- **To add a stack:** copy the folder and spec of the nearest tool, write `base.sql` and `migration.sql` in the
  tool's style, and change the expectations to what the SQL does, checking each against its
  statement.

## Outages

The CLI's work includes telling a person why it can't connect, so each way of failing gets a test,
and each is real and cheap:

- **Refused:** a port nothing listens on. The test opens a listener on port 0, reads the port the
  system gave it, closes it, and connects there.
- **Silent:** a server that accepts the connection and never answers, a few lines of
  `Bun.listen`, proves the time limit fires and is reported. A time limit that would make a test
  wait is a parameter where the code takes one, so the test sets it to a fraction of a second.
  For `bfloo ping` (as of 2026-11-18) the limits are `CONNECTION_LIMITS`, ten seconds each, in
  `variables/constants.ts`, and reach `@bfloo/database` as `Settings.limits`, so a spec can set
  a fraction of a second.
- **Dropped:** the harness's own connection ends the ping's session halfway
  (`pg_terminate_backend`).
- **A stand-in only where the real server can't make the case.** A stand-in plays a server over
  the network; a [fake](unit.md#what-a-unit-is) is a double inside one process. Each stand-in is
  checked once against the real server in a spec of its own, so it can't drift into answering in a
  way PostgreSQL never does.

## TLS

- **Certificates are made per run**, by this machine's `openssl` (macOS's LibreSSL; on Linux,
  the `openssl` package; on Windows, Git for Windows' copy once its `usr\bin` is on the PATH), as
  the PostgreSQL image has none: a certificate authority, a server certificate it signs for
  `localhost` and `127.0.0.1`, another authority, which signs nothing, and the expired certificate
  below. The test script hands the server its certificate and key as text when it starts the
  container, and no key is left on disk. A private key is never committed: the credential check
  refuses one.
- **A suite that needs TLS says so:** `describePostgres('…', () => { … }, { tls: true })`. In its
  tests, `serverTls(connection)` gives the authority, the other authority, the names and the
  expired certificate, as PEM text and strings; a test writes an authority where the code under
  test reads it, such as the project's `certs/ca.pem` in its temporary folder.
- **The server takes plain connections too**, as the harness connects without TLS, except for a
  role of the kind `tls_only`, which `testRole` makes a member of the group `bfloo_test_tls_only`
  (the container makes the group once, as it starts; the access rule refuses a group's members
  without TLS, on every PostgreSQL major): a test creates one to meet a server that only takes
  encrypted connections.
- **Another host name needs no other certificate:** a test reaches `127.0.0.1` and has the
  certificate checked for a name it isn't for, such as `tls.server_name: db.other`.
- **A server without TLS, or with an expired certificate**, is a stand-in, as the real server
  has one certificate and TLS on for every connection: `standInServer()` refuses TLS, and
  `standInServer(serverTls(connection).expired)` shows a certificate the run's authority signed
  for the same names, valid only on 1 January 2020. It plays only a connection's first step, and
  its spec holds that first answer to the real server's. Expired is made in the certificate, with
  its dates, not by moving a clock: TLS judges the certificate against the machine's real time,
  which a fake clock in the test process can't reach. The expired certificate's key is the one
  private key a spec sees; the server's never leaves the container.
- **Every TLS spec sets the mode it tests.** The container is on `127.0.0.1`, which the defaults
  treat as local; the default itself, which hosts get verified TLS, is a decision tested in a unit
  test.

## Time

- **PostgreSQL and TLS use the real clock.** Put the instant in the data: a certificate's dates, a
  row's timestamp.
- **Never sleep.** Wait for a state with the harness's `eventually(…)`, the one wait used here and
  not Bun's `expect.poll` or `vi.waitFor` (as of 2026-12-29), whose time limit is a second. It
  re-runs an assertion until it passes or its time limit ends, and then fails with the last
  failure. A session's end is waited for that way, as the test script waits for the container to
  answer a query before the first spec.
- **Fake only `Date`**, where the code compares dates it reads itself: `setSystemTime(…)` from
  `bun:test`, restored after each test by the harness ([unit.md](unit.md#nothing-carries-over)).
  Faking every timer would stop the driver's own.

## Binary tests

The CLI tested whole, as it ships.

- **The binary, built once per run.** In a run that will run a binary spec (so not in the part of
  a run that takes another lane or another PostgreSQL major), the test script builds
  `bfloo` with `packages/cli/scripts/build.ts` before the first spec file, as a release is but
  with no version stamped, runs it once with `--version` (the first launch of a fresh binary is the
  slow one, so no test pays for it; a binary that doesn't start ends the run), and gives the specs
  its path. A bare `bun test` has no binary, and the helpers fail with a message naming the script
  to run.
- **Run as a person runs it.** `runBfloo(args, { cwd, env, stdin, timeout })` from the harness runs
  the binary and returns `{ exitCode, signal, stdout, stderr }`:
  - **`cwd`** is a folder the test was given ([Every test starts from empty](#every-test-starts-from-empty));
  - **`env`** is exactly what the test passes, plus `PATH`: nothing from the developer's shell or
    `.env` reaches the binary, and `NODE_ENV=test` doesn't either;
  - **`stdin`** is text fed to the binary, as a pipe would; left out, it gets none;
  - **`timeout`** is how long it may run, 15 seconds unless the test says otherwise (the limit
    stops a hang, it doesn't measure speed, so a busy machine doesn't fail a test); a binary still
    running then is killed, and the test fails saying so. The test script gives every test 20
    seconds, so the binary's message comes before Bun's; a test that sets a `timeout` above 15
    seconds sets its own test limit above it too;
  - **`signal`** in the result is the signal that ended it, or `null` when it exited by itself;
  - stdout is not a terminal, so the output has no colour, as when piped.
- **A run `runBfloo` can't set up**, such as a pipe whose reader is gone before `bfloo` writes,
  starts the binary from a shell given to `runProcess`, with its path from `bflooBinary()`.
- **Assert the whole run**, the code and both streams in one value,
  `toEqual({ exitCode, signal, stdout, stderr })`: a failure then prints all of it at once, and a
  message on the wrong stream fails.
- **Arrange as the user would have.** Files are written into the folder as literal text, and a
  database comes from `freshDatabase()`. A test of `bfloo ping` never runs `bfloo init` first:
  `init` has tests of its own.
- **What only the binary can show** is what a binary test is for: the arguments reaching the right
  command, the text on the right stream, the exit code, and what the compiled build does
  differently from the source. A `bfloo` built with Bun's defaults would read a `.env` file and a
  `bunfig.toml` from the folder it runs in; the build turns both off, and a binary test proves each
  stays off by running in a folder that holds one.
- **One behaviour, one place.** A binary test checks that a rule is wired in and shown, not every
  case of the rule: those are unit tests.
- **Show the check can fail.** A test that proves something didn't happen needs a second test
  showing it would have happened without the fix. Below, plain `bun`, built with no such fix, runs
  the folder's preload: that test is the positive control, and only with it does the binary's test
  mean anything.

```ts
import { describe, expect, test } from 'bun:test';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { runBfloo, tempFolder } from '@bfloo/test-harness';

// A folder whose bunfig.toml runs a preload that leaves a file named `ran`
function trap(): string {
  const folder = tempFolder();
  writeFileSync(join(folder, 'bunfig.toml'), 'preload = ["./preload.ts"]\n');
  writeFileSync(join(folder, 'preload.ts'), "await Bun.write('ran', '');\n");

  return folder;
}

describe('a bunfig.toml in the folder', () => {
  // The positive control: Bun's own default is to run the preload
  test('runs its preload in plain bun', () => {
    const folder = trap();

    Bun.spawnSync([process.execPath, '-e', '0'], { cwd: folder });

    expect(existsSync(join(folder, 'ran'))).toBe(true);
  });

  test('runs no preload in the compiled bfloo', async () => {
    const folder = trap();

    const run = await runBfloo(['--version'], { cwd: folder, env: {} });

    expect(run).toEqual({
      exitCode: 0,
      signal: null,
      stdout: expect.stringMatching(/^\d+\.\d+\.\d+/),
      stderr: ''
    });
    expect(existsSync(join(folder, 'ran'))).toBe(false);
  });
});
```

## Speed and flakiness

- **Starting the real things is the cost:** pulling the image on a machine that doesn't have it,
  starting the container, building the binary. Each happens once per package's run: about 115 MB
  to pull the first time, and a second or two to start (as of 2026-10-18). A test itself takes
  milliseconds; a database of its own adds about 30 (made, connected to and dropped).
- **Files run in two lanes** ([the lanes](README.md#lanes-and-workers)), each in a fresh process
  state, sharing the package's one server and one binary. The quick lane, every file that starts no
  container of its own, runs them together in worker processes, as many as the machine has cores
  (`BFLOO_TEST_WORKERS` sets the number); the container lane, the `*.docker.spec.ts` files, runs
  one file at a time after it. A spec file that runs `docker`, to start a container of its own, is
  named `x.docker.spec.ts`: in the quick lane the stand-in `docker` the script puts first on the
  `PATH` fails it, saying so.
- **Many files share the one server at once**, so a spec takes only what is its own. A database of
  its own comes from `freshDatabase()`; a role belongs to the whole server, so a test makes it with
  `testRole(connection, sql, kind)`, which names it `bfloo_test_<kind>_<random>` and drops it after
  the test, and a spec that reads every role leaves out the names that begin with
  `TEST_ROLE_PREFIX`. A port a test needs closed comes from `closedPort()`, which keeps it taken
  until the test ends. The server takes 300 connections (`max_connections`, as of 2026-11-21: a
  worker for each core of a 12-core machine, each with about eight), and the harness waits ten
  seconds, polling, for a closed session to leave a test's database before it calls it left open.
- **A time limit a test waits for says what started.** A test that stops a program at a time limit
  and expects the program to have started first (printed, or written a file) waits for the
  program's own sign, or gives a limit far past a start, measured under load and dated in a
  comment; never a few hundred milliseconds.
- **Docker picks every port**, and the harness delivers it: no fixed ports or container names.
- **A flaky integration test is a bug**, as in [unit.md](unit.md#speed-order-and-flakiness): fixed
  the day it is found, never retried.

## Before you push

Lint checks the mechanical items, as for unit tests ([unit.md](unit.md#before-you-push)); the
rest is yours to check, and review's.

- The file is `x.integration.spec.ts`, `x.docker.spec.ts` (when it runs `docker` itself, to start
  containers of its own) or `x.binary.spec.ts`, beside the code it covers.
- A spec that needs PostgreSQL uses `describePostgres`; nothing reaches a server, a port or a
  binary except through the harness.
- Each test makes its own folder, database and repository before it runs, and closes every
  connection it opens.
- Files are written as literal text; the database is arranged with SQL, with a comment saying what
  state it makes.
- Results compared whole, generated values matched by type, PostgreSQL's errors by their code, and
  effects and refusals read back.
- A binary test: run through `runBfloo`, with an exact environment, the whole run compared.
- No sleep, fixed port, `.env` or internet; only `Date` faked, and restored.
- Seen failing once.
