// output: what a run hands back, and how it reaches a terminal. Its files: types.ts (the text and
// the outcome), constants.ts (how much is shown), problem-list.ts (a file's problems laid out),
// json.ts (the `--json` document), terminal.ts (colour decided, text rendered safely). It imports
// lib/problems.ts, and `node:util`

export { json, type JsonProblem, problemsJson } from './json.ts';
export { renderProblems } from './problem-list.ts';
export { render, wantsColour } from './terminal.ts';
export type { Line, Outcome, Text } from './types.ts';
