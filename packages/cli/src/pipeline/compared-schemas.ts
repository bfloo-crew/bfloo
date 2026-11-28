// What `bfloo review` and `bfloo gate` say of the schemas a run compared, as words: a list of names
// said whole, and the refusal of a run in which no listed schema was found (as of 2026-11-28)

import { asName, asPath, asTyped, plain, say, sentence, type Word, type Words } from '@bfloo/words';

import { CONFIG_PROBLEM_DOCS } from '../config/constants.ts';
import { withFullStop } from '../lib/utils/english.ts';
import type { ProblemDocs } from '../output/problem-list.ts';
import { CONFIG_FILE } from '../project/constants.ts';
import type { RunField } from './types.ts';

/**
 * Lists words with commas between them, never cut and never joined by "and": `a, b, c`. The form
 * a list of names takes where a person looks one up, such as the tables a database holds.
 *
 * @param items - The items, each a word or words, in the order to list them.
 * @returns The list. Empty for no items.
 */
export function commaWords(items: readonly (Word | Words)[]): Words {
  return sentence(items.flatMap((item, index) => (index === 0 ? [item] : [', ', item])));
}

/**
 * A run that is refused because none of the schemas the config lists is in the databases it read,
 * as the parts both commands draw: the summary, the fields, the next step and the page that tells
 * more. The migrations ran, so the field says so (as of 2026-11-28).
 */
export interface NoneListed {
  /** What is wrong, short and without a full stop. */
  summary: Words;
  /** Where and why, as labelled fields. */
  fields: RunField[];
  /** What to do. */
  next: Words;
  /** The page that tells the config's options. */
  see: ProblemDocs;
  /**
   * The same as one plain sentence for a `--json` message of a wrong call (a gate's message is
   * made by `refusal`): the summary, each field, and the next step.
   */
  message: string;
}

/**
 * Says that none of the schemas the config lists is in the databases the run read, which is how a
 * misspelt name shows when every name is misspelt: the replay ran, and compared nothing.
 *
 * @param listed - The schemas the config lists for the run's database, in its order; at least one.
 * @returns The refusal's parts ({@link NoneListed}): the names quoted as typed, the migrations
 * having run, and a next step that checks the names.
 */
export function noneListedProblem(listed: readonly string[]): NoneListed {
  const summary = say`none of the schemas ${asPath(CONFIG_FILE)} lists is in the databases: ${commaWords(listed.map((name) => asTyped(asName(name))))}`;
  const fields = [{ label: 'migrations', value: say`ran at both commits` }];
  const next = say`check the names of the schemas in ${asPath(CONFIG_FILE)}, then run it again.`;
  const message = `${withFullStop(plain(summary))} migrations: ran at both commits. Next: ${plain(next)}`;
  return { summary, fields, next, see: CONFIG_PROBLEM_DOCS, message };
}
