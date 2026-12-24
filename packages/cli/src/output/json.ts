// What a command gives with `--json`, for scripts and agents: one compact line of JSON on stdout
// for every outcome, its problems included, with keys in snake_case at every depth
// (docs/architecture.md, "Output"); the review and gate records are made so by `recordJson` before
// they get here

import { printable } from '@bfloo/terminal';
import { plain } from '@bfloo/words';

import type { Problem } from '../lib/problems.ts';
import { verbatim } from './layout.ts';
import type { Text } from './types.ts';

/**
 * One problem in a `--json` document, by its `kind`, which a script can branch on.
 *
 * | `kind`                | When                                                      |
 * | --------------------- | --------------------------------------------------------- |
 * | `no_project`          | No `bfloo/config.yaml` in the folder or any above it     |
 * | `unreadable`          | The config, or a folder on the way to it, can't be read   |
 * | `config`              | The config breaks a rule, or none of the schemas it lists is in the databases a `bfloo review` or `bfloo gate` replayed and read |
 * | `invalid_acceptances` | `bfloo/accepted-dangers.yaml` breaks a rule, read by `bfloo review` or `bfloo gate` |
 * | `unknown_environment` | `--env` names an environment the config doesn't have      |
 * | `unknown_database`    | `--db` names a database no environment covered lists      |
 * | `unknown_command`     | `bfloo` has no command of that name                       |
 * | `invalid_option`      | An option the command doesn't take, is given twice, lacks its value or is a switch given one; an argument no option takes; an option's value breaks its rule, as a name or a folder, or a required option is left out; a `bfloo review` whose databases name different PostgreSQL majors or schemas |
 * | `project_exists`      | `bfloo init` where a project is already                   |
 * | `inside_project`      | `bfloo init` in a folder of another project, above        |
 * | `write_failed`        | `bfloo init` couldn't write the config, or `bfloo review` or `bfloo gate` a file |
 * | `no_repository`       | `bfloo review` or `bfloo gate` where no git repository is, or git can't say |
 * | `no_database`         | `bfloo review` or `bfloo gate` where the throwaway database's address is unusable or in use by another run, or unset and Docker can't start one, or the throwaway runs another PostgreSQL than bfloo works with (as of 2026-11-23) |
 * | `unknown_ref`         | `bfloo review` or `bfloo gate` where `--base`, `--deployed` or `--head` names no commit |
 * | `replay_failed`       | The replay of `bfloo review` or `bfloo gate` stopped: a database that isn't empty, a command failed, or a migrate command made no tables (as of 2026-11-23) |
 * | `target_failed`       | `bfloo gate` couldn't read its target: not set up here, unusable settings, unreachable, or another PostgreSQL than bfloo works with |
 * | `compare_failed`      | `bfloo gate` read its target and replayed the migrations but couldn't compare them: a definition it can't read, or two servers that store numbers differently (as of 2026-12-10) |
 *
 * A `config` or `invalid_acceptances` problem carries its place and, when it has one, its fix
 * (`fileProblemsJson`); `project_exists` and `inside_project` the config's `file`; the others, the
 * message alone.
 */
export interface JsonProblem {
  /** What kind of problem it is. */
  kind:
    | 'no_project'
    | 'unreadable'
    | 'config'
    | 'invalid_acceptances'
    | 'unknown_environment'
    | 'unknown_database'
    | 'unknown_command'
    | 'invalid_option'
    | 'project_exists'
    | 'inside_project'
    | 'write_failed'
    | 'no_repository'
    | 'no_database'
    | 'unknown_ref'
    | 'replay_failed'
    | 'target_failed'
    | 'compare_failed';
  /**
   * What is wrong and what to do about it, as the text output says it. For a `review` or `gate`
   * that could not be made, the whole error in one string (`pipeline/refusal.ts`): the summary,
   * each `label: value.`, the end of a tool's output on lines of its own, then the next step.
   */
  message: string;
  /** The file it is in, relative to the folder bfloo runs in. */
  file?: string;
  /** The line, from 1. */
  line?: number;
  /** The column, from 1. */
  column?: number;
  /** The key path of the value it is about, such as `environments.local.env_files`. */
  path?: string;
  /** The text to write in the file to put it right, a line each. */
  fix?: readonly string[];
}

// The line and paragraph separators, U+2028 and U+2029, built from their code points: valid
// inside a JSON string, but a line break to many readers
const SEPARATORS = new RegExp(`[${String.fromCharCode(0x2028, 0x2029)}]`, 'g');

/**
 * Writes a value as the one line of JSON a stream gets, through the same rendering as any text:
 * a control character `JSON.stringify` leaves as it is (a C1 control, a bidirectional one) is
 * written as its `\u` escape, which JSON reads back as the same character. The line and
 * paragraph separators are escaped here, so no reader splits the line in two, and the line is
 * never wrapped, on a terminal either (`verbatim`).
 *
 * @param value - The document: plain data, as `JSON.stringify` takes it.
 * @returns The line.
 */
export function json(value: unknown): Text {
  return [verbatim([escapedJson(JSON.stringify(value))])];
}

/**
 * Writes the characters of a JSON document that a reader's terminal or editor would act on or show
 * out of order as their `\u` escapes, which JSON reads back as the same characters: the ones
 * `JSON.stringify` leaves as they are (DEL, a C1 control, a bidirectional one) as `printable`
 * writes them, and the line and paragraph separators. The document's own line breaks stay (a
 * break inside a string is already `\n`). The one place that does it, for the line `--json`
 * prints ({@link json}) and for the file `--record` writes (as of 2026-12-24).
 *
 * @param text - A document as `JSON.stringify` wrote it, one line or indented.
 * @returns The same document, each such character as its escape.
 */
export function escapedJson(text: string): string {
  return text
    .split('\n')
    .map((line) =>
      printable(line).replace(
        SEPARATORS,
        (separator) => `\\u${separator.charCodeAt(0).toString(16)}`
      )
    )
    .join('\n');
}

/**
 * Writes the problems a run ended with as its `--json` document: `{ "problems": [...] }`, every
 * one of them, as a script wants them all (the text stops at `SHOWN_PROBLEMS`).
 *
 * @param problems - The problems, in the order to give them.
 * @returns The line.
 */
export function problemsJson(problems: readonly JsonProblem[]): Text {
  return json({ problems });
}

/**
 * Gives the problems of one file a reader checked as `--json` problems, one each, at its place:
 * the `config` of a config, the `invalid_acceptances` of the accepted dangers' file.
 *
 * @param kind - What kind of problem they are.
 * @param file - The file, as the text shows it: relative to the folder bfloo runs in.
 * @param problems - The file's problems, in the order of the text.
 * @returns A problem for each, with its line and column, its key path and its fix when it has them,
 * its message as plain text.
 */
export function fileProblemsJson(
  kind: JsonProblem['kind'],
  file: string,
  problems: readonly Problem[]
): JsonProblem[] {
  return problems.map(({ line, column, path, message, fix }) => ({
    kind,
    file,
    line,
    column,
    ...(path ? { path } : {}),
    message: plain(message),
    ...(fix === undefined ? {} : { fix })
  }));
}
