// The readers and rules of kept-surface.ts, each held to small examples: the exit codes read out of
// the constants' text, the Action's names out of action.yml, the names a page's table lists, the
// field paths of a document (a change's shape and a finding's facts left out), the changelog's
// newest section, and the faults of a list that disagrees with the code or lacks the changelog's
// words

import { describe, expect, test } from 'bun:test';

import {
  actionNamesOf,
  exitCodeNameProblems,
  exitCodesOf,
  fieldPaths,
  keptSurfaceProblems,
  listedNamesProblems,
  newestSection,
  tableNames
} from './kept-surface.ts';
import type { KeptNames } from './kept-surface.ts';

// The constants as the CLI writes them: a list of codes and a list of signal pairs, each after its
// doc comment
const CONSTANTS = [
  '/** The codes of a run. */',
  'export const EXIT_CODES = [0, 1, 2, 3, 4] as const;',
  '',
  '/** The signals. */',
  'export const SIGNAL_EXIT_CODES = [',
  "  ['SIGINT', 130],",
  "  ['SIGTERM', 143]",
  '] as const;'
].join('\n');

// A kept list and the names the code has, which agree
const KEPT: KeptNames = {
  'exit codes': ['0', '1'],
  'action inputs': ['migrate'],
  'action outputs': ['outcome'],
  'review record fields': ['base', 'base.ref'],
  'gate record fields': ['deployed']
};

// What a changelog's newest section says, for a name removed
const REMOVED_NOTE = '- The `migrate` input is removed: use `run`.';

describe('exitCodesOf', () => {
  test('reads the codes and each signal with its code', () => {
    expect(exitCodesOf(CONSTANTS)).toEqual({
      codes: [0, 1, 2, 3, 4],
      signals: [
        ['SIGINT', 130],
        ['SIGTERM', 143]
      ]
    });
  });

  test('says which list is missing', () => {
    expect(exitCodesOf('export const OTHER = [1] as const;')).toEqual({
      problem: 'the constants hold no list named EXIT_CODES'
    });
    expect(exitCodesOf('export const EXIT_CODES = [0] as const;')).toEqual({
      problem: 'the constants hold no list named SIGNAL_EXIT_CODES'
    });
  });

  test('takes EXIT_CODES whole, not the end of SIGNAL_EXIT_CODES', () => {
    const swapped = CONSTANTS.split('\n\n').reverse().join('\n\n');

    expect(exitCodesOf(swapped)).toMatchObject({ codes: [0, 1, 2, 3, 4] });
  });
});

describe('actionNamesOf', () => {
  test('lists the inputs and the outputs in the file’s order', () => {
    const action = [
      'inputs:',
      '  migrate:',
      '    required: true',
      '  install: {}',
      'outputs:',
      '  outcome:',
      '    value: x'
    ].join('\n');

    expect(actionNamesOf(action)).toEqual({ inputs: ['migrate', 'install'], outputs: ['outcome'] });
  });

  test('takes a missing list as no names', () => {
    expect(actionNamesOf('inputs:\n  a: {}\n')).toEqual({ inputs: ['a'], outputs: [] });
  });

  test('refuses a file that is not YAML, not a mapping or has neither list', () => {
    expect(actionNamesOf('a: [')).toMatchObject({ problem: expect.stringContaining('not YAML') });
    expect(actionNamesOf('- a\n- b\n')).toEqual({ problem: 'action.yml is not a mapping' });
    expect(actionNamesOf('name: x\n')).toEqual({
      problem: 'action.yml has no inputs and no outputs'
    });
  });
});

describe('tableNames', () => {
  // A page with two tables under their headings, and a row of prose after the second
  const page = [
    '# Page',
    '',
    '## Inputs',
    '',
    '| Input     | Default |',
    '| --------- | ------- |',
    '| `migrate` | none    |',
    '| `install` | none    |',
    '',
    'Some words.',
    '',
    '## Outputs',
    '',
    '| Output    | What |',
    '| --------- | ---- |',
    '| `outcome` | x    |'
  ].join('\n');

  test('lists the first column of the table under a heading', () => {
    expect(tableNames(page, 'Inputs')).toEqual(['migrate', 'install']);
    expect(tableNames(page, 'Outputs')).toEqual(['outcome']);
  });

  test('lists nothing for a heading the page lacks or a section with no table', () => {
    expect(tableNames(page, 'Missing')).toEqual([]);
    expect(tableNames('## Inputs\n\nNo table.\n', 'Inputs')).toEqual([]);
  });
});

