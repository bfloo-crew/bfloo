// A drift check: `manual/cli/findings.md` holds a section for every finding code, no section for a
// code that does not exist, the severity the code has, and the cases the findings' sentences leave
// to it, and its contents hold one entry for each section, in order, linked, with the section's
// severity and under its heading, so a code or a severity added, renamed or removed is caught here

import { beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { FINDING_CODES } from '../findings/codes.fixtures.ts';
import { severityOf } from '../findings/severity.ts';
import type { DependentCode } from '../findings/types.ts';
import { FINDINGS_DOCS } from '../test/manual.fixtures.ts';

// The page's path in the repository
const PAGE_PATH = join(import.meta.dirname, '../../../../manual/cli/findings.md');

// The codes whose severity depends on their facts, with the words the page uses for each: a type
// change is told by what PostgreSQL does, a column dropped or replaced by whether it was virtual
// (it stores no data), a virtual column's expression changed by whether it is NOT NULL, a
// constraint or index replaced by whether a rule is enforced, a constraint made again by whether
// its name changed. A `Record` over the codes the table of findings says depend on their facts, so
// one added there without its words is a type error
const VARIABLE_WORDS: Record<DependentCode, string> = {
  'type-changed': 'danger, warning or note',
  'column-dropped': 'danger or warning',
  'column-replaced': 'danger, warning or note',
  'generated-changed': 'warning or note',
  'constraint-replaced': 'warning or note',
  'constraint-made-again': 'warning or note',
  'index-replaced': 'warning or note'
};

// The same words by code, to look up any code's
const VARIABLE_SEVERITY = new Map<string, string>(Object.entries(VARIABLE_WORDS));

// The page, read from the repository once the suite starts, so a missing page fails with its path
let page = '';

// The codes the page has a section for, in order, one entry per heading
const sections: string[] = [];

// The text of each section by its code
const bodies = new Map<string, string>();

// The level-2 heading each section is under, by the section's code
const groups = new Map<string, string>();

// One entry of the contents ("All findings"): the code in a link's text, the anchor the link goes
// to, the severity words after it, and the bold line the entry is under
interface ContentsEntry {
  code: string;
  anchor: string;
  severity: string;
  group: string;
}

// The contents' entries, in order
const contents: ContentsEntry[] = [];

// The list lines of the contents that are no entry, as they are written
const malformed: string[] = [];

beforeAll(() => {
  // 1. The page
  page = readFileSync(PAGE_PATH, 'utf8');

  // 2. The contents: in the "All findings" section, a bold line for each group and a list line for
  // each code, with its link, its severity and what happened between middle dots
  const contentsText = /^## All findings\n([\s\S]*?)(?=^## )/m.exec(page)?.[1] ?? '';
  let group = '';
  for (const line of contentsText.split('\n')) {
    group = /^\*\*(.+)\*\*$/.exec(line)?.[1] ?? group;
    if (!line.startsWith('- ')) continue;
    const [, code, anchor, severity] =
      /^- \[`([^`]+)`\]\(#([^)]+)\) · ([^·]+) · \S/.exec(line) ?? [];
    if (code === undefined || anchor === undefined || severity === undefined) malformed.push(line);
    else contents.push({ code, anchor, severity, group });
  }

  // 3. Its blocks: each level-1 to 3 heading with the text up to the next one. The level-3
  // headings that are a code in a code span are the sections, under the last level-2 heading
  let above = '';
  for (const block of page.split(/^(?=#{1,3} )/m)) {
    above = /^## (.+)\n/.exec(block)?.[1] ?? above;
    const heading = /^### `([^`]+)`\n/.exec(block);
    const code = heading?.[1];
    if (heading === null || code === undefined) continue;
    sections.push(code);
    groups.set(code, above);
    bodies.set(code, block.slice(heading[0].length));
  }
});

describe('manual/cli/findings.md', () => {
  test.each(FINDING_CODES.map((code) => ({ code })))('has a section for $code', ({ code }) => {
    expect(sections).toContain(code);
  });

  test('has no section for a code that does not exist', () => {
    const known = new Set<string>(FINDING_CODES);

    expect(sections.filter((section) => !known.has(section))).toEqual([]);
  });

  test('has each section once', () => {
    expect(new Set(sections).size).toBe(sections.length);
  });

  test.each(FINDING_CODES.map((code) => ({ code })))(
    'states the severity $code has',
    ({ code }) => {
      const stated = /^- Severity: (.+)$/m.exec(bodies.get(code) ?? '')?.[1];

      expect(stated).toBe(VARIABLE_SEVERITY.get(code) ?? severityOf(code));
    }
  );

  test('lists each code once in the contents, in the order of the sections', () => {
    expect(contents.map((entry) => entry.code)).toEqual(sections);
  });

  test('has no list line in the contents that is not an entry', () => {
    expect(malformed).toEqual([]);
  });

  test('links each contents entry to the section of its code', () => {
    expect(contents.filter((entry) => entry.anchor !== entry.code)).toEqual([]);
  });

  test('puts each contents entry under the heading its section is under', () => {
    expect(contents.filter((entry) => entry.group !== groups.get(entry.code))).toEqual([]);
  });

  test.each(FINDING_CODES.map((code) => ({ code })))(
    'gives $code in the contents the severity its section states',
    ({ code }) => {
      const stated = /^- Severity: (.+)$/m.exec(bodies.get(code) ?? '')?.[1];

      expect(contents.find((entry) => entry.code === code)?.severity).toBe(stated);
    }
  );

  test('tells the partitioned case in every section that names CONCURRENTLY', () => {
    const missing = [...bodies]
      .filter(([, body]) => body.includes('CONCURRENTLY') && !body.includes('partitioned'))
      .map(([code]) => code);

    expect(missing).toEqual([]);
  });

  test('tells the default partition in the section of a partition attached', () => {
    expect(bodies.get('partition-attached')).toContain('default partition');
  });

  test('tells how to run a step outside a transaction in the migration tools teams use', () => {
    expect(page).toContain('disable_ddl_transaction!');
    expect(page).toContain('atomic = False');
    expect(page).toContain('Prisma');
  });

  test('says what the Bfloo CLI does not tell: a renamed constraint or index has no finding', () => {
    expect(page).toContain('What the Bfloo CLI does not tell');
  });

  test('holds no date note, as a user page does not go stale by date', () => {
    expect(page).not.toMatch(/as of 20\d\d/);
  });

  test('is the page the findings link to', () => {
    expect(FINDINGS_DOCS).toBe(
      'https://github.com/bfloo-crew/bfloo/blob/main/manual/cli/findings.md'
    );
  });
});
