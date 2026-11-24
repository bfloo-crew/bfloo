// The rules of `bfloo/accepted-dangers.yaml` a schema can't hold: what an entry may say depends on
// its code, so each entry is checked by the keys its code takes, its values, its reason, its
// database, and against the other entries for the same danger written twice. They read the file's
// value as YAML gave it, so they report even where the schema found other problems, and every
// problem shows at once

import { asKey, asName, asPath, asTyped, joinedWords, say, type Words } from '@bfloo/words';

import { nameProblem, unknownKeys } from '../config/schema/mappings.ts';
import { plainScalar } from '../config/schema/renamed.ts';
import { fixFor, wordsFor } from '../config/schema/said.ts';
import { severityNamed } from '../findings/severity.ts';
import type { DangerCode } from '../findings/types.ts';
import { keyPath, type Problem } from '../lib/problems.ts';
import { isMapping } from '../lib/utils/mapping.ts';
import { nearest } from '../lib/utils/nearest.ts';
import type { YamlFile } from '../lib/yaml/read.ts';
import { CONFIG_FILE } from '../project/constants.ts';
import {
  CODE_KEY,
  DANGER_KEYS,
  DANGERS_KEY,
  DATABASE_KEY,
  KEY_TEXT,
  OBJECT_KEYS,
  REASON_KEY,
  REASON_MAX_LENGTH
} from './constants.ts';
import { isDangerCode } from './finding-keys.ts';
import type { AcceptedDanger, EntryField } from './types.ts';

// What a code that is no danger is, as a noun for the sentence that says it can't be accepted
const SEVERITY_NOUNS = {
  warning: 'a warning',
  note: 'a note',
  'warning or note': 'a warning or a note'
} as const;

// What one entry came to: its problems, and, when it names a danger completely, what danger it is
// (for telling a danger written twice) and the entry itself when it has no problem at all
interface CheckedEntry {
  problems: Problem[];
  danger?: Pick<AcceptedDanger, 'code' | 'database' | 'keys'>;
  accepted?: AcceptedDanger;
}

// The fix that writes a key with a value to fill in: `column: <the column>`. The key is one an
// entry can have, so `KEY_TEXT` has its words; a key a person wrote that is none is told apart
// before (`unknownKeys`), and never comes here
function fillIn(key: EntryField): string[] {
  return [`${key}: ${KEY_TEXT[key].placeholder}`];
}

// What a value that is not usable text is told: it is empty (nothing written, or `""`), YAML reads
// it as a number or a switch (so it must be quoted), or it is not text at all
function notText(key: EntryField, value: unknown): { message: Words; fix?: string[] } {
  const { role } = KEY_TEXT[key];
  if (value === null || value === '') {
    return { message: say`${asKey(key)} is empty: ${role}.`, fix: fillIn(key) };
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    const reads = typeof value === 'number' ? 'a number' : 'true or false';
    return {
      message: say`${asKey(key)} is text, and YAML reads this as ${reads}: write it in quotes.`
    };
  }
  return { message: say`${asKey(key)} is text: ${role}.` };
}

/**
 * The one text that says which danger an entry accepts: its code, its database (none is its own
 * value) and the keys its code takes, in order. Two entries with the same signature accept the
 * same danger, whatever their reasons or lines: it tells a danger written twice in one file
 * (`acceptedDangers`) and an entry the base's file already holds (`earlierLines`).
 *
 * @param danger - An entry, or what names a danger completely.
 * @returns The signature, as text.
 */
export function dangerSignature(
  danger: Pick<AcceptedDanger, 'code' | 'database' | 'keys'>
): string {
  return JSON.stringify([
    danger.code,
    danger.database ?? null,
    ...DANGER_KEYS[danger.code].map((key) => danger.keys[key])
  ]);
}

/**
 * Checks every entry of the file, by the keys its code takes, and the file's entries against each
 * other:
 *
 * | Problem                                                       | Points at              |
 * | ------------------------------------------------------------- | ---------------------- |
 * | A key the code doesn't take, or no key's near                 | The key                |
 * | An unknown code, a code that is no danger, a database not named by the rule or not in the config | The value |
 * | A value that is empty or not text, a reason that is only spaces or too long | The value |
 * | A key the code needs, or a reason, left out                   | The entry              |
 * | The same danger written twice                                 | The later entry        |
 *
 * A key written with a typo is one problem, the unknown key with what it likely meant, never also
 * the key it was meant as reported missing. Says nothing where the file isn't a mapping holding a
 * list, or an item isn't a mapping: the schema reports those.
 *
 * @param file - The accepted dangers' file, read as YAML.
 * @param databases - The names of the config's databases, which an entry's `database` must be one
 * of; left out where no config is found, as `bfloo review` needs none: no name is checked then,
 * beside the naming rule.
 * @returns The entries that have no problem, in the order of the file, and every problem, in the
 * order of the file; the entries are all the file holds only when there is no problem.
 */
