// The words for each constraint finding code: one plain sentence for a developer reviewing the
// pull request

import type { ConstraintFinding, ConstraintFindingCode } from '../findings/types.ts';
import { constraintNoun, STORED_CHANGE, storedCauses } from './constraint-words.ts';
import { fact } from './finding-facts.ts';
import { CODE_MARKS, type Marks } from './finding-marks.ts';
import { inlineCode } from './inline-code.ts';
import { tableCode } from './names.ts';

// The constraint with its kind's noun and table: "Unique constraint `x` on `t`"
function subject(finding: ConstraintFinding): string {
  const noun = constraintNoun(fact(finding, 'kind'));
  return `${noun} ${inlineCode(finding.constraint)} on ${tableCode(finding.table)}`;
}

// The table a foreign key points at, from the finding's facts
function referencedOf(finding: ConstraintFinding): { namespace: string; name: string } {
  return {
    namespace: fact(finding, 'referencesNamespace'),
    name: fact(finding, 'referencesName')
  };
}

/**
 * What adding a constraint does, by its kind: how the migration can fail and what waits, as a
 * condition, as bfloo sees only the two snapshots and not how the step was written. The effect of
 * the sentence of `constraint-added` and of its row in the tree.
 *
 * @param finding - A `constraint-added` finding.
 * @param marks - How a table is shown: in a code span for the sentence, as text for the tree.
 * @returns The effect, ended with its stop.
 */
export function addedEffect(finding: ConstraintFinding, marks: Marks = CODE_MARKS): string {
  const table = marks.table(finding.table);
  switch (fact(finding, 'kind')) {
    case 'primary-key':
      return `the migration fails if a row holds NULL or two rows share a value. If it was not added from an index built CONCURRENTLY, reads and writes of ${table} wait until its index is built. If the columns were not already NOT NULL, reads and writes also wait while the table is scanned for NULLs.`;
    case 'unique':
      return `the migration fails if two rows share a value. If it was not added from an index built CONCURRENTLY, reads and writes of ${table} wait until its index is built.`;
    case 'foreign-key':
      return `the migration fails if a row points at no row of ${marks.table(referencedOf(finding))}. Unless it was added NOT VALID and validated after, writes to both tables wait while the rows are checked.`;
    case 'check':
      return `the migration fails if a row breaks it. Unless it was added NOT VALID and validated after, reads and writes of ${table} wait while the rows are checked.`;
    case 'exclusion':
      return `the migration fails if two rows conflict, and reads and writes of ${table} wait while its index is built.`;
    default:
      return 'the migration fails if a row breaks it.';
  }
}

/**
 * What adding a constraint over only new columns does: a row can break it only if the migration
 * fills them first, but PostgreSQL still scans the table for a foreign key and builds the index of
 * a unique constraint. The effect of the sentence of `constraint-added-on-new-columns` and of its
 * row in the tree.
 *
 * @param finding - A `constraint-added-on-new-columns` finding.
 * @param marks - How a table is shown.
 * @returns The effect, ended with its stop.
 */
export function onNewColumnsEffect(finding: ConstraintFinding, marks: Marks = CODE_MARKS): string {
  const table = marks.table(finding.table);
  if (fact(finding, 'kind') === 'foreign-key') {
    return `a row can break it only if the migration fills them first. Unless it was added NOT VALID and validated after, writes to both tables wait while ${table} is scanned.`;
  }
  return `two rows can share a value only if the migration fills them first. If it was not added from an index built CONCURRENTLY, reads and writes of ${table} wait until its index is built.`;
}

// The sentence of a constraint made again as the same rule: the migration cannot fail on a row,
// but PostgreSQL checks the rows or builds the index again while the table waits. Under two names
// the migration surely dropped and added it, and the sentence says the earlier name. Under one
// the snapshots cannot tell that from PostgreSQL making it again by itself when a column it
// covers is set to the type it has, with no wait (as of 2026-11-13): the wait is a condition
function madeAgain(finding: ConstraintFinding): string {
  const was = fact(finding, 'beforeName');
  return was === finding.constraint ? madeAgainUnderOneName(finding) : madeAgainRenamed(finding);
}

