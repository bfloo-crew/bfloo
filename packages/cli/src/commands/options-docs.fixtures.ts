// Test only: reads the Options table of a command's manual page and holds it to the command's
// options, for options-docs.unit.spec.ts

import { commandOptions } from '../program/options.ts';
import type { Command } from '../program/types.ts';

/** The header of the table every command page holds under its Options heading. */
export const OPTIONS_HEADER = '| Option | Value | Default | What it does |';

// The cells the Options table's header row holds, whatever padding Prettier gives them
const OPTIONS_HEADER_CELLS = ['Option', 'Value', 'Default', 'What it does'];

// What one row of a page's table says about its option: the long name (without `--`, empty when
// the row has none), the short letter if one is written, and the Value and Default cells as
// written
interface Row {
  name: string;
  short: string | undefined;
  value: string;
  defaultCell: string;
}

// The cells of a table row, without the outer bars and the spaces around each
function cellsOf(line: string): string[] {
  return line
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => cell.trim());
}

// The index of the line whose cells are exactly the expected header's, or -1
function headerIndex(lines: string[], cells: string[]): number {
  return lines.findIndex((line) => {
    const found = cellsOf(line);
    return (
      line.startsWith('|') &&
      found.length === cells.length &&
      found.every((cell, index) => cell === cells[index])
    );
  });
}

// The rows of a page's Options table: those after the header and its delimiter row, up to the
// first line that is not a row. The option cell's code spans are `--name` and `-x`, in either order
function rowsOf(lines: string[], header: number): Row[] {
  const rows: Row[] = [];
  for (const line of lines.slice(header + 2)) {
    if (!line.startsWith('|')) break;
    const [option = '', value = '', defaultCell = ''] = cellsOf(line);
    const spans = [...option.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? '');
    const long = spans.find((span) => span.startsWith('--'));
    const short = spans.find((span) => /^-[^-]$/.test(span));
    rows.push({ name: long?.slice(2) ?? '', short: short?.slice(1), value, defaultCell });
  }
  return rows;
}

/**
 * What is wrong with a command page's Options table against the command's options (the ones its
 * help lists): an option left out, one that does not exist, listed twice, a wrong short form, a
 * wrong Value, or a Default that says `required` when the option is not, or does not when it is.
 *
 * @param name - The command's name, which is its page's: `init` for `manual/cli/init.md`.
 * @param command - The command, as `registry.ts` holds it.
 * @param page - The page's Markdown.
 * @returns A sentence for each fault, naming the page and the option; empty when the table is right.
 */
export function optionsProblems(name: string, command: Command, page: string): string[] {
  // 1. The table, or the one sentence saying there is none
  const where = `manual/cli/${name}.md`;
  const lines = page.split('\n');
  const header = headerIndex(lines, OPTIONS_HEADER_CELLS);
  if (header === -1) return [`${where} has no table headed \`${OPTIONS_HEADER}\``];
  const rows = rowsOf(lines, header);

  // 2. Rows with no option, rows for an option the command lacks, and rows said twice
  const options = commandOptions(command);
  const problems = rows.flatMap((row) => {
    if (row.name === '') return [`${where}: a row has no \`--name\` in a code span`];
    if (!(row.name in options)) {
      return [`${where}: lists --${row.name}, which \`bfloo ${name}\` does not have`];
    }
    return [];
  });
  const named = new Map(rows.map((row) => [row.name, row]));
  if (named.size !== rows.length) problems.push(`${where}: lists an option twice`);

  // 3. Each option the command has: in the table, with its short form, Value and Default
  for (const [long, option] of Object.entries(options)) {
    const row = named.get(long);
    if (row === undefined) {
      problems.push(`${where}: does not list --${long}, which \`bfloo ${name}\` has`);
      continue;
    }
    const value = option.type === 'string' ? `\`<${option.value ?? 'value'}>\`` : '';
    if (row.short !== option.short) {
      problems.push(
        `${where}: --${long} has the short form ${row.short ?? 'none'}, the command's is ${option.short ?? 'none'}`
      );
    }
    if (row.value !== value) {
      problems.push(`${where}: --${long} has Value "${row.value}", the help's is "${value}"`);
    }
    if ((row.defaultCell === 'required') !== (option.required === true)) {
      problems.push(
        option.required === true
          ? `${where}: --${long} is required but its Default is not "required"`
          : `${where}: --${long} is not required but its Default is "required"`
      );
    }
  }
  return problems;
}
