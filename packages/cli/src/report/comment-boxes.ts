// The boxes of the pull request comment (as of 2026-11-30): GitHub's own alert, drawn under the
// compared line at the top level only (an alert does not draw inside a list or a fold). A warning
// when the pull request removes or edits a migration its base has (as of 2026-12-23), when the
// config lists a schema no migration makes, and when the pull request moves a git submodule; a
// note when the base has no migrations yet and was taken as an empty database (as of 2026-12-23)

import { shortCommit } from '../lib/git.ts';
import { CONFIG_FILE } from '../project/constants.ts';
import { inlineCode } from '../review/inline-code.ts';
import type { ReviewRecord } from '../review/types.ts';
import { mergedAdvice, type MergedWay, shownMigrations } from './merged-migrations.ts';

// The line that opens a box, which GitHub draws as a warning
const WARNING_ALERT = '> [!WARNING]';

// The line that opens a note, which GitHub draws as a note
const NOTE_ALERT = '> [!NOTE]';

// A box: the alert's first line, then each line of its text quoted
function boxOf(lines: readonly string[], alert: string = WARNING_ALERT): string[] {
  return [alert, ...lines.map((line) => `> ${line}`)];
}

// Boxes one after another, a blank line between two
function joined(boxes: readonly (readonly string[])[]): string[] {
  return boxes.flatMap((box, index) => [...(index === 0 ? [] : ['']), ...box]);
}

// The box of the schemas the config lists that no migration makes: one schema in a sentence of its
// own, several as a list in the box
function schemasBox(notFound: readonly string[]): string[] {
  const config = inlineCode(CONFIG_FILE);
  const [only] = notFound;
  if (notFound.length === 1 && only !== undefined) {
    return boxOf([
      `Schema ${inlineCode(only)} is in the ${inlineCode('schemas')} list of ${config}, but the migrations make no schema of that name, so nothing was compared for it. Correct the name in the list, or remove it.`
    ]);
  }
  return boxOf([
    `${notFound.length} schemas are in the ${inlineCode('schemas')} list of ${config}, but the migrations make no schema of those names, so nothing was compared for them. Correct the names in the list, or remove them.`,
    ...notFound.map((name) => `- ${inlineCode(name)}`)
  ]);
}

// The box of the git submodules the pull request moves: one in a sentence, several as a list
function submodulesBox(moved: readonly string[]): string[] {
  const [only] = moved;
  if (moved.length === 1 && only !== undefined) {
    return boxOf([
      `This pull request moves the submodule ${inlineCode(only)}. The replay does not check submodules out, so migrations inside it were not run.`
    ]);
  }
  return boxOf([
    `This pull request moves ${moved.length} submodules. The replay does not check submodules out, so migrations inside them were not run.`,
    ...moved.map((path) => `- ${inlineCode(path)}`)
  ]);
}

// The box of the merged migrations the pull request removes, or of those it edits: one in a
// sentence, several as a list, the first ones and how many more there are
function mergedBox(way: MergedWay, paths: readonly string[], base: string): string[] {
  // 1. One migration, named in the sentence
  const does = way === 'removed' ? 'removes' : 'edits';
  const advice = mergedAdvice(way, paths.length);
  const [only] = paths;
  if (paths.length === 1 && only !== undefined) {
    return boxOf([
      `This pull request ${does} a migration that ${inlineCode(base)} has: ${inlineCode(only)}. ${advice}`
    ]);
  }

  // 2. Several, listed under it
  const { shown, more } = shownMigrations(paths);
  return boxOf([
    `This pull request ${does} ${paths.length} migrations that ${inlineCode(base)} has. ${advice}`,
    ...shown.map((path) => `- ${inlineCode(path)}`),
    ...(more === undefined ? [] : [`- ${more}`])
  ]);
}

/**
 * Writes the comment's warning boxes, one for each thing there is to warn of, a blank line between
 * two: the migrations the base has that the pull request removes, and those it edits (the record's
 * `run.migrationsRemoved` and `run.migrationsEdited`, as of 2026-12-23), a schema in the config's
 * `schemas` list that none of the databases the run read has (the record's `schemas.notFound`),
 * and the git submodules whose commit the pull request moves (the record's `run.submodulesMoved`),
 * which the replay does not check out. Each names every path or schema in a code span; several are
 * a list in one box.
 *
 * @param record - The review record.
 * @param baseBranch - The pull request's base branch; left out: the base's commit is named, as the
 * compared line names it.
 * @returns The lines, none when there is nothing to warn of.
 */
export function warningBoxes(
  record: Pick<ReviewRecord, 'schemas' | 'run' | 'base'>,
  baseBranch: string = shortCommit(record.base.commit)
): string[] {
  const { migrationsRemoved, migrationsEdited } = record.run;
  const boxes = [
    ...(migrationsRemoved.length === 0
      ? []
      : [mergedBox('removed', migrationsRemoved, baseBranch)]),
    ...(migrationsEdited.length === 0 ? [] : [mergedBox('edited', migrationsEdited, baseBranch)]),
    ...(record.schemas.notFound.length === 0 ? [] : [schemasBox(record.schemas.notFound)]),
    ...(record.run.submodulesMoved.length === 0 ? [] : [submodulesBox(record.run.submodulesMoved)])
  ];
  return joined(boxes);
}

/**
 * Writes the comment's note of a base with no migrations yet (as of 2026-12-23): a project's first
 * pull request with migrations has a base that holds none, so the run took it as an empty
 * database, and the comment says so once, in GitHub's `> [!NOTE]` alert, with the base named in a
 * code span.
 *
 * @param record - The review record; its `run.baseTakenAsEmpty` says whether the base was.
 * @param baseBranch - The pull request's base branch; left out: the base's commit is named, as the
 * compared line names it.
 * @returns The lines of the box; none when the base was not taken as an empty database.
 */
export function noteBoxes(
  record: Pick<ReviewRecord, 'run' | 'base'>,
  baseBranch: string = shortCommit(record.base.commit)
): string[] {
  return record.run.baseTakenAsEmpty
    ? boxOf(
        [
          `${inlineCode(baseBranch)} has no migrations yet, so this pull request was compared with an empty database.`
        ],
        NOTE_ALERT
      )
    : [];
}

/**
 * Writes every box of the comment's top: the note of a base with no migrations yet first
 * (`noteBoxes`), then the warnings (`warningBoxes`), a blank line between two boxes.
 *
 * @param record - The review record.
 * @param baseBranch - The pull request's base branch; left out: the base's commit is named.
 * @returns The lines, none when there is nothing to say.
 */
export function commentBoxes(
  record: Pick<ReviewRecord, 'schemas' | 'run' | 'base'>,
  baseBranch: string = shortCommit(record.base.commit)
): string[] {
  const note = noteBoxes(record, baseBranch);
  const warnings = warningBoxes(record, baseBranch);
  return [...note, ...(note.length === 0 || warnings.length === 0 ? [] : ['']), ...warnings];
}