/**
 * What a constraint made again under one name says of what it cannot know: the two schemas cannot
 * show whether the migration dropped and added it, or PostgreSQL made it again by itself, so the
 * wait that follows is a condition (as of 2026-12-23). It comes after "made again, the same rule."
 * in the sentence of `constraint-made-again` and in its row in the tree.
 */
export const MADE_AGAIN_UNKNOWN =
  'The two schemas cannot show whether the migration dropped and added it.';

/**
 * What waits while a constraint made again under one name is checked or built again, by kind, as a
 * condition ("If it did", after `MADE_AGAIN_UNKNOWN`). It follows that condition in the sentence
 * of `constraint-made-again` and in its row in the tree.
 *
 * @param finding - A `constraint-made-again` finding whose name did not change.
 * @param marks - How a table is shown.
 * @returns What waits, ended with its stop.
 */
export function madeAgainWait(finding: ConstraintFinding, marks: Marks = CODE_MARKS): string {
  const table = marks.table(finding.table);
  switch (fact(finding, 'kind')) {
    case 'foreign-key':
      // The table the key points at waits beside the key's own table
      return `writes to ${table} and ${marks.table(referencedOf(finding))} wait while its rows are checked again.`;
    case 'check':
      return `reads and writes of ${table} wait while its rows are checked again.`;
    default:
      return `reads and writes of ${table} wait while its index is built again.`;
  }
}

// The sentence of a constraint made again under one name: what is known, then the wait
function madeAgainUnderOneName(finding: ConstraintFinding): string {
  const first = `${subject(finding)} is made again, the same rule. ${MADE_AGAIN_UNKNOWN} If it did,`;
  return `${first} ${madeAgainWait(finding)}`;
}

/**
 * What waits while a constraint dropped and added again under a new name is checked or built
 * again, by kind, as a condition: bfloo sees only the two snapshots. It follows "dropped and added
 * again under a new name, the same rule" in the sentence of `constraint-made-again` and in its row
 * in the tree.
 *
 * @param finding - A `constraint-made-again` finding whose name changed.
 * @param marks - How a table is shown.
 * @returns What waits, as a sentence with its stop.
 */
export function madeAgainRenamedWait(
  finding: ConstraintFinding,
  marks: Marks = CODE_MARKS
): string {
  const table = marks.table(finding.table);
  switch (fact(finding, 'kind')) {
    case 'foreign-key':
      // The table the key points at waits beside the key's own table
      return `Unless it was added NOT VALID and validated after, writes to ${table} and ${marks.table(referencedOf(finding))} wait while its rows are checked again.`;
    case 'check':
      return `Unless it was added NOT VALID and validated after, reads and writes of ${table} wait while its rows are checked again.`;
    case 'exclusion':
      return `Reads and writes of ${table} wait while its index is built again.`;
    default:
      return `If it was not added from an index built CONCURRENTLY, reads and writes of ${table} wait until its index is built again.`;
  }
}

// The sentence of a constraint dropped and added again under a new name, as the same rule
function madeAgainRenamed(finding: ConstraintFinding): string {
  const was = fact(finding, 'beforeName');
  const first = `${subject(finding)}, before ${inlineCode(was)}, is dropped and added again under a new name, the same rule.`;
  return `${first} ${madeAgainRenamedWait(finding)}`;
}

/**
 * What a constraint that is added NOT ENFORCED does, as measured on PostgreSQL 18: the part after
 * the colon of the sentence of `constraint-added-not-enforced` and of its row in the tree.
 */
export const ADDED_NOT_ENFORCED_EFFECT = 'no row, new or old, is checked against it';

/**
 * What a constraint made NOT ENFORCED says after its name, and for a foreign key the locks the
 * `ALTER CONSTRAINT` takes, as measured on PostgreSQL 18 (ACCESS EXCLUSIVE on both tables, with no
 * scan), told only as a condition ("If written as ALTER CONSTRAINT"): bfloo sees two snapshots, so
 * a key dropped and added again under its name reaches the same finding with other locks. It
 * follows the constraint in the sentence of `constraint-not-enforced` and in its row in the tree.
 *
 * @param finding - A `constraint-not-enforced` finding.
 * @param marks - How a table is shown: in a code span for the sentence, as text for the tree.
 * @returns What happens to the constraint, ended with its stop.
 */
