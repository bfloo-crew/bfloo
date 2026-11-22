// Test only: reads the exit codes a help lists and holds them to the manual, for
// exit-codes-help-docs.unit.spec.ts

// The exit code of a wrong call, which every command can end with: `exit-codes.md` tells it for
// all of them (an unknown command or option) and names a command only where it adds a case
const WRONG_CALL = 2;

// The exit code of a crash, which no help lists
const CRASH = 3;

// The table rows among some lines, by the code in the first cell, each as its whole line
function rowsOf(lines: string[]): Map<number, string> {
  const rows = new Map<number, string>();
  for (const line of lines) {
    const code = /^\|\s*`(\d+)`\s*\|/.exec(line)?.[1];
    if (code !== undefined) rows.set(Number(code), line);
  }
  return rows;
}

// The lines of a page's section: those after its heading, up to the next heading
function sectionOf(page: string, heading: string): string[] {
  const lines = page.split('\n');
  const start = lines.indexOf(heading);
  if (start === -1) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('#'));
  return end === -1 ? rest : rest.slice(0, end);
}

/**
 * What is wrong with the exit codes a help lists against the manual: the crash's `3` listed, a
 * code the command's own page has no row for under its Exit codes heading (or no such section),
 * a code `exit-codes.md`
 * has no row for, or a row there that never names the command (a wrong call, `2`, is told there
 * for every command, so it needs no name).
 *
 * @param name - The command's name, which is its page's: `init` for `manual/cli/init.md`; `bfloo`
 * for the top level, which has no page of its own and is held to `exit-codes.md` alone.
 * @param exitCodes - What the help lists: a code and its few words each.
 * @param pages - The Markdown of the command's own page (`undefined` for the top level) and of
 * `exit-codes.md`.
 * @returns A sentence for each fault, naming the page and the code; empty when they agree.
 */
export function helpExitCodesProblems(
  name: string,
  exitCodes: readonly (readonly [code: number, meaning: string])[],
  pages: { own: string | undefined; all: string }
): string[] {
  // 1. The rows each page holds, by code
  const own = rowsOf(sectionOf(pages.own ?? '', '## Exit codes'));
  const all = rowsOf(pages.all.split('\n'));

  // 2. A command page with no Exit codes rows at all says so once, rather than a row per code
  const problems: string[] = [];
  const ownMissing = pages.own !== undefined && own.size === 0;
  if (ownMissing) problems.push(`manual/cli/${name}.md: no '## Exit codes' section`);

  // 3. Each code the help lists: not the crash's, in the command's own page, and in exit-codes.md
  // naming the command unless it is a wrong call
  for (const [code] of exitCodes) {
    if (code === CRASH) {
      problems.push(`\`bfloo ${name}\`'s help lists ${CRASH}, the crash, which no help lists`);
    }
    if (pages.own !== undefined && !ownMissing && !own.has(code)) {
      problems.push(`manual/cli/${name}.md: the Exit codes table has no row for ${code}`);
    }
    // Presence only: a code's row is shared by several commands, so it can only prove the command
    // is named in the row, not which sentence covers it.
    const row = all.get(code);
    if (row === undefined) {
      problems.push(`manual/cli/exit-codes.md: the table has no row for ${code}`);
    } else if (name !== 'bfloo' && code !== WRONG_CALL && !row.includes(`\`${name}\``)) {
      problems.push(`manual/cli/exit-codes.md: the row for ${code} does not name \`${name}\``);
    }
  }
  return problems;
}
