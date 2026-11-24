// Test only: reads `manual/cli/accepted-dangers.md` and holds it to the code, for
// accepted-dangers-docs.unit.spec.ts: its table of codes and keys to `DANGER_KEYS`, its table of
// messages to the messages the file's reader gives (each case below produces its message, and the
// table lists those and no others), the length it states to `REASON_MAX_LENGTH` and the size limit
// it states to `ACCEPTED_DANGERS_MAX_BYTES`

import { plain } from '@bfloo/words';

import {
  ACCEPTED_DANGERS_MAX_BYTES,
  BYTES_PER_MIB,
  DANGER_KEYS,
  REASON_MAX_LENGTH
} from './constants.ts';
import { readAcceptances } from './read.ts';

/** The header of the table of codes and keys the page holds. */
export const KEYS_HEADER = '| Code | Keys |';

/** The header of the table of messages the page holds. */
export const MESSAGES_HEADER = '| When | The message |';

// The cells the two tables' header rows hold, whatever padding Prettier gives them
const KEYS_HEADER_CELLS = ['Code', 'Keys'];

// The cells of the table of messages' header row
const MESSAGES_HEADER_CELLS = ['When', 'The message'];

/** The names of the config's databases the cases below are read against. */
export const CASE_DATABASES = ['main', 'analytics'];

/** One way a file can be wrong: the file's text, and the message the reader gives for it. */
export interface MessageCase {
  /** What the case is, for a spec's title. */
  name: string;
  /** The file's lines. */
  lines: string[];
  /** The message, as plain text. */
  message: string;
}

// A sound `table-dropped` entry's lines, with the given lines replacing the ones named
function tableDropped(...extra: string[]): string[] {
  return [
    'dangers:',
    '  - code: table-dropped',
    '    schema: public',
    '    table: users',
    ...extra
  ];
}

/**
 * The messages of `rules.ts` and `schema.ts` and the YAML reader's most common, each with a file
 * that gives it: the page's table of messages lists exactly these, so a message reworded or
 * removed is caught here. The list of cases is kept by hand: a rule added without its case is not
 * caught, so a new rule needs its case and its row.
 */
