// Folds the findings of a partitioned table's partitions into the table's own, so a change made
// once is told once

import { byTableName } from '../diff/partition-parents.ts';
import type { Change, TableName } from '../diff/types.ts';
import type { Finding, FindingFacts, TableFinding } from './types.ts';

/**
 * Tells which partitioned table a table stays a partition of through the change, by the table's
 * later name (`steadyParentOf` of `diff/partition-parents.ts` over the two snapshots).
 *
 * @param table - The table, by its later name.
 * @returns The parent, by its name; `undefined` for a table that stays no partition.
 */
export type SteadyParent = (table: TableName) => TableName | undefined;

// A finding that has a table, which an enum finding lacks
type TableBound = Exclude<Finding, { enumType: unknown }>;

// What a finding is about besides its table: a column, a constraint or an index, told apart by its
// kind so a column and a constraint of one name are not mixed up; `undefined` for a finding about a
// table itself, which never folds but a table dropped
function objectOf(finding: TableBound): [string, string] | undefined {
  if ('constraint' in finding) return ['constraint', finding.constraint];
  if ('index' in finding) return ['index', finding.index];
  return finding.column === null ? undefined : ['column', finding.column];
}

// The key under which a finding is found as a host: its code, table and object
function hostKey(code: string, table: TableName, object: [string, string]): string {
  return JSON.stringify([code, table.namespace, table.name, ...object]);
}

// The key of a table, by its schema and name
function tableKey(table: TableName): string {
  return JSON.stringify([table.namespace, table.name]);
}

// Whether two findings of one kind say the same: the severity and every fact, strictly equal
function saysTheSame(a: Finding, b: Finding): boolean {
  if (a.severity !== b.severity) return false;
  const first: FindingFacts = a.facts;
  const second: FindingFacts = b.facts;
  const keys = Object.keys(first);
  return (
    keys.length === Object.keys(second).length &&
    keys.every((key) => Object.hasOwn(second, key) && first[key] === second[key])
  );
}

// The parent a table dropped was a partition of, by the removal in its finding's changes
function droppedParentOf(finding: TableFinding): TableName | undefined {
  for (const change of finding.changes) {
    if (change.type === 'table-removed' && tableKey(change.table) === tableKey(finding.table)) {
      return change.parent;
    }
  }
  return undefined;
}

// The finding a table dropped folds into: the topmost table dropped on the way up through the
// parents it was a partition of; `undefined` when its parent is not dropped
function dropHostOf(
  finding: TableFinding,
  dropped: Map<string, TableFinding>
): TableFinding | undefined {
  let host: TableFinding | undefined;
  let current = finding;
  for (;;) {
    const parent = droppedParentOf(current);
    const above = parent === undefined ? undefined : dropped.get(tableKey(parent));
    if (above === undefined) return host;
    host = above;
    current = above;
  }
}

// The finding another finding folds into: the topmost one on the way up through its table's
// steady parents that has the same code and object, severity and facts; `undefined` when none
function hostOf(
  finding: TableBound,
  object: [string, string],
  byKey: Map<string, TableBound>,
  steadyParent: SteadyParent
): TableBound | undefined {
  let host: TableBound | undefined;
  let current = finding;
  for (;;) {
    const parent = steadyParent(current.table);
    const above =
      parent === undefined ? undefined : byKey.get(hostKey(current.code, parent, object));
    if (above === undefined || !saysTheSame(above, current)) return host;
    host = above;
    current = above;
  }
}

/**
 * Folds the findings of partitions into the findings of their partitioned table: a partition's
 * finding that only repeats its partitioned table's is dropped from the list, and the table's
 * finding lists the partition in `partitions` and takes in its changes.
 *
 * PostgreSQL makes these changes on every partition: a partition cannot drop, retype or rename a
 * column it inherits, nor drop or rename an inherited check, and `DROP TABLE` takes every
 * partition with it (measured on PostgreSQL 15 to 18, as of 2026-12-18). So the diff holds one
 * change for the table and one for each partition, and each would be told on its own.
 *
 * - A `table-dropped` finding folds into the finding of the table its table was a partition of,
 * when that is dropped too, the topmost one at any depth; the dropped table's own `kind` is not
 * compared.
 * - Any other finding about a column, constraint or index folds into the finding on the table's
 * steady parent with the same code, the same column, constraint or index, the same severity and
 * the same facts, the topmost one at any depth.
 *
 * What stays its own: a finding that says anything more (another severity or facts, such as a
 * default of its own lost or its own NOT NULL, which makes a type change's `notNull` fact differ),
 * a partition attached, detached or given other bounds in the change (it has no steady parent), a
 * partition dropped alone (its parent is kept), a table that inherits (`INHERITS`) and is no
 * partition, a finding about a table itself but its drop, and an enum finding.
 *
 * @param findings - The findings, in order.
 * @param steadyParent - The table a table stays a partition of through the change.
 * @returns The findings that are not folded, in the order given; each host has `partitions`, every
 * table folded into it sorted by schema then name in byte order, and its own changes followed by
 * the folded findings' changes in the order those findings came.
 */
export function foldPartitions(findings: Finding[], steadyParent: SteadyParent): Finding[] {
  // 1. Each finding that can host or fold, by its key: tables dropped by table, the rest by code,
  // table and object
  const dropped = new Map<string, TableFinding>();
  const byKey = new Map<string, TableBound>();
  for (const finding of findings) {
    if ('enumType' in finding) continue;
    if (finding.code === 'table-dropped' && 'column' in finding) {
      dropped.set(tableKey(finding.table), finding);
      continue;
    }
    const object = objectOf(finding);
    if (object !== undefined) byKey.set(hostKey(finding.code, finding.table, object), finding);
  }

  // 2. The finding each one folds into, when it folds
  const hosts = new Map<Finding, Finding>();
  for (const finding of findings) {
    if ('enumType' in finding) continue;
    if (finding.code === 'table-dropped' && 'column' in finding) {
      const host = dropHostOf(finding, dropped);
      if (host !== undefined) hosts.set(finding, host);
      continue;
    }
    const object = objectOf(finding);
    const host = object === undefined ? undefined : hostOf(finding, object, byKey, steadyParent);
    if (host !== undefined) hosts.set(finding, host);
  }

  // 3. What each host takes in, in the order the folded findings came
  const taken = new Map<Finding, Finding[]>();
  for (const [folded, host] of hosts) taken.set(host, [...(taken.get(host) ?? []), folded]);

  // 4. The findings left, a host with its partitions and the changes of what it took in
  return findings.flatMap((finding) => {
    if (hosts.has(finding)) return [];
    const folded = taken.get(finding);
    if (folded === undefined) return [finding];
    const partitions = new Map<string, TableName>();
    const changes: Change[] = [...finding.changes];
    for (const one of folded) {
      if ('enumType' in one) continue;
      partitions.set(tableKey(one.table), one.table);
      for (const change of one.changes) if (!changes.includes(change)) changes.push(change);
    }
    return [{ ...finding, changes, partitions: [...partitions.values()].sort(byTableName) }];
  });
}
