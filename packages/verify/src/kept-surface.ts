// What a `0.x` release keeps (manual/cli/versioning.md), held by reading the names the code has:
// the exit codes of the CLI's constants, the Action's inputs and outputs of action.yml, the fields
// of a built record, and the names a page of the manual lists, set against the committed list
// (kept-surface-list.ts) and the changelog. All of it is pure, over text and values, so a spec can
// hand these functions a code, a list or a changelog that is wrong

import { parse } from 'yaml';

import { changelogSection } from './release-notes.ts';

/** The five kinds of name a `0.x` release keeps, each a group of the committed list. */
export const KEPT_GROUPS = [
  'exit codes',
  'action inputs',
  'action outputs',
  'review record fields',
  'gate record fields'
] as const;

/** One kind of name a release keeps. */
export type KeptGroup = (typeof KEPT_GROUPS)[number];

/** The names of each group: the exit codes as text, the fields as paths (`findings[].code`). */
export type KeptNames = Record<KeptGroup, readonly string[]>;

/** What the CLI's constants say of the exit codes: those of a run, and those of the signals. */
export interface ExitCodesRead {
  /** The codes of a run's own outcome, as the constants list them. */
  codes: number[];
  /** Each signal's name with the code a shell gives it. */
  signals: [string, number][];
}

// The subtree of a record under each of these paths is not kept beyond what `CHANGE_KEPT` lists:
// a change's shape is not promised (manual/cli/json.md, "What is not promised yet")
const CHANGE_ROOTS = ['changes[].', 'drift[].', 'findings[].changes[].'];

// What of a change is kept, by its path under a change: its type, the names of its table and
// column, and, of a gate's drift, what differs (`differences`, as of 2026-12-11)
const CHANGE_KEPT = new Set([
  'type',
  'table',
  'table.namespace',
  'table.name',
  'column',
  'column.name',
  'differences',
  'differences[].part',
  'differences[].kind',
  'differences[].before',
  'differences[].after'
]);

// The paths whose keys are not kept, only the field itself: the keys of a finding's `facts` differ
// by finding code
const OPAQUE_FIELDS = new Set(['findings[].facts']);

// The heading of a changelog section: `## 0.1.0`, with or without ` - <date>`
const SECTION_HEADING = /^## (\d+\.\d+\.\d+)(?: - \d{4}-\d{2}-\d{2})?$/m;

// Whether a value is an object with keys, so its fields can be read
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// The list written after `name = [` up to the closing bracket, or nothing when the constants have
// no such list
function listAfter(text: string, name: string): string | undefined {
  return new RegExp(`export const ${name}\\s*=\\s*\\[([\\s\\S]*?)\\]\\s*as const`).exec(text)?.[1];
}

/**
 * Reads the exit codes out of the text of the CLI's constants (`output/constants.ts`): the numbers
 * of `EXIT_CODES` and the name and number of each pair of `SIGNAL_EXIT_CODES`. The text is read and
 * not imported because this package does not depend on the CLI's.
 *
 * @param constants - The constants file's text.
 * @returns The codes, or `{ problem }` when the file has no list of one of the two names.
 */
export function exitCodesOf(constants: string): ExitCodesRead | { problem: string } {
  // 1. The two lists of the file
  const codes = listAfter(constants, 'EXIT_CODES');
  const signals = listAfter(constants, 'SIGNAL_EXIT_CODES');
  if (codes === undefined) return { problem: 'the constants hold no list named EXIT_CODES' };
  if (signals === undefined) {
    return { problem: 'the constants hold no list named SIGNAL_EXIT_CODES' };
  }

  // 2. The numbers of the first, and the pairs of the second
  return {
    codes: [...codes.matchAll(/\d+/g)].map((match) => Number(match[0])),
    signals: [...signals.matchAll(/\[\s*'([A-Z]+)'\s*,\s*(\d+)\s*\]/g)].map(
      (match): [string, number] => [match[1] ?? '', Number(match[2])]
    )
  };
}

/**
 * Reads the names of an action's inputs and outputs out of its action.yml.
 *
 * @param action - The file's text.
 * @returns The two lists of names, in the file's order, or `{ problem }` when the file is not YAML
 *   or holds neither list.
 */
