// The help `bfloo --help` and `bfloo <command> --help` print, written from the commands and
// options as they are declared, so no command or option can be added without its help

import { asCommand, plain, say, type Word, type Words } from '@bfloo/words';

import { hung } from '../output/layout.ts';
import type { Line, Text } from '../output/types.ts';
import { commandOptions, GLOBAL_OPTIONS } from './options.ts';
import type { Command, CommandOption, CommandOptions } from './types.ts';

// What ends the description of a required option in the help
const REQUIRED_MARK = '(required)';

// One row of a list: its left column, a command's name or an option, and what it is
type Row = readonly [Word, string | Words];

/**
 * The help of `bfloo` itself: how to call it, each command with its summary, and the options of
 * `bfloo` itself.
 *
 * @param commands - The commands, in the order to list them.
 * @returns The help's lines, its headings and its commands styled as such.
 */
export function help(commands: ReadonlyMap<string, Command>): Text {
  // The commands' rows, a name and its summary each
  const rows = [...commands].map(([name, command]): Row => [asCommand(name), command.summary]);
  return [
    usage('bfloo', '<command> [options]'),
    [],
    ...section('Commands', rows),
    [],
    ...section('Options', optionRows(GLOBAL_OPTIONS)),
    [],
    say`Run '${asCommand('bfloo')} <command> --help' for a command's options.`
  ];
}

/**
 * The help of one command: how to call it, its summary, and every option it takes, `--help`
 * included.
 *
 * @param name - The command's name, as typed after `bfloo`.
 * @param command - The command.
 * @returns The help's lines, its headings and its call styled as such.
 */
export function commandHelp(name: string, command: Command): Text {
  return [
    usage(`bfloo ${name}`, '[options]'),
    [],
    [command.summary],
    [],
    ...section('Options', optionRows(commandOptions(command)))
  ];
}

// The line saying how to call it: its label as a heading, then the command, and what it takes
function usage(command: string, takes: string): Line {
  return [{ text: 'Usage:', style: 'heading' }, ' ', asCommand(command), ` ${takes}`];
}

// A titled list: its heading, then its rows
function section(title: string, rows: readonly Row[]): Text {
  return [[{ text: `${title}:`, style: 'heading' }], ...columns(rows)];
}

// Rows as two columns, the left padded to the widest, so the right ones start in line, and carry
// on under their start when wrapped
function columns(rows: readonly Row[]): Text {
  const width = Math.max(...rows.map(([left]) => plain([left]).length));
  return rows.map(([left, right]) =>
    hung(say`  ${left}${' '.repeat(width - plain([left]).length)}  `, say`${right}`)
  );
}

// An option with no letter starts with four spaces, the width of `-h, `, so every `--name` starts
// in the same column and the eye runs down the long names
function optionRows(options: CommandOptions): Row[] {
  return Object.entries(options).map(([name, option]): Row => {
    const short = option.short === undefined ? '    ' : `-${option.short}, `;
    const value = option.type === 'string' ? ` <${option.value ?? 'value'}>` : '';
    return [`${short}--${name}${value}`, described(option)];
  });
}

// An option's description, with the mark of a required one after it: the same mark in every
// command, so a person scanning a help finds what must be given the same way each time
function described(option: CommandOption): Words {
  return option.required === true
    ? say`${option.description} ${REQUIRED_MARK}`
    : say`${option.description}`;
}
