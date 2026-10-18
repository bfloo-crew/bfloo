// What `bfloo` does with its arguments: finds the command, parses its options strictly, and answers
// `--help` and `--version`. A wrong call never reaches a command: it ends with exit code 2 and a
// line saying what was wrong

// Packages
import { parseArgs } from 'node:util';

// Project
import {
  type Command,
  commandOptions,
  type CommandOption,
  GLOBAL_OPTIONS,
  type OptionValues
} from './commands.ts';
import { commandHelp, help } from './help.ts';
import type { Outcome } from './output.ts';
import { VERSION } from './version.ts';

/**
 * Runs `bfloo` with its arguments, and returns what to print and the code to exit with. Prints
 * nothing itself.
 *
 * | Arguments                   | Outcome                                    |
 * | --------------------------- | ------------------------------------------ |
 * | none, `--help` or `-h`      | The help, on stdout; exit code 0           |
 * | `--version`                 | The version, on stdout; exit code 0        |
 * | `--version` and `--help`    | The help, as for `--help` alone            |
 * | `<command> --help`          | The command's help, on stdout; exit code 0 |
 * | `<command>` and its options | What the command ends with                 |
 *
 * A wrong call runs nothing, and ends with what was wrong and where to look, on stderr, and exit
 * code 2: an unknown command or option, an option's value left out, a value given twice, or an
 * argument no option takes. `--help` doesn't hide one. Options are written after the command they
 * belong to, and `bfloo`'s own only with no command.
 *
 * @param args - The arguments after `bfloo`.
 * @param commands - The commands, by name.
 * @returns What the run ended with.
 * @throws {unknown} What a command throws, and what parseArgs throws for an option the command
 * table gives it wrongly: a bug in `bfloo`, never a wrong call.
 */
export async function run(
  args: readonly string[],
  commands: ReadonlyMap<string, Command>
): Promise<Outcome> {
  const [name, ...rest] = args;

  if (name === undefined || name.startsWith('-')) {
    const parsed = parse(args, GLOBAL_OPTIONS);
    if ('problem' in parsed) {
      return wrongCall(parsed.problem, "Run 'bfloo --help' to see how to call it.");
    }
    const { values } = parsed;
    if (values.version === true && values.help !== true) {
      return { exitCode: 0, stdout: [[VERSION]], stderr: [] };
    }
    return { exitCode: 0, stdout: help(commands), stderr: [] };
  }

  const command = commands.get(name);
  if (command === undefined) {
    return wrongCall([`Unknown command '${name}'.`], "Run 'bfloo --help' to see the commands.");
  }

  const parsed = parse(rest, commandOptions(command));
  if ('problem' in parsed) {
    return wrongCall(parsed.problem, `Run 'bfloo ${name} --help' to see its options.`);
  }
  if (parsed.values.help === true) {
    return { exitCode: 0, stdout: commandHelp(name, command), stderr: [] };
  }
  return command.run(parsed.values);
}

function wrongCall(problem: readonly string[], hint: string): Outcome {
  return { exitCode: 2, stdout: [], stderr: [...problem.map((line) => [line]), [hint]] };
}

// A wrong call comes back as the lines saying what was wrong, not as an error: it is the person's
// mistake to show them, where a thrown error is a bug in bfloo
function parse(
  args: readonly string[],
  options: Readonly<Record<string, CommandOption>>
): { values: OptionValues } | { problem: readonly string[] } {
  // Only the type and the letter: parseArgs refuses a `short` key whose value is undefined, and
  // the other fields are the help's
  const config = Object.fromEntries(
    Object.entries(options).map(([name, { type, short }]) => [
      name,
      short === undefined ? { type } : { type, short }
    ])
  );
  try {
    const { values, tokens } = parseArgs({
      args: [...args],
      options: config,
      strict: true,
      allowPositionals: false,
      tokens: true
    });
    // parseArgs keeps the last of two values, so `--env production --env staging` would quietly
    // mean staging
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
    if (isParseError(error)) {
      // Its message is one sentence or several, a line each, and the last one may lack its full
      // stop
      const lines = error.message.split('\n');
      const last = lines.at(-1) ?? '';
      return { problem: [...lines.slice(0, -1), /[.?!]$/.test(last) ? last : `${last}.`] };
    }
    throw error;
  }
}

// parseArgs refuses a wrong call with an error whose code starts with ERR_PARSE_ARGS_; anything
// else it throws is a bug, and is passed on
function isParseError(error: unknown): error is Error & { code: string } {
  return (
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    error.code.startsWith('ERR_PARSE_ARGS_')
  );
}