export function actionNamesOf(
  action: string
): { inputs: string[]; outputs: string[] } | { problem: string } {
  // 1. The file's YAML, a mapping
  let parsed: unknown;
  try {
    parsed = parse(action);
  } catch (error) {
    return { problem: `action.yml is not YAML: ${error instanceof Error ? error.message : ''}` };
  }
  if (!isRecord(parsed)) return { problem: 'action.yml is not a mapping' };

  // 2. The keys of its two mappings; a missing one is no names
  const { inputs, outputs } = parsed;
  if (!isRecord(inputs) && !isRecord(outputs)) {
    return { problem: 'action.yml has no inputs and no outputs' };
  }
  return {
    inputs: isRecord(inputs) ? Object.keys(inputs) : [],
    outputs: isRecord(outputs) ? Object.keys(outputs) : []
  };
}

/**
 * Lists the first-column names of the table under a heading of a page: the names in code spans,
 * as the Inputs and Outputs tables of the Action's page write them.
 *
 * @param page - The page's Markdown.
 * @param heading - The text of the `## ` heading the table sits under.
 * @returns The names in the table's order, empty when the page has no such heading or table.
 */
export function tableNames(page: string, heading: string): string[] {
  // 1. The lines after the heading, up to the next heading of its level
  const lines = page.split('\n');
  const start = lines.indexOf(`## ${heading}`);
  if (start === -1) return [];
  const end = lines.findIndex((line, index) => index > start && line.startsWith('## '));
  const section = lines.slice(start + 1, end === -1 ? lines.length : end);

  // 2. The table's rows after its header and rule: each first cell's code span
  const first = section.findIndex((line) => line.startsWith('|'));
  if (first === -1) return [];
  const names: string[] = [];
  for (const line of section.slice(first + 2)) {
    if (!line.startsWith('|')) break;
    const cell = /^\|\s*`([^`]+)`/.exec(line)?.[1];
    if (cell !== undefined) names.push(cell);
  }
  return names;
}

// Whether a path under a change is one the manual keeps, and so one the list holds
function keptUnderChange(path: string): boolean {
  const root = CHANGE_ROOTS.find((candidate) => path.startsWith(candidate));
  return root === undefined || CHANGE_KEPT.has(path.slice(root.length));
}

// Adds the paths of a value to a set: each key of an object under its parent's path, each item of
// an array under the path with `[]`, a value that is neither as a path of its own when it is an
// array's item
function collect(value: unknown, path: string, found: Set<string>): void {
  // 1. An array: its items, under the path and `[]`; a plain item is a path of its own
  if (Array.isArray(value)) {
    for (const item of value) {
      const itemPath = `${path}[]`;
      if (isRecord(item) || Array.isArray(item)) collect(item, itemPath, found);
      else found.add(itemPath);
    }
    return;
  }

  // 2. Anything but an object ends here
  if (!isRecord(value)) return;

  // 3. An object: each key a path, unless a change's shape that is not kept, and its value read
  // unless the field is one whose keys are not kept
  for (const [key, inner] of Object.entries(value)) {
    const keyPath = path === '' ? key : `${path}.${key}`;
    if (!keptUnderChange(keyPath)) continue;
    found.add(keyPath);
    if (!OPAQUE_FIELDS.has(keyPath)) collect(inner, keyPath, found);
  }
}

/**
 * Lists the field paths of JSON documents the manual keeps: every key at every depth, written as
 * a path with dots (`counts.danger`), an array's items marked `[]` (`findings[].code`). A change's
 * shape beyond its `type`, the names of its table and column and what differs (`differences`, each
 * item's `part`, `kind`, `before` and `after`), and the keys of a finding's `facts`, are left out,
 * as `json.md` does not promise them. A field a document lacks is not in its path list, so give it
 * every document that has one.
 *
 * @param documents - Parsed JSON documents, such as a review record in each form it takes.
 * @returns The distinct paths, sorted.
 */
export function fieldPaths(documents: readonly unknown[]): string[] {
  const found = new Set<string>();
  for (const document of documents) collect(document, '', found);
  return [...found].sort();
}

/**
 * Finds what the section of the newest version in a changelog says: its version and its text.
 * The newest is the first heading, which is the next release's until the release commit dates it.
 *
 * @param changelog - The changelog's text.
 * @returns The version and the section's text, or `{ problem }` when there is no version heading
 *   or the section can't be read (`changelogSection`).
 */
export function newestSection(
  changelog: string
): { version: string; section: string } | { problem: string } {
  // 1. The first version heading outside the intro
  const version = SECTION_HEADING.exec(changelog)?.[1];
  if (version === undefined) return { problem: 'the changelog has no section of a version' };

  // 2. Its section
  const found = changelogSection(changelog, version);
  return 'problem' in found ? found : { version, section: found.section };
}

// Whether a changelog section says a name is removed or renamed: one paragraph or bullet holds the
// name in a code span and the word `removed` or `renamed`
function saysRemoved(section: string, name: string): boolean {
  // 1. The section's items: a bullet and its continuation lines, or a paragraph
  const items = section.split(/\n(?=- )|\n\s*\n/).map((item) => item.replace(/\s*\n\s*/g, ' '));

  // 2. One that names it between backticks and says what became of it
  return items.some((item) => item.includes(`\`${name}\``) && /\b(removed|renamed)\b/i.test(item));
}

