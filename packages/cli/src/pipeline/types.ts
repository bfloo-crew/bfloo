// The shapes `bfloo review` and `bfloo gate` share: a run that could not be made, as one structured
// problem every area builds where it finds the cause, and `refusal` draws

import type { Words } from '@bfloo/words';

import type { ToolOutput } from '../output/error-block.ts';
import type { ProblemDocs } from '../output/problem-list.ts';
import type { Outcome } from '../output/types.ts';

/** The command a run belongs to, as typed after `bfloo`: what a problem's summary names. */
export type RunCommand = 'review' | 'gate';

/** One labelled field of a problem: where or why, as words, so a marked word keeps its mark. */
export interface RunField {
  /** What it is, shown dim, such as `command`. */
  label: string;
  /** Its value. */
  value: Words;
}

/**
 * What the steps of a replay are called: the commit it starts from and the head, as a person names
 * them. The replay calls its two ends `base` and `head` (`Side`), whichever command gave the first.
 */
export interface ReplayNames {
  /** The commit the replay starts from, as typed: `main`. */
  base: string;
  /**
   * What the commit the replay starts from is called in a message: `base` for a review,
   * `deployed` for a gate.
   */
  startWord: string;
  /** The head, as shown: the branch's name for a head given as `HEAD`. */
  head: string;
}

/**
 * What a gate's commands were given, told by the gate as data to the step it shares with a review
 * (`replayOrRefuse`), so an error naming a command can say what it had (as of 2026-11-23). A
 * review tells nothing: its commands get the whole shell, which an error does not list. Names
 * only, never a value.
 */
export interface EnvironmentGiven {
  /**
   * The variables the commands were given, in the order the gate gives them: the small
   * environment's, those passed with `--pass-env`, the address's variable last.
   */
  names: readonly string[];
  /** The names `--pass-env` asked for that the shell does not set, in the order given. */
  notSet: readonly string[];
}

/**
 * A PostgreSQL major the throwaway database can run: the four of `POSTGRES_IMAGES`, each with an
 * image bfloo pins (as of 2026-11-25). The product's own type: it cannot import the test
 * harness's `PostgresMajor`, and a spec holds the table equal, digest for digest, to the harness's
 * four images (`imagesFrom`).
 */
export type PostgresMajor = 15 | 16 | 17 | 18;

/**
 * Where the major a replay is expected to run on came from, which the refusal of a throwaway on
 * another major names the cause by. A tagged union, so that a cause added later names itself
 * without a change to the callers that already name one.
 */
export type MajorCause =
  | {
      /** Which cause it is: nothing named a major, so the default (`DEFAULT_POSTGRES_MAJOR`). */
      found: 'default';
    }
  | {
      /** Which cause it is: the database a gate checks, which runs the major. */
      found: 'database';
      /** The environment's name, which the words call that database by: `production`. */
      environment: string;
      /**
       * The database's encoding as PostgreSQL names it (`server_encoding`, as of 2026-12-11):
       * `UTF8`, `LATIN1`. The replay's database is made in it, and one given must be in it, so a
       * text constant is compared as the same bytes. No other cause has one: a run with another
       * cause compares no database with the replay's.
       */
      encoding: string;
    }
  | {
      /** Which cause it is: a review's `--engine-version` (as of 2026-11-25). */
      found: 'option';
    }
  | {
      /** Which cause it is: the `version` of the config's databases a review replays. */
      found: 'config';
      /** The databases whose key says it, by name, in the config's order; at least one. */
      databases: readonly string[];
    }
  | {
      /**
       * Which cause it is: the database given in `BFLOO_REPLAY_DATABASE_URL`, whose own major is
       * the one expected, since a team that gives a database of a major has said which. Said only
       * once the replay has read it (`ReplayExpectation`), so no mismatch is worded with it.
       */
      found: 'given';
    };

