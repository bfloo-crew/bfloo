// The entries of `bfloo/accepted-dangers.yaml` a person pastes to accept the dangers a run found,
// written from the findings so nobody types a name by hand

import type { Finding } from '../findings/types.ts';
import { yamlScalar } from '../lib/yaml/write.ts';
import { CODE_KEY, DATABASE_KEY, KEY_TEXT, REASON_KEY } from './constants.ts';
import { dangerKeysOf } from './finding-keys.ts';

// One entry as its lines: the list item's first line, `- code: …`, then the keys of its code in
// `DANGER_KEYS`'s order, the database when the run has one, and the reason to be written
function linesOf(
  code: string,
  keys: Readonly<Record<string, string>>,
  database: string | undefined
): string[] {
  // 1. Each `key: value` of the entry, the values written as YAML reads them back as the same text
  const pairs: [string, string][] = [
    [CODE_KEY, code],
    ...Object.entries(keys),
    ...(database === undefined ? [] : [[DATABASE_KEY, database] satisfies [string, string]])
  ];
  const lines = pairs.map(([key, value]) => `${key}: ${yamlScalar(value)}`);

  // 2. The reason is for the person to write, so it is the placeholder `KEY_TEXT` gives
  lines.push(`${REASON_KEY}: ${KEY_TEXT[REASON_KEY]?.placeholder ?? ''}`);

  // 3. The first line starts the list item, the others line up under it
  return lines.map((line, at) => `${at === 0 ? '- ' : '  '}${line}`);
}

/**
 * The entries that accept the dangers among the findings, as the lines to paste under `dangers:`
 * of `bfloo/accepted-dangers.yaml`: a list item for each danger the file can name, in the
 * findings' order, each `- code: …`, its keys in the order of `DANGER_KEYS`, `database: …` when
 * the run has one, and `reason: <why it is safe>`, which the person fills in. Every value is
 * written so YAML reads it back as the same text (`yamlScalar`), so the entry read back accepts the finding.
 *
 * @param findings - The findings to write entries for; those that are no danger the file can name
 * are left out.
 * @param database - The run's database, by its name in the config; left out when the run has no
 * database to name (a review without `--db`, a gate whose config has only one).
 * @returns The lines, none for no danger.
 */
export function entryLines(findings: readonly Finding[], database?: string): string[] {
  return findings.flatMap((finding) => {
    const named = dangerKeysOf(finding);
    return named === undefined ? [] : linesOf(named.code, named.keys, database);
  });
}