export const MESSAGE_CASES: MessageCase[] = [
  {
    name: 'YAML cannot read the file',
    lines: ['dangers: ['],
    message:
      'A [ list must end with a ] and stay indented under its key: close it, or indent this line.'
  },
  {
    name: 'the file is a list',
    lines: ['- code: column-dropped'],
    message: 'The file holds the dangers the project accepts, under dangers.'
  },
  {
    name: 'the file has another key',
    lines: ['colour: red'],
    message: "Unknown key 'colour': the keys here are dangers."
  },
  {
    name: 'the file has no dangers',
    lines: ['other: 1'],
    message: 'The file lists the dangers it accepts under dangers.'
  },
  {
    name: 'dangers is not a list',
    lines: ['dangers: 3'],
    message: 'dangers is a list of the dangers the project accepts.'
  },
  {
    name: 'an item is not a mapping',
    lines: ['dangers:', '  - 3'],
    message: 'A danger is a mapping: its code, what it is about and its reason.'
  },
  {
    name: 'no code',
    lines: ['dangers:', '  - table: users', '    reason: Unused.'],
    message: 'Every danger names the danger it accepts, under code.'
  },
  {
    name: 'an empty value',
    lines: ['dangers:', '  - code:', '    reason: Unused.'],
    message: "code is empty: the danger's code."
  },
  {
    name: 'a number',
    lines: ['dangers:', '  - code: 5', '    reason: Unused.'],
    message: 'code is text, and YAML reads this as a number: write it in quotes.'
  },
  {
    name: 'a switch',
    lines: [
      'dangers:',
      '  - code: table-dropped',
      '    schema: public',
      '    table: true',
      '    reason: Unused.'
    ],
    message: 'table is text, and YAML reads this as true or false: write it in quotes.'
  },
  {
    name: 'a key written twice',
    lines: [...tableDropped('    table: users', '    reason: Unused.')],
    message: 'The key table appears twice in this map: keep one.'
  },
  {
    name: 'a second document',
    lines: [...tableDropped('    reason: Unused.'), '---', 'dangers: []'],
    message: "The file holds more than one YAML document, split by '---': it must hold one."
  },
  {
    name: 'a list',
    lines: [
      'dangers:',
      '  - code: table-dropped',
      '    schema: [public]',
      '    table: users',
      '    reason: Unused.'
    ],
    message: "schema is text: the object's schema."
  },
  {
    name: 'a code near a danger',
    lines: ['dangers:', '  - code: colum-dropped', '    reason: Unused.'],
    message: "Unknown code 'colum-dropped': did you mean column-dropped?"
  },
  {
    name: 'a code that is no danger',
    lines: ['dangers:', '  - code: remove-everything', '    reason: Unused.'],
    message:
      "Unknown code 'remove-everything': the dangers that can be accepted are table-dropped, column-dropped, column-replaced, not-null-added, type-changed, type-changed-unknown and enum-label-removed."
  },
  {
    name: 'a note',
    lines: ['dangers:', '  - code: index-added', '    reason: Unused.'],
    message: "'index-added' is a note, not a danger: only dangers are accepted."
  },
  {
    name: 'a warning',
    lines: ['dangers:', '  - code: column-renamed', '    reason: Unused.'],
    message: "'column-renamed' is a warning, not a danger: only dangers are accepted."
  },
  {
    name: 'a warning or a note',
    lines: ['dangers:', '  - code: constraint-replaced', '    reason: Unused.'],
    message:
      "'constraint-replaced' is a warning or a note, not a danger: only dangers are accepted."
  },
  {
    name: 'a key the code does not take',
    lines: [
      'dangers:',
      '  - code: column-dropped',
      '    schema: public',
      '    table: users',
      '    column: nickname',
      '    from: text',
      '    reason: Unused.'
    ],
    message: "column-dropped takes no 'from'."
  },
  {
    name: 'a key that is a typo',
    lines: [
      'dangers:',
      '  - code: table-dropped',
      '    schema: public',
      '    tabel: users',
      '    reason: Unused.'
    ],
    message: "Unknown key 'tabel': did you mean table?"
  },
  {
    name: 'a key that is no key',
    lines: [...tableDropped('    owner: me', '    reason: Unused.')],
    message: "Unknown key 'owner': the keys here are code, schema, table, database and reason."
  },
  {
    name: 'a key the code needs, left out',
    lines: [
      'dangers:',
      '  - code: type-changed',
      '    schema: public',
      '    table: users',
      '    column: age',
      '    from: integer',
      '    reason: Unused.'
    ],
    message: "type-changed needs to: the column's type after, as PostgreSQL prints it."
  },
  {
    name: 'a key the code needs, empty',
    lines: [
      'dangers:',
      '  - code: table-dropped',
      '    schema: public',
      '    table:',
      '    reason: Unused.'
    ],
    message: "table is empty: the table's name."
  },
  {
    name: 'a database that breaks the rule',
    lines: [...tableDropped('    database: Analytics', '    reason: Unused.')],
    message:
      "'Analytics' isn't a database name. A name is lowercase letters, digits, '-' and '_', starting with a letter."
  },
  {
    name: 'a database near one in the config',
    lines: [...tableDropped('    database: analitics', '    reason: Unused.')],
    message: "'analitics' isn't one of the databases in bfloo/config.yaml: did you mean analytics?"
  },
  {
    name: 'a database none of the config',
    lines: [...tableDropped('    database: staging', '    reason: Unused.')],
    message:
      "'staging' isn't one of the databases in bfloo/config.yaml, which are main and analytics."
  },
  {
    name: 'no reason',
    lines: [...tableDropped()],
    message: 'Every danger says why it is safe, under reason.'
  },
  {
    name: 'a reason of only spaces',
    lines: [...tableDropped('    reason: "   "')],
    message: 'Every danger says why it is safe, under reason.'
  },
  {
    name: 'the placeholder',
    lines: [...tableDropped('    reason: <why it is safe>')],
    message: 'reason still holds its placeholder: write why this danger is safe.'
  },
  {
    name: 'a reason too long',
    lines: [...tableDropped(`    reason: ${'a'.repeat(REASON_MAX_LENGTH + 1)}`)],
    message: `reason is at most ${REASON_MAX_LENGTH} characters: say why in a sentence or two, and link to the rest.`
  },
  {
    name: 'the same danger twice',
    lines: [
      ...tableDropped('    reason: One.'),
      '  - code: table-dropped',
      '    schema: public',
      '    table: users',
      '    reason: Two.'
    ],
    message: 'The same danger is accepted twice, on lines 2 and 6: keep one entry.'
  }
];

/**
 * The messages a file's text gives, as plain text, read against {@link CASE_DATABASES}.
 *
 * @param lines - The file's lines.
 * @returns Every problem's message; empty when the file has none.
 */
export function messagesOf(lines: string[]): string[] {
  const read = readAcceptances(`${lines.join('\n')}\n`, CASE_DATABASES);
  return 'problems' in read ? read.problems.map(({ message }) => plain(message)) : [];
}

// The cells of a table row, without the outer bars and the spaces around each
function cellsOf(line: string): string[] {
  return line
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => cell.trim());
}

