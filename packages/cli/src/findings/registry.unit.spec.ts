// The table of every finding code (`FINDINGS`): each code once, the seven dangers exactly, every
// row about the kind of finding its code is built as, and a rule for every row whose severity
// depends on the facts

import { describe, expect, test } from 'bun:test';

import { FINDING_CODES } from './codes.fixtures.ts';
import { FINDINGS } from './registry.ts';
import {
  droppedSeverity,
  generatedChangedSeverity,
  madeAgainSeverity,
  replacedColumnSeverity,
  replacedSeverity,
  typeChangedSeverity,
  virtualTypeChangedSeverity
} from './severity.ts';
import type { DependentCode, FindingSeverity } from './types.ts';

// The rule of each code whose severity depends on the facts, with a fact that gives each severity
// it can have there: a `Record` over `DependentCode`, so a row of the table that says `depends`
// without a rule here is a type error
const RULES: Record<DependentCode, [FindingSeverity, () => FindingSeverity][]> = {
  'type-changed': [
    ['danger', () => typeChangedSeverity(true, true)],
    ['danger', () => typeChangedSeverity(false, true)],
    ['warning', () => typeChangedSeverity(true, false)],
    ['note', () => typeChangedSeverity(false, false)],
    ['warning', () => virtualTypeChangedSeverity(true)],
    ['note', () => virtualTypeChangedSeverity(false)]
  ],
  'column-dropped': [
    ['danger', () => droppedSeverity(false)],
    ['warning', () => droppedSeverity(true)]
  ],
  'column-replaced': [
    ['danger', () => replacedColumnSeverity(false, false)],
    ['warning', () => replacedColumnSeverity(true, false)],
    ['note', () => replacedColumnSeverity(true, true)]
  ],
  'generated-changed': [
    ['warning', () => generatedChangedSeverity(true)],
    ['note', () => generatedChangedSeverity(false)]
  ],
  'constraint-replaced': [
    ['warning', () => replacedSeverity(true)],
    ['note', () => replacedSeverity(false)]
  ],
  'index-replaced': [
    ['warning', () => replacedSeverity(true)],
    ['note', () => replacedSeverity(false)]
  ],
  'constraint-made-again': [
    ['warning', () => madeAgainSeverity(true)],
    ['note', () => madeAgainSeverity(false)]
  ]
};

// The codes the table says depend on the facts, as text
const DEPENDENT: string[] = FINDING_CODES.filter((code) => FINDINGS[code].severity === 'depends');

describe('FINDINGS', () => {
  test('holds 44 codes, each once', () => {
    expect(FINDING_CODES).toHaveLength(44);
    expect(new Set(FINDING_CODES).size).toBe(FINDING_CODES.length);
  });

  test('holds exactly the seven codes of a danger', () => {
    const dangers = FINDING_CODES.filter((code) => FINDINGS[code].danger);

    expect(dangers).toEqual([
      'table-dropped',
      'column-dropped',
      'column-replaced',
      'not-null-added',
      'type-changed',
      'type-changed-unknown',
      'enum-label-removed'
    ]);
  });

  test.each(FINDING_CODES.map((code) => ({ code })))(
    'says $code is a danger exactly when its severity is danger or depends on a fact that can be one',
    ({ code }) => {
      const { severity, danger } = FINDINGS[code];

      // A fixed danger is a danger; of the codes that depend, a type change, a column dropped and
      // a column replaced can be one (the last two are a warning or a note for a virtual column)
      const canBeDanger = ['type-changed', 'column-dropped', 'column-replaced'];

      expect(danger).toBe(severity === 'danger' || canBeDanger.includes(code));
    }
  );

  // The compiler holds the key set of `RULES` (`DependentCode`); this holds the table's `depends` rows
  test('has a rule for each code whose severity depends', () => {
    expect(Object.keys(RULES).sort()).toEqual([...DEPENDENT].sort());
  });

  test('keeps the groups of codes the findings are built as', () => {
    // A code is about a table, an enum type, a constraint or an index by its name's family
    const aboutOf = (about: string) =>
      FINDING_CODES.filter((code) => FINDINGS[code].about === about);

    expect(aboutOf('table')).toHaveLength(20);
    expect(aboutOf('enum')).toHaveLength(5);
    expect(aboutOf('constraint')).toHaveLength(13);
    expect(aboutOf('index')).toHaveLength(6);
  });
});

describe('the rules of the codes whose severity depends on the facts', () => {
  test.each(
    Object.entries(RULES).flatMap(([code, rows]) =>
      rows.map(([expected, rule]) => ({ code, expected, rule }))
    )
  )('gives $code a $expected for a fact that says so', ({ expected, rule }) => {
    expect(rule()).toBe(expected);
  });
});
