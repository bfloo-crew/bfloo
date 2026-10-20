// Test only: linting a snippet as if it sat at a path, and fixing it, for the specs of the configs
// and rules here (specs.unit.spec.ts, entry-points.unit.spec.ts, test-only.unit.spec.ts,
// imports.unit.spec.ts, and each rule's in rules/)

import { Linter } from 'eslint';

import { codeConfig } from '../base.ts';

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
 * @param config - The flat config to lint with: the shared one without the comment rules
 * (`codeConfig`) unless a test gives another.
 * @returns Each problem reported, in the order of the file.
 */
export function lint(code: string, path: string, config: Linter.Config[] = codeConfig): Problem[] {
  return linter
    .verify(code, config, { filename: path })
    .map(({ line, ruleId, message }) => ({ line, rule: ruleId, message }));
}

/**
 * Lints a snippet as {@link lint} does, and keeps only what one rule reports: the other rules'
 * problems with a snippet written to test that rule (an unused import, a missing doc) are not its
 * spec's business.
 *
 * @param rule - The rule, such as `bfloo/file-names`.
 * @param code - The file's text.
 * @param path - Where the file sits, from the repository's root. Nothing is read there.
 * @param config - The flat config to lint with, as {@link lint} takes it.
 * @returns The line and the message of each problem the rule reports, in the order of the file.
 */
export function problemsOf(
  rule: string,
  code: string,
  path: string,
  config: Linter.Config[] = codeConfig
): { line: number; message: string }[] {
  return lint(code, path, config)
    .filter((problem) => problem.rule === rule)
    .map(({ line, message }) => ({ line, message }));
}

/**
 * Fixes a snippet as `eslint --fix` would if it were the file at `path`, in a repository that uses
 * `config`.
 *
 * @param code - The file's text.
 * @param path - Where the file sits, from the repository's root. Nothing is read there.
 * @param config - The flat config to fix with, as {@link lint} takes it.
 * @returns The text with every fix lint could make, or as it was when there was none.
 */
export function fix(code: string, path: string, config: Linter.Config[] = codeConfig): string {
  return linter.verifyAndFix(code, config, { filename: path }).output;
}