// The rows of the table with the given header cells, each as its cells; undefined when the page
// has no such table
function tableRows(page: string, header: string[]): string[][] | undefined {
  const lines = page.split('\n');
  const at = lines.findIndex((line) => {
    const cells = cellsOf(line);
    return (
      line.startsWith('|') &&
      cells.length === header.length &&
      cells.every((cell, index) => cell === header[index])
    );
  });
  if (at === -1) return undefined;
  const rows: string[][] = [];
  for (const line of lines.slice(at + 2)) {
    if (!line.startsWith('|')) break;
    rows.push(cellsOf(line));
  }
  return rows;
}

// The text inside the code span of a cell, or the cell's own text when it has none
function inCode(cell: string): string {
  return /`([^`]+)`/.exec(cell)?.[1] ?? cell;
}

// Every code span of a cell, in order
function codeSpans(cell: string): string[] {
  return [...cell.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? '');
}

/**
 * What is wrong with the accepted dangers page against the code: a table of codes and keys that is
 * not `DANGER_KEYS` (a code or a key missing, added, out of order, or not linked to its section of
 * the findings page), a table of messages that is not {@link MESSAGE_CASES}, a case whose file
 * does not give its message, a length of a reason the page states that is not
 * `REASON_MAX_LENGTH`, or a file size limit it states that is not `ACCEPTED_DANGERS_MAX_BYTES`.
 *
 * @param page - The page's Markdown.
 * @param cases - The cases the page's table of messages is held to.
 * @returns A sentence for each fault, naming the page; empty when the page is right.
 */
export function acceptedDangersProblems(page: string, cases: MessageCase[]): string[] {
  const where = 'manual/cli/accepted-dangers.md';
  const problems: string[] = [];

  // 1. The table of codes and keys, against DANGER_KEYS: the same codes, in order, with the same
  // keys, in order, each code linked to its section of findings.md
  const keyRows = tableRows(page, KEYS_HEADER_CELLS);
  if (keyRows === undefined) {
    problems.push(`${where} has no table headed \`${KEYS_HEADER}\``);
  } else {
    const written = keyRows.map(
      ([code = '', keys = '']) => [inCode(code), codeSpans(keys)] as const
    );
    const expected = Object.entries(DANGER_KEYS);
    if (JSON.stringify(written) !== JSON.stringify(expected)) {
      problems.push(
        `${where}: the table of codes and keys is not DANGER_KEYS: it lists ${JSON.stringify(written)}`
      );
    }
    for (const [code] of expected) {
      if (!page.includes(`(findings.md#${code})`)) {
        problems.push(`${where}: does not link ${code} to its section of findings.md`);
      }
    }
  }

  // 2. The table of messages, against the cases: each message once, and no other
  const messageRows = tableRows(page, MESSAGES_HEADER_CELLS);
  if (messageRows === undefined) {
    problems.push(`${where} has no table headed \`${MESSAGES_HEADER}\``);
  } else {
    const listed = messageRows.map(([, message = '']) => inCode(message));
    const expected = [...new Set(cases.map(({ message }) => message))];
    problems.push(
      ...expected
        .filter((message) => !listed.includes(message))
        .map((message) => `${where}: the table of messages does not list "${message}"`),
      ...listed
        .filter((message) => !expected.includes(message))
        .map((message) => `${where}: the table lists "${message}", which no rule gives`),
      ...listed
        .filter((message, index) => listed.indexOf(message) !== index)
        .map((message) => `${where}: the table lists "${message}" twice`)
    );
  }

  // 3. Each case's file gives its message
  for (const { name, lines, message } of cases) {
    if (!messagesOf(lines).includes(message)) {
      problems.push(`${where}: the case "${name}" does not give "${message}"`);
    }
  }

  // 4. The length the page states, in every place it states one
  const stated = [...page.matchAll(/at most (\d+) characters/g)].map((match) => Number(match[1]));
  if (stated.length === 0 || stated.some((length) => length !== REASON_MAX_LENGTH)) {
    problems.push(
      `${where}: states a reason's length of ${JSON.stringify(stated)}, not ${REASON_MAX_LENGTH}`
    );
  }

  // 5. The size limit the page states, in MiB, in every place it states one (as of 2026-11-23)
  const sizes = [...page.matchAll(/at most (\d+) MiB/g)].map((match) => Number(match[1]));
  const limit = ACCEPTED_DANGERS_MAX_BYTES / BYTES_PER_MIB;
  if (sizes.length === 0 || sizes.some((size) => size !== limit)) {
    problems.push(
      `${where}: states a file size limit of ${JSON.stringify(sizes)} MiB, not ${limit}`
    );
  }
  return problems;
}
