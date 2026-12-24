// The manual's workflow examples held to the repository's own workflows: an action in a `yaml` block
// is pinned to the commit and version the workflows pin it to, so an example can be pasted as it is
// and never goes stale; and a review workflow runs again when its pull request's base changes. The
// pages and the workflows are read by the caller, so a spec can hand these functions ones that are
// wrong

import { listOf, recordOf } from './workflow-parts.ts';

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

// A page's `yaml` and `yml` code blocks, each as its lines without the fences
function yamlBlocks(page: string): Line[][] {
  const blocks: Line[][] = [];
  let fence: string | undefined;
  let current: Line[] | undefined;
  for (const line of linesOf(page)) {
    const [, marker, language = ''] = /^[ \t]*(`{3,}|~{3,})[ \t]*(\S*)/.exec(line.text) ?? [];

    // 1. Inside a block: it ends at a bare fence of the same character, at least as long
    if (fence !== undefined) {
      if (marker?.startsWith(fence) === true && language === '') fence = undefined;
      else current?.push(line);
      continue;
    }

    // 2. Outside: a fence opens a block, with its language after it
    if (marker === undefined) continue;
    fence = marker;
    current = /^ya?ml$/i.test(language) ? [] : undefined;
    if (current !== undefined) blocks.push(current);
  }
  return blocks;
}

// The lines inside a page's `yaml` and `yml` code blocks, without their fences
function yamlLines(page: string): Line[] {
  return yamlBlocks(page).flat();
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

// The pull request events a review workflow must list: the three GitHub runs by default, and
// `edited`, which GitHub sends when a pull request's base branch changes, so a review made against
// one base is made again against the next
const REVIEW_EVENTS = ['opened', 'synchronize', 'reopened', 'edited'];

// What a `yaml` block says about when its workflow runs, when it is a workflow that uses the own
// Action: the line of its `on:` key and whether it lists the events a review needs. A block that
// is no workflow, or does not use the Action, or does not parse, says nothing
function reviewTrigger(lines: Line[]): { number: number; listsEvents: boolean } | undefined {
  // 1. A block that uses the own Action, with an `on:` key
  const text = lines.map((line) => line.text).join('\n');
  const onLine = lines.find((line) => /^[ \t]*on:/.test(line.text));
  if (onLine === undefined || !usesLines(lines).some(({ action }) => action === OWN_ACTION)) {
    return undefined;
  }

  // 2. Its `pull_request` trigger and the types it lists; the short forms list none
  let parsed: unknown;
  try {
    parsed = Bun.YAML.parse(text);
  } catch {
    return undefined;
  }
  const on = recordOf(parsed).on;
  const runsOnPullRequests =
    on === 'pull_request' || listOf(on).includes('pull_request') || 'pull_request' in recordOf(on);
  if (!runsOnPullRequests) return undefined;
  const types = listOf(recordOf(recordOf(on).pull_request).types);
  return {
    number: onLine.number,
    listsEvents: REVIEW_EVENTS.every((event) => types.includes(event))
  };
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
 * pin the repository's workflows give it: the commit's hash and the version comment. A workflow
 * that runs the Action on pull requests lists the types `opened`, `synchronize`, `reopened` and
 * `edited`, the last being what GitHub sends when a pull request's base changes.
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

  // 3. Each review workflow of a page, run again when the pull request's base changes
  for (const [path, page] of pages) {
    for (const block of yamlBlocks(page)) {
      const trigger = reviewTrigger(block);
      if (trigger === undefined || trigger.listsEvents) continue;
      problems.push(
        `${path}:${trigger.number} triggers the review without \`types: [${REVIEW_EVENTS.join(', ')}]\` under \`pull_request:\`: a pull request pointed at another base is checked again only on \`edited\``
      );
    }
  }
  return problems;
}
