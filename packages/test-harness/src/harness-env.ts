// Test only: what the test script (run.ts) tells the spec files it runs, and what verify tells the
// test script, through their environment, and the check the helpers make before they rely on it;
// and what the scripts and the specs share about the PostgreSQL images (the majors the tests run
// on, the primary one, the reader of the Dockerfile that pins them, and the variable that picks the
// majors a run takes), here because runner/ reads nothing else of the harness and the specs'
// helpers read nothing of runner/

/** The variable the test script sets to `1` for every spec file it runs. */
export const HARNESS_VARIABLE = 'BFLOO_TEST_HARNESS';

/** The variable holding the path of the binary the test script built for this run. */
export const BINARY_VARIABLE = 'BFLOO_TEST_BINARY';

/**
 * The variable holding the PostgreSQL server the test script started for this run, as JSON:
 * `{ "host": "127.0.0.1", "port": 55830, "user": "postgres", "password": "…", "major": 16 }`, and
 * `"tls"` with `"authority"`, `"otherAuthority"`, `"names"` and `"expired"` when it has TLS. A run
 * of several passes describes the server of the pass each spec file runs in.
 */
export const POSTGRES_VARIABLE = 'BFLOO_TEST_POSTGRES';

/** A certificate that expired on 2 January 2020, and its own key, for a stand-in server to show. */
export interface ExpiredCertificate {
  /** The certificate, signed by the run's authority for the server's names, as PEM text. */
  certificate: string;
  /** Its private key, as PEM text: made for it alone, never the server's. */
  key: string;
}

/** What a spec checks a server's TLS against, and what a stand-in shows. */
export interface ServerTls {
  /** The certificate authority that signed the server's certificate, as PEM text. */
  authority: string;
  /** An authority that signed nothing, as PEM text: checked against it, the server is untrusted. */
  otherAuthority: string;
  /** The names the server's certificate is for: the test script's `SERVER_NAMES`. */
  names: string[];
  /** A certificate the authority signed for the same names, long expired. */
  expired: ExpiredCertificate;
}

/**
 * A PostgreSQL server the test script started, or the playground script: where it listens, and
 * the superuser's login. What {@link POSTGRES_VARIABLE} holds for a run.
 */
export interface PostgresServer {
  /** Always `127.0.0.1`. */
  host: string;
  /** The port Docker picked, never 5432. */
  port: number;
  /** The superuser, `postgres`. */
  user: string;
  /** The superuser's password, made for the run or the playground. */
  password: string;
  /** The PostgreSQL major it runs, the one its container was started for. */
  major: PostgresMajor;
  /** Its TLS, when it has it: left out when the run had no openssl to make the certificates. */
  tls?: ServerTls;
}

/**
 * The variable holding why the test script started no PostgreSQL, such as `Docker isn't running`:
 * `describePostgres` then skips its suites.
 */
export const POSTGRES_SKIPPED_VARIABLE = 'BFLOO_TEST_POSTGRES_SKIPPED';

/**
 * The variable holding why the test script started PostgreSQL without TLS, such as
 * `openssl isn't installed`: `describePostgres` then skips the suites that ask for TLS.
 */
export const TLS_SKIPPED_VARIABLE = 'BFLOO_TEST_TLS_SKIPPED';

/**
 * The variable holding the file where `describePostgres` adds each suite it skips, one
 * `<spec file> > <suite>` per line, for the test script to list after the run.
 */
export const SKIP_LOG_VARIABLE = 'BFLOO_TEST_SKIP_LOG';

/**
 * The variable holding the file where `describePostgres` adds each suite that waits, one
 * `<spec file> > <suite>: <TODO text>` per line (the text is the suite's `waits` option), for the
 * test script to list once, apart from the suites skipped, at the end of the run. A suite waits
 * when it runs on every PostgreSQL major but cannot yet, and so is skipped on every major but the
 * primary one.
 */
export const WAITING_LOG_VARIABLE = 'BFLOO_TEST_WAITING_LOG';

/**
 * The variable holding the file where `describeOptIn` adds each suite it skips for want of its own
 * variable, one `<spec file> > <suite>: <VARIABLE>=1` per line, for the test script to list once at
 * the end of the run (as of 2026-11-28). The test script sets it for every run that is not a count.
 */
export const OPT_IN_LOG_VARIABLE = 'BFLOO_TEST_OPT_IN_LOG';

/**
 * The variable that sets which PostgreSQL majors the run takes: `all` for every one of
 * {@link POSTGRES_MAJORS}, or one major (`15`, `16`, `17` or `18`). Left out, a whole run (no path
 * filter and no test name pattern among the person's arguments) takes all of them, and a run
 * given either takes the primary major only. Any other value ends the run with exit code 1.
 */
