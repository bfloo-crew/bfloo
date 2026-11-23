// Which danger findings of a run the entries of `bfloo/accepted-dangers.yaml` accept, and which
// entry nearly names one it doesn't: pure, from the findings and the entries alone

import type { Finding } from '../findings/types.ts';
import { DANGER_KEYS } from './constants.ts';
import { dangerKeysOf } from './finding-keys.ts';
import type { AcceptedDanger } from './types.ts';

/** A danger finding an entry accepts. */
export interface DangerMatch {
  /** The finding, the same object the run's findings hold. */
  finding: Finding;
  /** The first entry of the file, in file order, that accepts it. */
  entry: AcceptedDanger;
}

/** A danger no entry accepts, and an entry that names it but for one key. */
export interface NearMiss {
  /** The finding, the same object the run's findings hold. */
  finding: Finding;
  /**
   * The finding's place among the findings given, from 0: what a text finds its row by, as a
   * record's findings keep the run's order (as of 2026-11-23).
   */
  at: number;
  /** The first applicable entry, in file order, with the finding's code and one key unlike it. */
  entry: AcceptedDanger;
  /** The key that differs, such as `column`. */
  key: string;
  /** What the entry wrote for the key. */
  written: string;
  /** What the finding has for it. */
  found: string;
}

/** A danger no applicable entry accepts, that an entry for another database names exactly. */
export interface SkippedMatch {
  /** The finding, the same object the run's findings hold. */
  finding: Finding;
  /** The finding's place among the findings given, from 0, as {@link NearMiss.at} is. */
  at: number;
  /**
   * The first entry that does not apply to the run's database, in file order, with the finding's
   * code and every key equal to the finding's; its `database` is always set.
   */
  entry: AcceptedDanger;
  /** The database the entry is for: the entry's own `database`, which it always has here. */
  entryDatabase: string;
  /** The run's database; `undefined` for a run that names none (a review without `--db`). */
  runDatabase: string | undefined;
}

/** What {@link matchDangers} found. */
export interface DangerMatches {
  /** The dangers an entry accepts, in the findings' order. */
  accepted: DangerMatch[];
  /** The dangers no entry accepts that an entry nearly names, in the findings' order. */
  nearMisses: NearMiss[];
  /**
   * The dangers no entry accepts that an entry for another database names exactly, in the
   * findings' order; a danger here is in no near miss.
   */
  skipped: SkippedMatch[];
}

// Whether an entry applies to the run's database: it names none (every database), or names this
// one; a run that names no database matches only an entry that names none
function appliesTo(entry: AcceptedDanger, database: string | undefined): boolean {
  return entry.database === undefined || entry.database === database;
}

// The keys of a code on which an entry's value differs from the finding's, compared exactly; a key
// the entry lacks differs too, though a checked entry has every key its code takes
function differingKeys(
  entry: AcceptedDanger,
  code: AcceptedDanger['code'],
  keys: Readonly<Record<string, string>>
): string[] {
  return DANGER_KEYS[code].filter((key) => entry.keys[key] !== keys[key]);
}

/**
 * Finds which danger findings the entries accept. An entry accepts a finding when its code is the
 * finding's, it names no `database` or names the run's, and every key its code takes equals the
 * finding's value for it, compared exactly as written: `schema` and `table` are the finding's
 * table (the earlier name for a table dropped, as the finding names it), `column` its column,
 * `from` and `to` a type change's types before and after, `schema` and `enum` an enum type's
 * place and name, `label` the label removed. Never the finding's changes or any id.
 *
 * Every finding an entry accepts is accepted, whatever other entries say; the first entry in file
 * order that accepts it is the one named. A danger no entry accepts, for which an applicable
 * entry has the same code and differs in exactly one key, is a near miss, told with that entry
 * (the first such in file order), the key, and what the entry and the finding have. When instead
 * an entry that does not apply to the run's database (it has a `database` and the run names none
 * or another) has the same code and every key, the danger is a skipped match, told with that entry
 * (the first such in file order); a skipped match wins over a near miss of the same finding (as of
 * 2026-11-23). An entry that matches nothing, a finding that is not a danger, and a run's findings
 * with no entries, say nothing.
 *
 * @param findings - The run's findings, in the diff's order.
 * @param entries - The file's entries, in file order.
 * @param database - The run's database, by its name in the config: `review --db`, the gate's
 * target database; left out for a review that names none.
 * @returns The dangers accepted, the near misses and the skipped matches.
 */
export function matchDangers(
  findings: readonly Finding[],
  entries: readonly AcceptedDanger[],
  database?: string
): DangerMatches {
  const applicable = entries.filter((entry) => appliesTo(entry, database));
  const accepted: DangerMatch[] = [];
  const nearMisses: NearMiss[] = [];
  const skipped: SkippedMatch[] = [];

  for (const [at, finding] of findings.entries()) {
    // 1. Only a danger the file can name has anything to match
    const named = dangerKeysOf(finding);
    if (named === undefined) {
      continue;
    }

    // 2. The first applicable entry of the same code whose keys all equal the finding's
    const same = applicable.filter((entry) => entry.code === named.code);
    const entry = same.find((one) => differingKeys(one, named.code, named.keys).length === 0);
    if (entry !== undefined) {
      accepted.push({ finding, entry });
      continue;
    }

    // 3. No entry accepts it: an entry for another database that names it exactly is said, and
    // wins over a near miss
    const other = entries.find(
      (one) =>
        !appliesTo(one, database) &&
        one.code === named.code &&
        differingKeys(one, named.code, named.keys).length === 0
    );
    // (an entry that does not apply to the run has a database, which is narrowed here)
    if (other?.database !== undefined) {
      skipped.push({
        finding,
        at,
        entry: other,
        entryDatabase: other.database,
        runDatabase: database
      });
      continue;
    }

    // 4. Else the first applicable entry of the same code that differs in exactly one key
    for (const one of same) {
      const [key, ...more] = differingKeys(one, named.code, named.keys);
      const found = key === undefined ? undefined : named.keys[key];
      if (key !== undefined && more.length === 0 && found !== undefined) {
        nearMisses.push({ finding, at, entry: one, key, written: one.keys[key] ?? '', found });
        break;
      }
    }
  }
  return { accepted, nearMisses, skipped };
}
