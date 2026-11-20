// `reportFooter`: a line for each table left out, the first ones and how many more, then the files
// written, all dim, a table's name in the look of a path

import { describe, expect, test } from 'bun:test';

import { render } from '../output/terminal.ts';
import { SHOWN_LEFT_OUT } from '../review/constants.ts';
import { reportFooter } from './footer.ts';

// A table bfloo left out as its own
const OWN = { namespace: 'bfloo', name: 'runs', why: 'bfloo' as const };

describe('reportFooter', () => {
  test('says nothing when nothing was left out and nothing written', () => {
    expect(reportFooter([], [])).toEqual([]);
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
    expect(render(reportFooter([OWN], []), 16)).toBe(
      "\x1b[2mNot compared: \x1b[22m\x1b[36mbfloo.runs\x1b[39m\x1b[2m (the Bfloo CLI's own table)\x1b[22m\n"
    );
  });
});
