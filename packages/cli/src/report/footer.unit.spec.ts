// `reportFooter`: the two lines of what was checked and what was not, a line for each table left
// out, the first ones and how many more, then the files written, all dim, a table's name in the
// look of a path

import { describe, expect, test } from 'bun:test';

import { render } from '../output/terminal.ts';
import { SHOWN_LEFT_OUT } from './constants.ts';
import { reportFooter } from './footer.ts';

// A table bfloo left out as its own
const OWN = { namespace: 'bfloo', name: 'runs', why: 'bfloo' as const };

// The two lines every footer starts with
const SCOPE = [
  'Checked: tables, columns, constraints, indexes and enum types.',
  'Not checked: views, functions, triggers, sequences, policies, roles, grants and rows.'
];

describe('reportFooter', () => {
  test('says what was checked and what was not when nothing was left out and nothing written', () => {
    expect(render(reportFooter([], []), 0)).toBe(`${SCOPE.join('\n')}\n`);
  });

  test('says them before the tables left out and the files written', () => {
    const lines = render(reportFooter([OWN], [['Wrote the record to out.json.']]), 0).split('\n');

    expect(lines.slice(0, 2)).toEqual(SCOPE);
    expect(lines[2]).toStartWith('Not compared:');
    expect(lines[3]).toBe('Wrote the record to out.json.');
  });

  test('shows both lines dim, with no other look', () => {
    expect(render(reportFooter([], []), 16)).toBe(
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
      [['Wrote the record to out.json.']]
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
    const lines = render(reportFooter(many, []), 0).split('\n');

    expect(lines.filter((line) => line.startsWith('Not compared'))).toHaveLength(SHOWN_LEFT_OUT);
    expect(lines.at(-2)).toBe('and 3 more');
  });

  test('shows the lines dim and a table’s name as a path, in colour', () => {
    expect(render(reportFooter([OWN], []).slice(2), 16)).toBe(
      "\x1b[2mNot compared: \x1b[22m\x1b[36mbfloo.runs\x1b[39m\x1b[2m (the Bfloo CLI's own table)\x1b[22m\n"
    );
  });
});