/**
 * Holds the names the code has to the committed list and the changelog. A name the code has and the
 * list lacks is a fault to put right by adding it to the list: an addition is allowed. A name the
 * list has and the code lacks is a fault until the changelog's newest section says in words that
 * it was removed or renamed, naming it in a code span.
 *
 * @param kept - The committed list, which the next release keeps.
 * @param found - The names the code has now.
 * @param section - The text of the changelog's newest section.
 * @returns A sentence for each fault, naming the group and the name; empty when all hold.
 */
export function keptSurfaceProblems(kept: KeptNames, found: KeptNames, section: string): string[] {
  const problems: string[] = [];
  for (const group of KEPT_GROUPS) {
    const has = new Set(found[group]);
    const promised = new Set(kept[group]);

    // 1. A name the code has and the list lacks: an addition, to write down
    for (const name of found[group]) {
      if (!promised.has(name)) {
        problems.push(`${group}: the code has \`${name}\`, which the kept list lacks: add it`);
      }
    }

    // 2. A name the list has and the code lacks: allowed only with words in the changelog
    for (const name of kept[group]) {
      if (!has.has(name) && !saysRemoved(section, name)) {
        problems.push(
          `${group}: the code lacks \`${name}\`, which a 0.x release keeps: say in the changelog's newest section that it was removed or renamed, naming it in a code span, and take it off the kept list`
        );
      }
    }
  }
  return problems;
}

/**
 * Holds what a page lists to what the code has: a name the page lacks, and one it lists that the
 * code lacks.
 *
 * @param what - What the names are, for the sentences: `the Action's inputs`.
 * @param page - The page's path, for the sentences.
 * @param listed - The names the page lists.
 * @param has - The names the code has.
 * @returns A sentence for each fault; empty when the two lists hold the same names.
 */
export function listedNamesProblems(
  what: string,
  page: string,
  listed: readonly string[],
  has: readonly string[]
): string[] {
  return [
    ...has
      .filter((name) => !listed.includes(name))
      .map((name) => `${page} does not list \`${name}\`, one of ${what}`),
    ...listed
      .filter((name) => !has.includes(name))
      .map((name) => `${page} lists \`${name}\`, which is not one of ${what}`)
  ];
}

/**
 * Holds the names of the committed exit codes to the code's: each signal's name is the list's name
 * for its code, and no two codes share a name.
 *
 * @param kept - The committed codes with their names.
 * @param signals - Each signal's name and code, as the constants say them.
 * @returns A sentence for each fault; empty when the names agree.
 */
export function exitCodeNameProblems(
  kept: readonly (readonly [number, string])[],
  signals: readonly (readonly [string, number])[]
): string[] {
  const problems: string[] = [];

  // 1. A signal's code must carry the signal's own name
  for (const [signal, code] of signals) {
    const name = kept.find(([keptCode]) => keptCode === code)?.[1];
    if (name !== undefined && name !== signal) {
      problems.push(`exit codes: ${code} is ${signal} in the code and '${name}' in the kept list`);
    }
  }

  // 2. One name for one code
  const seen = new Set<string>();
  for (const [code, name] of kept) {
    if (seen.has(name))
      problems.push(`exit codes: the name '${name}' is given to ${code} and another`);
    seen.add(name);
  }
  return problems;
}
