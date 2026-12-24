// Which danger findings of a run the entries of `bfloo/accepted-dangers.yaml` accept, and which
// entry nearly names one it doesn't: pure, from the findings and the entries alone

import type { Finding } from '../findings/types.ts';
import type { MatchKind } from '../review/types.ts';
import { DANGER_KEYS, FINAL_TYPE_UNCOMPARED } from './constants.ts';
import { dangerKeysOf } from './finding-keys.ts';
import type { AcceptedDanger } from './types.ts';

/** A danger finding an entry accepts. */
export interface DangerMatch {
  /** The finding, the same object the run's findings hold. */
  finding: Finding;
  /**
   * The entry that accepts it: the first, in file order, that matches it exactly, else, for a
   * run that matches by the final type, the first that matches that way.
   */
  entry: AcceptedDanger;
  /**
   * How the entry matched: `exact`, or `final_type` for a type change whose entry differs in
   * `from` (as of 2026-11-23).
   */
  match: MatchKind;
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
   * code and every key the run compares (at the gate, `FINAL_TYPE_UNCOMPARED` leaves a type
   * change's `from` out); its `database` is always set.
   */
  entry: AcceptedDanger;
  /** The database the entry is for: the entry's own `database`, which it always has here. */
  entryDatabase: string;
  /** The run's database; `undefined` for a run that names none (a review without `--db`). */
  runDatabase: string | undefined;
}

/**
 * A danger no entry accepts, that an entry the base branch has removed since the head branched
 * off names (as of 2026-12-24): the entry is still in the head's file and accepts nothing.
 */
export interface RemovedMatch {
  /** The finding, the same object the run's findings hold. */
  finding: Finding;
  /** The finding's place among the findings given, from 0, as {@link NearMiss.at} is. */
  at: number;
  /** The removed entry that names it. */
  entry: AcceptedDanger;
}

/** What {@link matchDangers} found. */
export interface DangerMatches {
  /** The dangers an entry accepts, in the findings' order. */
  accepted: DangerMatch[];
  /** The dangers no entry accepts that an entry nearly names, in the findings' order. */
  nearMisses: NearMiss[];
  /**
   * The dangers no entry accepts that an entry for another database names, on every key the run
   * compares (at the gate, `FINAL_TYPE_UNCOMPARED` leaves a type change's `from` out), in the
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
// the entry lacks differs too, though a checked entry has every key its code takes. The keys a
// final-type match does not compare (`FINAL_TYPE_UNCOMPARED`) are left out when asked for it
function differingKeys(
  entry: AcceptedDanger,
  code: AcceptedDanger['code'],
  keys: Readonly<Record<string, string>>,
  matching: MatchKind
): string[] {
  const skipped = matching === 'final_type' ? (FINAL_TYPE_UNCOMPARED[code] ?? []) : [];
  return DANGER_KEYS[code].filter((key) => !skipped.includes(key) && entry.keys[key] !== keys[key]);
}

/**
 * Finds which danger findings the entries accept. An entry accepts a finding when its code is the
 * finding's, it names no `database` or names the run's, and every key its code takes equals the
 * finding's value for it, compared exactly as written: `schema` and `table` are the finding's
 * table (the earlier name for a table dropped, as the finding names it), `column` its column,
 * `from` and `to` a type change's types before and after, `schema` and `enum` an enum type's
 * place and name, `label` the label removed. Never the finding's changes or any id.
 *
 * `matching` is how the run matches, as data: `exact` (a review's, and the default) compares every
 * key. `final_type` (the gate's) is as exact for every code but the two type changes, whose keys
 * it compares without `from` (`FINAL_TYPE_UNCOMPARED`): the gate judges the net change from the
 * commit deployed to the head, across every pull request merged since, so a type changed twice is
 * one change from the first type to the last, and the entry of the second pull request, which says
 * the type between, accepts it by its final type. It still compares the code (an entry of one type
 * code never accepts a finding of the other), `schema`, `table`, `column`, `to` and `database`.
 *
 * Every finding an entry accepts is accepted, whatever other entries say. The entry named is the
 * first in file order that accepts it exactly, and only when none does, for `final_type`, the
 * first in file order that accepts it by its final type, so an exact entry wins whatever the file's
 * order; each accepted danger says which way (`DangerMatch.match`). A danger no entry accepts, for
 * which an applicable entry has the same code and differs in exactly one compared key, is a near
 * miss, told with that entry (the first such in file order), the key, and what the entry and the
 * finding have. When instead an entry that does not apply to the run's database (it has a
 * `database` and the run names none or another) has the same code and every compared key, the
 * danger is a skipped match, told with that entry (the first such in file order); a skipped match
 * wins over a near miss of the same finding (as of 2026-11-23). An entry that matches nothing, a
 * finding that is not a danger, and a run's findings with no entries, say nothing.
 *
 * @param findings - The run's findings, in the diff's order.
 * @param entries - The file's entries, in file order.
 * @param database - The run's database, by its name in the config: `review --db`, the gate's
 * target database; left out for a review that names none.
 * @param matching - How the run matches; left out: `exact`.
 * @returns The dangers accepted, the near misses and the skipped matches.
 */
export function matchDangers(
  findings: readonly Finding[],
  entries: readonly AcceptedDanger[],
  database?: string,
  matching: MatchKind = 'exact'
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

    // 2. The first applicable entry of the same code whose keys all equal the finding's, which
    // wins; else, for a run that matches by the final type, the first whose keys equal it but for
    // the ones that way leaves out
    const same = applicable.filter((entry) => entry.code === named.code);
    const exact = same.find(
      (one) => differingKeys(one, named.code, named.keys, 'exact').length === 0
    );
    const byType = same.find(
      (one) => differingKeys(one, named.code, named.keys, matching).length === 0
    );
    const entry = exact ?? byType;
    if (entry !== undefined) {
      accepted.push({ finding, entry, match: exact === undefined ? 'final_type' : 'exact' });
      continue;
    }

    // 3. No entry accepts it: an entry for another database that names it as the run compares is
    // said, and wins over a near miss
    const other = entries.find(
      (one) =>
        !appliesTo(one, database) &&
        one.code === named.code &&
        differingKeys(one, named.code, named.keys, matching).length === 0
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

    // 4. Else the first applicable entry of the same code that differs in exactly one key the run
    // compares
    for (const one of same) {
      const [key, ...more] = differingKeys(one, named.code, named.keys, matching);
      const found = key === undefined ? undefined : named.keys[key];
      if (key !== undefined && more.length === 0 && found !== undefined) {
        nearMisses.push({ finding, at, entry: one, key, written: one.keys[key] ?? '', found });
        break;
      }
    }
  }
  return { accepted, nearMisses, skipped };
}