describe('fieldPaths', () => {
  test('writes each key as a path, a list’s items with [] and a plain item as its own path', () => {
    const document = { a: { b: 1 }, list: [{ c: 1 }], words: ['x'] };

    expect(fieldPaths([document])).toEqual(['a', 'a.b', 'list', 'list[].c', 'words', 'words[]']);
  });

  test('joins the keys of every document, so a field one lacks is still found', () => {
    expect(fieldPaths([{ a: 1 }, { b: 1 }])).toEqual(['a', 'b']);
  });

  test('keeps of a change only its type and the names of its table and column', () => {
    const change = {
      type: 'column-removed',
      table: { namespace: 'public', name: 'users' },
      column: { name: 'x', attnum: 3 },
      other: 1
    };

    expect(
      fieldPaths([{ changes: [change], drift: [change], findings: [{ changes: [change] }] }])
    ).toEqual([
      'changes',
      'changes[].column',
      'changes[].column.name',
      'changes[].table',
      'changes[].table.name',
      'changes[].table.namespace',
      'changes[].type',
      'drift',
      'drift[].column',
      'drift[].column.name',
      'drift[].table',
      'drift[].table.name',
      'drift[].table.namespace',
      'drift[].type',
      'findings',
      'findings[].changes',
      'findings[].changes[].column',
      'findings[].changes[].column.name',
      'findings[].changes[].table',
      'findings[].changes[].table.name',
      'findings[].changes[].table.namespace',
      'findings[].changes[].type'
    ]);
  });

  test('keeps what differs in a change, each item’s part, kind and both sides', () => {
    const change = {
      type: 'index-changed',
      differences: [{ part: 'check', kind: 'calls', before: 'a', after: 'b', other: 1 }],
      other: 1
    };

    expect(fieldPaths([{ drift: [change] }])).toEqual([
      'drift',
      'drift[].differences',
      'drift[].differences[].after',
      'drift[].differences[].before',
      'drift[].differences[].kind',
      'drift[].differences[].part',
      'drift[].type'
    ]);
  });

  test('keeps a finding’s facts as a field and none of its keys', () => {
    expect(fieldPaths([{ findings: [{ code: 'x', facts: { type: 'text' } }] }])).toEqual([
      'findings',
      'findings[].code',
      'findings[].facts'
    ]);
  });

  test('keeps every key of a field that is not a change’s', () => {
    expect(fieldPaths([{ references: [{ from: { schema: 'public', table: 'a' } }] }])).toEqual([
      'references',
      'references[].from',
      'references[].from.schema',
      'references[].from.table'
    ]);
  });
});

describe('newestSection', () => {
  test('finds the first version heading’s section, dated or not', () => {
    const changelog =
      '# Changelog\n\nIntro.\n\n## 0.2.0\n\nNew.\n\n## 0.1.0 - 2026-12-01\n\nOld.\n';

    expect(newestSection(changelog)).toEqual({ version: '0.2.0', section: 'New.' });
    expect(newestSection('# C\n\n## 0.1.0 - 2026-12-01\n\nOld.\n')).toEqual({
      version: '0.1.0',
      section: 'Old.'
    });
  });

  test('says when there is no version heading or the section is empty', () => {
    expect(newestSection('# Changelog\n\nOnly an intro.\n')).toEqual({
      problem: 'the changelog has no section of a version'
    });
    expect(newestSection('# C\n\n## 0.1.0\n\n')).toEqual({
      problem: "the changelog's '## 0.1.0' section has nothing in it"
    });
  });

  test('does not take a heading written in the intro’s prose as a version', () => {
    const changelog =
      '# C\n\nHeaded `## <version> - <date>` in each section.\n\n## 0.1.0\n\nFirst.\n';

    expect(newestSection(changelog)).toEqual({ version: '0.1.0', section: 'First.' });
  });
});