export function notEnforcedRest(finding: ConstraintFinding, marks: Marks = CODE_MARKS): string {
  const first = 'becomes NOT ENFORCED: the database no longer checks any row against it.';
  if (fact(finding, 'kind') !== 'foreign-key') return first;
  const both = `${marks.table(finding.table)} and ${marks.table(referencedOf(finding))}`;
  return `${first} If written as ALTER CONSTRAINT, it takes ACCESS EXCLUSIVE on both ${both} for a moment, with no scan.`;
}

/**
 * What a constraint that goes from NOT ENFORCED to enforced says after its name, and for a foreign
 * key the locks of the `ALTER CONSTRAINT` while it checks, as measured on PostgreSQL 18, told only
 * as a condition ("If written as ALTER CONSTRAINT"): a key dropped and added again under its name
 * reaches the same finding with other locks. It follows the constraint in the sentence of
 * `constraint-enforced` and in its row in the tree.
 *
 * @param finding - A `constraint-enforced` finding.
 * @param marks - How a table is shown.
 * @returns What happens to the constraint, ended with its stop.
 */
export function enforcedRest(finding: ConstraintFinding, marks: Marks = CODE_MARKS): string {
  const first =
    'is enforced again: PostgreSQL checks every row, and the migration fails if one breaks it.';
  if (fact(finding, 'kind') !== 'foreign-key') return first;
  const table = marks.table(finding.table);
  const both = `${table} and ${marks.table(referencedOf(finding))}`;
  return `${first} If written as ALTER CONSTRAINT, it takes SHARE ROW EXCLUSIVE on both ${both} while it checks, and ACCESS EXCLUSIVE on ${table}, which holds the key.`;
}

/**
 * What a constraint that becomes NOT VALID says after its name. One that was NOT ENFORCED and is
 * dropped and added again NOT VALID is checked against new rows again, which it was not before. It
 * follows the constraint in the sentence of `constraint-not-valid` and in its row in the tree.
 *
 * @param finding - A `constraint-not-valid` finding.
 * @returns What happens to the constraint, ended with its stop.
 */
export function notValidRest(finding: ConstraintFinding): string {
  if (finding.facts.wasNotEnforced === true) {
    return 'is enforced again, but NOT VALID: new rows are checked again, and the rows already there are not.';
  }
  return 'becomes NOT VALID: the rows already there are no longer known to hold it.';
}

/**
 * What a constraint replaced by another rule says after its name: the definition before and after;
 * where those print the same (a column or table made again under its name) the cause the change's
 * line names. A rule that is NOT VALID checks no row already there, and one that is NOT ENFORCED
 * checks no row at all. It follows the constraint in the sentence of `constraint-replaced` and in
 * its row in the tree.
 *
 * @param finding - A `constraint-replaced` finding.
 * @param marks - How a definition is shown.
 * @returns What happens to the constraint, ended with its stop.
 */
export function replacedRest(finding: ConstraintFinding, marks: Marks = CODE_MARKS): string {
  // 1. What the migration does to the rows, and the state of the new rule if it checks none of
  // them (a record from before `enforced` was a fact has none, and is enforced)
  const validated = finding.facts.validated === true;
  const unenforced = finding.facts.enforced === false;
  let effect = 'the migration fails if a row breaks the new rule';
  let state = '';
  if (unenforced) {
    effect = 'no row, new or old, is checked against the new rule';
    state = ', and it is NOT ENFORCED';
  } else if (!validated) {
    effect = 'the rows already there are not checked against the new rule';
    state = ', and it is NOT VALID';
  }

  // 2. The change, as the two printed forms, or as its cause when they are the same
  const before = fact(finding, 'before');
  const after = fact(finding, 'after');
  if (before !== after) {
    return `changes from ${marks.definition(before)} to ${marks.definition(after)}: ${effect}.`;
  }
  const fields = fact(finding, 'fields').split(',');
  const causes = storedCauses(fields);
  const cause = causes.length > 0 ? causes.join('; ') : STORED_CHANGE;
  return `changes, because ${cause}${state}: ${effect}.`;
}

/**
 * What a check PostgreSQL re-wrote for its column's new type says after its name: the two printed
 * forms, and that bfloo cannot tell whether the migration also edited it (as of 2026-11-14).
 *
 * @param finding - A `constraint-retyped` finding.
 * @param marks - How a definition is shown.
 * @returns What happens to the constraint, ended with its stop.
 */
