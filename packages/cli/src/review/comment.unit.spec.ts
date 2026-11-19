// `commentOf`: the marker first, the heading, the grouping order, the collapsed blocks, `No schema
// changes.`, and hostile names that must not break the comment

import { describe, expect, test } from 'bun:test';

import type { Change } from '../diff/types.ts';
import { FINDING_CODES } from '../findings/codes.fixtures.ts';
import type { Finding } from '../findings/types.ts';
import type { SnapshotLeftOut } from '../snapshot/types.ts';
import { commentOf } from './comment.ts';
import { COMMENT_MAX_CHARS, FINDINGS_DOCS } from './constants.ts';
import { findingSentence } from './finding-words.ts';
import {
  at,
  CHANGES,
  column,
  constraint,
  FINDINGS,
  found,
  foundConstraint,
  indexOf,
  recordOf,
  revision
} from './review.fixtures.ts';

// A finding with its table, schema, column and every text fact replaced by the given text
function hostileFinding(finding: Finding, text: string): Finding {
  const facts = Object.entries(finding.facts).map(([key, value]) => [
    key,
    typeof value === 'string' ? text : value
  ]);
  if ('enumType' in finding) {
    return { ...finding, enumType: at(text, text), facts: Object.fromEntries(facts) };
  }
  if ('constraint' in finding) {
    return {
      ...finding,
      table: at(text, text),
      constraint: text,
      facts: Object.fromEntries(facts)
    };
  }
  if ('index' in finding) {
    return { ...finding, table: at(text, text), index: text, facts: Object.fromEntries(facts) };
  }
  return {
    ...finding,
    table: at(text, text),
    column: finding.column === null ? null : text,
    facts: Object.fromEntries(facts)
  };
}

// What ends a finding's line: a space and its code as a link to its section of the findings page
function link(code: string): string {
  return ` [${code}](${FINDINGS_DOCS}#${code})`;
}

