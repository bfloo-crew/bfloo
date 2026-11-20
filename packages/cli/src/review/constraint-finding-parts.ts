// The words of each constraint finding code for the terminal's tree: what happens to the
// constraint, without its name or its table (the tree shows both) and without a Markdown code
// span. Its full sentence for the record and the comment is `constraint-finding-words.ts`'s

import type { ConstraintFinding, ConstraintFindingCode } from '../findings/types.ts';
import {
  addedEffect,
  deferralRest,
  madeAgainRenamedWait,
  madeAgainWait,
  onNewColumnsEffect,
  replacedRest,
  retypedRest
} from './constraint-finding-words.ts';
import { constraintNoun } from './constraint-words.ts';
import { fact } from './finding-facts.ts';
import { PLAIN_MARKS, unstopped } from './finding-marks.ts';

// The constraint's kind as a noun in the middle of a sentence: `unique constraint`, `foreign key`
function noun(finding: ConstraintFinding): string {
  return constraintNoun(fact(finding, 'kind')).toLowerCase();
}

// What a constraint made again says: under one name, what is known and then the wait as a
// condition; under a new name, the earlier name and the wait
function madeAgainPredicate(finding: ConstraintFinding): string {
  const was = fact(finding, 'beforeName');
  if (was === finding.constraint) {
    return `${noun(finding)} made again, the same rule. If the migration dropped and added it, ${unstopped(madeAgainWait(finding, PLAIN_MARKS))}`;
  }
  return `${noun(finding)} dropped and added again under a new name, the same rule (it was ${was}). ${unstopped(madeAgainRenamedWait(finding, PLAIN_MARKS))}`;
}

// The predicates of the findings about a constraint, one function per code. A `Record` over every
// code, so a code added to the findings without words here is a type error, and a test holds each
// one's two parts
const CONSTRAINT_PREDICATES: Record<ConstraintFindingCode, (finding: ConstraintFinding) => string> =
  {
    'constraint-added': (finding) =>
      `${noun(finding)} added: ${unstopped(addedEffect(finding, PLAIN_MARKS))}`,
    'constraint-added-on-new-columns': (finding) =>
      `${noun(finding)} added over only new columns: ${unstopped(onNewColumnsEffect(finding, PLAIN_MARKS))}`,
    'constraint-added-not-valid': (finding) =>
      `${noun(finding)} added NOT VALID: inserts and updates are checked, the rows already there are not until it is validated`,
    'constraint-validated': (finding) =>
      `${noun(finding)} validated: the migration fails if a row breaks it`,
    'constraint-not-valid': (finding) =>
      `${noun(finding)} becomes NOT VALID: the rows already there are no longer known to hold it`,
    'constraint-made-again': madeAgainPredicate,
    'constraint-replaced': (finding) =>
      `${noun(finding)} ${unstopped(replacedRest(finding, PLAIN_MARKS))}`,
    'constraint-retyped': (finding) =>
      `${noun(finding)} ${unstopped(retypedRest(finding, PLAIN_MARKS))}`,
    'constraint-deferral-changed': (finding) =>
      `${noun(finding)} ${unstopped(deferralRest(finding, PLAIN_MARKS))}`,
    'constraint-removed': (finding) =>
      `${noun(finding)} removed: the database no longer enforces it`
  };

/**
 * Tells what happens to a constraint, as the tree's text under its name.
 *
 * @param finding - The finding.
 * @returns The predicate, such as `unique constraint added: the migration fails if ...`, without
 * the constraint's name, its table or a closing stop.
 */
export function constraintPredicate(finding: ConstraintFinding): string {
  return CONSTRAINT_PREDICATES[finding.code](finding);
}
