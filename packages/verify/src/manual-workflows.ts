// The manual's workflow examples held to the repository's own workflows: an action in a `yaml` block
// is pinned to the commit and version the workflows pin it to, so an example can be pasted as it is
// and never goes stale. The pages and the workflows are read by the caller, so a spec can hand these
// functions ones that are wrong

// The repository's own Action, which the examples name by a release's tag
const OWN_ACTION = 'bfloo-crew/bfloo';

// A release's tag, such as `v0.1.0`
const RELEASE_TAG = /^v\d+\.\d+\.\d+$/;

// A step's `uses:` line, never one in a comment: the action, and all that follows its `@`
const USES = /^[ \t]*(?:-[ \t]+)?uses:[ \t]*([^\s@#]+)@(.+)$/;

// A pin: a commit's full hash and the version in the comment after it
const PIN = /^([0-9a-f]{40})[ \t]+#[ \t]*(\S+)/;

// One line of a file, and its number in the file, from 1
interface Line {
  number: number;
  text: string;
}

// One `uses:` line: the action, what follows its `@` (`<commit> # <version>` for a pin, else the
// text as it stands), and the line's number in its file
interface UsesLine {
  action: string;
  reference: string;
  number: number;
}

// The lines of a text, each with its number
function linesOf(text: string): Line[] {
  return text.split('\n').map((line, index) => ({ number: index + 1, text: line }));
}

// The lines inside a page's `yaml` and `yml` code blocks, without their fences
function yamlLines(page: string): Line[] {
  const lines: Line[] = [];
  let fence: string | undefined;
  let isYaml = false;
  for (const line of linesOf(page)) {
    const [, marker, language = ''] = /^[ \t]*(`{3,}|~{3,})[ \t]*(\S*)/.exec(line.text) ?? [];

    // 1. Inside a block: it ends at a bare fence of the same character, at least as long
    if (fence !== undefined) {
      if (marker?.startsWith(fence) === true && language === '') fence = undefined;
      else if (isYaml) lines.push(line);
      continue;
    }

    // 2. Outside: a fence opens a block, with its language after it
    if (marker === undefined) continue;
    fence = marker;
    isYaml = /^ya?ml$/i.test(language);
  }
  return lines;
}

// The `uses:` lines among some lines of YAML, in order. One with no `@`, such as a local action's
// path, is not among them
function usesLines(lines: Line[]): UsesLine[] {
  return lines.flatMap(({ number, text }) => {
    const [, action, after] = USES.exec(text) ?? [];
    if (action === undefined || after === undefined) return [];
    const [, commit, version] = PIN.exec(after) ?? [];
    const isPin = commit !== undefined && version !== undefined;
    return [{ action, reference: isPin ? `${commit} # ${version}` : after.trim(), number }];
  });
}

/**
 * The actions the `yaml` blocks of a page use, without the repository's own.
 *
 * @param page - A page's Markdown.
 * @returns The actions' names, such as `actions/checkout`, one for each `uses:` line, in order.
 */
export function exampleActions(page: string): string[] {
  return usesLines(yamlLines(page))
    .map(({ action }) => action)
    .filter((action) => action !== OWN_ACTION);
}

/**
 * What is wrong with the workflow examples of the manual's pages. In a `yaml` block, the
 * repository's own Action must be named by a release's tag, and every other action must have the
 * pin the repository's workflows give it: the commit's hash and the version comment.
 *
 * @param pages - The pages' Markdown, by path.
 * @param workflows - The texts of the repository's workflows and of its `action.yml`, by path.
 * @returns One sentence for each fault, naming the file, the line and what to write there.
 */
export function workflowExampleProblems(
  pages: ReadonlyMap<string, string>,
  workflows: ReadonlyMap<string, string>
): string[] {
  const problems: string[] = [];

  // 1. The pin of each action, from the workflows, which must agree on it
  const pins = new Map<string, string>();
  for (const [path, workflow] of workflows) {
    for (const { action, reference, number } of usesLines(linesOf(workflow))) {
      const pin = pins.get(action) ?? reference;
      pins.set(action, pin);
      if (reference === pin) continue;
      problems.push(
        `${path}:${number} pins ${action} to "${reference}", which is "${pin}" elsewhere in the workflows: use one pin`
      );
    }
  }

  // 2. Each action of each example: our own by its release's tag, any other by its pin
  for (const [path, page] of pages) {
    for (const { action, reference, number } of usesLines(yamlLines(page))) {
      const pin = pins.get(action);
      if (action === OWN_ACTION) {
        if (RELEASE_TAG.test(reference)) continue;
        problems.push(
          `${path}:${number} names ${action} by "${reference}": write a release's tag, such as v0.1.0`
        );
      } else if (pin === undefined) {
        problems.push(
          `${path}:${number} uses ${action}, which no workflow of the repository pins: nothing would keep the example up to date`
        );
      } else if (reference !== pin) {
        problems.push(
          `${path}:${number} has not the pin of the repository's workflows: write "uses: ${action}@${pin}"`
        );
      }
    }
  }
  return problems;
}