describe('commentOf', () => {
  test('ends each finding with its code as a link to its section of the findings page', () => {
    const comment = commentOf(recordOf({ findings: [FINDINGS['column-dropped']] }));

    expect(comment).toContain(
      '[column-dropped](https://github.com/Bfloo-App/bfloo/blob/main/manual/cli/findings.md#column-dropped)\n'
    );
  });

  test.each(FINDING_CODES.map((code) => ({ code })))(
    'links $code to its own section',
    ({ code }) => {
      expect(commentOf(recordOf({ findings: [FINDINGS[code]] }))).toContain(link(code));
    }
  );

  test('stays within the budget with a link on every finding', () => {
    expect(commentOf(recordOf({ findings: Object.values(FINDINGS) })).length).toBeLessThanOrEqual(
      COMMENT_MAX_CHARS
    );
  });

  test('starts with the marker on its own first line and ends with one newline', () => {
    const comment = commentOf(recordOf());

    expect(comment.split('\n')[0]).toBe('<!-- bfloo:review -->');
    expect(comment.endsWith('\n')).toBe(true);
    expect(comment.endsWith('\n\n')).toBe(false);
  });

  test('says there are no schema changes, with no blocks', () => {
    expect(commentOf(recordOf())).toBe(
      [
        '<!-- bfloo:review -->',
        '## bfloo review: passed',
        '',
        'Compared `aaaaaaa` (merge base of `main`) with `feat/x` (`bbbbbbb`).',
        '',
        'No schema changes.',
        ''
      ].join('\n')
    );
  });

  test('says no risky steps when there are changes but no findings', () => {
    const comment = commentOf(recordOf({ changes: [CHANGES['table-added']] }));

    expect(comment).toContain('No destructive or risky steps found.');
    expect(comment).not.toContain('No schema changes.');
  });

  test('groups findings danger, warning, note whatever order they came in', () => {
    const findings = [
      FINDINGS['default-removed'],
      FINDINGS['table-renamed'],
      FINDINGS['column-dropped'],
      FINDINGS['table-dropped']
    ];
    const comment = commentOf(recordOf({ findings }));
    const order = ['### Danger', '### Warnings', '### Notes'].map((head) => comment.indexOf(head));

    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // Within a group, the findings keep their order
    expect(comment.indexOf('`users.email` is dropped')).toBeLessThan(
      comment.indexOf('`users` is dropped')
    );
  });

  test('lists a constraint, an index and a partition finding under their severity', () => {
    const findings = [
      FINDINGS['index-added'],
      FINDINGS['constraint-removed'],
      FINDINGS['unique-index-added'],
      FINDINGS['constraint-added-not-valid'],
      FINDINGS['partition-detached']
    ];
    const comment = commentOf(recordOf({ findings }));
    // The text under one heading, up to the next heading of the findings or the collapsed blocks
    const under = (heading: string) =>
      (comment.split(`${heading}\n`)[1] ?? '').split(/\n###|\n</)[0];

    expect(under('### Warnings')).toBe(
      [
        '',
        `- Foreign key \`c\` on \`users\` is removed: the database no longer enforces it.${link('constraint-removed')}`,
        `- ${findingSentence(FINDINGS['unique-index-added'])}${link('unique-index-added')}`,
        `- ${findingSentence(FINDINGS['partition-detached'])}${link('partition-detached')}`,
        ''
      ].join('\n')
    );
    expect(under('### Notes')).toBe(
      [
        '',
        `- ${findingSentence(FINDINGS['index-added'])}${link('index-added')}`,
        `- ${findingSentence(FINDINGS['constraint-added-not-valid'])}${link('constraint-added-not-valid')}`,
        ''
      ].join('\n')
    );
    expect(comment).toContain('Findings: danger: 0, warning: 3, note: 2.');
  });

  test('keeps a small finding after one whose very long definitions are cut', () => {
    // Longer than the whole comment may be, so an uncut sentence would stop the list
    const long = `CHECK ((a IN (${'1, '.repeat(25000)}1)))`;
    const huge = foundConstraint('constraint-replaced', 'warning', {
      kind: 'check',
      before: long,
      after: `${long} `,
      validated: true,
      fields: 'check'
    });
    const comment = commentOf(recordOf({ findings: [huge, FINDINGS['index-removed']] }));

    expect(comment).toContain(findingSentence(FINDINGS['index-removed']));
    expect(comment).not.toContain(' more, see the review record');
    expect(comment.length).toBeLessThan(5000);
  });

  test('leaves out the heading of a severity with no findings', () => {
    const comment = commentOf(recordOf({ findings: [FINDINGS['column-dropped']] }));

    expect(comment).toContain('### Danger');
    expect(comment).not.toContain('### Warnings');
    expect(comment).not.toContain('### Notes');
  });

  test('heads a failed check with the outcome, the counts and why it fails', () => {
    const comment = commentOf(
      recordOf({ findings: [FINDINGS['column-dropped'], FINDINGS['table-renamed']] })
    );

    expect(comment).toContain('## bfloo review: failed');
    expect(comment).toContain('Findings: danger: 1, warning: 1, note: 0.');
    expect(comment).toContain('The check fails until the danger findings are fixed.');
    expect(comment).toContain('- `users.email` is dropped: its data is lost.');
  });

  test('does not say the check fails when it passes', () => {
    const comment = commentOf(recordOf({ findings: [FINDINGS['table-renamed']] }));

    expect(comment).toContain('## bfloo review: passed');
    expect(comment).not.toContain('The check fails');
  });

  test('lists every change in a collapsed block', () => {
    const comment = commentOf(recordOf({ changes: Object.values(CHANGES) }));

    expect(comment).toContain(
      '<details>\n<summary>All changes (29)</summary>\n\n- Table `users` is added.'
    );
    expect(comment).toContain('- Table `users` is renamed to `people`.\n');
    expect(comment.split('<details>').length - 1).toBe(1);
    expect(comment.split('</details>').length - 1).toBe(1);
  });

  test('lists an enum, a constraint and an index change, each in its words', () => {
    const types = ['enum-label-removed', 'constraint-added', 'index-added'] as const;
    const comment = commentOf(recordOf({ changes: types.map((type) => CHANGES[type]) }));

    expect(comment).toContain(
      [
        '<summary>All changes (3)</summary>',
        '',
        '- Label `ARCHIVED` is removed from enum type `status`.',
        '- Foreign key `pet_clinic_fkey` on `pet` is added as NOT VALID: `FOREIGN KEY (clinic_id) REFERENCES clinic(id)`.',
        '- Index `pet_species_idx` on `pet` is added: `CREATE INDEX pet_species_idx ON public.pet USING btree (species)`.',
        ''
      ].join('\n')
    );
  });

  test('tells a removed enum label as a danger, failing the review', () => {
    const comment = commentOf(recordOf({ findings: [FINDINGS['enum-label-removed']] }));

    expect(comment).toContain('## bfloo review: failed');
    expect(comment).toContain('### Danger');
  });

  test('lists what was left out in another block', () => {
    const comment = commentOf(
      recordOf({
        baseLeftOut: [
          { namespace: 'bfloo', name: 'runs', why: 'bfloo' },
          { namespace: 'public', name: '_prisma_migrations', why: 'bookkeeping', tool: 'Prisma' },
          { namespace: 'public', name: 'spatial_ref_sys', why: 'extension', extension: 'postgis' }
        ]
      })
    );

    expect(comment).toContain('<summary>Left out (3)</summary>');
    expect(comment).toContain("- `bfloo.runs`: bfloo's own table.");
    expect(comment).toContain(
      "- `_prisma_migrations`: named as a migration tool's own table (`Prisma`)."
    );
    expect(comment).toContain('- `spatial_ref_sys`: created by the extension `postgis`.');
  });

  test('names every tool that shares a left-out table name', () => {
    const comment = commentOf(
      recordOf({
        baseLeftOut: [
          {
            namespace: 'public',
            name: 'schema_migrations',
            why: 'bookkeeping',
            tool: 'Rails, golang-migrate, dbmate and Ecto'
          }
        ]
      })
    );

    expect(comment).toContain(
      "- `schema_migrations`: named as a migration tool's own table (`Rails, golang-migrate, dbmate and Ecto`)."
    );
  });

  test('never tells a record with findings and no changes as no changes', () => {
    const comment = commentOf(recordOf({ findings: [FINDINGS['column-dropped']] }));

    expect(comment).not.toContain('No schema changes.');
    expect(comment).not.toContain('No destructive or risky steps found.');
    expect(comment).not.toContain('<details>');
  });

  test('tells a record with only left-out tables as no changes, with the left-out block', () => {
    const comment = commentOf(
      recordOf({ baseLeftOut: [{ namespace: 'bfloo', name: 'runs', why: 'bfloo' }] })
    );

    expect(comment).toContain('No schema changes.');
    expect(comment).toContain('<summary>Left out (1)</summary>');
    expect(comment.split('<details>').length - 1).toBe(1);
  });

  test('lays out a whole comment: sections in order, blank lines where Markdown needs them', () => {
    const comment = commentOf(
      recordOf({
        findings: [FINDINGS['identity-added'], FINDINGS['column-dropped']],
        changes: [CHANGES['table-added'], CHANGES['column-removed']],
        baseLeftOut: [{ namespace: 'bfloo', name: 'runs', why: 'bfloo' }]
      })
    );

    expect(comment).toBe(
      [
        '<!-- bfloo:review -->',
        '## bfloo review: failed',
        '',
        'Compared `aaaaaaa` (merge base of `main`) with `feat/x` (`bbbbbbb`).',
        '',
        'Findings: danger: 1, warning: 0, note: 1.',
        '',
        'The check fails until the danger findings are fixed.',
        '',
        '### Danger',
        '',
        `- \`users.email\` is dropped: its data is lost.${link('column-dropped')}`,
        '',
        '### Notes',
        '',
        `- \`users.id\` becomes an identity column, GENERATED BY DEFAULT: PostgreSQL fills it when an insert leaves it out.${link('identity-added')}`,
        '',
        '<details>',
        '<summary>All changes (2)</summary>',
        '',
        '- Table `users` is added.',
        '- Column `users.email` is removed.',
        '',
        '</details>',
        '',
        '<details>',
        '<summary>Left out (1)</summary>',
        '',
        'bfloo did not compare these tables.',
        '',
        "- `bfloo.runs`: bfloo's own table.",
        '',
        '</details>',
        ''
      ].join('\n')
    );
  });

  test('shows a long commit as its first seven characters', () => {
    const comment = commentOf(
      recordOf({ head: revision('feat/y', '0123456789abcdef0123456789abcdef01234567') })
    );

    expect(comment).toContain('`feat/y` (`0123456`)');
  });

  test("tells the merge base as the terminal does: its commit, then the ref it was found from, then the head's", () => {
    const comment = commentOf(
      recordOf({ base: revision('HEAD~1', '6d062a8e43eb6d062a8e43eb6d062a8e43eb6d06') })
    );

    expect(comment).toContain('Compared `6d062a8` (merge base of `HEAD~1`) with `feat/x`');
  });

  describe('size limit', () => {
    // A change that adds a table with the given number in its name
    const added = (n: number): Change => ({
      type: 'table-added',
      table: at(`table_number_${n}`),
      tableKind: 'table'
    });

    test('cuts the list of changes to the budget and says how many more there are', () => {
      const changes = Array.from({ length: 3000 }, (_, n) => added(n));
      const comment = commentOf(recordOf({ changes }));

      expect(comment.length).toBeLessThanOrEqual(COMMENT_MAX_CHARS);
      expect(comment.split('\n')[0]).toBe('<!-- bfloo:review -->');
      expect(comment).toContain('<summary>All changes (3000)</summary>');
      expect(comment).toMatch(/\n- and \d+ more, see the review record\n/);
      expect(comment.endsWith('</details>\n')).toBe(true);
    });

    test('keeps the gravest findings and cuts the lightest, with every block under budget', () => {
      const danger = Array.from({ length: 200 }, (_, n) =>
        found('column-dropped', 'danger', `c${n}`)
      );
      const notes = Array.from({ length: 1500 }, (_, n) =>
        found('default-removed', 'note', `d${n}`, { before: '1' })
      );
      const leftOut = Array.from({ length: 3000 }, (_, n): SnapshotLeftOut => ({
        namespace: 'bfloo',
        name: `t${n}`,
        why: 'bfloo'
      }));
      const comment = commentOf(
        recordOf({
          findings: [...notes, ...danger],
          changes: Array.from({ length: 3000 }, (_, n) => added(n)),
          baseLeftOut: leftOut
        })
      );

      expect(comment.length).toBeLessThanOrEqual(COMMENT_MAX_CHARS);
      expect(comment).toContain('Findings: danger: 200, warning: 0, note: 1500.');
      expect(comment.split('is dropped: its data is lost.').length - 1).toBe(200);
      expect(comment).toMatch(/\n- and \d+ more, see the review record\n/);
      expect(comment).toContain('<summary>Left out (3000)</summary>');
      expect(comment.split('</details>').length - 1).toBe(2);
    });

    test('holds the budget when every change carries a very long definition', () => {
      // 400 indexes, each with a definition of 5,000 characters: too long to list all of them
      const definition = `CREATE INDEX i ON public.t USING btree (${'column_name, '.repeat(400)}x)`;
      const changes = Array.from({ length: 400 }, (_, n): Change => ({
        type: 'index-added',
        table: at('t'),
        index: indexOf(`i${n}`, definition)
      }));
      const comment = commentOf(recordOf({ changes }));

      expect(definition.length).toBeGreaterThan(4900);
      expect(comment.length).toBeLessThanOrEqual(COMMENT_MAX_CHARS);
      expect(comment).toContain('<summary>All changes (400)</summary>');
      expect(comment).toMatch(/\n- and \d+ more, see the review record\n/);
      expect(comment.endsWith('</details>\n')).toBe(true);
    });

    test('holds the budget when one change alone is longer than the room', () => {
      // A single definition longer than the whole comment may be: the list shows only the count
      const definition = `CREATE INDEX i ON public.t USING btree (${'c'.repeat(COMMENT_MAX_CHARS)})`;
      const change: Change = {
        type: 'index-added',
        table: at('t'),
        index: indexOf('i', definition)
      };
      const comment = commentOf(recordOf({ changes: [change] }));

      expect(comment.length).toBeLessThanOrEqual(COMMENT_MAX_CHARS);
      expect(comment).toContain('- and 1 more, see the review record');
    });

    test('says nothing of more when everything fits', () => {
      const comment = commentOf(recordOf({ changes: [added(1), added(2)] }));

      expect(comment).not.toContain('more, see the review record');
    });
  });

  describe('hostile names', () => {
    // One name holding a backtick, a closing tag, a pipe, a newline, a heading, a mention and a tag
    const hostile = 'a`b</details>|c\n# @octocat <img src=x onerror=alert(1)>';

    test('keeps a hostile column in one code span on one line', () => {
      const finding = found('column-dropped', 'danger', hostile, {}, at('t'));
      const comment = commentOf(recordOf({ findings: [finding] }));

      expect(comment).toContain(
        `- \`\`t.a\`b</details>|c\\n# @octocat <img src=x onerror=alert(1)>\`\` is dropped: its data is lost.${link('column-dropped')}\n`
      );
    });

    test('adds no line, tag or block of its own', () => {
      const finding = found('column-dropped', 'danger', hostile, {}, at(hostile));
      const change = { ...CHANGES['column-removed'], table: at(hostile) };
      const comment = commentOf(recordOf({ findings: [finding], changes: [change] }));
      const lines = comment.split('\n');
      // Only the comment's own lines start a block, a heading or a tag
      const tagged = lines.filter((line) => /^[<#@]/.test(line));

      expect(tagged).toEqual([
        '<!-- bfloo:review -->',
        '## bfloo review: failed',
        '### Danger',
        '<details>',
        '<summary>All changes (1)</summary>',
        '</details>'
      ]);
    });

    test('adds no line, tag or heading wherever a finding, change or left-out entry holds it', () => {
      // Every text field of every finding, change and left-out entry is the hostile text
      const findings = Object.values(FINDINGS).map((finding) => hostileFinding(finding, hostile));
      const hostileTable = at(hostile, hostile);
      const hostileColumn = { ...column(hostile, hostile), default: hostile };
      const changes: Change[] = [
        { type: 'table-added', table: hostileTable, tableKind: 'table' },
        { type: 'table-removed', table: hostileTable, tableKind: 'partitioned' },
        { type: 'table-renamed', before: hostileTable, after: at(hostile, hostile + 'x') },
        { type: 'table-moved', before: hostileTable, after: at(hostile) },
        {
          type: 'table-kind-changed',
          table: hostileTable,
          tableKind: { before: 'table', after: 'partitioned' }
        },
        { type: 'column-added', table: hostileTable, column: hostileColumn },
        { type: 'column-removed', table: hostileTable, column: hostileColumn },
        {
          type: 'column-renamed',
          table: hostileTable,
          attnum: 1,
          before: hostile,
          after: hostile + 'x'
        },
        {
          type: 'column-changed',
          table: hostileTable,
          column: hostile,
          fields: {
            type: { before: hostile, after: hostile + 'x' },
            default: { before: hostile, after: hostile + 'x' },
            generated: { before: hostile, after: hostile + 'x' },
            collation: { before: hostile, after: hostile + 'x' }
          }
        },
        { type: 'enum-added', enumType: hostileTable, labels: [hostile, hostile] },
        { type: 'enum-removed', enumType: hostileTable, labels: [hostile] },
        { type: 'enum-renamed', before: hostileTable, after: at(hostile, hostile + 'x') },
        { type: 'enum-moved', before: hostileTable, after: at(hostile) },
        {
          type: 'enum-label-added',
          enumType: hostileTable,
          label: hostile,
          index: 1,
          precededBy: hostile
        },
        { type: 'enum-label-removed', enumType: hostileTable, label: hostile, index: 0 },
        {
          type: 'enum-label-renamed',
          enumType: hostileTable,
          oid: 1,
          before: hostile,
          after: hostile + 'x'
        },
        {
          type: 'enum-labels-reordered',
          enumType: hostileTable,
          labels: { before: [hostile], after: [hostile + 'x'] }
        },
        {
          type: 'constraint-added',
          table: hostileTable,
          constraint: constraint(hostile, hostile, { kind: 'check', validated: false })
        },
        {
          type: 'constraint-removed',
          table: hostileTable,
          constraint: constraint(hostile, hostile)
        },
        {
          type: 'constraint-renamed',
          table: hostileTable,
          oid: 1,
          before: hostile,
          after: hostile + 'x'
        },
        {
          type: 'constraint-changed',
          table: hostileTable,
          before: constraint(hostile, hostile),
          after: constraint(hostile, hostile + 'x', { deferrable: true }),
          fields: ['definition', 'deferrable']
        },
        { type: 'index-added', table: hostileTable, index: indexOf(hostile, hostile) },
        { type: 'index-removed', table: hostileTable, index: indexOf(hostile, hostile) },
        {
          type: 'index-renamed',
          table: hostileTable,
          oid: 1,
          before: hostile,
          after: hostile + 'x'
        },
        {
          type: 'index-changed',
          table: hostileTable,
          before: indexOf(hostile, hostile),
          after: indexOf(hostile, hostile + 'x'),
          fields: ['definition']
        }
      ];
      const leftOut: SnapshotLeftOut[] = [
        { namespace: hostile, name: hostile, why: 'bfloo' },
        { namespace: hostile, name: hostile, why: 'extension', extension: hostile },
        { namespace: hostile, name: hostile, why: 'bookkeeping', tool: hostile }
      ];
      const comment = commentOf(
        recordOf({
          base: revision(hostile, hostile),
          head: revision(hostile, hostile),
          findings,
          changes,
          baseLeftOut: leftOut
        })
      );
      const lines = comment.split('\n');
      // The comment's own lines, the only ones that may start with a tag, heading or mention
      const own = [
        /^<!-- bfloo:review -->$/,
        /^## bfloo review: failed$/,
        /^### (Danger|Warnings|Notes)$/,
        /^<details>$/,
        /^<summary>(All changes|Left out) \(\d+\)<\/summary>$/,
        /^<\/details>$/
      ];
      const stray = lines.filter(
        (line) => /^[<#@]/.test(line) && !own.some((pattern) => pattern.test(line))
      );
      const items = lines.filter((line) => line.startsWith('- '));

      expect(stray).toEqual([]);
      // Each finding, change and left-out entry is one line
      expect(items.length).toBe(findings.length + changes.length + leftOut.length);
      // Only the two blocks' own tags open or close anything
      expect(lines.filter((line) => /^<\/?details>$/.test(line)).length).toBe(4);
    });

    test('keeps a hostile ref, type, default and left-out name in code spans', () => {
      const added: Change = {
        type: 'column-added',
        table: at('t'),
        column: { ...column('c', 'x`</details>'), default: '|\n<b>' }
      };
      const comment = commentOf(
        recordOf({
          base: revision('</details>', '1234567890123456789012345678901234567890'),
          changes: [added],
          baseLeftOut: [{ namespace: 'x', name: 'y', why: 'extension', extension: '</details>' }]
        })
      );

      expect(comment).toContain('Compared `1234567` (merge base of `</details>`)');
      expect(comment).toContain('- Column `t.c` is added (``x`</details>``, default `|\\n<b>`).');
      expect(comment).toContain('- `x.y`: created by the extension `</details>`.');
      // The two blocks' own closing tags are the only lines that close anything
      expect(comment.split('\n').filter((line) => line.startsWith('</')).length).toBe(2);
    });
  });
});