export function acceptedDangers(
  file: YamlFile,
  databases?: readonly string[]
): { entries: AcceptedDanger[]; problems: Problem[] } {
  // 1. The entries to check: nothing where the schema will speak of the shape
  const { value, at } = file;
  if (!isMapping(value) || !Array.isArray(value[DANGERS_KEY])) {
    return { entries: [], problems: [] };
  }

  // 2. Each entry that is a mapping, checked by its own code
  const checked = value[DANGERS_KEY].map((item, index) =>
    isMapping(item) ? entryOf(item, index, file, databases) : undefined
  );

  // 3. The same danger written twice: each later entry names the line of the first, and its own
  const lines = new Map<string, number>();
  const repeated = checked.flatMap((result, index): Problem[] => {
    if (result?.danger === undefined) {
      return [];
    }
    const signature = dangerSignature(result.danger);
    const line = at([DANGERS_KEY, index]).key.line;
    const first = lines.get(signature);
    if (first === undefined) {
      lines.set(signature, line);
      return [];
    }
    return [
      {
        ...at([DANGERS_KEY, index]).key,
        path: keyPath([DANGERS_KEY, index]),
        message: say`The same danger is accepted twice, on lines ${String(first)} and ${String(line)}: keep one entry.`
      }
    ];
  });

  // 4. What there is to hand over: the entries without a problem, and every problem
  return {
    entries: checked.flatMap((result) => (result?.accepted === undefined ? [] : [result.accepted])),
    problems: [...checked.flatMap((result) => result?.problems ?? []), ...repeated]
  };
}

// One entry checked: its code first, then the keys written and the keys needed by that code, the
// values, the database and the reason
function entryOf(
  entry: Record<string, unknown>,
  index: number,
  { at }: YamlFile,
  databases: readonly string[] | undefined
): CheckedEntry {
  // 1. Where each key of the entry is, for a problem about it: at the key, at its value, or, for a
  // key not written, at the entry
  const atKey = (key: string) => ({
    ...at([DANGERS_KEY, index, key]).key,
    path: keyPath([DANGERS_KEY, index, key])
  });
  const atValue = (key: string) => ({
    ...at([DANGERS_KEY, index, key]).value,
    path: keyPath([DANGERS_KEY, index, key])
  });
  const found: Problem[] = [];
  const written = (key: string) => Object.hasOwn(entry, key);

  // 2. The code: it picks the keys the entry takes, so it is read first
  let code: DangerCode | undefined;
  const writtenCode = entry[CODE_KEY];
  if (!written(CODE_KEY)) {
    // Told in step 4, once the keys that may be a typo of it are known
  } else if (typeof writtenCode !== 'string' || writtenCode === '') {
    found.push({ ...atValue(CODE_KEY), ...notText(CODE_KEY, writtenCode) });
  } else if (isDangerCode(writtenCode)) {
    code = writtenCode;
  } else {
    found.push({ ...atValue(CODE_KEY), ...codeProblem(writtenCode) });
  }

  // 3. The keys it may write: its code's, or every key of every danger while the code is not known
  const takes = code === undefined ? OBJECT_KEYS : DANGER_KEYS[code];
  const allowed = [CODE_KEY, ...takes, DATABASE_KEY, REASON_KEY];
  const mistyped: string[] = [];
  for (const key of Object.keys(entry).filter((name) => !allowed.includes(name))) {
    if (code !== undefined && OBJECT_KEYS.includes(key)) {
      // A key some other danger takes: this one takes none of it
      found.push({ ...atKey(key), message: say`${asName(code)} takes no ${asTyped(asKey(key))}.` });
    } else {
      // Any other key: the one it likely meant among those not written, the fix that renames it
      const text = unknownKeys(
        [key],
        allowed,
        allowed.filter((name) => !written(name)),
        () => 'scalar'
      );
      const fix = fixFor(text, entry);
      found.push({ ...atKey(key), message: wordsFor(text), ...(fix === undefined ? {} : { fix }) });
      mistyped.push(key);
    }
  }

  // 4. The keys its code needs: each left out is a problem, unless an unknown key beside it was
  // most likely meant as it; each written is text, and not empty. `code` is left out the same way
  const meantAs = (key: string) => mistyped.some((name) => nearest(name, [key]) === key);
  if (!written(CODE_KEY) && !meantAs(CODE_KEY)) {
    found.push({
      ...atKey(CODE_KEY),
      message: say`Every danger names the danger it accepts, under ${asKey(CODE_KEY)}.`,
      fix: fillIn(CODE_KEY)
    });
  }
  const keys: Record<string, string> = {};
  if (code !== undefined) {
    for (const key of DANGER_KEYS[code]) {
      const value = entry[key];
      if (!written(key)) {
        if (!meantAs(key)) {
          found.push({
            ...atKey(key),
            message: say`${asName(code)} needs ${asKey(key)}: ${KEY_TEXT[key].role}.`,
            fix: fillIn(key)
          });
        }
      } else if (typeof value === 'string' && value !== '') {
        keys[key] = value;
      } else {
        found.push({ ...atValue(key), ...notText(key, value) });
      }
    }
  }

  // 5. The database it names: by the config's naming rule, and one the config lists, where a
  // config is known
  let database: string | undefined;
  const writtenDatabase = entry[DATABASE_KEY];
  if (written(DATABASE_KEY)) {
    const rule = typeof writtenDatabase === 'string' ? nameProblem(writtenDatabase) : undefined;
    if (typeof writtenDatabase !== 'string' || writtenDatabase === '') {
      found.push({ ...atValue(DATABASE_KEY), ...notText(DATABASE_KEY, writtenDatabase) });
    } else if (rule !== undefined) {
      found.push({
        ...atValue(DATABASE_KEY),
        message: say`${asTyped(asName(writtenDatabase))} isn't a database name. ${rule}`
      });
    } else if (databases !== undefined && !databases.includes(writtenDatabase)) {
      found.push({ ...atValue(DATABASE_KEY), ...unlistedDatabase(writtenDatabase, databases) });
    } else {
      database = writtenDatabase;
    }
  }

  // 6. The reason: left out, empty or only spaces says the same, where it is or where it should
  // be, unless an unknown key beside it was most likely meant as it; the placeholder an entry to
  // paste carries, left as it is, says no reason either; a reason longer than `REASON_MAX_LENGTH`
  // characters (counted as code points, so a letter outside the basic plane is one, and a flag or
  // an emoji joined from several is more than one) is too long for the pull request comment that
  // shows it; any other value that isn't text is told so
  const reason = entry[REASON_KEY];
  const blank =
    !written(REASON_KEY) || reason === null || (typeof reason === 'string' && reason.trim() === '');
  const unfilled = typeof reason === 'string' && reason.trim() === KEY_TEXT[REASON_KEY].placeholder;
  const tooLong = typeof reason === 'string' && [...reason].length > REASON_MAX_LENGTH;
  if (!written(REASON_KEY) && meantAs(REASON_KEY)) {
    // Told once, as the unknown key it was written as
  } else if (blank) {
    found.push({
      ...(written(REASON_KEY) ? atValue(REASON_KEY) : atKey(REASON_KEY)),
      message: say`Every danger says why it is safe, under ${asKey(REASON_KEY)}.`,
      fix: fillIn(REASON_KEY)
    });
  } else if (unfilled) {
    found.push({
      ...atValue(REASON_KEY),
      message: say`${asKey(REASON_KEY)} still holds its placeholder: write why this danger is safe.`
    });
  } else if (tooLong) {
    found.push({
      ...atValue(REASON_KEY),
      message: say`${asKey(REASON_KEY)} is at most ${String(REASON_MAX_LENGTH)} characters: say why in a sentence or two, and link to the rest.`
    });
  } else if (typeof reason !== 'string') {
    found.push({ ...atValue(REASON_KEY), ...notText(REASON_KEY, reason) });
  }
  const reasonText =
    typeof reason === 'string' && !blank && !unfilled && !tooLong ? reason : undefined;

  // 7. What it came to: the danger when the entry names one completely, and the entry itself
  // when nothing is wrong with it
  if (
    code === undefined ||
    !DANGER_KEYS[code].every((key) => keys[key] !== undefined) ||
    (written(DATABASE_KEY) && database === undefined)
  ) {
    return { problems: found };
  }
  const danger = { code, ...(database === undefined ? {} : { database }), keys };
  return {
    problems: found,
    danger,
    ...(found.length === 0 && reasonText !== undefined
      ? { accepted: { ...danger, reason: reasonText, line: at([DANGERS_KEY, index]).key.line } }
      : {})
  };
}

