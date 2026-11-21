// The shape of what `bun run test` prints, which reading the Tests line (`test-progress.ts`) and
// trimming a failure (`trim.ts`) both depend on

/**
 * A line of a package's test script, as `bun run --workspaces` writes it: the package, ` test:`,
 * and the line itself. The first group is the package's name, as `@bfloo/cli`, the second the line.
 */
export const PACKAGE_LINE = /^(@[^\s]+) test: ?(.*)$/;

/** A failed test: the line Bun ends its report of one with. */
export const FAILED_TEST = /^\(fail\) /;
