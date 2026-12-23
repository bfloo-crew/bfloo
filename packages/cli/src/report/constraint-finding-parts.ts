// The words of each constraint finding code for a report's rows: what happens to the constraint,
// without its name or its table (the row shows both), its names shown as the given marks show them
// (plain for the terminal's tree, in code spans for the comment). Its full sentence for the record
// is `review/constraint-finding-words.ts`'s

import type { ConstraintFinding, ConstraintFindingCode } from '../findings/types.ts';
import {
  ADDED_NOT_ENFORCED_EFFECT,
  addedEffect,
  deferralRest,
  enforcedRest,
  MADE_AGAIN_UNKNOWN,
  madeAgainRenamedWait,
  madeAgainWait,
  notEnforcedRest,
  notValidRest,
  onNewColumnsEffect,
  replacedRest,
  retypedRest
} from '../review/constraint-finding-words.ts';
import { constraintNoun } from '../review/constraint-words.ts';
import { fact } from '../review/finding-facts.ts';
import type { Marks } from '../review/finding-marks.ts';
import { unstopped } from './plain-marks.ts';

// The constraint's kind as a noun in the middle of a sentence: `unique constraint`, `foreign key`
function noun(finding: ConstraintFinding): string {
  return constraintNoun(fact(finding, 'kind')).toLowerCase();
}

// What a constraint made again says: under one name, what is known and then the wait as a
// condition; under a new name, the earlier name and the wait
function madeAgainPredicate(finding: ConstraintFinding, marks: Marks): string {
  const was = fact(finding, 'beforeName');
  if (was === finding.constraint) {
    return `${noun(finding)} made again, the same rule. ${MADE_AGAIN_UNKNOWN} If it did, ${unstopped(madeAgainWait(finding, marks))}`;
  }
  return `${noun(finding)} dropped and added again under a new name, the same rule (it was ${marks.text(was)}). ${unstopped(madeAgainRenamedWait(finding, marks))}`;
}

// The predicates of the findings about a constraint, one function per code, told with the given
// marks. A `Record` over every code, so a code added to the findings without words here is a type
// error, and a test holds each one's two parts
const CONSTRAINT_PREDICATES: Record<
  ConstraintFindingCode,
  (finding: ConstraintFinding, marks: Marks) => string
> = {
  'constraint-added': (finding, marks) =>
    `${noun(finding)} added: ${unstopped(addedEffect(finding, marks))}`,
  'constraint-added-on-new-columns': (finding, marks) =>
    `${noun(finding)} added over only new columns: ${unstopped(onNewColumnsEffect(finding, marks))}`,
  'constraint-added-not-valid': (finding) =>
    `${noun(finding)} added NOT VALID: inserts and updates are checked, the rows already there are not until it is validated`,
  'constraint-added-not-enforced': (finding) =>
    `${noun(finding)} added NOT ENFORCED: ${ADDED_NOT_ENFORCED_EFFECT}`,
  'constraint-validated': (finding) =>
    `${noun(finding)} validated: the migration fails if a row breaks it`,
  'constraint-enforced': (finding, marks) =>
    `${noun(finding)} ${unstopped(enforcedRest(finding, marks))}`,
  'constraint-not-valid': (finding) => `${noun(finding)} ${unstopped(notValidRest(finding))}`,
  'constraint-not-enforced': (finding, marks) =>
    `${noun(finding)} ${unstopped(notEnforcedRest(finding, marks))}`,
  'constraint-made-again': madeAgainPredicate,
  'constraint-replaced': (finding, marks) =>
    `${noun(finding)} ${unstopped(replacedRest(finding, marks))}`,
  'constraint-retyped': (finding, marks) =>
    `${noun(finding)} ${unstopped(retypedRest(finding, marks))}`,
  'constraint-deferral-changed': (finding, marks) =>
    `${noun(finding)} ${unstopped(deferralRest(finding, marks))}`,
  'constraint-removed': (finding) => `${noun(finding)} removed: the database no longer enforces it`
};

/**
 * Tells what happens to a constraint, as a report's text beside its name.
 *
 * @param finding - The finding.
 * @param marks - How the tables, names and definitions in it are shown: plain for the terminal's
 * tree, in code spans for the comment.
 * @returns The predicate, such as `unique constraint added: the migration fails if ...`, without
 * the constraint's name, its table or a closing stop.
 */
export function constraintPredicate(finding: ConstraintFinding, marks: Marks): string {
  return CONSTRAINT_PREDICATES[finding.code](finding, marks);
}
