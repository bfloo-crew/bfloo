// What `bfloo review` and `bfloo gate` say of the schemas a run compared, as words: a list of names
// said whole, and the refusal of a run in which no listed schema was found (as of 2026-11-28)

import { asName, asPath, asTyped, say, sentence, type Word, type Words } from '@bfloo/words';

import { CONFIG_PROBLEM_DOCS } from '../config/constants.ts';
import { CONFIG_FILE } from '../project/constants.ts';
import type { RunProblem } from './types.ts';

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
 * Says that none of the schemas the config lists is in the databases the run read, which is how a
 * misspelt name shows when every name is misspelt: the replay ran, and compared nothing (as of
 * 2026-11-28). Pure.
 *
 * @param listed - The schemas the config lists for the run's database, in its order; at least one.
 * @returns The problem a run that could not be made carries ({@link RunProblem}): the names quoted
 * as typed, the migrations having run, a next step that checks the names, and the config's page.
 */
export function noneListedProblem(listed: readonly string[]): RunProblem {
  return {
    what: say`none of the schemas ${asPath(CONFIG_FILE)} lists is in the databases: ${commaWords(listed.map((name) => asTyped(asName(name))))}`,
    fields: [{ label: 'migrations', value: say`ran at both commits` }],
    next: say`check the names of the schemas in ${asPath(CONFIG_FILE)}, then run it again.`,
    see: CONFIG_PROBLEM_DOCS
  };
}