export const VERSIONS_VARIABLE = 'BFLOO_TEST_POSTGRES_VERSIONS';

/**
 * The variable that sets which lane the run takes: `quick` or `container`. Left out or empty, the
 * run takes both lanes. Any other value ends the run with exit code 1. CI sets it to run the lanes
 * as parts of one test script, each in a job of its own (as of 2026-12-11).
 */
export const LANE_VARIABLE = 'BFLOO_TEST_LANE';

/**
 * The variable holding the file where the test script adds a line about the run that `verify`
 * shows on its Tests line, such as the PostgreSQL suites it skipped. `verify` sets it.
 */
export const NOTES_VARIABLE = 'BFLOO_TEST_NOTES';

/**
 * The variable holding the file where the test script and every spec file's setup add lines, so
 * `verify` can show how far the run has come (as of 2026-11-21: Bun prints nothing about passing
 * tests when its output isn't a terminal). `verify` sets it. A line is the package's name, a tab,
 * and what happened: {@link PROGRESS_TEST} as a test ends, {@link PROGRESS_FILE} as a spec file
 * ends, {@link PROGRESS_FILES}, a tab and a number as the run starts, the files its lanes will
 * run, {@link PROGRESS_LANE}, a tab and a number as a lane's `bun test` ends, the files the lane
 * was given, {@link PROGRESS_FAILURE_LOG}, a tab and a path when a failed run has written its
 * log (as of 2026-11-23), and {@link PROGRESS_FAILURES}, a tab and a path when it has written the
 * JSON of its failures (as of 2026-11-28). Every line goes through `noteProgress`
 * (`progress-notes.ts`), one short append, which holds whole on the systems the specs run on
 * (`progress-notes.integration.spec.ts` measures it), so the packages' test scripts, which run at
 * the same time under `bun run --workspaces` (as of 2026-11-27), and the spec files' workers add
 * to one file without mixing lines.
 */
export const PROGRESS_VARIABLE = 'BFLOO_TEST_PROGRESS';

/**
 * The variable that makes the test script count only: set to `1`, it works out the passes as it
 * always does, announces the files its lanes would run ({@link PROGRESS_FILES}, when
 * {@link PROGRESS_VARIABLE} is set), and exits 0 before it builds, pulls an image, starts a
 * container or runs a test. `verify` sets it in CI, to know the run's total of spec files before
 * the tests run.
 */
export const COUNT_ONLY_VARIABLE = 'BFLOO_TEST_COUNT_ONLY';

/** What a progress line says when a test ended. */
export const PROGRESS_TEST = 'test';

/** What a progress line says when a spec file ended. */
export const PROGRESS_FILE = 'file';

/** What a progress line says, before a number, as a run starts: how many files its lanes will run. */
export const PROGRESS_FILES = 'files';

/**
 * What a progress line says, before a path, when a failed run wrote its log: the log's absolute
 * path, which `verify` shows with the Tests check's failure.
 */
export const PROGRESS_FAILURE_LOG = 'failure-log';

/**
 * What a progress line says, before a path, when a failed run wrote the JSON of its failures
 * beside its log (`runner/failure-json.ts`): the file's absolute path. The line is written
 * through `noteProgress` when that file was written, whether or not the log was (the two are
 * written apart). `verify` reads that file for the Tests check's failure report
 * (`failures-file.ts`) and holds its copy of this word equal (`test-notes.integration.spec.ts`).
 */
export const PROGRESS_FAILURES = 'failures';

/**
 * What a progress line says, before a number, after a lane's `bun test` ended: how many spec files
 * the lane was given. Written on every pass and for both lanes, also when the lane failed, crashed
 * or was stopped by a signal, and after every {@link PROGRESS_FILE} line of its files; not for a
 * lane whose `bun test` could not be started, nor one that did not run.
 */
export const PROGRESS_LANE = 'lane';

/**
 * The name of the quick lane, in what the script says (see {@link laneLineOf}) and in the failure
 * log; another major's pass names it with {@link laneOfPass} (`Quick lane, PostgreSQL 17`), so a
 * step is a quick lane when its name starts with this.
 */
export const QUICK_LANE = 'Quick lane';

/** The name of the container lane, named for another major's pass like {@link QUICK_LANE}. */
export const CONTAINER_LANE = 'Container lane';

/**
 * Names a lane of a pass: the lane's own name for the primary major's, which a run on one server
 * always called it, and the major after it for any other.
 *
 * @param lane - The lane's name: {@link QUICK_LANE} or {@link CONTAINER_LANE}.
 * @param major - The pass's major.
 * @returns `Quick lane`, or `Quick lane, PostgreSQL 17`.
 */
