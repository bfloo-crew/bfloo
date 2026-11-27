// `severityOf`, `severityNamed`, `isFindingCode` and the rules of the severities that depend on a
// fact: the severity of every finding code, written out here once more apart from the table of
// `registry.ts`, so a row of the table changed by mistake is caught

import { describe, expect, test } from 'bun:test';

import { FINDING_CODES } from './codes.fixtures.ts';
import {
  droppedSeverity,
  generatedChangedSeverity,
  isFindingCode,
  madeAgainSeverity,
  replacedColumnSeverity,
  replacedSeverity,
  severityNamed,
  severityOf,
  typeChangedSeverity,
  virtualTypeChangedSeverity
} from './severity.ts';
import type { FindingCode, FindingSeverity } from './types.ts';

// What each code's severity must be. A `Record` over every code, so a code added to the findings
// without a row here is a type error. The codes whose severity comes from their facts are
// `own-rule`: `severityOf` knows none for them and answers `note`
const EXPECTED: Record<FindingCode, FindingSeverity | 'own-rule'> = {
  'table-dropped': 'danger',
  'column-dropped': 'own-rule',
  'column-replaced': 'own-rule',
  'not-null-added': 'danger',
  'not-null-added-not-valid': 'note',
  'not-null-validated': 'warning',
  'type-changed': 'own-rule',
  'type-changed-unknown': 'danger',
  'table-renamed': 'warning',
  'table-moved': 'warning',
  'column-renamed': 'warning',
  'identity-added': 'note',
  'identity-removed': 'note',
  'generated-added': 'note',
  'generated-removed': 'note',
  'generated-changed': 'own-rule',
  'default-removed': 'note',
  'partition-detached': 'warning',
  'partition-attached': 'warning',
  'partition-bound-changed': 'warning',
  'enum-renamed': 'warning',
  'enum-moved': 'warning',
  'enum-label-removed': 'danger',
  'enum-label-renamed': 'warning',
  'enum-labels-reordered': 'note',
  'constraint-added': 'warning',
  'constraint-added-on-new-columns': 'note',
  'constraint-added-not-valid': 'note',
  'constraint-added-not-enforced': 'note',
  'constraint-validated': 'warning',
  'constraint-enforced': 'warning',
  'constraint-not-valid': 'note',
  'constraint-not-enforced': 'note',
  'constraint-replaced': 'own-rule',
  'constraint-retyped': 'note',
  'constraint-deferral-changed': 'note',
  'constraint-made-again': 'own-rule',
  'constraint-removed': 'warning',
  'unique-index-added': 'warning',
  'index-added': 'note',
  'index-invalid': 'warning',
  'unique-index-removed': 'warning',
  'index-removed': 'note',
  'index-replaced': 'own-rule'
};

// Whether text is a code the table holds, which every key of `EXPECTED` is
function isCode(text: string): text is FindingCode {
  return text in EXPECTED;
}

// Each code with the severity `severityOf` must answer: the table's, or the fallback `note` for a
// code whose own rule decides
function rowsOf(): [FindingCode, FindingSeverity][] {
  const rows: [FindingCode, FindingSeverity][] = [];
  for (const [code, expected] of Object.entries(EXPECTED)) {
    if (isCode(code)) rows.push([code, expected === 'own-rule' ? 'note' : expected]);
  }
  return rows;
}

describe('severityOf', () => {
  test.each(rowsOf())('tells the severity of %s', (code, expected) => {
    expect(severityOf(code)).toBe(expected);
  });
});

describe('severityNamed', () => {
  // What a code written as text is: its severity; `type-changed`, `column-dropped` and
  // `column-replaced` a danger whatever the facts (they can be one); the other codes of their own
  // rule a warning or a note
  const canBeDanger = ['type-changed', 'column-dropped', 'column-replaced'];
  const named = Object.entries(EXPECTED).map(
    ([code, expected]): [string, FindingSeverity | 'warning or note'] => [
      code,
      canBeDanger.includes(code) ? 'danger' : expected === 'own-rule' ? 'warning or note' : expected
    ]
  );

  test.each(named)('tells what %s is', (code, expected) => {
    expect(severityNamed(code)).toBe(expected);
  });

  test.each(['', 'nonsense', 'column-droped', 'COLUMN-DROPPED', 'constructor', '__proto__'])(
    'tells that %p is no code',
    (text) => {
      expect(severityNamed(text)).toBeUndefined();
    }
  );
});

describe('FINDING_CODES', () => {
  test('lists exactly the codes this table holds', () => {
    const codes: string[] = [...FINDING_CODES];

    expect(codes.sort()).toEqual(Object.keys(EXPECTED).sort());
  });
});

describe('isFindingCode', () => {
  test.each(FINDING_CODES.map((code) => ({ code })))('is true for $code', ({ code }) => {
    expect(isFindingCode(code)).toBe(true);
  });

  test.each(['', 'nonsense', 'COLUMN-DROPPED', 'constructor', '__proto__', 'toString'])(
    'is false for %p',
    (text) => {
      expect(isFindingCode(text)).toBe(false);
    }
  );
});

describe('typeChangedSeverity', () => {
  test.each([
    { rewrites: true, canLoseData: true, expected: 'danger' },
    { rewrites: false, canLoseData: true, expected: 'danger' },
    { rewrites: true, canLoseData: false, expected: 'warning' },
    { rewrites: false, canLoseData: false, expected: 'note' }
  ])(
    'is a $expected when it rewrites: $rewrites and can lose data: $canLoseData',
    ({ rewrites, canLoseData, expected }) => {
      expect(typeChangedSeverity(rewrites, canLoseData)).toBe(expected);
    }
  );
});

describe('virtualTypeChangedSeverity', () => {
  test('is a warning when a read can fail, and a note when it cannot', () => {
    expect(virtualTypeChangedSeverity(true)).toBe('warning');
    expect(virtualTypeChangedSeverity(false)).toBe('note');
  });
});

describe('droppedSeverity', () => {
  test('is a warning for a virtual column, which stores no data, and a danger for any other', () => {
    expect(droppedSeverity(true)).toBe('warning');
    expect(droppedSeverity(false)).toBe('danger');
  });
});

describe('replacedColumnSeverity', () => {
  test.each([
    { virtual: false, same: false, expected: 'danger' },
    { virtual: false, same: true, expected: 'danger' },
    { virtual: true, same: true, expected: 'note' },
    { virtual: true, same: false, expected: 'warning' }
  ])(
    'is a $expected for a dropped column that was virtual: $virtual, the new one the same: $same',
    ({ virtual, same, expected }) => {
      expect(replacedColumnSeverity(virtual, same)).toBe(expected);
    }
  );
});

describe('generatedChangedSeverity', () => {
  test('is a warning for a column that is NOT NULL, and a note for one that is not', () => {
    expect(generatedChangedSeverity(true)).toBe('warning');
    expect(generatedChangedSeverity(false)).toBe('note');
  });
});

describe('replacedSeverity', () => {
  test('is a warning for a rule that is enforced, and a note for one that is not', () => {
    expect(replacedSeverity(true)).toBe('warning');
    expect(replacedSeverity(false)).toBe('note');
  });
});

describe('madeAgainSeverity', () => {
  test('is a warning for a constraint whose name changed, and a note for one under its name', () => {
    expect(madeAgainSeverity(true)).toBe('warning');
    expect(madeAgainSeverity(false)).toBe('note');
  });
});
