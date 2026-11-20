// What `bfloo` does with its arguments: finds the command, parses its options strictly, answers
// `--help` and `--version`, and for a bare `bfloo` checks the project it runs in, if any. A wrong
// call never reaches a command: it ends with exit code 2 and a line saying what was wrong

import { relative } from 'node:path';
import { parseArgs } from 'node:util';

import { errorCode } from '@bfloo/error-code';
import { asCommand, asPath, say, type Words } from '@bfloo/words';

import { withFullStop } from '../lib/utils/english.ts';
import { hung } from '../output/layout.ts';
import { nextStep } from '../output/next-step.ts';
import { mark } from '../output/spans.ts';
import type { Outcome } from '../output/types.ts';
import { loadConfig } from '../project/load.ts';
import { commandHelp, help } from './help.ts';
import { commandOptions, formatOf, GLOBAL_OPTIONS } from './options.ts';
import type { Command, CommandOptions, Context, OptionValues } from './types.ts';
import { VERSION } from './version.ts';
import { NO_PROJECT, withoutConfig } from './without-config.ts';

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
 * code 2: an unknown command or option, an option's value left out, a value given twice, or an
 * argument no option takes. `--help` doesn't hide one. Options are written after the command they
 * belong to, and `bfloo`'s own only with no command.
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
  if (name === undefined) {
    return bare(commands, context);
  }

  // 2. `bfloo`'s own options, with no command: the version when it is asked for alone, the help
  // otherwise
  if (name.startsWith('-')) {
    const parsed = parse(args, GLOBAL_OPTIONS);
    if ('problem' in parsed) {
      return wrongCall(
        parsed.problem,
        say`Run '${asCommand('bfloo --help')}' to see how to call it.`
      );
    }
    const { values } = parsed;
    if (values.version === true && values.help !== true) {
      return { exitCode: 0, stdout: [[VERSION]], stderr: [] };
    }
    return { exitCode: 0, stdout: help(commands), stderr: [] };
  }

  // 3. The command named
  const command = commands.get(name);
  if (command === undefined) {
    return wrongCall(
      [`Unknown command '${name}'.`],
      say`Run '${asCommand('bfloo --help')}' to see the commands.`
    );
  }

  // 4. Its options: its help when asked for, its run otherwise
  const parsed = parse(rest, commandOptions(command));
  if ('problem' in parsed) {
    return wrongCall(
      parsed.problem,
      say`Run '${asCommand(`bfloo ${name} --help`)}' to see its options.`
    );
  }
  if (parsed.values.help === true) {
    return { exitCode: 0, stdout: commandHelp(name, command), stderr: [] };
  }

  // 5. With `--json`, no questions: a script or an agent reads the JSON, and no one is there to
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
        hung([mark('skip'), ' '], NO_PROJECT),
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

// A wrong call's outcome: what was wrong, a line each, then where to look, with exit code 2
function wrongCall(problem: readonly string[], hint: Words): Outcome {
  return { exitCode: 2, stdout: [], stderr: [...problem.map((line) => [line]), hint] };
}

// A wrong call comes back as the lines saying what was wrong, not as an error: it is the person's
// mistake to show them, where a thrown error is a bug in bfloo
function parse(
  args: readonly string[],
  options: CommandOptions
): { values: OptionValues } | { problem: readonly string[] } {
  // 1. The options as parseArgs takes them: only the type and the letter, as parseArgs refuses a
  // `short` key whose value is undefined, and the other fields are the help's
  const config = Object.fromEntries(
    Object.entries(options).map(([name, { type, short }]) => [
      name,
      short === undefined ? { type } : { type, short }
    ])
  );
  try {
    // 2. The arguments, strictly: no option it doesn't know, and no argument no option takes
    const { values, tokens } = parseArgs({
      args: [...args],
      options: config,
      strict: true,
      allowPositionals: false,
      tokens: true
    });
    // 3. A value given twice, refused: parseArgs keeps the last of two, so
    // `--env production --env staging` would quietly mean staging
    const named = new Set<string>();
    for (const token of tokens) {
      if (token.kind === 'option' && token.value !== undefined) {
        if (named.has(token.name)) {
          return { problem: [`Option '--${token.name}' is given twice: it takes one value.`] };
        }
        named.add(token.name);
      }
    }
    return { values };
  } catch (error) {
    // 4. A wrong call, in parseArgs' words, a line each, the last ended (`withFullStop`)
    if (isParseError(error)) {
      const lines = error.message.split('\n');
      return { problem: [...lines.slice(0, -1), withFullStop(lines.at(-1) ?? '')] };
    }
    throw error;
  }
}

// parseArgs refuses a wrong call with an error whose code starts with ERR_PARSE_ARGS_; anything
// else it throws is a bug, and is passed on
function isParseError(error: unknown): error is Error {
  return error instanceof Error && (errorCode(error)?.startsWith('ERR_PARSE_ARGS_') ?? false);
}
