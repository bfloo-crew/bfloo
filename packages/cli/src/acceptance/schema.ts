// The shape of `bfloo/accepted-dangers.yaml` as a whole, in zod: a mapping with one key, `dangers`,
// a list of entries, each a mapping. Every rule carries our message, never zod's, and a message
// that has one carries the text to write. What an entry holds, which depends on its code, is
// checked beside the schema by `rules.ts`, as the config's rules are

import { z } from 'zod';

import { asKey, say } from '@bfloo/words';

import { strict } from '../config/schema/mappings.ts';
import { said } from '../config/schema/said.ts';
import { CODE_KEY, DANGERS_KEY, REASON_KEY } from './constants.ts';

// An entry as the file writes it: the lines a list item takes, which a fix for one entry shows
const ENTRY_FIX = [
  '- code: column-dropped',
  '  schema: public',
  '  table: users',
  '  column: nickname',
  '  reason: <why it is safe>'
];

// The text that writes the list of dangers with one entry, for the fixes below
const DANGERS_FIX = ['dangers:', ...ENTRY_FIX.map((line) => `  ${line}`)];

// The key the file lists its entries under, as messages name it
const DANGERS = asKey(DANGERS_KEY);

// An entry: a mapping of keys whose names and values `rules.ts` checks by the entry's code
const Entry = z.record(z.string(), z.unknown(), {
  error: said(
    say`A danger is a mapping: its ${asKey(CODE_KEY)}, what it is about and its ${asKey(REASON_KEY)}.`,
    ENTRY_FIX
  )
});

// What a file with nothing under `dangers:` but comments holds is no entry
const Dangers = z.preprocess(
  (value) => (value === null ? [] : value),
  z.array(Entry, {
    error: (issue) =>
      issue.input === undefined
        ? said(say`The file lists the dangers it accepts under ${DANGERS}.`, DANGERS_FIX)
        : said(say`${DANGERS} is a list of the dangers the project accepts.`, DANGERS_FIX)
  })
);

/**
 * A project's `bfloo/accepted-dangers.yaml`: the dangers it accepts, each an entry. An empty file,
 * a file of only comments and `dangers: []` mean no entries.
 *
 * **Strict:** a key besides `dangers` is refused, named with the known key it most likely meant.
 *
 * | Field     | Rules                                                              |
 * | --------- | ------------------------------------------------------------------ |
 * | `dangers` | A list, each item a mapping; nothing written under it is an empty list |
 *
 * What an entry holds is the business of `rules.ts` (`acceptedDangers`): its keys depend on its
 * code (`DANGER_KEYS`).
 */
export const Acceptances_Schema = z.preprocess(
  (value) => (value === null ? { dangers: [] } : value),
  strict(
    { dangers: Dangers },
    {
      wrong: said(
        say`The file holds the dangers the project accepts, under ${DANGERS}.`,
        DANGERS_FIX
      )
    }
  )
);
