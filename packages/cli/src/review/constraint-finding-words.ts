// The words for each constraint finding code: one plain sentence for a developer reviewing the
// pull request

import type { ConstraintFinding, ConstraintFindingCode } from '../findings/types.ts';
import { constraintNoun, STORED_CHANGE, storedCauses } from './constraint-words.ts';
import { fact } from './finding-facts.ts';
import { inlineCode } from './inline-code.ts';
import { tableCode } from './names.ts';
import { shownDefinition } from './shown-definition.ts';

// The constraint with its kind's noun and table: "Unique constraint `x` on `t`"
function subject(finding: ConstraintFinding): string {
  const noun = constraintNoun(fact(finding, 'kind'));
  return `${noun} ${inlineCode(finding.constraint)} on ${tableCode(finding.table)}`;
}

// What adding a constraint does, by its kind: how the migration can fail and what waits, as a
// condition, as bfloo sees only the two snapshots and not how the step was written
function addedEffect(finding: ConstraintFinding): string {
  const table = tableCode(finding.table);
  switch (fact(finding, 'kind')) {
    case 'primary-key':
      return `the migration fails if a row holds NULL or two rows share a value. Reads and writes of ${table} wait while its index is built (unless built CONCURRENTLY) and while it is scanned for NULLs (unless already NOT NULL).`;
    case 'unique':
      return `the migration fails if two rows share a value. Unless it was added from an index built CONCURRENTLY, reads and writes of ${table} wait while its index is built.`;
    case 'foreign-key': {
      const referenced = {
        namespace: fact(finding, 'referencesNamespace'),
        name: fact(finding, 'referencesName')
      };
      return `the migration fails if a row points at no row of ${tableCode(referenced)}. Unless it was added NOT VALID and validated after, writes to both tables wait while the rows are checked.`;
    }
    case 'check':
      return `the migration fails if a row breaks it. Unless it was added NOT VALID and validated after, reads and writes of ${table} wait while the rows are checked.`;
    case 'exclusion':
      return `the migration fails if two rows conflict, and reads and writes of ${table} wait while its index is built.`;
    default:
      return 'the migration fails if a row breaks it.';
  }
}

