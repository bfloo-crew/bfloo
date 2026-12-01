// The warning boxes of the pull request comment (as of 2026-11-30): GitHub's own alert, drawn under
// the compared line at the top level only (an alert does not draw inside a list or a fold) when
// the config lists a schema no migration makes, and when the pull request moves a git submodule

import { CONFIG_FILE } from '../project/constants.ts';
import { inlineCode } from '../review/inline-code.ts';
import type { ReviewRecord } from '../review/types.ts';

// The line that opens a box, which GitHub draws as a warning
const WARNING_ALERT = '> [!WARNING]';

// A box: the alert's first line, then each line of its text quoted
function boxOf(lines: readonly string[]): string[] {
  return [WARNING_ALERT, ...lines.map((line) => `> ${line}`)];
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

/**
 * Writes the comment's warning boxes, one for each thing there is to warn of, a blank line between
 * two: a schema in the config's `schemas` list that none of the databases the run read has (the
 * record's `schemas.notFound`), and the git submodules whose commit the pull request moves (the
 * record's `run.submodulesMoved`), which the replay does not check out. Each names every path or
 * schema in a code span; several are a list in one box.
 *
 * @param record - The review record.
 * @returns The lines, none when there is nothing to warn of.
 */
export function warningBoxes(record: Pick<ReviewRecord, 'schemas' | 'run'>): string[] {
  const boxes = [
    ...(record.schemas.notFound.length === 0 ? [] : [schemasBox(record.schemas.notFound)]),
    ...(record.run.submodulesMoved.length === 0 ? [] : [submodulesBox(record.run.submodulesMoved)])
  ];
  return boxes.flatMap((box, index) => [...(index === 0 ? [] : ['']), ...box]);
}
