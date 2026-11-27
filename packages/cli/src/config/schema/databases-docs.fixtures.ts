// Test only: reads the key table of the manual's Databases section (`manual/cli/config.md`) and
// holds it to the keys a database takes, for databases-docs.unit.spec.ts

// The heading of the section, and of the section after it, which ends it
const HEADING = '### Databases';

// The cells of a table row, without the outer bars and the spaces around each
function cellsOf(line: string): string[] {
  return line
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => cell.trim());
}

// The keys the Databases section's tables list: the first cell of each row, as the code span it is
// written in. The section runs from its heading to the next heading of its level or above
function documentedKeys(page: string): string[] | undefined {
  // 1. The section's lines, or none when the page has no such heading
  const lines = page.split('\n');
  const start = lines.indexOf(HEADING);
  if (start === -1) return undefined;
  const end = lines.findIndex((line, index) => index > start && /^#{1,3} /.test(line));
  const section = lines.slice(start + 1, end === -1 ? undefined : end);

  // 2. Each table row after a header and its delimiter row, its first cell's code span
  return section.flatMap((line, index) => {
    const isRow = line.startsWith('|') && !/^\|[\s|:-]+\|$/.test(line);
    const headed = section.slice(0, index).some((above) => /^\|[\s|:-]+\|$/.test(above));
    const [first = ''] = cellsOf(line);
    const key = /^`([^`]+)`$/.exec(first)?.[1];
    return isRow && headed && key !== undefined ? [key] : [];
  });
}

/**
 * What is wrong with the manual's Databases section against the keys a database takes: a key the
 * schema takes that the section's table does not list, a key it lists that the schema lacks, or
 * a key listed twice; or that the page has no such section.
 *
 * @param keys - The keys a database takes (`Config_DatabaseKeys`).
 * @param page - The config page's Markdown.
 * @returns A sentence for each fault, naming the key; empty when the section is right.
 */
export function databaseKeyProblems(keys: readonly string[], page: string): string[] {
  // 1. The section's table, or the one sentence saying there is none
  const where = 'manual/cli/config.md';
  const documented = documentedKeys(page);
  if (documented === undefined) return [`${where} has no section headed "${HEADING}"`];

  // 2. Keys listed that no database takes, and keys listed twice
  const problems = documented.flatMap((key) =>
    keys.includes(key) ? [] : [`${where}: lists ${key}, which a database does not take`]
  );
  if (new Set(documented).size !== documented.length) {
    problems.push(`${where}: lists a database key twice`);
  }

  // 3. Keys a database takes that the table leaves out
  for (const key of keys) {
    if (!documented.includes(key)) {
      problems.push(`${where}: does not list ${key}, which a database takes`);
    }
  }
  return problems;
}
