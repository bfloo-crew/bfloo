// Test only: what the test script (run.ts) tells the spec files it runs, and what verify tells the
// test script, through their environment, and the check the helpers make before they rely on it;
// and what the scripts and the specs share about the PostgreSQL images (the majors the tests run on,
// the primary one, and the reader of the Dockerfile that pins them), here because runner/ reads
// nothing else of the harness and the specs' helpers read nothing of runner/

/** The variable the test script sets to `1` for every spec file it runs. */
export const HARNESS_VARIABLE = 'BFLOO_TEST_HARNESS';

/** The variable holding the path of the binary the test script built for this run. */
export const BINARY_VARIABLE = 'BFLOO_TEST_BINARY';

/**
 * The variable holding the PostgreSQL server the test script started for this run, as JSON:
 * `{ "host": "127.0.0.1", "port": 55830, "user": "postgres", "password": "…" }`, and `"tls"` with
 * `"authority"`, `"otherAuthority"`, `"names"` and `"expired"` when it has TLS.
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
 * The variable holding the file where the test script adds a line about the run that `verify`
 * shows on its Tests line, such as the PostgreSQL suites it skipped. `verify` sets it.
 */
export const NOTES_VARIABLE = 'BFLOO_TEST_NOTES';

/**
 * The variable holding the file where the test script and every spec file's setup add lines, so
 * `verify` can show how far the run has come (as of 2026-11-21: Bun prints nothing about passing
 * tests when its output isn't a terminal). `verify` sets it. A line is the package's name, a tab,
 * and what happened: {@link PROGRESS_TEST} as a test ends, {@link PROGRESS_FILE} as a spec file
 * ends, {@link PROGRESS_FILES}, a tab and a number when the test script starts a lane that
 * will run that many files, and {@link PROGRESS_FAILURE_LOG}, a tab and a path when a failed run
 * has written its log (as of 2026-11-23).
 */
export const PROGRESS_VARIABLE = 'BFLOO_TEST_PROGRESS';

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
 * What the name of a role begins with for the server to refuse it without TLS, the test script's
 * access rules: `testRole`'s kind `tls_only`.
 */
export const TLS_ONLY_ROLE_PREFIX = `${TEST_ROLE_PREFIX}tls_only_`;

/**
 * The PostgreSQL majors the tests run on, in the order the Dockerfile's stages (`pg15` to `pg18`)
 * come: the one list, which {@link PostgresMajor} and {@link imagesFrom} read.
 */
export const POSTGRES_MAJORS = [15, 16, 17, 18] as const;

/** One of the {@link POSTGRES_MAJORS}. */
export type PostgresMajor = (typeof POSTGRES_MAJORS)[number];

/**
 * The major a run takes where one server is meant: the version the CLI supports (as of
 * 2026-11-25), which the specs run on by default.
 */
export const PRIMARY_MAJOR: PostgresMajor = 16;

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
