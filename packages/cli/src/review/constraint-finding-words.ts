// The words for each constraint finding code: one plain sentence for a developer reviewing the
// pull request

import type { ConstraintFinding, ConstraintFindingCode } from '../findings/types.ts';
import { constraintNoun, STORED_CHANGE, storedCauses } from './constraint-words.ts';
import { fact, factCode } from './finding-facts.ts';
import { inlineCode } from './inline-code.ts';
import { tableCode } from './names.ts';
import { shownDefinition } from './shown-definition.ts';

// The constraint with its kind's noun and table: "Unique constraint `x` on `t`"
function subject(finding: ConstraintFinding): string {
  const noun = constraintNoun(fact(finding, 'kind'));
  return `${noun} ${inlineCode(finding.constraint)} on ${tableCode(finding.table)}`;
}

// What to do for an index built on a partitioned table, which PostgreSQL 16 refuses to build
// CONCURRENTLY on the parent (as of 2026-11-13)
const PARTITIONED_INDEX =
  '(on a partitioned table, build the index on each partition CONCURRENTLY and attach them; CONCURRENTLY is refused on the parent)';

// What adding a constraint does, by its kind: how the migration can fail and what is locked, with
// the way to do it safely where PostgreSQL has one (checked against PostgreSQL 16's ALTER TABLE
// page, as of 2026-11-13). bfloo sees only the two snapshots, so each lock is told as something
// that happens unless the migration took the safer way in this pull request
function addedEffect(finding: ConstraintFinding): string {
  switch (fact(finding, 'kind')) {
    case 'primary-key':
      return `the migration fails if a row holds NULL in it or two rows share a value. Unless an existing unique index is used (ADD CONSTRAINT ... USING INDEX), reads and writes of the table wait while its index is built and, unless the columns are already NOT NULL, while it is scanned for NULL; building the index CONCURRENTLY first avoids the first wait. Safer: where a column is not yet NOT NULL, ADD CONSTRAINT ... CHECK (col IS NOT NULL) NOT VALID, VALIDATE CONSTRAINT, SET NOT NULL (which skips the scan once a valid CHECK proves it), then drop the CHECK; then CREATE UNIQUE INDEX CONCURRENTLY, then ADD CONSTRAINT ... PRIMARY KEY USING INDEX ${PARTITIONED_INDEX}.`;
    case 'unique':
      return `the migration fails if two rows share a value. Unless an existing unique index is used (ADD CONSTRAINT ... USING INDEX), reads and writes of the table wait while its index is built; building it CONCURRENTLY first avoids that. Safer: CREATE UNIQUE INDEX CONCURRENTLY, then ADD CONSTRAINT ... UNIQUE USING INDEX ${PARTITIONED_INDEX}.`;
    case 'foreign-key': {
      const referenced = {
        namespace: fact(finding, 'referencesNamespace'),
        name: fact(finding, 'referencesName')
      };
      return `the migration fails if a row points at no row of ${tableCode(referenced)}. Unless it was added NOT VALID and validated in this pull request, writes to both tables wait while the rows are checked. Safer: add it NOT VALID, then VALIDATE CONSTRAINT (PostgreSQL 16 does not allow NOT VALID for a foreign key on a partitioned table).`;
    }
    case 'check':
      return 'the migration fails if a row breaks it. Unless it was added NOT VALID and validated in this pull request, reads and writes of the table wait while the rows are checked. Safer: add it NOT VALID, then VALIDATE CONSTRAINT.';
    case 'exclusion':
      return 'the migration fails if two rows conflict, and reads and writes of the table wait while its index is built.';
    default:
      return 'the migration fails if a row breaks it.';
  }
}

// The sentence of a constraint replaced by another rule. It shows the definition before and after;
// where those print the same (a column or table made again under its name) it names the cause the
// change's line names. A rule that is NOT VALID checks no row already there
function replaced(finding: ConstraintFinding): string {
  // 1. What the migration does to the rows
  const validated = finding.facts.validated === true;
  const effect = validated
    ? 'the migration fails if a row breaks the new rule'
    : 'the rows already there are not checked against the new rule';

  // 2. The way out, where PostgreSQL has one: a check or foreign key checked against the rows can
  // be added NOT VALID and validated later
  const kind = fact(finding, 'kind');
  const hasWayOut = validated && (kind === 'check' || kind === 'foreign-key');
  const safer = hasWayOut ? ' Safer: add the new rule NOT VALID, then VALIDATE CONSTRAINT.' : '';

  // 3. The change, as the two printed forms, or as its cause when they are the same
  const before = fact(finding, 'before');
  const after = fact(finding, 'after');
  if (before !== after) {
    return `${subject(finding)} changes from ${shownDefinition(before)} to ${shownDefinition(after)}: ${effect}.${safer}`;
  }
  const fields = fact(finding, 'fields').split(',');
  const causes = storedCauses(fields);
  const cause = causes.length > 0 ? causes.join('; ') : STORED_CHANGE;
  const notValid = validated ? '' : ', and it is NOT VALID';
  return `${subject(finding)} changes, because ${cause}${notValid}: ${effect}.${safer}`;
}

// The sentences of the findings about a constraint, one function per code. A `Record` over every
// code, so a code added to the findings without words here is a type error, and a test holds each
// one's sentence
const CONSTRAINT_SENTENCES: Record<ConstraintFindingCode, (finding: ConstraintFinding) => string> =
  {
    'constraint-added': (finding) => `${subject(finding)} is added: ${addedEffect(finding)}`,
    'constraint-added-not-valid': (finding) =>
      `${subject(finding)} is added NOT VALID: new rows are checked, the rows already there are not until it is validated.`,
    'constraint-validated': (finding) =>
      `${subject(finding)} is validated: the migration fails if a row breaks it. With VALIDATE CONSTRAINT, reads and writes go on while the rows are checked; if it was dropped and added again validated, writes wait.`,
    'constraint-not-valid': (finding) =>
      `${subject(finding)} becomes NOT VALID: the rows already there are no longer known to hold it.`,
    'constraint-replaced': replaced,
    'constraint-removed': (finding) =>
      `${subject(finding)} is removed: the database no longer enforces it.`,
    'constraint-renamed': (finding) =>
      `Constraint ${factCode(finding, 'before')} on ${tableCode(finding.table)} is renamed to ${factCode(finding, 'after')}: SQL that names it, such as ON CONFLICT ON CONSTRAINT, fails.`
  };

/**
 * Tells a constraint finding as a sentence.
 *
 * @param finding - The finding.
 * @returns The sentence, ended with its stop, on one line.
 */
export function constraintFindingSentence(finding: ConstraintFinding): string {
  return CONSTRAINT_SENTENCES[finding.code](finding);
}
