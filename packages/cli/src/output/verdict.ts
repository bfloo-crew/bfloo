// The first line of a command's report: which command spoke, how it went as a label, and one
// sentence saying what that means

import type { Label } from '@bfloo/terminal';

import type { Line } from './types.ts';

/**
 * The verdict line of a report: `bfloo <command>` in bold, the verdict as a label, then one
 * sentence. On a terminal in colour the label is a badge, red for failed, blocked or could not,
 * green for passed or done, yellow for done with a warning (`Label.tone`); anywhere else it is the
 * word between two dots, so a log can be searched for `bfloo review · failed`.
 *
 * @param command - The command's name, without `bfloo`: `review`.
 * @param verdict - The label: its word, such as `failed`, and its tone.
 * @param sentence - What the verdict means, as a line, so a command or a count in it is marked.
 * @returns The line.
 */
export function verdictLine(command: string, verdict: Label, sentence: Line): Line {
  return [{ text: `bfloo ${command}`, style: 'command' }, ' ', verdict, ' ', ...sentence];
}
