# Unit tests

A unit test answers one question: **is this logic right?** It runs our code in one process with
nothing outside it, so it takes milliseconds, gives the same answer on every machine, and can run
on every save. This page is how to write one here: what belongs in it, how to shape it, and what to
keep out. The other kinds of test, the question each answers, and which promises deserve a test
(the refusals each command owes included) are in [the overview](README.md#what-we-test-and-why).

Tests run on `bun test` (Bun 1.4.4 as of 2026-11-02), whose API is close to Vitest's and Jest's
but not the same: where it differs, this page says what to do instead.

## What a unit test may touch

- **One process.** No database, no network, no child process, no compiled binary: a test that needs
  one is an [integration](integration.md) or a [binary](integration.md#binary-tests) test.
- **No real time.** Nothing sleeps or waits for a real timer. The instant comes in as a parameter,
  or from fake timers.
- **No hidden input.** Nothing read from the shell's environment, a `.env` file, the working
  folder, the terminal or the network. The code under test gets those as parameters, and the test
  builds them. Reading a committed file is fine: it is the same everywhere.
- **Nothing left to chance.** A test's result never depends on a value it didn't choose. A random
  value the code draws is fine when the assertion holds for any draw; a property test's generated
  inputs come with a seed that replays them.
- **Nothing left behind.** No writes outside memory, and `process.env` and the working folder are
  as the test found them: a test never sets either.

## What a unit is

A unit is a **behaviour**, not a function or a file. Test it through what its module exports, the
way callers use it. A private helper is covered through the export that uses it. Exporting a helper
only so a test can reach it ties the test to the structure, and the next refactor breaks a test that
guarded nothing. A helper complex enough to want tests of its own is a module of its own: move it
out and export it.

A **double** is whatever a test puts in a real collaborator's place: a **fake**, a small working
version of it; a **stub**, which only answers what the test needs; or a **spy**, the real thing with
its calls recorded. Tests here are **sociable**: a collaborator stays real unless it leaves the
process (PostgreSQL, the file system, a child process) or the test can't steer it (the clock, the
environment, the terminal). A test of the config schema runs the real zod and the real `yaml`
parser; a test of an error's message runs the real error.

## What belongs here

**A unit test covers:**

- what a schema accepts, rejects and turns values into, and what each problem says, with its line
  and column;
- decisions: which source a variable's value comes from, whether a host gets verified TLS, which
  exit code a report means, whether a package version is past the seven-day wait (`tooNew` in
  `packages/verify`);
- mappers: a PostgreSQL error, built in the test with its code (`28P01`, `3D000`), into the plain
  message a person reads;
- text the code computes: a problem report, a status line, a plural, the help;
- rules over parsed data: `lockfileProblems` in `packages/verify`, given a lockfile and manifests
  built in the test.

**Elsewhere:**

- what real files, folders and git do with our code: [integration tests](integration.md);
- what PostgreSQL does: TLS, a read-only session, its error codes for real:
  [integration tests](integration.md);
- what a command prints and exits with, from its arguments: [binary tests](integration.md#binary-tests);
- zod, `yaml`, `pg` and Bun themselves: their authors test them.

Test our rules, not the library's. A config schema is worth testing for what we added (no password
written in the file, names that must match, a reference to a database that must exist), not for
whether zod recognises a string.

If the double a test needs would re-implement PostgreSQL or a file system, write an integration test
instead. A fake that agrees with our code proves nothing about the real thing.

## Where tests live and run

A unit test sits beside the file it covers, under `src/`: `x.ts` gets `x.unit.spec.ts`. The naming
rules, the file table and the commands are in [the overview](README.md#where-the-files-live).

Every spec file runs with the test harness's setup (`@bfloo/test-harness`):

- **a fresh process state per file:** the package's test script runs `bun test --isolate`, so one
  file's globals, environment, working folder, spies, fake timers and module state never reach
  another. Without it, Bun runs every file in one shared process, and they all leak. The files
  run in two lanes, most of them **at the same time** in worker processes (one per core, or
  `BFLOO_TEST_WORKERS`), and only the `*.docker.spec.ts` files one at a time, after them
  ([the lanes](README.md#lanes-and-workers)): a file never depends on another's order, or on being
  alone on the machine;
- **20 seconds a test:** the script passes `--timeout=20000`, above the 15 seconds a program a test
  runs may take, so a hang fails with the program's own message; a test that needs longer passes
  its own limit as its last argument;
- **no `.env` files:** `bun test` would read the folder's `.env` and `.env.test` into
  `process.env` by itself; the script turns that off;
- **no `PG*`, `GITHUB_ACTIONS` or `GIT_` variable:** libpq's variables would change how a
  connection is made, with GitHub's `GITHUB_ACTIONS` Bun prints `::group::` and `::error` lines
  of its own, and a git hook's `GIT_DIR` and its kin (the pre-push hook runs `bun run verify`, as
  of 2026-12-01) would point a spec's own temporary repository at the hook's; the script leaves
  all of them out, so a spec that needs one sets its own;
- **a test that runs no `expect` fails**, so a test can't pass by asserting nothing;
- **every spy is restored and every double's calls cleared after each test**
  ([Nothing carries over](#nothing-carries-over)).

`bun test` sets `NODE_ENV` to `test` unless the environment already has one, and runs in UTC unless
`TZ` is set. Code under test doesn't read either: what it needs comes in as a parameter.

## Writing a test

### Name it after the behaviour

`describe` names the unit, usually the export. Each `test` completes a sentence about it, and a
failure prints the two together: `tooNew > holds back a version with no date`.

```ts
// Good: each name is a promise the code makes
describe('lockfileProblems', () => {
  test('passes a lockfile that matches its package.json files', ...);
  test('refuses a package from a git repository', ...);
});

// Bad: says nothing a failure could be checked against
test('works', ...);
test('should return the correct value', ...);
test('calls lockedPackages', ...); // describes the structure, not the behaviour
```

A nested `describe` names a situation several tests share: `describe('when the lockfile is
missing')`. Lint refuses a title that starts with "should".

### One behaviour, in three parts

Arrange the inputs, act once, assert on the outcome, with a blank line between the parts. Several
`expect`s are fine when together they describe one outcome. When a test needs a second act, it is
two tests.

### Assert the outcome, exactly

- **The whole value**, when it is known: `toEqual` with the full object. `toStrictEqual` when a
  missing key must differ from `undefined` or the class matters.
- **Weak matchers hide bugs:** `toBeTruthy`, `toBeFalsy`, `toBeDefined`, `expect.anything()`, or
  `toMatchObject` where the whole value is known all pass for wrong values. Lint refuses all but
  the last; `.not.toBeDefined()` is exact, and stays.
- **One field**, when the test's name is about that field and the rest of the value is another
  test's subject: a test about a problem's line checks the line, and a schema's rejection is
  matched by the issue's path.
- **Text a person reads** is compared whole where the code computes it: a problem report, a status
  line, a plural, with colour off so the expectation is the literal text. A constant message is
  checked as part of the value it belongs to, never in a test of its own: that would prove only
  that it was copied.
- **A shape**, when the values can't be known: `expect.any(String)`, or `expect.stringMatching(…)`
  with the pattern the value must follow. Bun has no `expect.schemaMatching`: to check a value
  against a zod schema, parse it in the test.
- **A message for the failure**, when the values alone wouldn't explain it:

```ts
expect(missing, `undocumented keys: ${missing.join(', ')}`).toEqual([]);
```

### Results and errors

A failure the code expects, such as a config with problems in it, is a returned value, and is
compared whole, made the way the code makes it: a list of problems is `toEqual` to the exact list,
each with its file, line, column, path and message.

A thrown error is checked for its class and its whole message, which in Bun takes two assertions
(the reader and its error class here are illustrations):

```ts
expect(() => readSettings(text)).toThrow(SettingsError);
expect(() => readSettings(text)).toThrow(new SettingsError('settings.yaml: the file is empty'));
```

`toThrow` reads its argument four ways in Bun:

- **a class** matches any error of that class, whatever its message;
- **an error instance** matches an error with exactly its message, **whatever its class**: an
  error of another class with the same message passes;
- **a string** matches any message that contains it, so it can't check a whole message;
- **a regular expression** matches any message it matches.

So the class line pins the class and the instance line the whole message: together, both. A bare
`toThrow()` passes for any error: lint refuses it. A rejection is checked the same way, awaited:
`await expect(promise).rejects.toThrow(…)`.

Never `try { … } catch (error) { expect(error)… }`: when nothing throws, the `expect` never runs,
and the test still passes if it asserted anything else. Lint refuses `try` in a test.

### Schemas

A schema is tested for what it accepts, what it makes of it, and what it rejects:

- **An acceptance is compared whole**: the value the schema returns, with its defaults filled in.
- **A rejection names its issue:** the path, and the code or message when the rule has several.
  `success: false` alone passes for any failure, including the wrong one.
- **A codec is tested both ways**, `decode` and `encode`.
- **The boundaries:** the last value accepted and the first rejected (a name of 63 bytes, and of
  64).

Where the schema's issue becomes a problem a person reads (a file, a line, a column and a fix),
the translation is tested once for each kind of issue, and the schema's own rules are tested on
its issues: two layers, each tested where it is decided.

### No logic in a test

No loops, conditions or `try`, and no expected value worked out with the formula the code uses: a
test that repeats the code's arithmetic repeats its mistakes. Expected values are literals.

Inputs that follow one rule are one test with a table, `test.each`; inputs that follow different
rules are different tests. Rows are one rule when the test's name is true of every row. A table of
objects names its columns, and `$name` puts a column in the title:

```ts
import { describe, expect, test } from 'bun:test';

import { tooNew } from './release-age.ts';

const DAY = 86_400;
const NOW = Date.parse('2026-10-16T12:00:00Z');

describe('tooNew', () => {
  test.each([
    { age: 'eight days old', published: '2026-10-08T12:00:00Z' },
    { age: 'exactly seven days old', published: '2026-10-09T12:00:00Z' }
  ])('lets in a version $age', ({ published }) => {
    expect(tooNew(published, NOW, 7 * DAY)).toBe(false);
  });

  test.each([
    { age: 'a second short of seven days', published: '2026-10-09T12:00:01Z' },
    { age: 'published today', published: '2026-10-16T08:00:00Z' }
  ])('holds back a version $age', ({ published }) => {
    expect(tooNew(published, NOW, 7 * DAY)).toBe(true);
  });

  test('holds back a version with no date', () => {
    expect(tooNew(undefined, NOW, 7 * DAY)).toBe(true);
  });
});
```

Bun has no `test.for` and no `describe.for`: `.each` is the table. Rows of arrays work too, but
their titles are fussier: `%s` puts in a string cell and is left as written for anything else (a
number needs `%d`, an object `%j`), and a title that is only `%s` says nothing a failure can be
checked against. Prefer rows of objects with `$name` titles.
The tagged-template table (`` test.each`a | b ${1} | ${2}` ``) is **not supported**: Bun turns
each chunk of the template's text into a test of its own, called with that text instead of a row,
so the test fails with nonsense, or passes while it tests nothing. Lint refuses it. A loop or a
condition that writes tests is refused as well: the table is the loop.

### Property tests

Some rules hold for every input, not only for the few a person thinks of. A property test states
the rule, and `fc.assert(fc.property(…))` inside a `test` checks it against generated inputs, a
hundred by default. When one fails, it shrinks the input to the smallest that still fails and
prints the seed and path that replay it (`fc.assert(…, { seed, path })`).

`fast-check` isn't in the root catalog yet (as of 2026-10-17). The first package to write a
property test adds it there, once its version is past the seven-day wait, and lists it in its own
`devDependencies` as `catalog:`. Specs import it as `import fc from 'fast-check'`.

- **More runs where a break is rare.** A rule broken by one input in thousands needs `numRuns`
  raised (`fc.assert(property, { numRuns: 1000 })`) until the test is seen failing reliably.
- **`fc.assert` inside a table row** runs one property per row.
- **`fc.date()` draws Invalid Dates** unless given `{ noInvalidDate: true }` (fast-check 4, as the
  dashboard found on 2026-10-12): a property about real dates passes it.

They pay off for:

- **round trips:** a config written by `bfloo init` reads back as the config it was made from;
- **invariants:** no output a command produces contains the password it was given, whatever the
  password;
- **hostile input:** the config reader never throws, whatever the text; it returns problems.

A property doesn't replace the examples: they show a reader what the rule means.

### Readable on its own

A reader should understand a test without scrolling. Prefer a little repetition to a helper that
hides the value the test is about: tests are read far more often than they change. Shared setup is
for what every test in the block needs and none of them is about.

Build test data from valid defaults, and override only what the test is about, as
`lockfile.unit.spec.ts`'s `sound()` builds a small valid lockfile for one change at a time. A
builder that parses its result with the real schema can't make data the code never sees. A builder
lives in the spec that uses it; when specs in one folder share it, it moves to a
`<name>.fixtures.ts` beside them, and when specs across a package's folders share it, to
`src/test/<name>.fixtures.ts`. The harness's coverage settings leave both out of the report. A spec
never imports another spec.

A value shaped like a credential (an address with a password, `PASSWORD=` and eight characters) is
assembled from pieces at run time, as `no-secrets.integration.spec.ts`'s `fake()` does, so the
repository passes its own credential check.

### Await everything

`.resolves` and `.rejects` return promises: await every one. Bun waits for one made while the test
runs and fails that test, but one that never settles hangs the whole run, and one made after the
test has returned (in a timer or a callback) fails a later test, or checks nothing at all. Lint
refuses an `expect` that isn't awaited where it must be.

## Test doubles

Use the most real thing that keeps the test in one process:

1. **The real thing**, for whatever stays in the process and the test can steer.
2. **A fake**, in memory, implementing our own interface.
3. **A stub**: `mock(impl)` from `bun:test`, given the answer the test needs.
4. **A call assertion** on a spy or stub (`toHaveBeenCalledWith`), only when the call is the
   behaviour: a connection is closed, a warning written, nothing read. Asserting the calls a result
   was computed with tests how the code works, and breaks when that changes while the result stays
   right. `@types/bun` doesn't declare `toHaveBeenCalledOnce` (it runs, but `bun run check`
   refuses it, as of 2026-10-17): use `toHaveBeenCalledTimes(1)`.

A collaborator the code takes as a parameter is the easy case. A check that takes the function it
connects with can be given a stub that answers as PostgreSQL would, or one that throws as an
unreachable server does:

```ts
import { describe, expect, mock, test } from 'bun:test';

import { checkConnection } from './check.ts';

// A connection that answers the check's questions as PostgreSQL 16 does
function postgres16() {
  return {
    query: async () => ({
      rows: [{ server_version_num: '160004', ssl: true, version: 'TLSv1.3' }]
    }),
    end: mock(async () => {})
  };
}

describe('checkConnection', () => {
  test('reports the version and the TLS the server agreed to', async () => {
    const report = await checkConnection(async () => postgres16());

    expect(report).toEqual({ reachable: true, version: '16.4', tls: 'TLSv1.3' });
  });

  test('closes the connection it opened', async () => {
    const connection = postgres16();

    await checkConnection(async () => connection);

    expect(connection.end).toHaveBeenCalledTimes(1);
  });
});
```

The example shows the shape, not the CLI's code: the real ping's names and fields are its own.

### Module mocks: don't

Bun can replace a module (`mock.module(…)`, and `vi.mock`, which is the same function). Here it is
refused, by lint, in every spec:

- **It leaks.** A replaced module stays replaced for every later test in its file, and
  `mock.restore()` doesn't undo it; only re-registering a copy of the real module does. (Run
  without the test script's `--isolate`, it reaches every later file too.)
- **It isn't hoisted.** The real module's code has already run by the time the mock replaces it,
  so a module that does something when it's imported has done it.
- **It means the code can't be tested as it is.** A module that reaches for the environment, the
  terminal or a connection itself gives a test no way in. Pass the collaborator in instead
  ([Code that is easy to test](#code-that-is-easy-to-test)).

### Typed doubles

The no-assertions rule holds in tests too: no `as`, no `!`, no `any`, and no `@ts-expect-error`. A
double satisfies the type it stands in for, by one of these:

- a fake or stub of a narrow type the code asks for, as the check's `connect` above;
- the real object with `spyOn(object, 'method')` on what the test controls.

Code that takes a large type it barely uses (a whole `pg` client) is narrowed first
([Code that is easy to test](#code-that-is-easy-to-test)), or tested where it runs whole, in an
integration test.

A value from outside the program (a file's text, a variable's value, a server's answer) arrives
typed `unknown` and is narrowed at run time, so a test passes an odd value straight in, with no
cast and no `@ts-expect-error`: `'not yaml: ['` as a file's text, or `{ server_version_num: 170002 }`
as a server's answer.

### Nothing carries over

After each test the harness's setup restores every `spyOn` to the real method, clears every
double's recorded calls, puts the real timers back and resets the system time. A `mock(impl)`
keeps its `impl`: the setup clears calls, not behaviour.

- **Give a double its behaviour where it is made**, `mock(impl)`, in a `beforeEach`, or in the test
  itself.
- **Don't reset a double's implementation** (`mockReset`, `jest.resetAllMocks`): in Bun that drops
  the `impl` it was made with, and the double answers `undefined` from then on.
- **Read a spy's calls before restoring it**: `mockRestore()` clears them.
- **Whatever else a test starts, the test ends**, in an `afterEach` or with `onTestFinished(…)`, so
  a failed assertion can't leave it running: a listener, a patched global. (Fake timers are the
  harness's to undo; an integration test's folders and databases, its helpers'.)

Between files there is nothing to reset: each spec file gets a fresh process state from the test
script, and its own worker process while others run.

## Time, randomness and the environment

**Time as a parameter.** A decision that depends on the clock takes the instant: `tooNew(published,
now, minimumSeconds)` in `packages/verify` is given `now`, and its test passes a fixed one
([the table above](#no-logic-in-a-test)). Where callers usually mean "now", the parameter can
default to `Date.now()`.

**Fake timers** when the code reads the clock itself or schedules work. Import `jest` from
`bun:test`, as every spec imports what it uses, by its own name: `jest.useFakeTimers()` replaces
`setTimeout`, `setInterval` and every clock (`Date`, `performance.now`, `process.hrtime`,
`Bun.nanoseconds`), which then stand still until the test moves time with
`jest.advanceTimersByTime(ms)`. Set the date with `setSystemTime(…)`, also from `bun:test`. Bun has
no `advanceTimersByTimeAsync`, and `setImmediate` is not faked. A test never sleeps.

**Randomness.** A value the code draws needs no double when the assertion holds for any draw. What
holds for every value is a [property test](#property-tests): one draw proves little. What is
computed from a random value is best a function of its own, given a known input and compared with a
published answer where one exists.

**The environment.** The shell's variables, the working folder, whether stdout is a terminal and
how many colours it shows are read once, where the program starts, and passed down as plain values:
an `env` object, a `cwd` string, a terminal's facts. A unit test builds those values. It never
writes `process.env` or calls `process.chdir`: lint refuses both in a spec.

## Output and exit codes

A command's result is what it prints and the code it exits with. Both come back as values from
the code that decides them, and only a program's entry point writes them out: the CLI's `main.ts`,
or a script run on its own, such as `packages/verify`'s `main.ts`, `release-age-check.ts`,
`glibc-check.ts`, `signature-check.ts`, `release-notes-write.ts` and `release-targets-list.ts`.

- **Text is rendered, then printed.** A function returns the report as a string (how many colours, and
  the width, passed in as facts); the entry point writes it. A unit test compares the string. In Bun,
  `console.log` doesn't go through `process.stdout.write`, so a spy on the stream can't capture it:
  one more reason the text is a value.
- **The exit code is returned, never set.** `process.exit(0)` in code under test ends the whole
  test run on the spot with exit code 0 and no summary, even after a failure printed earlier, and
  every later file never runs; `process.exitCode` set in a passing test makes the run exit with
  it. Only an entry point sets either, and lint refuses both anywhere else under `src/`. An entry
  point is listed with `entryPoints(…)` in the `eslint.config.js` that lints it.
- **The wiring itself** (arguments in, the right command called, text to the right stream, the code
  out) is what [binary tests](integration.md#binary-tests) prove, on the binary that ships.

## Code that is easy to test

Tests that need elaborate setup point at the code, not the test. For new and changed code:

- **Decisions apart from I/O.** Work the answer out in a pure function, in a module of its own, and
  do the I/O around it: the resolver decides which source wins; reading the `.env` files happens
  around it.
- **Collaborators and instants as parameters**: `connect`, `now`, the environment and the working
  folder, the terminal's facts.
- **Ask for the narrowest type.** A connection with only `query` and `end` makes a stub of a few
  lines; a whole `pg` client needs much more.
- **No module state.** A module-level cache or singleton carries values from one test to the next
  in the same file, and makes the order matter.
- **The entry point stays thin**: read the arguments and the environment, call a function, print
  its text, exit with its code ([Output and exit codes](#output-and-exit-codes)).
- **Impossible states unrepresentable**: see [Impossible paths](#impossible-paths).

## Coverage

`bun run --filter <package> test --coverage` prints each file's lines and functions covered.

Coverage tells you which lines **never ran**. It can't tell whether anything was checked: a test
whose assertions are weak covers as much as a good one. So it is a map of what is untested, not a
score of how well the rest is tested, and Bun's map has two holes:

- **No branches.** Bun reports lines and functions only. A line with `??`, `&&`, `||`, a ternary
  or a default parameter counts as covered when any part of it ran, with its other branch never
  taken. Read those lines yourself: each branch is a behaviour, and each needs a test.
- **No unloaded files.** A file no spec imports is missing from the report, not shown at 0%. A
  module with no spec at all looks like nothing.

So:

- **Read it after writing the tests.** For each file you changed, every uncovered line is a
  question: is this behaviour untested, or is the code dead? And check that each file you changed
  is in the report at all.
- **Break the code once.** Before trusting a new test, flip the condition it covers or return early,
  and watch the test fail. A test never seen failing may test nothing.
- **No floors yet.** A package's minimum coverage, which may only go up, comes once its suites
  exist; a package without suites has none (as of 2026-10-17).

### Impossible paths

A path that "can't happen" is one of three kinds, and only the second needs a test.

1. **Impossible by type.** Let the compiler prove it. A `switch` over every member of a union with
   no `default` fails the type check when a member is added and not handled, because the function
   could end without returning. A `Record` keyed by a union is complete the same way. Such a branch
   doesn't exist at run time, so there is nothing to test.
2. **Prevented by another layer**: a value the schema validated upstream, a state an earlier check
   ruled out. That is defence in depth, and it is reachable: a stub returns what the other layer
   would have stopped. Test what the code does then: the other layer's guarantee can change, and
   this branch is what happens when it does. Where the value comes from outside the program, it is
   `unknown` until narrowed, so the test feeds it plainly ([Typed doubles](#typed-doubles)).
3. **Unreachable.** Code nothing can get to is dead: delete it. Bun has no comment that hides a
   line from coverage, so an invariant check that must stay shows as uncovered, with a `//` comment
   saying why it stays.

Rare is not impossible. A server that drops the connection halfway, a file that disappears between
two reads, an answer the driver didn't expect: these happen to users, and are tested, with a double
here or for real in an integration test.

## Speed, order and flakiness

- **Milliseconds.** A slow unit test is doing I/O or waiting for something.
- **Any order.** Each test arranges everything it needs and assumes nothing about the tests before
  it. Each file gets a fresh process state from the test script, but the tests in one file share
  their modules. `bun test --randomize` shuffles the order and prints the seed that replays it.
- **`.only` fails lint, and CI.** Lint refuses a skipped test too. One that must be skipped carries
  its `TODO(scope)` as the reason lint requires in the comment that allows it,
  `// eslint-disable-next-line vitest/no-disabled-tests -- TODO(scope): why`. Once the skip is
  gone, lint reports the comment. `test.skipIf`, `test.if` and `test.todoIf` are skips too, and
  lint refuses them; the one exception is the harness's own gate for PostgreSQL specs
  ([integration.md](integration.md#where-tests-live-and-run)). `test.todo` names a test not written
  yet.
- **One test at a time.** The harness's setup resets spies, timers and the clock around each test,
  which tests running together would share, so lint refuses Bun's `concurrent`, and `serial` too,
  which is what a test already is. A known failure is skipped as above, not made to pass with
  `test.failing`, which lint refuses as well.
- **A flaky test is a bug**, in the test or in the code, and is fixed the day it is found. One that
  can't be is skipped with a `TODO(scope)`, as above, and an issue; it is deleted only when another
  test covers its behaviour. Never retry it (Bun's `retry` option is refused by lint). The usual
  causes are real time, unseeded randomness, state shared between tests, order, and a promise
  nothing awaited.

## Snapshots

Prefer explicit assertions: a snapshot records what the code does, not what it should do. Use one
only for output too long to write out and judged as a whole, such as a command's `--help`, and
`toMatchInlineSnapshot` for short values, which keeps the expected text in the test. Snapshot
files (`__snapshots__/`, beside the spec) are committed, and their diffs reviewed like code;
`--update-snapshots` never makes a failure go away unread. Bun writes a missing snapshot on a local
run and refuses to in CI, so a snapshot that was never committed fails there. A renamed test leaves
its old entry behind, unreported, until a full `--update-snapshots` run prunes it.

## Before you push

Lint checks the mechanical items: the file's name and place, `.only` and unexplained skips,
`test.if` and the other conditional modifiers, Bun's `concurrent`, `serial` and `failing`,
unawaited assertions, a test with no assertion or one outside a test, loops, conditions and `try`
in a test, tests written by a loop or a condition, `it` for `test`, a title used twice or that
starts with "should", a test commented out, the weak matchers, the tagged-template table, sleeps,
retries, the blank lines around assertions, `toThrow()` with no argument, `mock.module`, writes to
`process.env` and `process.chdir`, `process.exit` and `process.exitCode` outside an entry point,
`bun:test` imported under another name, a spec importing another, `as`, `!` and `any`. The rest
is yours to check, and review's.

- The file is `x.unit.spec.ts` beside `x.ts`, under `src/`.
- Named after its behaviour, it reads as a sentence with its `describe`.
- One behaviour, with arrange, act and assert visible.
- Expected values written out; results, errors and computed text compared whole; an error checked
  for its class and its message; no weak matchers, no `try`, no loops or conditions.
- Every async assertion awaited, and whatever the test started, ended.
- Doubles only at the edges, passed in as parameters, typed without `as`, `!` or `any`, given their
  answers where they are made; call assertions only when the call is the behaviour.
- No outcome that depends on real time, a random draw, the environment, the working folder or the
  network.
- Seen failing once.
