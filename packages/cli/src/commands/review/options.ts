// The options of `bfloo review` checked, pure: the options it shares with `bfloo gate`
// (`pipelineOptionsOf`), the database's name, the PostgreSQL major to replay on, the two output
// files told apart, and the two branches' names and the repository's address the comment's
// compared line shows (as of 2026-11-30). The run
// (`command.ts`) is given the result

import { resolve } from 'node:path';

import { asCommand, asName, asTyped, say } from '@bfloo/words';

import { nameProblem } from '../../config/schema/mappings.ts';
import { DEFAULT_POSTGRES_MAJOR } from '../../pipeline/constants.ts';
import { postgresMajorOf } from '../../pipeline/expected-major.ts';
import {
  type PipelineOptions,
  pipelineOptions,
  pipelineOptionsOf,
  textOf
} from '../../pipeline/options.ts';
import type { PostgresMajor } from '../../pipeline/types.ts';
import { JSON_OPTION } from '../../program/options.ts';
import type { CommandOptions, OptionValues } from '../../program/types.ts';
import type { CallProblem } from '../../program/wrong-call.ts';
import { REPOSITORY_URL } from '../../report/constants.ts';
import { SUPPORTED_VERSIONS } from '../../variables/constants.ts';
import { versionRangeWords } from '../../variables/version-range.ts';

/**
 * Every option `bfloo review` takes, in the order its help lists them: the base, the options it
 * shares with `bfloo gate` (`pipelineOptions`), the database it checks, the two files it writes,
 * the names of the two branches and the repository's address the comment's compared line shows,
 * and `--json`. Which are needed is read from here, so the words an error says of an option are
 * the help's.
 */
export const REVIEW_OPTIONS: CommandOptions = {
  base: {
    type: 'string',
    value: 'ref',
    description: "The pull request's base, a branch or a commit",
    required: true
  },
  ...pipelineOptions("The pull request's head"),
  'engine-version': {
    type: 'string',
    value: 'major',
    description: `The PostgreSQL major to replay on, ${versionRangeWords(SUPPORTED_VERSIONS)}; when left out, the config's, the given database's, else ${DEFAULT_POSTGRES_MAJOR}`
  },
  db: {
    type: 'string',
    value: 'name',
    description:
      'The database this run checks, by its name in the config; its schemas, version and image are the ones the review uses, and only accepted dangers naming it, or no database, apply'
  },
  comment: {
    type: 'string',
    value: 'file',
    description: "Write the pull request comment's Markdown to this file"
  },
  record: {
    type: 'string',
    value: 'file',
    description: "Write the review record's JSON to this file"
  },
  'head-branch': {
    type: 'string',
    value: 'name',
    description:
      "The pull request's head branch, which the comment names in its compared line; the head's commit when left out"
  },
  'base-branch': {
    type: 'string',
    value: 'name',
    description:
      "The pull request's base branch, which the comment names in its compared line; the base's commit when left out"
  },
  'repository-url': {
    type: 'string',
    value: 'url',
    description:
      "The repository's address, such as https://github.com/owner/repo, which the comment's compared line links to; no link when left out"
  },
  json: JSON_OPTION
};

/**
 * The options a run is given, checked: the pull request's two refs, the team's commands, the time
 * limit in milliseconds, and the files to write.
 */
export interface ReviewOptions extends PipelineOptions {
  /**
   * The PostgreSQL major `--engine-version` gave (15 to 18); left out when it was not given, and
   * the config's keys, the given database or the default decide (`chooseReviewMajor`).
   */
  engineVersion?: PostgresMajor;
  /**
   * The database the run checks, by the config's name rule; left out for every database. Whether
   * the config has it is checked by the run (the config is always there, as of 2026-11-28). It is
   * the database whose `schemas` and `version` the review replays on, the accepted dangers'
   * `database` is matched to, and the record's `database`.
   */
  database?: string;
  /** The file to write the pull request comment to; left out for none. */
  comment?: string;
  /** The file to write the review record to; left out for none. */
  record?: string;
  /**
   * The pull request's head branch, as the comment's compared line names the head; left out: the
   * head's commit (as of 2026-11-30).
   */
  headBranch?: string;
  /**
   * The pull request's base branch, as the compared line names the base; left out: the base's
   * commit (as of 2026-11-30).
   */
  baseBranch?: string;
  /**
   * The repository's address, which the compared line links to, without a trailing slash; left
   * out: no name is a link (as of 2026-11-30).
   */
  repositoryUrl?: string;
}