// What a code that is no danger is told: one that is a warning or a note, with why it can't be
// accepted; or no code at all, with the nearest danger or every danger there is
function codeProblem(code: string): { message: Words; fix?: string[] } {
  // 1. A finding that is never a danger
  const severity = severityNamed(code);
  if (severity !== undefined && severity !== 'danger') {
    return {
      message: say`${asTyped(asName(code))} is ${SEVERITY_NOUNS[severity]}, not a danger: only dangers are accepted.`
    };
  }

  // 2. Not a code: the nearest danger, or every danger there is
  const dangers = Object.keys(DANGER_KEYS);
  const meant = nearest(code, dangers);
  return meant === undefined
    ? {
        message: say`Unknown code ${asTyped(asName(code))}: the dangers that can be accepted are ${joinedWords(dangers.map(asName))}.`
      }
    : {
        message: say`Unknown code ${asTyped(asName(code))}: did you mean ${asName(meant)}?`,
        fix: [`${CODE_KEY}: ${meant}`]
      };
}

// What a database the config doesn't list is told, with the listed one it likely meant: its name
// as the fix where it can be written plain
function unlistedDatabase(
  name: string,
  databases: readonly string[]
): { message: Words; fix?: string[] } {
  const meant = nearest(name, databases);
  if (meant === undefined) {
    return {
      message: say`${asTyped(asName(name))} isn't one of the databases in ${asPath(CONFIG_FILE)}, which are ${joinedWords(databases.map(asName))}.`
    };
  }
  const plain = plainScalar(meant);
  return {
    message: say`${asTyped(asName(name))} isn't one of the databases in ${asPath(CONFIG_FILE)}: did you mean ${asName(meant)}?`,
    ...(plain === undefined ? {} : { fix: [`${DATABASE_KEY}: ${plain}`] })
  };
}
