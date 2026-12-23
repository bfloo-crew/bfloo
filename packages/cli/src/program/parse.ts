// A call's arguments read against a command's options, strictly, and every way they can be wrong
// said in bfloo's own words: never the runtime's, which change with its version and call a value
// `<value>` where the help says `<name>`

import { parseArgs } from 'node:util';

import { asCommand, asName, asTyped, say, type Words } from '@bfloo/words';

import { nearest } from '../lib/utils/nearest.ts';
import { optionLabel } from './options.ts';
import type { CommandOptions, OptionValues } from './types.ts';
import { callOf, type CallProblem, optionsHelp } from './wrong-call.ts';

/** A call that was read: the options it gave. */
export interface ParsedOptions {
  /** The options as given: `true` for a switch, the text for a value. */
  values: OptionValues;
}

/** A call that was wrong: the first thing wrong with it, and what to do about it. */
export interface RefusedCall {
  /** What is wrong. */
  problem: CallProblem;
  /** What to do, the words after `Next: `. */
  next: Words;
}

/** What reading a call came to: the options as given, or the first thing wrong with it. */
export type ParsedCall = ParsedOptions | RefusedCall;

/**
 * Reads a call's arguments against the options a command takes, strictly: an option it doesn't
 * know, a value left out or given twice, a switch given a value, and an argument no option takes
 * are each a wrong call, said with the first of them in the call's order. A call is returned as a
 * value, never thrown: it is the person's mistake to show, where a thrown error is a bug.
 *
 * | Wrong                                       | Said as                                        |
 * | ------------------------------------------- | ---------------------------------------------- |
 * | An option the command doesn't take          | `bfloo review has no option --nope`, and the   |
 * |                                             | option it declares (`misnamed`)                |
 * |                                             | or the nearest, if one is close                |
 * | A value left out, or an option as its value | `--env needs a value: --env <name>`            |
 * | A value given twice                         | `--env is given twice: it takes one value`     |
 * | A value given to a switch (`--json=1`)      | `--json takes no value`                        |
 * | An argument no option takes                 | `bfloo env takes no argument 'extra'`          |
 *
 * A dash and a digit (`-5`) is a value, never an option, as no option starts with a digit: it is
 * left to the option's own range check, which says what it was and echoes it (as of 2026-12-23).
 *
 * @param args - The arguments after the command, or after `bfloo` for its own options.
 * @param options - The options they may hold, by long name.
 * @param command - The command's name, as typed after `bfloo`; left out for `bfloo`'s own.
 * @param misnamed - The names the command declares for options it doesn't take, each with the
 * option it is called here (`Command.misnamed`); left out: none.
 * @returns The options as given, `true` for a switch and the text for a value; or the problem
 * and the next step to say after it.
 */
export function parse(
  args: readonly string[],
  options: CommandOptions,
  command?: string,
  misnamed: Readonly<Record<string, string>> = {}
): ParsedCall {
  // 1. The tokens, as parseArgs reads them without judging: only the type and the letter of each
  // option, as parseArgs refuses a `short` key whose value is undefined, and the other fields are
  // the help's
  const config = Object.fromEntries(
    Object.entries(options).map(([name, { type, short }]) => [
      name,
      short === undefined ? { type } : { type, short }
    ])
  );
  const { tokens } = parseArgs({
    args: [...args],
    options: config,
    strict: false,
    allowPositionals: true,
    tokens: true
  });

  // 2. Each token, in the call's order, the first wrong one refused
  const call = callOf(command);
  const next = optionsHelp(command);
  const values: Record<string, string | boolean> = {};
  for (const token of tokens) {
    // An argument no option takes
    if (token.kind === 'positional') {
      return {
        problem: {
          summary: say`${asCommand(call)} takes no argument ${asTyped(asName(token.value))}`
        },
        next
      };
    }
    if (token.kind !== 'option') {
      continue;
    }

    // An option the command doesn't take, with the one it declares for that name, else the
    // nearest one it does
    const option = Object.hasOwn(options, token.name) ? options[token.name] : undefined;
    if (option === undefined) {
      const declared = Object.hasOwn(misnamed, token.name) ? misnamed[token.name] : undefined;
      const meant = token.rawName.startsWith('--')
        ? (declared ?? nearest(token.name, Object.keys(options)))
        : undefined;
      const summary = say`${asCommand(call)} has no option ${asCommand(token.rawName)}`;
      return {
        problem: {
          summary:
            meant === undefined
              ? summary
              : say`${summary}. Did you mean ${asCommand(`--${meant}`)}?`
        },
        next
      };
    }

    // A switch takes no value; a value is taken once, and not an option standing in for it
    const flag = asCommand(`--${token.name}`);
    if (option.type === 'boolean') {
      if (token.inlineValue === true) {
        return { problem: { summary: say`${flag} takes no value` }, next };
      }
      values[token.name] = true;
      continue;
    }
    if (token.value === undefined || (token.inlineValue !== true && isOptionLike(token.value))) {
      return {
        problem: {
          summary: say`${flag} needs a value: ${asCommand(optionLabel(token.name, option))}`
        },
        next
      };
    }
    if (Object.hasOwn(values, token.name)) {
      return { problem: { summary: say`${flag} is given twice: it takes one value` }, next };
    }
    values[token.name] = token.value;
  }
  return { values };
}

// Whether an argument reads as an option, so is no value for the one before it: it starts with a
// dash and has more after it, as a lone `-` is the usual name for the standard input, and a dash
// and a digit is a negative number, a value (`--rows-time-limit -5`) for the option's own range
// check to refuse and to echo. No option of the CLI, long or short, starts with a digit (checked
// on 2026-12-23), so no option is read as a number
function isOptionLike(argument: string): boolean {
  return argument.length > 1 && argument.startsWith('-') && !/^-\d/.test(argument);
}
