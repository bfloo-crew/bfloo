// What `bfloo` does with its arguments: finds the command, parses its options strictly, answers
// `--help` and `--version`, and for a bare `bfloo` checks the project it runs in, if any. A wrong
// call never reaches a command: it ends with exit code 2 and an error saying what was wrong, as
// text or, with `--json` among the arguments, as JSON

import { relative } from 'node:path';

import { asCommand, asPath, say } from '@bfloo/words';

import { nearest } from '../lib/utils/nearest.ts';
import { hung } from '../output/layout.ts';
import { nextStep } from '../output/next-step.ts';
import { mark } from '../output/spans.ts';
import type { Outcome } from '../output/types.ts';
import { loadConfig } from '../project/load.ts';
import { VERSION } from '../version/version.ts';
import { commandHelp, help } from './help.ts';
import { commandOptions, formatAsked, formatOf, GLOBAL_OPTIONS } from './options.ts';
import { parse } from './parse.ts';
import type { Command, Context } from './types.ts';
import { NO_PROJECT, withoutConfig } from './without-config.ts';
import { wrongCall } from './wrong-call.ts';

/**
 * Runs `bfloo` with its arguments, and returns what to print and the code to exit with. Prints
 * nothing itself.
 *
 * | Arguments                         | Outcome                                                   |
 * | --------------------------------- | --------------------------------------------------------- |
 * | none, in a sound project          | That its config is fine, then the help; stdout, code 0    |
 * | none, in a project with problems  | Every problem in its config, on stderr; exit code 1       |
 * | none, outside one                 | That no project is here and how to start one, then the    |
 * |                                   | help; on stdout, code 0                                   |
 * | `--help` or `-h`                  | The help, on stdout; exit code 0                          |
 * | `--version`                       | The version, on stdout; exit code 0                       |
 * | `--version` and `--help`          | The help, as for `--help` alone                           |
 * | `<command> --help`                | The command's help, on stdout; exit code 0                |
 * | `<command>` and its options       | What the command ends with; with `--json`, never asking   |
 *
 * A project is a folder holding `bfloo/config.yaml`: the one bfloo runs in, or any above it
 * ({@link loadConfig}). When its config, or a folder on the way, can't be read, a bare `bfloo`
 * says which and why, on stderr, with exit code 1.
 *
 * A wrong call runs nothing, and ends with what was wrong and where to look, on stderr, and exit
 * code 2 (`wrongCall`, `parse`): an unknown command, with the nearest one if it is close, or option
 * likewise, an option's value left out, a value given twice or to a switch, or an argument no
 * option takes. `--help` doesn't hide one. Options are written after the command they belong to,
 * and `bfloo`'s own only with no command. With `--json` among the arguments ({@link formatAsked}),
 * what was wrong is a `--json` document's problem on stdout instead: an `unknown_command`, or an
 * `invalid_option` for the rest.
 *
 * @param args - The arguments after `bfloo`.
 * @param commands - The commands, by name.
 * @param context - What the run was given besides its arguments.
 * @returns What the run ended with.
 * @throws {unknown} What a command throws, and what parseArgs throws for an option the command
 * table gives it wrongly: a bug in `bfloo`, never a wrong call.
 */
export async function run(
  args: readonly string[],
  commands: ReadonlyMap<string, Command>,
  context: Context
): Promise<Outcome> {
  // 1. No arguments: a bare `bfloo`
  const [name, ...rest] = args;
  if (name === undefined) return bare(commands, context);

  // 2. The form a wrong call is said in, as it is refused before its options are known
  const asked = formatAsked(args);

  // 3. `bfloo`'s own options, with no command: the version when it is asked for alone, the help
  // otherwise
  if (name.startsWith('-')) {
    const parsed = parse(args, GLOBAL_OPTIONS);
    if ('problem' in parsed) return wrongCall([parsed.problem], parsed.next, asked);

    const { values } = parsed;
    if (values.version === true && values.help !== true) {
      return { exitCode: 0, stdout: [[VERSION]], stderr: [] };
    }

    return { exitCode: 0, stdout: help(commands), stderr: [] };
  }

  // 4. The command named
  const command = commands.get(name);
  if (command === undefined) {
    // The command it likely meant, if one is close
    const meant = nearest(name, [...commands.keys()]);
    const summary = say`${asCommand('bfloo')} has no command ${asCommand(name)}`;

    return wrongCall(
      [
        {
          summary:
            meant === undefined ? summary : say`${summary}. Did you mean ${asCommand(meant)}?`,
          kind: 'unknown_command'
        }
      ],
      say`${asCommand('bfloo --help')} lists every command.`,
      asked
    );
  }

  // 5. Its options: its help when asked for, its run otherwise
  const parsed = parse(rest, commandOptions(command), name, command.misnamed);
  if ('problem' in parsed) return wrongCall([parsed.problem], parsed.next, asked);

  if (parsed.values.help === true) {
    return { exitCode: 0, stdout: commandHelp(name, command), stderr: [] };
  }

  // 6. With `--json`, no questions: a script or an agent reads the JSON, and no one is there to
  // answer, so a command can't ask even by mistake
  return command.run(
    parsed.values,
    formatOf(parsed.values) === 'json' ? withoutQuestions(context) : context
  );
}

// A run's context without the questions it may ask
function withoutQuestions({ ask: _ask, ...rest }: Context): Context {
  return rest;
}

// A bare `bfloo`: inside a project, its config's problems, or that the config is fine and then the
// help; outside one, saying so and how to start one before the help
function bare(commands: ReadonlyMap<string, Command>, { cwd }: Context): Outcome {
  // 1. The project's config: inside a sound project, that it is fine (its path from where bfloo
  // runs, as the problems of a config name it), then the help
  const loaded = loadConfig(cwd);
  if (loaded.found === 'config') {
    const fine = hung([mark('ok'), ' '], say`${asPath(relative(cwd, loaded.file))} is fine`);

    return { exitCode: 0, stdout: [fine, [], ...help(commands)], stderr: [] };
  }

  // 2. Outside any: saying so, as not applicable, and how to start one, then the help, as a first
  // run is often here
  if (loaded.found === 'none') {
    return {
      exitCode: 0,
      stdout: [
        hung([mark('skip'), ' '], say`${NO_PROJECT}.`),
        nextStep(say`${asCommand('bfloo init')} starts one.`),
        [],
        ...help(commands)
      ],
      stderr: []
    };
  }

  // 3. A config that can't be read, or has problems: what every command says of it
  return withoutConfig(loaded, cwd);
}