export function laneOfPass(lane: string, major: PostgresMajor): string {
  return major === PRIMARY_MAJOR ? lane : `${lane}, PostgreSQL ${major}`;
}

/**
 * Builds the line the test script says on stderr as a lane starts: the one `verify`'s trim
 * recognises lanes by (as of 2026-11-27, through a copy of its own).
 *
 * @param name - The lane's name: {@link QUICK_LANE} or {@link CONTAINER_LANE}, as
 * {@link laneOfPass} names it for the pass.
 * @param count - How many spec files the lane runs.
 * @param how - How it runs them, such as `4 workers` or `one at a time`.
 * @returns The line, such as `Quick lane, PostgreSQL 18: 127 spec files, 8 workers`.
 */
export function laneLineOf(name: string, count: number, how: string): string {
  return `${name}: ${count} spec ${count === 1 ? 'file' : 'files'}, ${how}`;
}

/**
 * The variable that sets how many worker processes run the quick lane's spec files together,
 * a positive whole number: left out, as many as the machine has cores (`availableParallelism()`).
 * The results never depend on it, only the time.
 */
export const WORKERS_VARIABLE = 'BFLOO_TEST_WORKERS';

/**
 * What the name of every role a spec makes with `testRole` begins with. Roles belong to the
 * server, not to a database, and the spec files of a run, run by several workers, share one
 * server, so a spec that reads every role (`pg_roles`) leaves out the ones that begin with this:
 * they are other tests' to make and drop (as of 2026-11-21).
 */
export const TEST_ROLE_PREFIX = 'bfloo_test_';

/**
 * The name of the group role the server refuses without TLS, in the test script's access rules
 * (`hostnossl all +<group> all reject`, which every major reads): `testRole`'s kind `tls_only`
 * makes its role a member. The container creates the group once, when it starts with TLS; it begins
 * with {@link TEST_ROLE_PREFIX}, so a spec that reads every role leaves it out.
 */
export const TLS_ONLY_GROUP = `${TEST_ROLE_PREFIX}tls_only`;

/**
 * What ends every password the harness makes, the server's and a test role's, after the random
 * part: an `@`, a `:`, a `/`, a `%` and a space, the characters that mean something inside an
 * address, so a test that builds one must percent-encode the password, and one that looks for the
 * password in an output must look for it as written and encoded. No quote and no backslash, since
 * a role's password is written between single quotes in `CREATE ROLE`, where the server
 * (`standard_conforming_strings` on, as it is by default) reads nothing else in it as special.
 */
export const PASSWORD_ENDING = '@:/%41 x';

/**
 * Makes a password for a server or a test role: random, then {@link PASSWORD_ENDING}.
 *
 * @returns A new password.
 */
export function makePassword(): string {
  return `${crypto.randomUUID()}${PASSWORD_ENDING}`;
}

/**
 * The PostgreSQL majors the tests run on, in the order the Dockerfile's stages (`pg15` to `pg18`)
 * come: the one list, which {@link PostgresMajor} and {@link imagesFrom} read.
 */
export const POSTGRES_MAJORS = [15, 16, 17, 18] as const;

/** One of the {@link POSTGRES_MAJORS}. */
export type PostgresMajor = (typeof POSTGRES_MAJORS)[number];

/**
 * The major a run takes where one server is meant: 16, the one a review replays on unless told
 * otherwise (as of 2026-11-25; the CLI works with 15 to 18), which the specs run on by default.
 */
export const PRIMARY_MAJOR: PostgresMajor = 16;

/**
 * Reads a major from a value that comes from outside the code (the server's JSON, a variable).
 *
 * @param value - The value, such as `17` or `'17'`; any other text, number or type is no major.
 * @returns The major of {@link POSTGRES_MAJORS} it names, or `undefined` when it names none.
 */
export function postgresMajorOf(value: unknown): PostgresMajor | undefined {
  // Compared with each major's own text, so `'017'` or `'17.0'` name none
  return POSTGRES_MAJORS.find((major) => major === value || String(major) === value);
}

/**
 * Words the version that ends the title of a suite declared `versions: 'every'`, so a failure
 * names its version. The one place the suffix is written: `describePostgres` appends it to the
 * title and {@link versionPatternOf} matches it, so the two cannot drift.
 *
 * @param major - The major of the server the suite runs on.
 * @returns The suffix, such as `(PostgreSQL 17)`.
 */
export function versionSuffixOf(major: PostgresMajor): string {
  return `(PostgreSQL ${major})`;
}

