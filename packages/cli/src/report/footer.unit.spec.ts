// `reportFooter`: the warning of git submodules, once and first, when the repository has them, the
// line of the PostgreSQL the replay ran on and the two lines of what was checked and what was not,
// a line for each table left out, the first ones and how many more, then the files written, all
// dim, a table's name in the look of a path

import { describe, expect, test } from 'bun:test';

import { asCommand, say } from '@bfloo/words';

import { render } from '../output/terminal.ts';
import { SHOWN_LEFT_OUT } from './constants.ts';
import { reportFooter } from './footer.ts';

// A table bfloo left out as its own
const OWN = { namespace: 'bfloo', name: 'runs', why: 'bfloo' as const };

// The version the replay ran on in these specs
const VERSION = '16.11';

// The three lines every footer starts with: the version, then what was checked and what was not
const SCOPE = [
  'Replayed on PostgreSQL 16.11.',
  'Checked: tables, columns, constraints, indexes and enum types.',
  'Not checked: views, functions, triggers, sequences, policies, roles, grants and rows.'
];

// The warning of a repository with git submodules, as the terminal's footer says it
const WARNING =
  '⚠ this repository has git submodules; the replay does not check them out, so migrations inside one are not run';

describe('reportFooter', () => {
  test('says the version, what was checked and what was not when nothing was left out or written', () => {
    expect(render(reportFooter([], [], VERSION, false), 0)).toBe(`${SCOPE.join('\n')}\n`);
  });

  test('says once, above the version, that a repository with git submodules is not checked out', () => {
    const lines = render(reportFooter([], [], VERSION, true), 0).split('\n');

    expect(lines.slice(0, 4)).toEqual([WARNING, ...SCOPE]);
    expect(lines.filter((line) => line.includes('submodules'))).toHaveLength(1);
  });

  test('says no word of submodules for a repository with none', () => {
    expect(render(reportFooter([], [], VERSION, false), 0)).not.toContain('submodules');
  });

  test('puts the warning above the tables left out and the files written too', () => {
    const lines = render(
      reportFooter([OWN], [['Wrote the record to out.json.']], VERSION, true),
      0
    ).split('\n');

    expect(lines[0]).toBe(WARNING);
    expect(lines[1]).toBe(SCOPE[0]);
    expect(lines.slice(-3)).toEqual([
      "Not compared: bfloo.runs (the Bfloo CLI's own table)",
      'Wrote the record to out.json.',
      ''
    ]);
  });

  test('draws the warning with its mark in colour and the sentence dim', () => {
    const line = render(reportFooter([], [], VERSION, true), 16).split('\n')[0];

    expect(line).toStartWith('\x1b[33m⚠\x1b[39m');
    expect(line).toContain(`\x1b[2m${WARNING.slice(2)}\x1b[22m`);
  });

  test('says where the major came from after the version, when the command says it', () => {
    const lines = render(
      reportFooter([], [], '17.4', false, { source: say`(${asCommand('--postgres-version')})` }),
      0
    ).split('\n');

    expect(lines[0]).toBe('Replayed on PostgreSQL 17.4 (--postgres-version).');
    expect(lines[1]).toStartWith('Checked:');
  });

  test('says the warning of a config not read under the submodules’ warning, above the version', () => {
    const lines = render(reportFooter([], [], VERSION, true, { configProblems: true }), 0).split(
      '\n'
    );

    expect(lines[0]).toBe(WARNING);
    expect(lines[1]).toStartWith(
      '⚠ bfloo/config.yaml has problems, so it was not read: run bfloo to see them. https://'
    );
    expect(lines[2]).toBe(SCOPE[0]);
  });

  test('says the warning of a config not read alone, in the slot of the submodules’ warning', () => {
    const lines = render(reportFooter([], [], VERSION, false, { configProblems: true }), 0).split(
      '\n'
    );

    expect(lines[0]).toStartWith('⚠ bfloo/config.yaml has problems');
    expect(lines.slice(1, 4)).toEqual(SCOPE);
  });

  test('says no word of a config when it was read', () => {
    expect(render(reportFooter([], [], VERSION, false, {}), 0)).not.toContain('config');
  });

  test('ends with the lines the command gives, after the files written', () => {
    const lines = render(
      reportFooter([], [['Wrote the record to out.json.']], VERSION, false, {
        after: [['• a note']]
      }),
      0
    ).split('\n');

    expect(lines.slice(-3)).toEqual(['Wrote the record to out.json.', '• a note', '']);
  });

  test('says the version as the server named it, directly before the Checked line', () => {
    const lines = render(reportFooter([], [], '16.4', false), 0).split('\n');

    expect(lines[0]).toBe('Replayed on PostgreSQL 16.4.');
    expect(lines[1]).toStartWith('Checked:');
  });

  test('says them before the tables left out and the files written', () => {
    const lines = render(
      reportFooter([OWN], [['Wrote the record to out.json.']], VERSION, false),
      0
    ).split('\n');

    expect(lines.slice(0, 3)).toEqual(SCOPE);
    expect(lines[3]).toStartWith('Not compared:');
    expect(lines[4]).toBe('Wrote the record to out.json.');
  });

  test('shows the three lines dim, with no other look', () => {
    expect(render(reportFooter([], [], VERSION, false), 16)).toBe(
      SCOPE.map((line) => `\x1b[2m${line}\x1b[22m\n`).join('')
    );
  });

  test('tells each table left out in short words, then the files', () => {
    const lines = reportFooter(
      [
        OWN,
        { namespace: 'public', name: 'geo', why: 'extension', extension: 'postgis' },
        { namespace: 'drizzle', name: '__drizzle_migrations', why: 'bookkeeping', tool: 'Drizzle' }
      ],
      [['Wrote the record to out.json.']],
      VERSION,
      false
    );

    expect(render(lines, 0)).toBe(
      [
        ...SCOPE,
        "Not compared: bfloo.runs (the Bfloo CLI's own table)",
        'Not compared: geo (created by the extension postgis)',
        "Not compared: drizzle.__drizzle_migrations (Drizzle's own table)",
        'Wrote the record to out.json.',
        ''
      ].join('\n')
    );
  });

  test('lists the first tables and counts the rest', () => {
    const many = Array.from({ length: SHOWN_LEFT_OUT + 3 }, (_, index) => ({
      ...OWN,
      name: `t${index}`
    }));
    const lines = render(reportFooter(many, [], VERSION, false), 0).split('\n');

    expect(lines.filter((line) => line.startsWith('Not compared'))).toHaveLength(SHOWN_LEFT_OUT);
    expect(lines.at(-2)).toBe('and 3 more');
  });

  test('shows the lines dim and a table’s name as a path, in colour', () => {
    expect(render(reportFooter([OWN], [], VERSION, false).slice(3), 16)).toBe(
      "\x1b[2mNot compared: \x1b[22m\x1b[36mbfloo.runs\x1b[39m\x1b[2m (the Bfloo CLI's own table)\x1b[22m\n"
    );
  });
});
