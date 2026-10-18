// Test only: linting a snippet as if it sat at a path, and fixing it, for the specs of the configs
// here (specs.unit.spec.ts, entry-points.unit.spec.ts, test-only.unit.spec.ts,
// imports.unit.spec.ts)

import { Linter } from 'eslint';

import { baseConfig } from '../base.ts';

/** One problem lint reports in a snippet. */
export interface Problem {
  /** The line it is on, from 1. */
  line: number;
  /** The rule that reports it; `null` for a parse error or a path no config matches. */
  rule: string | null;
  /** What it says. */
  message: string;
}

// A folder that doesn't exist: the Linter class reads nothing from disk (no config file, no
// tsconfig, no ignore file), and the paths only need a base to be relative to
const linter = new Linter({ configType: 'flat', cwd: '/repository' });

/**
 * Lints a snippet as if it were the file at `path`, in a repository that uses `config`.
 *
 * @param code - The file's text.
 * @param path - Where the file sits, from the repository's root, such as
 * `packages/cli/src/main.unit.spec.ts`. Nothing is read there.
 * @param config - The flat config to lint with: the shared one unless a test adds to it.
 * @returns Each problem reported, in the order of the file.
 */
export function lint(code: string, path: string, config: Linter.Config[] = baseConfig): Problem[] {
  return linter
    .verify(code, config, { filename: path })
    .map(({ line, ruleId, message }) => ({ line, rule: ruleId, message }));
}

/**
 * Fixes a snippet as `eslint --fix` would if it were the file at `path`, in a repository that uses
 * `config`.
 *
 * @param code - The file's text.
 * @param path - Where the file sits, from the repository's root. Nothing is read there.
 * @param config - The flat config to fix with: the shared one unless a test adds to it.
 * @returns The text with every fix lint could make, or as it was when there was none.
 */
export function fix(code: string, path: string, config: Linter.Config[] = baseConfig): string {
  return linter.verifyAndFix(code, config, { filename: path }).output;
}