// What adding a constraint over only new columns does: a row can break it only if the migration
// fills them first, but PostgreSQL still scans the table for a foreign key and builds the index of
// a unique constraint
function onNewColumnsEffect(finding: ConstraintFinding): string {
  const table = tableCode(finding.table);
  if (fact(finding, 'kind') === 'foreign-key') {
    return `a row can break it only if the migration fills them first. Unless it was added NOT VALID and validated after, writes to both tables wait while ${table} is scanned.`;
  }
  return `two rows can share a value only if the migration fills them first. Unless it was added from an index built CONCURRENTLY, reads and writes of ${table} wait while its index is built.`;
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

// The sentence of a constraint made again under one name: what is known, then the wait as a
// condition, by kind
function madeAgainUnderOneName(finding: ConstraintFinding): string {
  const table = tableCode(finding.table);
  const first = `${subject(finding)} is made again, the same rule. If the migration dropped and added it,`;
  switch (fact(finding, 'kind')) {
    case 'foreign-key': {
      // The table the key points at, which waits beside the key's own table
      const referenced = {
        namespace: fact(finding, 'referencesNamespace'),
        name: fact(finding, 'referencesName')
      };
      return `${first} writes to ${table} and ${tableCode(referenced)} wait while its rows are checked again.`;
    }
    case 'check':
      return `${first} reads and writes of ${table} wait while its rows are checked again.`;
    default:
      return `${first} reads and writes of ${table} wait while its index is built again.`;
  }
}

// The sentence of a constraint dropped and added again under a new name, as the same rule
function madeAgainRenamed(finding: ConstraintFinding): string {
  // 1. What happened
  const was = fact(finding, 'beforeName');
  const first = `${subject(finding)}, before ${inlineCode(was)}, is dropped and added again under a new name, the same rule.`;

  // 2. What waits, by kind, as a condition: bfloo sees only the two snapshots
  const table = tableCode(finding.table);
  switch (fact(finding, 'kind')) {
    case 'foreign-key': {
      // The table the key points at, which waits beside the key's own table
      const referenced = {
        namespace: fact(finding, 'referencesNamespace'),
        name: fact(finding, 'referencesName')
      };
      return `${first} Unless it was added NOT VALID and validated after, writes to ${table} and ${tableCode(referenced)} wait while its rows are checked again.`;
    }
    case 'check':
      return `${first} Unless it was added NOT VALID and validated after, reads and writes of ${table} wait while its rows are checked again.`;
    case 'exclusion':
      return `${first} Reads and writes of ${table} wait while its index is built again.`;
    default:
      return `${first} Unless it was added from an index built CONCURRENTLY, reads and writes of ${table} wait while its index is built again.`;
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

  // 2. The change, as the two printed forms, or as its cause when they are the same
  const before = fact(finding, 'before');
  const after = fact(finding, 'after');
  if (before !== after) {
    return `${subject(finding)} changes from ${shownDefinition(before)} to ${shownDefinition(after)}: ${effect}.`;
  }
  const fields = fact(finding, 'fields').split(',');
  const causes = storedCauses(fields);
  const cause = causes.length > 0 ? causes.join('; ') : STORED_CHANGE;
  const notValid = validated ? '' : ', and it is NOT VALID';
  return `${subject(finding)} changes, because ${cause}${notValid}: ${effect}.`;
}

// The sentence of a check PostgreSQL re-wrote for its column's new type: the two printed forms, and
// that bfloo cannot tell whether the migration also edited it (as of 2026-11-14)
function retyped(finding: ConstraintFinding): string {
  const before = shownDefinition(fact(finding, 'before'));
  const after = shownDefinition(fact(finding, 'after'));
  return `${subject(finding)} changes from ${before} to ${after}: PostgreSQL re-writes a check when its column's type changes. bfloo cannot tell whether the migration edited it too.`;
}

// The sentence of a constraint whose deferral changed, from the flags before and after, as
// PostgreSQL treats them: only a unique, primary key or exclusion constraint can be the arbiter of
// INSERT ... ON CONFLICT, which refuses a deferrable one in a DO UPDATE or when it names the
// constraint. A record from before the flags were facts holds none, and gets the plain sentence
function deferralChanged(finding: ConstraintFinding): string {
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
    return `${subject(finding)} becomes DEFERRABLE: ${effect}.`;
  }

  // 3. No longer deferrable: it is checked at each statement
  if (wasDeferrable && !deferrable) {
    return `${subject(finding)} is no longer deferrable: a transaction that relied on checking it at commit fails at the statement.`;
  }

  // 4. Still deferrable, with the default moved: where a violation shows up
  if (deferrable && finding.facts.deferredBefore !== deferred) {
    return deferred
      ? `${subject(finding)} is now checked at commit, not at each statement: a violation shows up at commit.`
      : `${subject(finding)} is now checked at each statement, not at commit: a transaction that relied on the later check fails at the statement.`;
  }

  // 5. Facts that say nothing moved (an older record): the two printed forms
  return `${subject(finding)} changes when it is checked, from ${shownDefinition(fact(finding, 'before'))} to ${shownDefinition(fact(finding, 'after'))}.`;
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
    'constraint-validated': (finding) =>
      `${subject(finding)} is validated: the migration fails if a row breaks it.`,
    'constraint-not-valid': (finding) =>
      `${subject(finding)} becomes NOT VALID: the rows already there are no longer known to hold it.`,
    'constraint-made-again': madeAgain,
    'constraint-replaced': replaced,
    'constraint-retyped': retyped,
    'constraint-deferral-changed': deferralChanged,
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
