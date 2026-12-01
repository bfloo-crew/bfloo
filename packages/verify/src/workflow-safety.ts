// The safety rules for the repository's GitHub Actions files (the Action, action.yml, and the
// workflows in .github/workflows): every third-party action pinned by its full commit hash with
// its version beside it, and no script that has a value from an input or an event written into
// it. The pin keeps a moved tag from turning an action into someone else's code; the script rule
// is GitHub's guidance on script injection (a branch name or an input becomes shell). The rules
// are pure, judging a parsed file and its text; its unit and integration specs hold them to
// examples and to the repository's own files. The release workflow has rules of its own
// (release-workflow.ts), on top of these

// A step's `uses:` that is pinned: owner/repo (with an optional path), `@`, and a 40-character
// lowercase hexadecimal commit hash
const PINNED = /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/;

// A `uses:` line's start: the action's name, up to its quote, space or comment (one pair of quotes
// around it is allowed, as YAML does)
const USES_LINE = /^\s*(?:-\s+)?uses:\s*(['"]?)([^\s'"#]+)\1/;

// A `uses:` line with the version comment a pinned action carries, such as `# v7.0.1`
const VERSION_COMMENT = /#\s*v\d/;

// The expressions that carry text a person outside the repository can choose: an input, the
// event's payload (a title, a branch name), the head ref, the ref a run was made for (a pushed
// branch's name), and a step's output (which may derive from any). None may sit inside a script
const UNTRUSTED_EXPRESSION =
  /\$\{\{\s*(?:inputs\.|github\.event|github\.head_ref|github\.ref_name|github\.ref\b|steps\.)/;

// A workflow file's name, in either of the two spellings GitHub reads
const WORKFLOW_NAME = /\.ya?ml$/;

// Whether a value is an object or an array: something with entries to look inside
function isContainer(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

// Every `uses:` and `run:` text in a parsed file, wherever a step sits in it
function stepTexts(value: unknown): { uses: string[]; run: string[] } {
  const found: { uses: string[]; run: string[] } = { uses: [], run: [] };
  // 1. Nothing to find inside a string, number or null
  if (!isContainer(value)) return found;

  // 2. A uses or run text is taken; anything else is searched inside
  for (const [key, inner] of Object.entries(value)) {
    if (key === 'uses' && typeof inner === 'string') found.uses.push(inner);
    else if (key === 'run' && typeof inner === 'string') found.run.push(inner);
    else {
      // 3. What the deeper levels held joins the result
      const deeper = stepTexts(inner);
      found.uses.push(...deeper.uses);
      found.run.push(...deeper.run);
    }
  }
  return found;
}

/**
 * Checks a GitHub Actions file against the safety rules.
 *
 * @param parsed - The file parsed as YAML: a workflow or an action's metadata.
 * @param text - The same file's text, which still holds the comments the parse dropped.
 * @returns Each problem, in a sentence naming the offending `uses:` or the start of the script;
 * none when the file is sound.
 */
export function workflowProblems(parsed: unknown, text: string): string[] {
  const problems: string[] = [];
  const { uses, run } = stepTexts(parsed);

  // 1. An action from another repository, pinned by a full commit hash (`./` and `docker://` are
  // the repository's own and a registry's: not checked here)
  for (const action of uses.filter(
    (name) => !name.startsWith('./') && !name.startsWith('docker://')
  )) {
    if (!PINNED.test(action)) {
      problems.push(`${action} is not pinned by a full 40-character commit hash`);
    }
  }

  // 2. A version comment beside each pinned action, so a person can tell what the hash is. Only
  // a line that starts with `uses:` counts: a comment or a script that mentions one does not
  for (const line of text.split('\n')) {
    const name = USES_LINE.exec(line)?.[2];
    if (name !== undefined && PINNED.test(name) && !VERSION_COMMENT.test(line)) {
      problems.push(`${name} has no version comment such as "# v1.2.3"`);
    }
  }

  // 3. No input, event or step-output expression inside a script: they go through `env:`
  for (const script of run) {
    if (UNTRUSTED_EXPRESSION.test(script)) {
      const start = script.trim().split('\n')[0] ?? '';
      problems.push(`the script starting "${start}" has an untrusted expression written into it`);
    }
  }
  return problems;
}

/**
 * Picks the workflow files out of a folder's file names: GitHub reads a workflow spelled `.yml`
 * or `.yaml`, so the safety rules must be held over both.
 *
 * @param names - The file names in `.github/workflows`.
 * @returns The names that are workflows, in the order given.
 */
export function workflowFileNames(names: readonly string[]): string[] {
  return names.filter((name) => WORKFLOW_NAME.test(name));
}

/**
 * Checks that every workflow is spelled `.yml`, the one spelling this repository uses, so a
 * discovery by name never has to guess and a rule cannot miss a file for its spelling.
 *
 * @param names - The file names in `.github/workflows`.
 * @returns One problem for each name ending in `.yaml`; none when every workflow is `.yml`.
 */
export function workflowNameProblems(names: readonly string[]): string[] {
  return workflowFileNames(names)
    .filter((name) => name.endsWith('.yaml'))
    .map((name) => `${name} is spelled .yaml: this repository spells a workflow .yml`);
}