describe('keptSurfaceProblems', () => {
  test('passes a list the code agrees with', () => {
    expect(keptSurfaceProblems(KEPT, KEPT, '')).toEqual([]);
  });

  test('asks for a name the code has and the list lacks to be added', () => {
    const found = { ...KEPT, 'action outputs': ['outcome', 'record'] };

    expect(keptSurfaceProblems(KEPT, found, '')).toEqual([
      'action outputs: the code has `record`, which the kept list lacks: add it'
    ]);
  });

  test('refuses a name the code lacks when the changelog says nothing of it', () => {
    const found = { ...KEPT, 'action inputs': [] };

    expect(keptSurfaceProblems(KEPT, found, 'Nothing about it.')).toEqual([
      expect.stringContaining('action inputs: the code lacks `migrate`, which a 0.x release keeps')
    ]);
  });

  test('accepts a removal the changelog says in words, naming the name in a code span', () => {
    const found = { ...KEPT, 'action inputs': [] };

    expect(keptSurfaceProblems(KEPT, found, REMOVED_NOTE)).toEqual([]);
    expect(keptSurfaceProblems(KEPT, found, '- The `migrate` input is renamed `run`.')).toEqual([]);
  });

  test('refuses a changelog that names the name without saying it went, or says it of another', () => {
    const found = { ...KEPT, 'action inputs': [] };

    expect(keptSurfaceProblems(KEPT, found, '- The `migrate` input is faster.')).toHaveLength(1);
    expect(keptSurfaceProblems(KEPT, found, '- The `install` input is removed.')).toHaveLength(1);
    expect(
      keptSurfaceProblems(KEPT, found, '- migrate is removed, with no code span.')
    ).toHaveLength(1);
  });

  test('reads a bullet that continues on the next line as one item', () => {
    const found = { ...KEPT, 'action inputs': [] };
    const note = '- The `migrate` input\n  is removed.\n- Another item.';

    expect(keptSurfaceProblems(KEPT, found, note)).toEqual([]);
  });

  test('does not carry one bullet’s word to the name of the next', () => {
    const found = { ...KEPT, 'action inputs': [] };
    const note = '- Something is removed.\n- The `migrate` input is faster.';

    expect(keptSurfaceProblems(KEPT, found, note)).toHaveLength(1);
  });

  test('judges each group by itself', () => {
    const found = { ...KEPT, 'gate record fields': [], 'review record fields': ['base'] };

    expect(keptSurfaceProblems(KEPT, found, '- The `deployed` field is removed.')).toEqual([
      expect.stringContaining('review record fields: the code lacks `base.ref`')
    ]);
  });
});

describe('listedNamesProblems', () => {
  test('passes two lists of the same names, in any order', () => {
    expect(listedNamesProblems('the inputs', 'page.md', ['b', 'a'], ['a', 'b'])).toEqual([]);
  });

  test('names a name the page leaves out and one it invents', () => {
    expect(listedNamesProblems('the inputs', 'page.md', ['a', 'z'], ['a', 'b'])).toEqual([
      'page.md does not list `b`, one of the inputs',
      'page.md lists `z`, which is not one of the inputs'
    ]);
  });
});

describe('exitCodeNameProblems', () => {
  // The list's codes with their names
  const kept = [
    [0, 'done'],
    [130, 'SIGINT'],
    [143, 'SIGTERM']
  ] as const;

  test('passes names that agree with the signals', () => {
    expect(
      exitCodeNameProblems(kept, [
        ['SIGINT', 130],
        ['SIGTERM', 143]
      ])
    ).toEqual([]);
  });

  test('refuses a signal the list names otherwise', () => {
    expect(exitCodeNameProblems(kept, [['SIGHUP', 130]])).toEqual([
      "exit codes: 130 is SIGHUP in the code and 'SIGINT' in the kept list"
    ]);
  });

  test('leaves a signal the list lacks to the code lists', () => {
    expect(exitCodeNameProblems(kept, [['SIGHUP', 129]])).toEqual([]);
  });

  test('refuses one name given to two codes', () => {
    expect(
      exitCodeNameProblems(
        [
          [0, 'done'],
          [1, 'done']
        ],
        []
      )
    ).toEqual(["exit codes: the name 'done' is given to 1 and another"]);
  });
});
