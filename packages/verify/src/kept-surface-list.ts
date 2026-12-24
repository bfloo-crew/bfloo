// The names a `0.x` release keeps, committed (manual/cli/versioning.md): the exit codes, the GitHub Action's inputs and outputs, and the fields of the review and gate records.
// kept-surface.integration.spec.ts holds it to the code and the changelog: a name the code has
// and this list lacks is added here (an addition is allowed), and one this list has and the code
// lacks is taken off here only in a commit whose changelog section says it was removed or renamed

import type { KeptNames } from './kept-surface.ts';

/**
 * The exit codes the CLI keeps, each with a name: the codes of a run's outcome (`4` is a run of
 * `review` or `gate` that could not be made) and the codes a shell gives the three signals. The
 * names 0 to 4 are labels for the sentences only; the signal names are checked against the code.
 */
export const KEPT_EXIT_CODES: readonly (readonly [number, string])[] = [
  [0, 'done'],
  [1, 'no'],
  [2, 'wrong-call'],
  [3, 'crash'],
  [4, 'could-not-be-made'],
  [129, 'SIGHUP'],
  [130, 'SIGINT'],
  [143, 'SIGTERM']
];

// The fields both records have, as paths: a dot goes inside an object, `[]` is each item of a list
const SHARED_FIELDS = [
  'bfloo_version',
  'changes',
  'changes[].column',
  'changes[].column.name',
  'changes[].table',
  'changes[].table.name',
  'changes[].table.namespace',
  'changes[].type',
  'checked',
  'checked[]',
  'counts',
  'counts.accepted',
  'counts.danger',
  'counts.note',
  'counts.warning',
  'database',
  'engine_version',
  'findings',
  'findings[].accepted',
  'findings[].accepted.by',
  'findings[].accepted.entry',
  'findings[].accepted.entry.line',
  'findings[].accepted.entry.new',
  'findings[].accepted.entry.path',
  'findings[].accepted.entry.reason',
  'findings[].accepted.match',
  'findings[].changes',
  'findings[].code',
  'findings[].column',
  'findings[].constraint',
  'findings[].docs',
  'findings[].enum_type',
  'findings[].enum_type.name',
  'findings[].enum_type.namespace',
  'findings[].facts',
  'findings[].index',
  'findings[].partitions',
  'findings[].partitions[].name',
  'findings[].partitions[].namespace',
  'findings[].sentence',
  'findings[].severity',
  'findings[].table',
  'findings[].table.name',
  'findings[].table.namespace',
  'format_version',
  'head',
  'head.commit',
  'head.ref',
  'left_out',
  'left_out[].extension',
  'left_out[].name',
  'left_out[].namespace',
  'left_out[].tool',
  'left_out[].why',
  'not_checked',
  'not_checked[]',
  'outcome',
  'references',
  'references[].added',
  'references[].from',
  'references[].from.columns',
  'references[].from.columns[]',
  'references[].from.name',
  'references[].from.schema',
  'references[].from.table',
  'references[].kind',
  'references[].target',
  'references[].target.name',
  'references[].target.name[]',
  'references[].target.schema',
  'run',
  'run.base_taken_as_empty',
  'run.database',
  'run.image',
  'run.image.digest',
  'run.image.from',
  'run.image.name',
  'run.major_from',
  'run.migration_files_changed',
  'run.migrations_edited',
  'run.migrations_removed',
  'run.submodules_moved',
  'schemas',
  'schemas.compared',
  'schemas.compared[]',
  'schemas.not_compared',
  'schemas.not_found',
  'submodules'
];

// What only the review record has: the pull request's base, in place of the gate's `deployed`, and
// the schemas it took off the config's list (as of 2026-12-24)
const REVIEW_ONLY_FIELDS = [
  'base',
  'base.commit',
  'base.ref',
  'schemas.removed',
  'schemas.removed[]'
];

// What only the gate record has: the commit deployed, the target's environment, the drift, the
// entry's own `from` of a danger accepted by its final type, which only the gate does, and what the
// gate counted of the target for each finding (`rows`, with its nine fields; as of 2026-12-20)
const GATE_ONLY_FIELDS = [
  'deployed',
  'deployed.commit',
  'deployed.ref',
  'drift',
  'drift[].column',
  'drift[].column.name',
  'drift[].differences',
  'drift[].differences[].after',
  'drift[].differences[].before',
  'drift[].differences[].kind',
  'drift[].differences[].part',
  'drift[].table',
  'drift[].table.name',
  'drift[].table.namespace',
  'drift[].type',
  'environment',
  'findings[].accepted.entry.from',
  'findings[].rows',
  'findings[].rows.changed',
  'findings[].rows.count',
  'findings[].rows.counted',
  'findings[].rows.name_in_target',
  'findings[].rows.not_counted',
  'findings[].rows.query',
  'findings[].rows.sequence_value',
  'findings[].rows.table_rows',
  'findings[].rows.values'
];

/**
 * Everything a `0.x` release keeps, by group: the exit codes as text, the Action's inputs and
 * outputs (action.yml), and the fields of the review and gate records as paths. A field of a
 * change beyond its `type` and the names of its table and column, and the keys of a finding's
 * `facts`, are not here: the manual does not promise them.
 */
export const KEPT_SURFACE: KeptNames = {
  'exit codes': KEPT_EXIT_CODES.map(([code]) => String(code)),
  'action inputs': [
    'migrate',
    'install',
    'url-variable',
    'time-limit',
    'base',
    'head',
    'working-directory',
    'comment',
    'engine-image',
    'engine-version',
    'database',
    'github-token'
  ],
  'action outputs': ['outcome', 'record'],
  'review record fields': [...SHARED_FIELDS, ...REVIEW_ONLY_FIELDS],
  'gate record fields': [...SHARED_FIELDS, ...GATE_ONLY_FIELDS]
};