/**
 * Builds the test name pattern that matches the suites of one major: the {@link versionSuffixOf}
 * of the major, escaped so Bun reads it as a regular expression that means the text itself.
 *
 * @param major - The major whose suites the pattern picks.
 * @returns The pattern, such as `\(PostgreSQL 17\)`.
 */
export function versionPatternOf(major: PostgresMajor): string {
  return versionSuffixOf(major).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// What a stage's image reads as: PostgreSQL's alpine image, its tag's major, pinned by digest
const STAGE_IMAGE = /^postgres:(\d+)-alpine@sha256:[0-9a-f]{64}$/;

// What a `FROM` line reads as: the image, and the stage's name when it has one
const FROM_LINE = /^FROM\s+(\S+)(?:\s+AS\s+(\S+))?\s*$/gim;

/**
 * Reads the PostgreSQL images the harness's Dockerfile pins. It holds exactly four stages, `pg15`
 * to `pg18` in that order, each `FROM postgres:<major>-alpine@sha256:<digest> AS pg<major>`, the
 * tag's major the stage's own, so a digest pinned under the wrong stage is refused here and not
 * found by a failing run. A record, not a map, so that reading one image needs no check for a
 * missing major: the type holds all four.
 *
 * @param text - The Dockerfile's text.
 * @returns The image of each major, such as `postgres:16-alpine@sha256:…`.
 * @throws {Error} When the stages aren't exactly these four, in order, or one's image isn't as
 * above; the message says which.
 */
export function imagesFrom(text: string): Record<PostgresMajor, string> {
  // 1. Every `FROM` line, past the comments, which must be one for each major
  const stages = [...text.matchAll(FROM_LINE)].flatMap((match) =>
    match[1] === undefined ? [] : [{ image: match[1], name: match[2] }]
  );
  if (stages.length !== POSTGRES_MAJORS.length) {
    throw new Error(
      `The Dockerfile names ${stages.length} stages on FROM lines, not ${POSTGRES_MAJORS.length}: ` +
        `one for each of PostgreSQL ${POSTGRES_MAJORS.join(', ')}, named ${POSTGRES_MAJORS.map((major) => `pg${major}`).join(', ')}.`
    );
  }

  // 2. The four images, by major, each stage checked in its place (step 1 counted the stages)
  return {
    15: stageImage(1, 15, stages[0]),
    16: stageImage(2, 16, stages[1]),
    17: stageImage(3, 17, stages[2]),
    18: stageImage(4, 18, stages[3])
  };
}

// The image of one stage, which must be named for its major, its image pinned for that same major
function stageImage(
  position: number,
  major: PostgresMajor,
  stage: { image: string; name: string | undefined } | undefined
): string {
  // 1. The stage's name, which is its place in the order
  if (stage?.name !== `pg${major}`) {
    throw new Error(
      `Stage ${position} of the Dockerfile is ${stage?.name === undefined ? 'unnamed' : `named ${stage.name}`}, ` +
        `not pg${major}: the stages come in order, pg15 to pg18, each once.`
    );
  }

  // 2. The image's form, and its tag, which must be the major written plainly (not `016`)
  const tag = STAGE_IMAGE.exec(stage.image)?.[1];
  if (tag === undefined) {
    throw new Error(
      `Stage pg${major} names ${stage.image}, not postgres:${major}-alpine@sha256:<64 hexadecimal digits>.`
    );
  }
  if (tag !== String(major)) {
    throw new Error(
      `Stage pg${major} names ${stage.image}, an image of PostgreSQL ${tag}: a stage's tag is its own major.`
    );
  }
  return stage.image;
}

/** The command that runs a package's tests through the test script. */
export const TEST_COMMAND = 'bun run test';

/**
 * Says what keeps a helper from working when the spec file runs outside the test script.
 *
 * @param helper - The helper's name, for the message.
 * @returns How to run the tests instead, or `undefined` when the test script runs them.
 */
export function harnessProblem(helper: string): string | undefined {
  return process.env[HARNESS_VARIABLE] === '1'
    ? undefined
    : `${helper}() needs the test script's setup: run the tests with \`${TEST_COMMAND}\`, not a bare \`bun test\`.`;
}

/**
 * Throws unless the spec file runs under the test script, so a run that skipped its setup fails
 * with a message saying how to run it, instead of a confusing error somewhere else.
 *
 * @param helper - The helper's name, for the message.
 * @throws {Error} When the run bypassed the test script, as a bare `bun test` does.
 */
export function requireHarness(helper: string): void {
  // Run under the test script, or the error saying how to run the tests
  const problem = harnessProblem(helper);
  if (problem !== undefined) {
    throw new Error(problem);
  }
}
