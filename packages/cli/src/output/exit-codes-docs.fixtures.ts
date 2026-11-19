// Test only: reads the table of `manual/cli/exit-codes.md` and holds it to the exit codes, for
// exit-codes-docs.unit.spec.ts

import { EXIT_CODES, SIGNAL_EXIT_CODES } from './constants.ts';

/** The header of the table the page holds. */
export const CODES_HEADER = '| Code | When |';

// The cells the table's header row holds, whatever padding Prettier gives them
const CODES_HEADER_CELLS = ['Code', 'When'];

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

// The codes in a table's first column, as text, each cell with its backticks and spaces off
function listedCodes(lines: string[], header: number): string[] {
  const codes: string[] = [];
  for (const line of lines.slice(header + 2)) {
    if (!line.startsWith('|')) break;
    const first = line.replace(/^\|/, '').split('|')[0] ?? '';
    codes.push(first.replaceAll('`', '').trim());
  }
  return codes;
}

/**
 * What is wrong with the exit codes page against the codes `bfloo` can exit with: a code the
 * table leaves out, one that is not an exit code, one listed twice, or a signal the page does not
 * name.
 *
 * @param page - The page's Markdown.
 * @returns A sentence for each fault, naming the page; empty when the page is right.
 */
export function exitCodesProblems(page: string): string[] {
  // 1. The table, or the one sentence saying there is none
  const where = 'manual/cli/exit-codes.md';
  const lines = page.split('\n');
  const header = headerIndex(lines, CODES_HEADER_CELLS);
  if (header === -1) return [`${where} has no table headed \`${CODES_HEADER}\``];

  // 2. The codes of the code, as text, against the table's
  const listed = listedCodes(lines, header);
  const expected = [...EXIT_CODES, ...SIGNAL_EXIT_CODES.map(([, code]) => code)].map(String);
  return [
    ...expected
      .filter((code) => !listed.includes(code))
      .map((code) => `${where}: the table does not list ${code}, an exit code`),
    ...listed
      .filter((code) => !expected.includes(code))
      .map((code) => `${where}: the table lists "${code}", which is not an exit code`),
    ...listed
      .filter((code, index) => listed.indexOf(code) !== index)
      .map((code) => `${where}: the table lists ${code} twice`),

    // 3. The signals' names, so a reader finds a code by the signal that gave it
    ...SIGNAL_EXIT_CODES.filter(([signal]) => !page.includes(signal)).map(
      ([signal]) => `${where}: does not name ${signal}`
    )
  ];
}