/** The major a replay is expected to run on, and why it is expected (`replayOrRefuse`). */
export interface ExpectedMajor {
  /** The major the throwaway database must run. */
  major: PostgresMajor;
  /** Where the major came from. */
  because: MajorCause;
}

/**
 * What a replay is told of the major it runs on: an {@link ExpectedMajor} known before the
 * throwaway is reached, or `follows`, for a throwaway database a person gave and nothing else
 * named a major, which runs the major the replay then follows: it is read from that database
 * once it answers, before any command runs (`replayShown`, step 2a), and refused only when
 * bfloo has no image for it, never as a mismatch (as of 2026-11-25).
 */
export type ReplayExpectation =
  | ExpectedMajor
  | {
      /** The major is the given database's own, read when it answers. */
      follows: 'given';
    };

/**
 * Why a run could not be made, as the parts an error is drawn from (`errorBlock`) and a `--json`
 * message is written from (`refusal`), built where the cause is found (as of 2026-11-21). Every
 * part is words, so a name, a command, a path or a variable keeps its mark.
 *
 * | Field        | Holds                                                                         |
 * | ------------ | ----------------------------------------------------------------------------- |
 * | `what`       | What failed, short and lowercase: `the migrate command failed at the base commit` |
 * | `standalone` | Left out: `what` follows `bfloo review could not be made: `; `true`: it follows `bfloo review ` |
 * | `commit`     | The commit `what` is about, as a full hash, which the pull request comment links; left out: none |
 * | `fields`     | Where and why, each a label and a value: `command`, `commit`, `ended`, `why`  |
 * | `output`     | A tool's own output, its last lines shown; left out: none                     |
 * | `next`       | What to do, one sentence, lowercase, which `Next: ` is put before             |
 * | `see`        | A page that tells more, as words and a link; left out: none                   |
 */
export interface RunProblem {
  /** What failed, short, lowercase and without a full stop. */
  what: Words;
  /**
   * `true` when `what` is the rest of the summary after `bfloo review ` (`could not write
   * out.json`), not after `bfloo review could not be made: `: a run that was made, whose file
   * could not be written. Left out: the run could not be made.
   */
  standalone?: boolean;
  /**
   * The commit `what` is about, as a full hash (as of 2026-11-30): the pull request comment of a
   * review that could not be made links it beside `what`; the terminal's error says it in its
   * `commit` field. Left out: `what` is about no one commit.
   */
  commit?: string;
  /** Where and why, as labelled fields; left out: none. */
  fields?: readonly RunField[];
  /** A tool's own output, as an error shows the end of it; left out: none. */
  output?: ToolOutput;
  /** Text to write to put it right, a line each, shown as `Fix:`; left out: none. */
  fix?: readonly string[];
  /** What to do, in lowercase and with a full stop: the words after `Next: `. */
  next: Words;
  /**
   * A closing line under the next step: the words and the link of a page that tells more, such as
   * `See what a migrate command must do: <link>` (as of 2026-11-23); left out: none.
   */
  see?: ProblemDocs;
}

/**
 * A run that could not be made, kept as data beside what it ends with (as of 2026-11-30), so a
 * command that writes the pull request comment can say the same problem there: `bfloo review`
 * writes its "could not run" comment from `problem` once it has resolved the two commits.
 */
export interface Refused {
  /** What the run ends with: the problem said as `refusal` says it, exit code 4. */
  outcome: Outcome;
  /** The one problem the run could not be made for. */
  problem: RunProblem;
  /**
   * What the run ends with when the files it was asked to write (`--comment`, `--summary`) could
   * not be, each as a problem of its own (`writeOutput`): `outcome`, and the files said after the
   * problem, in the form `outcome` is in.
   *
   * @param unwritten - The files that could not be written, as `writeOutput` says each.
   * @returns The outcome, with the files said.
   */
  withUnwritten(unwritten: readonly RunProblem[]): Outcome;
}