export function retypedRest(finding: ConstraintFinding, marks: Marks = CODE_MARKS): string {
  const before = marks.definition(fact(finding, 'before'));
  const after = marks.definition(fact(finding, 'after'));
  return `changes from ${before} to ${after}: PostgreSQL re-writes a check when its column's type changes. bfloo cannot tell whether the migration edited it too.`;
}

/**
 * What a constraint whose deferral changed says after its name, from the flags before and after,
 * as PostgreSQL treats them: only a unique, primary key or exclusion constraint can be the arbiter
 * of INSERT ... ON CONFLICT, which refuses a deferrable one in a DO UPDATE or when it names the
 * constraint. A record from before the flags were facts holds none, and gets the plain words.
 *
 * @param finding - A `constraint-deferral-changed` finding.
 * @param marks - How a definition is shown.
 * @returns What happens to the constraint, ended with its stop.
 */
export function deferralRest(finding: ConstraintFinding, marks: Marks = CODE_MARKS): string {
  // 1. The flags before and after, and whether the kind can be an ON CONFLICT arbiter
  const wasDeferrable = finding.facts.deferrableBefore === true;
  const deferrable = finding.facts.deferrableAfter === true;
  const deferred = finding.facts.deferredAfter === true;
  const arbiter = ['unique', 'primary-key', 'exclusion'].includes(fact(finding, 'kind'));

  // 2. Made deferrable: the check can move to commit, and an arbiter loses its use in ON CONFLICT
  if (deferrable && !wasDeferrable) {
    const effect = arbiter
      ? 'it can be checked at commit, and INSERT ... ON CONFLICT DO UPDATE, or one naming it, fails'
      : 'it can be checked at commit, not at each statement';
    return `becomes DEFERRABLE: ${effect}.`;
  }

  // 3. No longer deferrable: it is checked at each statement
  if (wasDeferrable && !deferrable) {
    return 'is no longer deferrable: a transaction that relied on checking it at commit fails at the statement.';
  }

  // 4. Still deferrable, with the default moved: where a violation shows up
  if (deferrable && finding.facts.deferredBefore !== deferred) {
    return deferred
      ? 'is now checked at commit, not at each statement: a violation shows up at commit.'
      : 'is now checked at each statement, not at commit: a transaction that relied on the later check fails at the statement.';
  }

  // 5. Facts that say nothing moved (an older record): the two printed forms
  return `changes when it is checked, from ${marks.definition(fact(finding, 'before'))} to ${marks.definition(fact(finding, 'after'))}.`;
}

// The sentences of the findings about a constraint, one function per code. A `Record` over every
// code, so a code added to the findings without words here is a type error, and a test holds each
// one's sentence
const CONSTRAINT_SENTENCES: Record<ConstraintFindingCode, (finding: ConstraintFinding) => string> =
  {
    'constraint-added': (finding) => `${subject(finding)} is added: ${addedEffect(finding)}`,
    'constraint-added-on-new-columns': (finding) =>
      `${subject(finding)} is added over only new columns: ${onNewColumnsEffect(finding)}`,
    'constraint-added-not-valid': (finding) =>
      `${subject(finding)} is added NOT VALID: inserts and updates are checked, the rows already there are not until it is validated.`,
    'constraint-added-not-enforced': (finding) =>
      `${subject(finding)} is added NOT ENFORCED: ${ADDED_NOT_ENFORCED_EFFECT}.`,
    'constraint-validated': (finding) =>
      `${subject(finding)} is validated: the migration fails if a row breaks it.`,
    'constraint-enforced': (finding) => `${subject(finding)} ${enforcedRest(finding)}`,
    'constraint-not-valid': (finding) => `${subject(finding)} ${notValidRest(finding)}`,
    'constraint-not-enforced': (finding) => `${subject(finding)} ${notEnforcedRest(finding)}`,
    'constraint-made-again': madeAgain,
    'constraint-replaced': (finding) => `${subject(finding)} ${replacedRest(finding)}`,
    'constraint-retyped': (finding) => `${subject(finding)} ${retypedRest(finding)}`,
    'constraint-deferral-changed': (finding) => `${subject(finding)} ${deferralRest(finding)}`,
    'constraint-removed': (finding) =>
      `${subject(finding)} is removed: the database no longer enforces it.`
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
