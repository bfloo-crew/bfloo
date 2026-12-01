// What a `0.x` release keeps (manual/cli/versioning.md) held to the repository's own files: the
// committed list (kept-surface-list.ts) against the exit codes of the CLI's constants, the Action's
// inputs and outputs of action.yml and the fields of the records the CLI's code builds, and against
// the changelog's newest section for every name the code no longer has. Existing specs hold the
// exit codes to exit-codes.md (the CLI's output/exit-codes-docs.unit.spec.ts); this one adds the
// names of the Action and of the record, and the changelog's words for a removal

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { KEPT_EXIT_CODES, KEPT_SURFACE } from './kept-surface-list.ts';
import {
  actionNamesOf,
  exitCodeNameProblems,
  exitCodesOf,
  keptSurfaceProblems,
  listedNamesProblems,
  newestSection,
  tableNames
} from './kept-surface.ts';
import type { ExitCodesRead, KeptNames } from './kept-surface.ts';
import { ROOT } from './test/checks.ts';
import { builtFieldPaths } from './test/record-fields.fixtures.ts';

// The Action page, by path from the repository's root, for the sentences
const ACTION_PAGE = 'manual/cli/github-action.md';

// A file of the repository, read
function read(path: string): string {
  return readFileSync(join(ROOT, path), 'utf8');
}

// The CLI's exit codes, read from its constants; a file that can't be read is an error
function exitCodes(): ExitCodesRead {
  const codes = exitCodesOf(read('packages/cli/src/output/constants.ts'));
  if ('problem' in codes) throw new Error(codes.problem);
  return codes;
}

// The Action's inputs and outputs, read from action.yml; a file that can't be read is an error
function action(): { inputs: string[]; outputs: string[] } {
  const names = actionNamesOf(read('action.yml'));
  if ('problem' in names) throw new Error(names.problem);
  return names;
}

// The text of the changelog's newest section, the next release's; a changelog with none is an
// error
function newestChangelogSection(): string {
  const newest = newestSection(read('CHANGELOG.md'));
  if ('problem' in newest) throw new Error(newest.problem);
  return newest.section;
}

// The names the code has now, by group
function codeNames(): KeptNames {
  const { codes, signals } = exitCodes();
  const built = builtFieldPaths();
  return {
    'exit codes': [...codes, ...signals.map(([, code]) => code)].map(String),
    'action inputs': action().inputs,
    'action outputs': action().outputs,
    'review record fields': built.review,
    'gate record fields': built.gate
  };
}

// What is wrong with the Action page's two tables against action.yml
function actionPageProblems(): string[] {
  const page = read(ACTION_PAGE);
  const { inputs, outputs } = action();
  return [
    ...listedNamesProblems("the Action's inputs", ACTION_PAGE, tableNames(page, 'Inputs'), inputs),
    ...listedNamesProblems(
      "the Action's outputs",
      ACTION_PAGE,
      tableNames(page, 'Outputs'),
      outputs
    )
  ];
}

describe('what a 0.x release keeps', () => {
  test('reads the exit codes, the Action and the changelog from the repository', () => {
    expect(() => [exitCodes(), action(), newestChangelogSection()]).not.toThrow();
  });

  test('holds every name the code has on the committed list, and every removal in the changelog', () => {
    expect(keptSurfaceProblems(KEPT_SURFACE, codeNames(), newestChangelogSection())).toEqual([]);
  });

  test('names each signal as the code does, and no name twice', () => {
    expect(exitCodeNameProblems(KEPT_EXIT_CODES, exitCodes().signals)).toEqual([]);
  });

  test('has the Action page list the inputs and the outputs of action.yml', () => {
    expect(actionPageProblems()).toEqual([]);
  });
});
