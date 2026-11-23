// `reportFooter`: the line of the PostgreSQL the replay ran on and the two lines of what was
// checked and what was not, a line for each table left out, the first ones and how many more, then
// the files written, all dim, a table's name in the look of a path

import { describe, expect, test } from 'bun:test';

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

describe('reportFooter', () => {
  test('says the version, what was checked and what was not when nothing was left out or written', () => {
    expect(render(reportFooter([], [], VERSION), 0)).toBe(`${SCOPE.join('\n')}\n`);
  });

  test('says the version as the server named it, directly before the Checked line', () => {
    const lines = render(reportFooter([], [], '16.4'), 0).split('\n');

    expect(lines[0]).toBe('Replayed on PostgreSQL 16.4.');
    expect(lines[1]).toStartWith('Checked:');
  });

  test('says them before the tables left out and the files written', () => {
    const lines = render(
      reportFooter([OWN], [['Wrote the record to out.json.']], VERSION),
      0
    ).split('\n');

    expect(lines.slice(0, 3)).toEqual(SCOPE);
    expect(lines[3]).toStartWith('Not compared:');
    expect(lines[4]).toBe('Wrote the record to out.json.');
  });

  test('shows the three lines dim, with no other look', () => {
    expect(render(reportFooter([], [], VERSION), 16)).toBe(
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
      VERSION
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
    const lines = render(reportFooter(many, [], VERSION), 0).split('\n');

    expect(lines.filter((line) => line.startsWith('Not compared'))).toHaveLength(SHOWN_LEFT_OUT);
    expect(lines.at(-2)).toBe('and 3 more');
  });

  test('shows the lines dim and a table’s name as a path, in colour', () => {
    expect(render(reportFooter([OWN], [], VERSION).slice(3), 16)).toBe(
      "\x1b[2mNot compared: \x1b[22m\x1b[36mbfloo.runs\x1b[39m\x1b[2m (the Bfloo CLI's own table)\x1b[22m\n"
    );
  });
});