// The major `--engine-version` gave: left out when the option is, a whole number from the first
// supported major to the last (`15` to `18`) when it is, and `invalid` for any other text, an empty
// one included, which is never read as left out
function chosenMajorOf(value: string | boolean | undefined): PostgresMajor | 'invalid' | undefined {
  if (value === undefined) return undefined;
  const major = typeof value === 'string' && /^[1-9]\d*$/.test(value) ? Number(value) : Number.NaN;
  return postgresMajorOf(major) ?? 'invalid';
}

/**
 * Checks the options of a run, every problem at once so a call is put right in one go. The shared
 * ones are checked by `pipelineOptionsOf`, `--db` must be a name by the config's rule (an empty
 * one is refused, never read as left out), `--engine-version` a whole number of the majors
 * bfloo works with (an empty one is refused too: `--engine-version must be a PostgreSQL major
 * from 15 to 18, not '19'`, the value echoed as typed), and `--comment` and `--record` may not
 * name the same file, and `--repository-url` must be a web address of the shape the comment links
 * from (`REPOSITORY_URL`; one trailing slash is dropped), echoed as typed when it is not. An empty
 * text option besides `--db` and `--engine-version` reads as left out.
 *
 * @param values - The options as given.
 * @param cwd - The folder the run is in, that the two output files' paths are told apart from.
 * @returns The options checked; or each problem, in a person's words.
 */
export function optionsOf(
  values: OptionValues,
  cwd: string
): ReviewOptions | { problems: CallProblem[] } {
  // 1. The shared options, and the output files
  const checked = pipelineOptionsOf('review', REVIEW_OPTIONS, values, 'base');
  const comment = textOf(values, 'comment');
  const record = textOf(values, 'record');
  const headBranch = textOf(values, 'head-branch');
  const baseBranch = textOf(values, 'base-branch');
  const repositoryUrl = textOf(values, 'repository-url')?.replace(/\/$/, '');

  // 2. Every problem at once: the database's name by the config's rule, the major, and the two
  // files
  const database = typeof values.db === 'string' ? values.db : undefined;
  const rule = database === undefined ? undefined : nameProblem(database);
  const engineVersion = chosenMajorOf(values['engine-version']);
  const problems = [...checked.problems];
  if (engineVersion === 'invalid') {
    problems.push({
      summary: say`${asCommand('--engine-version')} must be a PostgreSQL major from ${versionRangeWords(SUPPORTED_VERSIONS)}, not ${asTyped(String(values['engine-version']))}`
    });
  }
  if (database !== undefined && rule !== undefined) {
    problems.push({
      summary:
        database === ''
          ? say`${asCommand('--db')} needs a name`
          : say`${asCommand('--db')} ${asTyped(asName(database))} isn't a name bfloo takes`,
      fields: [{ label: 'rule', value: [rule] }]
    });
  }
  if (
    comment !== undefined &&
    record !== undefined &&
    resolve(cwd, comment) === resolve(cwd, record)
  ) {
    problems.push({
      summary: say`${asCommand('--comment')} and ${asCommand('--record')} name the same file: the second would replace the first`
    });
  }
  if (repositoryUrl !== undefined && !REPOSITORY_URL.test(repositoryUrl)) {
    problems.push({
      summary: say`${asCommand('--repository-url')} must be the repository's web address, such as https://github.com/owner/repo, not ${asTyped(String(values['repository-url']))}`
    });
  }
  if (checked.options === undefined || problems.length > 0 || engineVersion === 'invalid') {
    return { problems };
  }

  // 3. The major and the files that may be left out
  return {
    ...checked.options,
    ...(engineVersion === undefined ? {} : { engineVersion }),
    ...(database === undefined ? {} : { database }),
    ...(comment === undefined ? {} : { comment }),
    ...(record === undefined ? {} : { record }),
    ...(headBranch === undefined ? {} : { headBranch }),
    ...(baseBranch === undefined ? {} : { baseBranch }),
    ...(repositoryUrl === undefined ? {} : { repositoryUrl })
  };
}
