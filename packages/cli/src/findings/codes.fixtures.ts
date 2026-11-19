// Test only: every finding code as a list at run time, for severity.unit.spec.ts (a table with a
// row for each code), finding-docs.unit.spec.ts (the anchor of each) and
// findings-docs.unit.spec.ts (a section of the findings page for each)

import type { FindingCode } from './types.ts';

// Every code once. A `Record` over every code, so a code added to `FindingCode` and left out here
// is a type error
const CODES: Record<FindingCode, true> = {
  'table-dropped': true,
  'column-dropped': true,
  'column-replaced': true,
  'not-null-added': true,
  'type-changed': true,
  'type-changed-unknown': true,
  'table-renamed': true,
  'table-moved': true,
  'column-renamed': true,
  'identity-added': true,
  'identity-removed': true,
  'generated-added': true,
  'generated-removed': true,
  'default-removed': true,
  'partition-detached': true,
  'partition-attached': true,
  'partition-bound-changed': true,
  'enum-renamed': true,
  'enum-moved': true,
  'enum-label-removed': true,
  'enum-label-renamed': true,
  'enum-labels-reordered': true,
  'constraint-added': true,
  'constraint-added-on-new-columns': true,
  'constraint-added-not-valid': true,
  'constraint-validated': true,
  'constraint-not-valid': true,
  'constraint-replaced': true,
  'constraint-retyped': true,
  'constraint-deferral-changed': true,
  'constraint-made-again': true,
  'constraint-removed': true,
  'unique-index-added': true,
  'index-added': true,
  'index-invalid': true,
  'unique-index-removed': true,
  'index-removed': true,
  'index-replaced': true
};

// Whether a key of `CODES` is a code: narrows `Object.keys`' strings without a cast
function isFindingCode(key: string): key is FindingCode {
  return key in CODES;
}

/** Every finding code, once, in the order `FindingCode` lists its groups. */
export const FINDING_CODES: readonly FindingCode[] = Object.keys(CODES).filter(isFindingCode);
