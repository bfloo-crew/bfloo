// What the test script printed, kept for the report when the harness's results can't say what
// failed: each package's own lines (told by the names the manifests give, workspace-lines.ts), but
// for the lines that say nothing of a failure: a passing, skipped or todo test's line, the list of
// failed tests Bun ends a long run with (each is shown under its file already), and the runner's
// own lines (`Exited with code N`, the log's path, which the report shows by itself)

import { withoutControlCodes } from './plain-text.ts';
import { packageLinesOf } from './workspace-lines.ts';

// The line of a test that did not fail, `(pass)`, `(skip)` or `(todo)`
const ENDED_TEST = /^\((pass|skip|todo)\) /;

// The line that begins the list of failed tests Bun prints before its counts when a run's output is
// long, `2 tests failed:`, then a `(fail)` line for each (as of 2026-11-28)
const RECAP_START = /^\d+ tests? failed:$/;

// A line of that list
const RECAP_LINE = /^\(fail\) /;

// The lines `bun run --workspaces` ends a package's lines with, and the test script's last line,
// which verify shows by itself from the progress file
const RUNNER_LINES = [/^Exited with code \d+$/, /^Log of this failed run: \S/];

// The command `bun run --workspaces` echoes at the root
const ROOT_COMMAND = /^\$ bun run --workspaces --if-present test$/;

/** What the test script printed, kept. */
export interface ConsoleLines {
  /** Each package's lines, without its prefix, by its name; a package that printed none is not in it. */
  byPackage: Map<string, string[]>;
  /** Every line kept, in the order printed, with its package's prefix. */
  all: string[];
}

// The line Bun prints before a spec file's tests, the file's path and a colon, with the package's
// prefix before it in the lines of all packages
const FILE_HEADER = /(?:^|\s)\S+\.[cm]?[jt]sx?:$/;

// A line kept: as printed (with its package's prefix, in the lines of all packages) and its text
// without it
interface KeptLine {
  line: string;
  text: string;
}

// The lines of a list, made clean: without each file header that is followed, but for blank lines,
// by another header (the last header stays), and without a blank line at its start, doubled or at
// its end
function cleaned(kept: readonly KeptLine[]): string[] {
  // 1. From the end, whether the next line that says anything is a header
  const bare = new Set<number>();
  let nextIsHeader = false;
  for (let index = kept.length - 1; index >= 0; index -= 1) {
    const { line, text } = kept[index] ?? { line: '', text: '' };
    if (text.trim() === '') {
      continue;
    }
    const header = FILE_HEADER.test(line);
    if (header && nextIsHeader) {
      bare.add(index);
    }
    nextIsHeader = header;
  }

  // 2. The rest, with no blank line left at a start or doubled, and none at the end
  const lines: KeptLine[] = [];
  for (const [index, entry] of kept.entries()) {
    const blank = entry.text.trim() === '';
    const lastBlank = (lines.at(-1)?.text ?? '').trim() === '';
    if (!bare.has(index) && !(blank && lastBlank)) {
      lines.push(entry);
    }
  }
  while ((lines.at(-1)?.text ?? 'x').trim() === '') {
    lines.pop();
  }
  return lines.map((entry) => entry.line);
}

/**
 * Keeps of what the test script printed the lines that may say why it failed, by package.
 *
 * @param output - What `bun run test` printed, each line prefixed by its package as
 * `bun run --workspaces` does.
 * @param packages - The names of the packages with a test script, from their package.json.
 * @returns The lines kept: each package's, and all of them as printed, which holds the lines no
 * package wrote too.
 */
export function consoleLines(output: string, packages: readonly string[]): ConsoleLines {
  const packageLine = packageLinesOf(packages);
  const byPackage = new Map<string, KeptLine[]>();
  const all: KeptLine[] = [];
  // The packages whose list of failed tests is being read
  const inRecap = new Set<string>();
  for (const raw of output.split('\n')) {
    // 1. The line without its control codes, told to its package
    const line = withoutControlCodes(raw);
    const found = packageLine(line);
    const key = found?.name ?? '';
    const text = found?.text ?? line;

    // 2. The list of failed tests holds only `(fail)` lines and blank ones: any other line ends it
    if (inRecap.has(key) && !RECAP_LINE.test(text) && text.trim() !== '') {
      inRecap.delete(key);
    }
    if (inRecap.has(key)) {
      continue;
    }
    if (RECAP_START.test(text)) {
      inRecap.add(key);
      continue;
    }

    // 3. The lines that say nothing of a failure
    if (
      ENDED_TEST.test(text) ||
      RUNNER_LINES.some((runner) => runner.test(text)) ||
      (found === undefined && ROOT_COMMAND.test(text))
    ) {
      continue;
    }

    // 4. The rest, in the package's lines and in all of them
    all.push({ line, text });
    if (found !== undefined) {
      const kept = byPackage.get(key) ?? [];
      kept.push({ line: text, text });
      byPackage.set(key, kept);
    }
  }

  // 5. A file's header with nothing printed under it says nothing (its lines were all passing
  // tests), but for the last one, which may be the file that ended the process; a blank line at
  // a list's start or end, or after another, says nothing either
  const lists = [...byPackage].map(([name, kept]) => [name, cleaned(kept)] as const);
  return {
    byPackage: new Map(lists.filter(([, lines]) => lines.length > 0)),
    all: cleaned(all)
  };
}
