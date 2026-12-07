// The help `bfloo --help` and `bfloo <command> --help` print, written from the commands and
// options as they are declared, so no command or option can be added without its help: a first
// line saying what it is, Usage, the options it needs and the ones it may take, Examples, its
// exit codes and its page of the manual (as of 2026-11-21)

import { asCommand, say, type Words } from '@bfloo/words';

import { MANUAL_PAGES } from '../manual/constants.ts';
import { MANUAL_FOLDER } from '../manual/folder.ts';
import { COLUMN_GAP } from '../output/constants.ts';
import { columnLine, verbatim } from '../output/layout.ts';
import { urlLink } from '../output/links.ts';
import { asDim, asTogether } from '../output/spans.ts';
import type { Line, Text } from '../output/types.ts';
import { BFLOO_EXAMPLES, BFLOO_EXIT_CODES, BFLOO_SUMMARY } from './constants.ts';
import { commandOptions, GLOBAL_OPTIONS, optionLabel } from './options.ts';
import type { Command, CommandOptions, ExitCodeMeaning } from './types.ts';

// The spaces a row of a part starts with
const INDENT = '  ';

// The spaces between one exit code's words and the next one's
const CODES_GAP = ' '.repeat(COLUMN_GAP);

// The width the labels of the closing lines (Exit codes, Manual) are padded to, so their values
// start in line
const LABEL_WIDTH = 'Exit codes'.length + COLUMN_GAP;

// One row of a table: the spaces that line its label up with the others, the label (a command's
// name or an option), bold, and what it is
interface Row {
  lead: string;
  label: string;
  description: string | Words;
}

/**
 * The help of `bfloo` itself: what it is in a line, how to call it, each command with its summary,
 * the options of `bfloo` itself, two examples, what its exit codes mean and the manual's first
 * page.
 *
 * @param commands - The commands, in the order to list them.
 * @returns The help's lines, its headings and its calls styled as such.
 */
export function help(commands: ReadonlyMap<string, Command>): Text {
  // The commands' rows, a name and its summary each
  const rows = [...commands].map(([name, command]): Row => ({
    lead: '',
    label: name,
    description: capitalised(command.summary)
  }));
  return [
    firstLine('bfloo', BFLOO_SUMMARY),
    ...part('Usage', [usageLine('bfloo <command>')]),
    ...part('Commands', table(rows)),
    ...part('Options', table(optionRows(GLOBAL_OPTIONS))),
    ...part('Examples', examples(BFLOO_EXAMPLES)),
    [],
    ...closing(BFLOO_EXIT_CODES, `${MANUAL_FOLDER}${MANUAL_PAGES.index}`)
  ];
}

/**
 * The help of one command: what it is in a line, how to call it with the options it needs spelled
 * out, those options and the others (`--help` included), its examples, what its exit codes mean
 * and its page of the manual. The Required part is left out when the command needs no option.
 *
 * @param name - The command's name, as typed after `bfloo`.
 * @param command - The command.
 * @returns The help's lines, its headings and its calls styled as such.
 */
export function commandHelp(name: string, command: Command): Text {
  // 1. The options, apart: those a call must give, and the others
  const entries = Object.entries(commandOptions(command));
  const required = entries.filter(([, option]) => option.required === true);
  const others = entries.filter(([, option]) => option.required !== true);

  // 2. The call: the command and each required option, then what may follow
  const usage = [
    `bfloo ${name}`,
    ...required.map(([option, spec]) => optionLabel(option, spec))
  ].join(' ');
  return [
    firstLine(`bfloo ${name}`, command.summary),
    ...part('Usage', [usageLine(usage)]),
    ...(required.length === 0
      ? []
      : part('Required', table(optionRows(Object.fromEntries(required))))),
    ...part('Options', table(optionRows(Object.fromEntries(others)))),
    ...part('Examples', examples(command.examples)),
    [],
    ...closing(command.exitCodes, `${MANUAL_FOLDER}${name}.md`)
  ];
}

// The usage line: the call, bold, and `[options]`, never broken across lines, a long call carrying
// past the edge instead, as a line to copy does
function usageLine(call: string): Line {
  return verbatim([INDENT, asCommand(call), ' [options]']);
}

// The first line: the command, bold, and what it is
function firstLine(name: string, summary: string): Line {
  return [asCommand(name), `: ${summary}`];
}

// A summary with its first letter a capital, for a table whose rows start with one (the first
// line and the manual keep a summary's own lowercase, in the voice of a sentence)
function capitalised(summary: string): string {
  return `${summary.charAt(0).toUpperCase()}${summary.slice(1)}`;
}

// A titled part: a blank line, its heading, then its lines
function part(title: string, lines: Text): Text {
  return [[], [{ text: title, style: 'heading' }], ...lines];
}

// A table's lines, the labels padded to the widest, so the descriptions start in line, and carry
// on under their start when wrapped
function table(rows: readonly Row[]): Text {
  const width =
    INDENT.length +
    Math.max(...rows.map(({ lead, label }) => lead.length + label.length)) +
    COLUMN_GAP;
  return rows.map(({ lead, label, description }) =>
    columnLine([`${INDENT}${lead}`, asCommand(label)], width, say`${description}`)
  );
}

// The examples, each a command: bold, never broken across lines, a long one carrying past the
// edge instead, so it can be copied whole
function examples(calls: readonly string[]): Text {
  return calls.map((example) => verbatim([INDENT, asCommand(example)]));
}

// The closing lines, their labels dim: what each exit code means, on one line, then the manual's
// page, in full, as a link. A code and its meaning are one span the wrapper keeps whole
// (`asTogether`, its spaces ordinary ones), so a wrapped line breaks between one pair and the
// next, never inside one, and carries on under the first code
function closing(codes: readonly ExitCodeMeaning[], page: string): Text {
  // 1. Each pair as one whole span, the gap between pairs as plain text
  const meanings: Line = codes.flatMap(([code, meaning], index) => {
    const pair = asTogether(`${code} ${meaning}`);
    return index === 0 ? [pair] : [CODES_GAP, pair];
  });
  return [
    columnLine([asDim('Exit codes')], LABEL_WIDTH, meanings),
    columnLine([asDim('Manual')], LABEL_WIDTH, [urlLink(page)])
  ];
}

// The rows of a table of options. A letter is written before its long name (`-h, --help`), and an
// option with none starts with spaces as wide, when another row has one, so every `--name` starts
// in the same column and the eye runs down the long names
function optionRows(options: CommandOptions): Row[] {
  const lettered = Object.values(options).some(({ short }) => short !== undefined);
  return Object.entries(options).map(([name, option]): Row => {
    const short = option.short === undefined ? '' : `-${option.short}, `;
    return {
      lead: option.short === undefined && lettered ? '    ' : '',
      label: `${short}${optionLabel(name, option)}`,
      description: option.description
    };
  });
}
