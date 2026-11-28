// The shape of what `bun run test` prints, which reading the Tests line (`test-progress.ts`) and
// showing a failed package's console (`console-lines.ts`) both depend on: a package's lines are
// told by the names its package.json gives, never by a pattern of what a name looks like

/** A line of a package's test script, split. */
export interface PackageLine {
  /** The package's name, as `@bfloo/cli`. */
  name: string;
  /** The line itself, without the package's prefix. */
  text: string;
}

/**
 * Makes the reader of a package's lines, as `bun run --workspaces` writes them: the package's
 * name, ` test: ` and the line itself. A line belongs to the package whose name it begins with
 * (followed by ` test: `, or by ` test:` alone when the line is empty); when one name is the start
 * of another, the longer is tried first.
 *
 * @param names - The names of the packages with a test script, from their package.json.
 * @returns A reader: the package and the line, or none for a line no package wrote.
 */
export function packageLinesOf(
  names: readonly string[]
): (line: string) => PackageLine | undefined {
  // The longest name first, so `@bfloo/cli` never takes a line of `@bfloo/cli-tools`
  const prefixes = names
    .toSorted((a, b) => b.length - a.length)
    .map((name) => ({ name, prefix: `${name} test:` }));
  return (line) => {
    for (const { name, prefix } of prefixes) {
      if (line === prefix) {
        return { name, text: '' };
      }
      if (line.startsWith(`${prefix} `)) {
        return { name, text: line.slice(prefix.length + 1) };
      }
    }
    return undefined;
  };
}

/** A failed test: the line Bun ends its report of one with. */
export const FAILED_TEST = /^\(fail\) /;
