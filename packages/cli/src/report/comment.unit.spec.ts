// `commentOf`: the marker first, the heading per verdict, the direction, the counts table, the
// findings grouped by table and ordered as the terminal's tree orders them, the changes when there
// are no findings, the next step, the collapsed blocks, the size limit, and hostile names that must
// not break the comment

import { describe, expect, test } from 'bun:test';

import { asCommand, asPath, asVariable, say } from '@bfloo/words';

import { type Accepting, acceptingOf, NO_ACCEPTING } from '../acceptance/accepting.ts';
import { ACCEPTED_DANGERS_DOCS } from '../acceptance/constants.ts';
import { DANGERS, entryFor } from '../acceptance/match.fixtures.ts';
import { matchDangers } from '../acceptance/match.ts';
import { readAcceptances } from '../acceptance/read.ts';
import type { AcceptedDanger } from '../acceptance/types.ts';
import { CONFIG_DOCS } from '../config/constants.ts';
import type { Change } from '../diff/types.ts';
import { FINDING_CODES } from '../findings/codes.fixtures.ts';
import type { Finding } from '../findings/types.ts';
import { FINDINGS_DOCS } from '../review/constants.ts';
import { inlineCode } from '../review/inline-code.ts';
import {
  at,
  CHANGES,
  column,
  constraint,
  FINDINGS,
  found,
  foundConstraint,
  foundIndex,
  indexOf,
  recordOf,
  revision
} from '../review/review.fixtures.ts';
import type { RecordFinding, RecordReference } from '../review/types.ts';
import type { SnapshotLeftOut } from '../snapshot/types.ts';
import { commentOf } from './comment.ts';
import { COMMENT_MAX_CHARS, COMMENT_WRAP_WIDTH } from './constants.ts';
import { changeEntries, findingEntries } from './tree-entries.ts';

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

// What a finding's bullet ends with: its code as a link to its section of the findings page
function link(code: string): string {
  return `([${code}](${FINDINGS_DOCS}#${code}))`;
}

// A table's or an enum type's heading as the comment writes it: the name in a code span, an enum
// type after the word `type`
function headingOf({ kind, name }: { kind: 'table' | 'type'; name: string }): string {
  return `### ${kind === 'type' ? 'type ' : ''}\`${name}\``;
}

// A comment with each wrapped bullet joined into the one line it is on the page: a line that starts
// with two spaces continues the line before it
function flat(comment: string): string {
  return comment.replace(/\n {2}(?=\S)/g, ' ');
}

// The lines of a comment that start a heading, a tag or a mention: the only lines that may do more
// than continue a paragraph or a list
function structural(comment: string): string[] {
  return comment.split('\n').filter((line) => /^[<#@]/.test(line));
}

// The review the design draws: a danger and a note in `users`, a table added, a table left out
const DESIGNED = recordOf({
  base: revision('main', '6d062a8e43eb0f1c2d3e4f5a6b7c8d9e0f1a2b3c'),
  head: revision('drop-nickname', '751f309f67c86198971eab48df152efce3b5771c'),
  findings: [
    found('column-dropped', 'danger', 'nickname', { type: 'text' }),
    foundIndex('index-added', 'note', { unique: false }, 'users_email_idx')
  ],
  changes: [
    { type: 'column-removed', table: at('users'), column: column('nickname', 'text') },
    {
      type: 'index-added',
      table: at('users'),
      index: indexOf('users_email_idx', 'CREATE INDEX users_email_idx ON public.users (email)')
    }
  ],
  baseLeftOut: [{ namespace: 'bfloo', name: 'runs', why: 'bfloo' }]
});

// A table bfloo left out as its own, for a record that has one left out
const OWN_TABLE: SnapshotLeftOut = { namespace: 'bfloo', name: 'runs', why: 'bfloo' };

// The comment's line of the schemas compared, under the direction, for the fixtures' record: it
// compared `public` and saw no other schema (as of 2026-11-28)
const SCHEMAS = '**Schemas compared (1):** `public` _(bfloo/config.yaml)_';

// The italic line under the counts (as of 2026-11-23): what was checked and what was not, and last
// which PostgreSQL the replay ran on (the fixtures' `16.11`), wrapped at `COMMENT_WRAP_WIDTH`, the
// second line under the first with no indent
const SCOPE = [
  '_Checked: tables, columns, constraints, indexes and enum types. Not checked: views, functions,',
  'triggers, sequences, policies, roles, grants and rows. Replayed on PostgreSQL 16.11._'
];

describe('commentOf', () => {
  test('starts with the marker on its own first line and ends with one newline', () => {
    const comment = commentOf(recordOf());

    expect(comment.split('\n')[0]).toBe('<!-- bfloo:review -->');
    expect(comment.endsWith('\n')).toBe(true);
    expect(comment.endsWith('\n\n')).toBe(false);
  });

  test('draws the whole review of the design', () => {
    expect(commentOf(DESIGNED, 'drop-nickname')).toBe(
      [
        '<!-- bfloo:review -->',
        '## ❌ bfloo review: failed: 1 danger blocks this pull request',
        '',
        '`main` 6d062a8 → `drop-nickname` 751f309',
        '',
        '_from where `drop-nickname` branched off `main`_',
        '',
        SCHEMAS,
        '',
        '| Changes | ❌ Dangers | ⚠️ Warnings | ℹ️ Notes |',
        '| ------- | ---------- | ----------- | -------- |',
        '| 2       | 1          | 0           | 1        |',
        '',
        ...SCOPE,
        '',
        '### `users`',
        '',
        '- ❌ **`nickname`**: dropped: its data is lost',
        `  ${link('column-dropped')}`,
        '- ℹ️ **`users_email_idx`**: index added: writes to `users` wait while it is built, unless it is',
        '  built CONCURRENTLY',
        `  ${link('index-added')}`,
        '',
        '**Next:** fix the danger.',
        '',
        '<details>',
        '<summary>All changes (2)</summary>',
        '',
        '### `users`',
        '',
        '- `-` **`nickname`**: column removed',
        '- `+` **`users_email_idx`**: index added',
        '',
        '</details>',
        '',
        '<details>',
        '<summary>Tables not compared (1)</summary>',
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

  describe('the heading', () => {
    test('marks a failed review with a cross and says what blocks the pull request', () => {
      const comment = commentOf(recordOf({ findings: [FINDINGS['column-dropped']] }));

      expect(comment.split('\n')[1]).toBe(
        '## ❌ bfloo review: failed: 1 danger blocks this pull request'
      );
    });

    test('puts the dangers in the plural when there are several', () => {
      const comment = commentOf(
        recordOf({ findings: [FINDINGS['column-dropped'], FINDINGS['table-dropped']] })
      );

      expect(comment.split('\n')[1]).toBe(
        '## ❌ bfloo review: failed: 2 dangers block this pull request'
      );
    });

    test('marks a review that accepted its dangers with a warning, and names the file that did', () => {
      const comment = commentOf(
        recordOf({
          findings: [FINDINGS['column-dropped']],
          accepted: [
            {
              finding: FINDINGS['column-dropped'],
              match: 'exact',
              entry: { path: 'bfloo/accepted-dangers.yaml', line: 5, reason: 'Unused.', new: true }
            }
          ]
        })
      );

      expect(comment.split('\n')[1]).toBe('## ⚠️ bfloo review: passed: 1 danger accepted');
      expect(comment).not.toContain('**Next:**');
    });

    test('says how many dangers block when one is accepted and one is not', () => {
      const comment = commentOf(
        recordOf({
          findings: [FINDINGS['column-dropped'], FINDINGS['table-dropped']],
          accepted: [
            {
              finding: FINDINGS['column-dropped'],
              match: 'exact',
              entry: { path: 'bfloo/accepted-dangers.yaml', line: 5, reason: 'Unused.', new: true }
            }
          ]
        })
      );

      expect(comment.split('\n')[1]).toBe(
        '## ❌ bfloo review: failed: 1 danger blocks this pull request'
      );
      expect(comment).toContain('**Next:** fix the danger.');
    });

    test('marks a passed review with a tick, and says no changes were found in what was checked', () => {
      expect(commentOf(recordOf()).split('\n')[1]).toBe(
        '## ✅ bfloo review: passed: no changes found in what was checked'
      );
    });

    test('says a pass with changes and no findings found no risky steps in what was checked', () => {
      const comment = commentOf(recordOf({ changes: [CHANGES['table-added']] }));

      expect(comment.split('\n')[1]).toBe(
        '## ✅ bfloo review: passed: no destructive or risky steps found in what was checked'
      );
    });

    test('says what is left to read after a pass with findings, only the kinds there are', () => {
      const warning = commentOf(recordOf({ findings: [FINDINGS['table-renamed']] }));
      const both = commentOf(
        recordOf({ findings: [FINDINGS['table-renamed'], FINDINGS['identity-added']] })
      );

      expect(warning.split('\n')[1]).toBe(
        '## ✅ bfloo review: passed: no dangers; 1 warning to read'
      );
      expect(both.split('\n')[1]).toBe(
        '## ✅ bfloo review: passed: no dangers; 1 warning and 1 note to read'
      );
    });
  });

  describe('the direction', () => {
    test('names each side in a code span with its short commit, and the arrow between', () => {
      const comment = commentOf(
        recordOf({
          base: revision('main', '6d062a8e43eb0f1c2d3e4f5a6b7c8d9e0f1a2b3c'),
          head: revision('feat/x', '0123456789abcdef0123456789abcdef01234567')
        })
      );

      expect(comment).toContain('\n`main` 6d062a8 → `feat/x` 0123456\n');
    });

    test.each([
      ['a short hash', '35e3b30'],
      ['a full hash', '35e3b30aabbccddeeff001122334455667788990']
    ])('names a side given as %s once, in a code span', (_, ref) => {
      const commit = '35e3b30aabbccddeeff001122334455667788990';
      const comment = commentOf(
        recordOf({ base: revision(ref, commit), head: revision(ref, commit) })
      );

      expect(comment).toContain('\n`35e3b30` → `35e3b30`\n');
    });

    test('says the head branched off the base, as the terminal does', () => {
      expect(commentOf(recordOf())).toContain('\n_from where `feat/x` branched off `main`_\n');
    });

    test('shows the name given for the head, which is the branch for a head given as HEAD', () => {
      const comment = commentOf(recordOf({ head: revision('HEAD', 'b'.repeat(40)) }), 'feat/y');

      expect(comment).toContain('→ `feat/y` bbbbbbb\n');
      expect(comment).toContain('_from where `feat/y` branched off `main`_');
    });

    test("shows the head's ref as typed when no name is given", () => {
      expect(commentOf(recordOf({ head: revision('HEAD', 'b'.repeat(40)) }))).toContain(
        '→ `HEAD` bbbbbbb\n'
      );
    });
  });

  describe('what was checked', () => {
    test('is one italic line under the counts table, a blank line between, wrapped as the comment is', () => {
      const lines = commentOf(recordOf({ changes: [CHANGES['table-added']] })).split('\n');
      const table = lines.findIndex((line) => line.startsWith('| 1 '));

      expect(lines.slice(table + 1, table + 5)).toEqual(['', ...SCOPE, '']);
      expect(SCOPE.every((line) => line.length <= COMMENT_WRAP_WIDTH)).toBe(true);
    });

    test('reads as the one line the page draws, joined as Markdown joins a wrapped paragraph', () => {
      const joined = SCOPE.join(' ');

      expect(joined).toBe(
        '_Checked: tables, columns, constraints, indexes and enum types. Not checked: views, functions, triggers, sequences, policies, roles, grants and rows. Replayed on PostgreSQL 16.11._'
      );
    });

    test('ends with the PostgreSQL version as the server named it, the record’s own', () => {
      const comment = commentOf(recordOf({ engineVersion: '16.4' }));

      expect(comment).toContain(' Replayed on PostgreSQL 16.4._\n');
      expect(comment).not.toContain('16.11');
    });

    test('has no word of submodules for a repository with none', () => {
      expect(commentOf(recordOf())).not.toContain('submodules');
    });

    test('says under it, in italics, that git submodules are not checked out, once', () => {
      const comment = commentOf(recordOf({ submodules: true }));
      const lines = comment.split('\n');
      const scope = lines.indexOf(SCOPE[0] ?? '');
      const warning = lines.slice(scope + SCOPE.length + 1, scope + SCOPE.length + 3);

      expect(lines.slice(scope, scope + SCOPE.length + 1)).toEqual([...SCOPE, '']);
      expect(warning.join(' ')).toBe(
        '_⚠️ this repository has git submodules; the replay does not check them out, so migrations inside one are not run_'
      );
      expect(warning.every((line) => line.length <= COMMENT_WRAP_WIDTH)).toBe(true);
      expect(lines[scope + SCOPE.length + 3]).toBe('');
      expect(comment.split('git submodules')).toHaveLength(2);
    });

    test('says where the major came from after the version, when the run says it', () => {
      const comment = commentOf(recordOf({ engineVersion: '17.4' }), undefined, undefined, {
        source: say`(${asCommand('--engine-version')})`
      });

      // The line is wrapped, so the sentence may break at any of its spaces
      expect(comment.replaceAll('\n', ' ')).toContain(
        ' Replayed on PostgreSQL 17.4 (--engine-version)._ '
      );
    });

    test('says the image the config gave, in the footer’s words, after the version', () => {
      const comment = commentOf(recordOf({ engineVersion: '17.12' }), undefined, undefined, {
        source: say`(${asPath('bfloo/config.yaml')})`,
        image: 'supabase/postgres:17.12.0.002'
      });

      expect(comment.replace(/\n(?=\S)/g, ' ').replaceAll('\n', ' ')).toContain(
        'Replayed on PostgreSQL 17.12 (bfloo/config.yaml), on the image supabase/postgres:17.12.0.002 (bfloo/config.yaml).'
      );
    });

    test('says the note of an unused image after the scope line, with the link', () => {
      const comment = commentOf(recordOf({ engineVersion: '17.12' }), undefined, undefined, {
        source: say`(${asVariable('BFLOO_REPLAY_DATABASE_URL')})`,
        imageNotUsed: {
          image: 'supabase/postgres:17.12.0.002',
          databases: ['main'],
          variable: 'BFLOO_REPLAY_DATABASE_URL'
        }
      });
      // The paragraphs, each wrapped line joined into the one line it is on the page
      const paragraphs = comment.split('\n\n').map((paragraph) => paragraph.replaceAll('\n', ' '));
      const scope = paragraphs.findIndex((paragraph) => paragraph.startsWith('_Checked:'));

      expect(paragraphs[scope + 1]).toBe(
        `ℹ️ \`bfloo/config.yaml\` names the image \`supabase/postgres:17.12.0.002\` for \`main\`; the run used the database given in \`BFLOO_REPLAY_DATABASE_URL\`, so the image was not used. [Every config option](${CONFIG_DOCS})`
      );
    });

    test('says no such note when the run has none', () => {
      const comment = commentOf(recordOf(), undefined, undefined, {
        image: 'supabase/postgres:17.12.0.002'
      });

      expect(comment).not.toContain('so the image was not used');
    });

    test('says nothing of a config when it was read, nor of where the major came from by default', () => {
      // Not the line of the schemas, which names the config's file as it always does
      const comment = commentOf(recordOf()).replace(SCHEMAS, '');

      expect(comment).not.toContain('config');
      expect(comment).not.toContain('(--engine-version)');
    });

    test('says the variable after the version when the database given chose the major', () => {
      const comment = commentOf(recordOf({ engineVersion: '15.20' }), undefined, undefined, {
        source: say`(${asVariable('BFLOO_REPLAY_DATABASE_URL')})`
      });

      expect(comment.replace(/\n(?=\S)/g, ' ')).toContain(
        'Replayed on PostgreSQL 15.20 (BFLOO_REPLAY_DATABASE_URL).'
      );
    });

    test.each([
      { name: 'a pass with no changes', record: recordOf({ submodules: true }) },
      {
        name: 'a failure',
        record: recordOf({ submodules: true, findings: [FINDINGS['column-dropped']] })
      }
    ])('says it in $name too', ({ record }) => {
      expect(commentOf(record)).toContain('does not check them out');
    });

    test.each([
      { name: 'a pass with no changes', record: recordOf() },
      { name: 'a pass with findings', record: recordOf({ findings: [FINDINGS['table-renamed']] }) },
      { name: 'a failure', record: recordOf({ findings: [FINDINGS['column-dropped']] }) }
    ])('is in $name, once', ({ record }) => {
      const comment = commentOf(record);

      expect(comment).toContain(`\n\n${SCOPE.join('\n')}\n\n`);
      expect(comment.split('Not checked:')).toHaveLength(2);
    });

    test('comes before the findings and the changes, after the note under the direction', () => {
      const comment = commentOf(DESIGNED, 'drop-nickname');

      expect(comment.indexOf('_from where')).toBeLessThan(comment.indexOf('| Changes'));
      expect(comment.indexOf('| 2 ')).toBeLessThan(comment.indexOf(SCOPE[0] ?? ''));
      expect(comment.indexOf(SCOPE[0] ?? '')).toBeLessThan(comment.indexOf('### `users`'));
    });

    test('is above the line that says there are no schema changes', () => {
      const comment = commentOf(recordOf());

      expect(comment.indexOf(SCOPE[0] ?? '')).toBeLessThan(comment.indexOf('No schema changes.'));
    });
  });

  describe('the counts', () => {
    test('are a one-row table: the changes, then each severity, a zero shown as 0', () => {
      const comment = commentOf(recordOf({ changes: [CHANGES['table-added']] }));

      expect(comment).toContain(
        [
          '| Changes | ❌ Dangers | ⚠️ Warnings | ℹ️ Notes |',
          '| ------- | ---------- | ----------- | -------- |',
          '| 1       | 0          | 0           | 0        |'
        ].join('\n')
      );
    });

    test('count each severity of the findings and every change', () => {
      const comment = commentOf(
        recordOf({
          findings: [
            FINDINGS['column-dropped'],
            FINDINGS['table-renamed'],
            FINDINGS['index-added']
          ],
          changes: Object.values(CHANGES)
        })
      );

      expect(comment).toContain('| 29      | 1          | 1           | 1        |');
    });

    test('are one row under one heading row, whatever the counts', () => {
      const comment = commentOf(
        recordOf({
          findings: Object.values(FINDINGS),
          changes: Object.values(CHANGES)
        })
      );
      const rows = comment.split('\n').filter((line) => line.startsWith('|'));

      expect(rows.length).toBe(3);
      expect(rows[1]).toMatch(/^\| -+ \| -+ \| -+ \| -+ \|$/);
      expect(rows[2]).toMatch(/^\| \d+ +\| \d+ +\| \d+ +\| \d+ +\|$/);
    });
  });

  describe('the findings', () => {
    test('are grouped by table under a heading with the table in a code span', () => {
      const comment = commentOf(
        recordOf({
          findings: [
            found('column-dropped', 'danger', 'a'),
            found('column-dropped', 'danger', 'b', {}, at('orders'))
          ]
        })
      );

      expect(flat(comment)).toContain(
        [
          '### `users`',
          '',
          `- ❌ **\`a\`**: dropped: its data is lost ${link('column-dropped')}`,
          '',
          '### `orders`',
          '',
          `- ❌ **\`b\`**: dropped: its data is lost ${link('column-dropped')}`
        ].join('\n')
      );
    });

    test('name a table of another schema with its schema', () => {
      const comment = commentOf(
        recordOf({ findings: [found('column-dropped', 'danger', 'a', {}, at('events', 'audit'))] })
      );

      expect(comment).toContain('### `audit.events`\n');
    });

    test('put the tables holding a danger first, then a warning, then only notes', () => {
      const comment = commentOf(
        recordOf({
          findings: [
            found('identity-added', 'note', 'id', { kind: 'by default' }, at('notes')),
            found('table-renamed', 'warning', null, { before: 'a' }, at('warns')),
            found('column-dropped', 'danger', 'c', {}, at('dangers'))
          ]
        })
      );
      const headings = comment.split('\n').filter((line) => line.startsWith('### '));

      expect(headings).toEqual(['### `dangers`', '### `warns`', '### `notes`']);
    });

    test('put the gravest first within a table, the rest in the diff’s order', () => {
      const comment = commentOf(
        recordOf({
          findings: [
            foundIndex('index-added', 'note', { unique: false }, 'first_note'),
            found('default-removed', 'note', 'second_note', { before: '1' }),
            found('column-dropped', 'danger', 'the_danger')
          ]
        })
      );
      const objects = comment
        .split('\n')
        .filter((line) => line.startsWith('- '))
        .map((line) => /\*\*`(.*?)`\*\*/.exec(line)?.[1]);

      expect(objects).toEqual(['the_danger', 'first_note', 'second_note']);
    });

    test('keep the order the terminal’s tree gives them', () => {
      const findings = [
        FINDINGS['default-removed'],
        FINDINGS['table-renamed'],
        FINDINGS['column-dropped'],
        FINDINGS['table-dropped'],
        FINDINGS['index-added']
      ];
      const record = recordOf({ findings });
      const comment = commentOf(record);
      const objects = findingEntries(record.findings).map(({ object }) => object);
      const shown = comment
        .split('\n')
        .filter((line) => line.startsWith('- '))
        .map((line) => /\*\*`(.*?)`\*\*/.exec(line)?.[1] ?? null);

      // Every finding is a bullet, and each with an object shows it, so two misses of the pattern
      // cannot pass for two findings without one
      expect(shown).toHaveLength(findings.length);
      expect(shown.filter((object) => object !== null)).toHaveLength(
        objects.filter((object) => object !== null).length
      );
      expect(shown).toEqual(objects);
    });

    test('tell a finding about the table itself without an object', () => {
      const comment = commentOf(recordOf({ findings: [FINDINGS['table-dropped']] }));

      expect(flat(comment)).toContain(`- ❌ dropped: its data is lost ${link('table-dropped')}`);
    });

    test('tell the names in a finding’s words in code spans', () => {
      const comment = commentOf(
        recordOf({
          findings: [
            foundIndex('index-added', 'note', { unique: false }, 'users_email_idx'),
            found('table-renamed', 'warning', null, { before: 'users' }, at('people'))
          ]
        })
      );

      expect(comment).toContain('index added: writes to `users` wait while it is built');
      expect(comment).toContain('renamed from `users`: code that still uses the old name fails');
    });

    test('put an enum type under a heading after the word type, its label as the object', () => {
      const comment = commentOf(recordOf({ findings: [FINDINGS['enum-label-removed']] }));

      expect(flat(comment)).toContain(
        `### type \`status\`\n\n- ❌ **\`ARCHIVED\`**: label removed: the migration fails if any row still holds it ${link('enum-label-removed')}\n`
      );
    });

    test('tell a constraint finding by the constraint’s name, its definition in a code span', () => {
      const comment = commentOf(recordOf({ findings: [FINDINGS['constraint-replaced']] }));

      expect(comment).toContain('- ⚠️ **`c`**: check constraint changes from');
      expect(comment).toContain('`CHECK ((age > 0))` to `CHECK ((age > 18))`');
    });

    test('link each finding’s code to its own section of the findings page', () => {
      const comment = commentOf(recordOf({ findings: [FINDINGS['column-dropped']] }));

      expect(comment).toContain(
        '([column-dropped](https://github.com/Bfloo-App/bfloo/blob/main/manual/cli/findings.md#column-dropped))'
      );
    });

    test('link a finding whose record holds no link to its section of the findings page', () => {
      // A record from elsewhere, its finding without the `docs` the record would have written
      const record = recordOf({ findings: [FINDINGS['column-dropped']] });
      const bare = JSON.parse(JSON.stringify(record));
      delete bare.findings[0].docs;

      expect(commentOf(bare)).toContain(link('column-dropped'));
      expect(commentOf(bare)).not.toContain('()');
    });

    test.each(FINDING_CODES.map((code) => ({ code })))(
      'links $code to its own section',
      ({ code }) => {
        expect(commentOf(recordOf({ findings: [FINDINGS[code]] }))).toContain(link(code));
      }
    );

    test('wrap a long bullet at the width with two spaces under its text', () => {
      const comment = commentOf(recordOf({ findings: [FINDINGS['partition-attached']] }));
      const lines = comment.split('\n');
      const start = lines.findIndex((line) => line.startsWith('- ⚠️ '));
      const end = lines.findIndex((line, at) => at > start && line === '');
      const bullet = lines.slice(start, end);

      expect(bullet.length).toBeGreaterThan(2);
      expect(
        bullet.slice(1).every((line) => line.startsWith('  ') && !line.startsWith('   '))
      ).toBe(true);
      // Joined again, the bullet is the one line it was
      expect(bullet.map((line) => line.trim()).join(' ')).toContain(
        'the migration fails if a row does not fit, and the table is locked'
      );
      expect(bullet.slice(0, -1).every((line) => line.length <= COMMENT_WRAP_WIDTH)).toBe(true);
    });
  });

  describe('the next step', () => {
    test('names the file of a project in a subfolder by its path from the repository’s root', () => {
      const record = recordOf({ findings: [FINDINGS['column-dropped']] });

      const comment = commentOf(record, record.head.ref, {
        ...NO_ACCEPTING,
        entries: ['- code: column-dropped'],
        file: 'apps/api/bfloo/accepted-dangers.yaml'
      });

      expect(comment).toContain(
        '**Next:** fix the danger, or accept it: add this entry to `apps/api/bfloo/accepted-dangers.yaml`.'
      );
    });

    test('is the terminal’s words for a failed review, its file in a code span', () => {
      const comment = commentOf(recordOf({ findings: [FINDINGS['column-dropped']] }), undefined, {
        ...NO_ACCEPTING,
        entries: ['- code: column-dropped']
      });

      expect(comment).toContain(
        '\n**Next:** fix the danger, or accept it: add this entry to `bfloo/accepted-dangers.yaml`.\n'
      );
    });

    test('says only to fix the dangers when there are no entries to paste', () => {
      const comment = commentOf(
        recordOf({ findings: [FINDINGS['column-dropped'], FINDINGS['table-dropped']] })
      ).replace(SCHEMAS, '');

      expect(comment).toContain('\n**Next:** fix the dangers.\n');
      expect(comment).not.toContain('accept');
      expect(comment).not.toContain('yaml');
    });

    test('puts the dangers in the plural when there are several', () => {
      const comment = commentOf(
        recordOf({ findings: [FINDINGS['column-dropped'], FINDINGS['table-dropped']] }),
        undefined,
        { ...NO_ACCEPTING, entries: ['- code: column-dropped', '- code: table-dropped'] }
      );

      expect(comment).toContain(
        '**Next:** fix the dangers, or accept them: add these entries to `bfloo/accepted-dangers.yaml`.'
      );
    });

    test('comes after the findings and before the collapsed blocks', () => {
      const comment = commentOf(DESIGNED);

      expect(comment.indexOf('### `users`')).toBeLessThan(comment.indexOf('**Next:**'));
      expect(comment.indexOf('**Next:**')).toBeLessThan(comment.indexOf('<details>'));
    });

    test('is left out when the review passed', () => {
      expect(commentOf(recordOf({ findings: [FINDINGS['table-renamed']] }))).not.toContain('Next:');
    });

    test('does not repeat the old sentence that the check fails', () => {
      const comment = commentOf(recordOf({ findings: [FINDINGS['column-dropped']] }));

      expect(comment).not.toContain('The check fails');
      expect(comment).not.toContain('Findings: danger');
    });
  });

  describe('with no findings', () => {
    test('list the changes grouped by table, each with its sign, and no block repeats them', () => {
      const comment = commentOf(
        recordOf({
          changes: [CHANGES['table-added'], CHANGES['column-removed'], CHANGES['index-added']]
        })
      );

      expect(comment).toContain(
        [
          '### `users`',
          '',
          '- `+` table added',
          '- `-` **`email`**: column removed',
          '',
          '### `pet`',
          '',
          '- `+` **`pet_species_idx`**: index added'
        ].join('\n')
      );
      expect(comment).not.toContain('<details>');
      expect(comment).not.toContain('Next:');
    });

    test('keep the order of the diff, as the terminal’s tree of changes does', () => {
      const changes = [CHANGES['column-removed'], CHANGES['table-added'], CHANGES['enum-added']];
      const comment = commentOf(recordOf({ changes }));
      const shown = comment.split('\n').filter((line) => line.startsWith('### '));
      const groups = [...new Set(changeEntries(changes).map(({ group }) => headingOf(group)))];

      expect(shown).toEqual(groups);
    });

    test('tell the names in a change’s words in code spans', () => {
      const comment = commentOf(
        recordOf({ changes: [CHANGES['table-renamed'], CHANGES['column-added']] })
      );

      expect(comment).toContain('- `~` renamed from `users`');
      expect(comment).toContain('column added (');
    });

    test('say there are no schema changes in one line when there is nothing at all', () => {
      const comment = commentOf(recordOf());

      expect(comment).toContain('No schema changes.\n');
      expect(comment).not.toContain('###');
      expect(comment).not.toContain('<details>');
    });
  });

  describe('the collapsed blocks', () => {
    test('list every change by table when there are findings', () => {
      const comment = commentOf(
        recordOf({
          findings: [FINDINGS['column-dropped']],
          changes: [CHANGES['table-added'], CHANGES['column-removed']]
        })
      );

      expect(comment).toContain(
        [
          '<details>',
          '<summary>All changes (2)</summary>',
          '',
          '### `users`',
          '',
          '- `+` table added',
          '- `-` **`email`**: column removed',
          '',
          '</details>'
        ].join('\n')
      );
    });

    test('have no block of changes when the findings have no changes', () => {
      const comment = commentOf(recordOf({ findings: [FINDINGS['column-dropped']] }));

      expect(comment).not.toContain('No schema changes.');
      expect(comment).not.toContain('<details>');
    });

    test('list the tables left out, each in its words, in a block of their own', () => {
      const comment = commentOf(
        recordOf({
          baseLeftOut: [
            { namespace: 'bfloo', name: 'runs', why: 'bfloo' },
            { namespace: 'public', name: '_prisma_migrations', why: 'bookkeeping', tool: 'Prisma' },
            { namespace: 'public', name: 'spatial_ref_sys', why: 'extension', extension: 'postgis' }
          ]
        })
      );

      expect(comment).toContain('<summary>Tables not compared (3)</summary>');
      expect(comment).toContain('bfloo did not compare these tables.');
      expect(comment).toContain("- `bfloo.runs`: bfloo's own table.");
      expect(comment).toContain(
        "- `_prisma_migrations`: named as a migration tool's own table (Prisma)."
      );
      expect(comment).toContain('- `spatial_ref_sys`: created by the extension `postgis`.');
    });

    test('wrap a long left-out bullet with two spaces under its text, keeping its code span whole', () => {
      const tool = 'Prisma, Drizzle, Flyway, Liquibase, Knex, Sequelize, TypeORM, Alembic, Django';
      const comment = commentOf(
        recordOf({
          baseLeftOut: [{ namespace: 'public', name: 'migrations', why: 'bookkeeping', tool }]
        })
      );
      const bullet = comment.split('\n').findIndex((line) => line.startsWith('- `migrations`: '));
      const lines = comment.split('\n').slice(bullet);

      expect(bullet).toBeGreaterThan(-1);
      expect(lines[1]).toStartWith('  ');
      expect(lines[1]).not.toStartWith('   ');
      expect(lines.slice(0, 2).every((line) => line.length <= COMMENT_WRAP_WIDTH)).toBe(true);
      expect(flat(comment)).toContain(`(${tool})`);
    });

    test('name every tool that shares a left-out table name', () => {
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

      expect(flat(comment)).toContain(
        "- `schema_migrations`: named as a migration tool's own table (Rails, golang-migrate, dbmate or Ecto)."
      );
    });

    test('tell a record with only left-out tables as no changes, with the block', () => {
      const comment = commentOf(
        recordOf({ baseLeftOut: [{ namespace: 'bfloo', name: 'runs', why: 'bfloo' }] })
      );

      expect(comment).toContain('No schema changes.');
      expect(comment).toContain('<summary>Tables not compared (1)</summary>');
      expect(comment.split('<details>').length - 1).toBe(1);
    });
  });

  describe('size limit', () => {
    // A change that adds a table with the given number in its name
    const added = (n: number): Change => ({
      type: 'table-added',
      table: at(`table_number_${n}`),
      tableKind: 'table'
    });

    test('stays within the budget with a link on every finding', () => {
      expect(commentOf(recordOf({ findings: Object.values(FINDINGS) })).length).toBeLessThanOrEqual(
        COMMENT_MAX_CHARS
      );
    });

    test('cuts the list of changes to the budget and says how many more there are', () => {
      const changes = Array.from({ length: 3000 }, (_, n) => added(n));
      const comment = commentOf(recordOf({ changes }));

      expect(comment.length).toBeLessThanOrEqual(COMMENT_MAX_CHARS);
      expect(comment.split('\n')[0]).toBe('<!-- bfloo:review -->');
      expect(comment).toContain('| 3000    |');
      expect(comment).toMatch(/\n- and \d+ more, see the review record\n/);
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
      expect(comment).toContain('| 3000    | 200        | 0           | 1500     |');
      expect(comment.split('dropped: its data is lost').length - 1).toBe(200);
      expect(comment).toMatch(/\n- and \d+ more, see the review record\n/);
      expect(comment).toContain('<summary>Tables not compared (3000)</summary>');
      expect(comment).toContain('**Next:**');
      expect(comment.split('</details>').length - 1).toBe(2);
    });

    test('keeps a small finding after partition findings whose very long bounds are cut', () => {
      // Each longer than the whole comment may be, so an uncut row would stop the list
      const bound = `FOR VALUES IN (${'1, '.repeat(25000)}1)`;
      const huge = (n: number): Finding =>
        found(
          'partition-attached',
          'warning',
          null,
          { parentNamespace: 'public', parentName: 'events', bound },
          at(`events_${n}`)
        );
      const comment = commentOf(
        recordOf({
          findings: [
            found('column-dropped', 'danger', 'gone', {}, at('users')),
            huge(1),
            huge(2),
            huge(3),
            FINDINGS['index-removed']
          ]
        })
      );

      expect(comment).toContain('index removed: queries that used it may get slower');
      expect(comment).not.toContain(' more, see the review record');
      expect(comment.length).toBeLessThan(5000);
    });

    test('holds the budget when every change carries a very long partition bound', () => {
      // 400 partitions attached, each with bounds of 5,000 characters: too long to list all
      const bound = `FOR VALUES IN (${'1, '.repeat(1700)}1)`;
      const changes = Array.from({ length: 400 }, (_, n): Change => ({
        type: 'partition-attached',
        table: at(`events_${n}`),
        parent: at('events'),
        bound
      }));
      const comment = commentOf(recordOf({ changes }));

      expect(bound.length).toBeGreaterThan(4900);
      expect(comment.length).toBeLessThanOrEqual(COMMENT_MAX_CHARS);
      expect(comment).toMatch(/\n- and \d+ more, see the review record\n/);
    });

    test('says nothing of more when everything fits', () => {
      const comment = commentOf(recordOf({ changes: [added(1), added(2)] }));

      expect(comment).not.toContain('more, see the review record');
    });
  });

  describe('hostile names', () => {
    // One name holding a backtick, a closing tag, a pipe, a newline, a heading, a mention and a tag
    const hostile = 'a`b</details>|c\n# @octocat <img src=x onerror=alert(1)>';

    // That name as a code span in one line, as the comment writes it
    const span = '``a`b</details>|c\\n# @octocat <img src=x onerror=alert(1)>``';

    test('keeps a hostile column in one code span on one line', () => {
      const finding = found('column-dropped', 'danger', hostile, {}, at('t'));
      const comment = commentOf(recordOf({ findings: [finding] }));

      expect(comment).toContain(`- ❌ **${span}**: dropped: its data is lost`);
    });

    test('keeps a hostile table in the heading in one code span', () => {
      const finding = found('column-dropped', 'danger', 'c', {}, at(hostile));
      const comment = commentOf(recordOf({ findings: [finding] }));

      expect(comment).toContain(`\n### ${span}\n`);
    });

    test('adds no line, tag or block of its own', () => {
      const finding = found('column-dropped', 'danger', hostile, {}, at(hostile));
      const change = { ...CHANGES['column-removed'], table: at(hostile) };
      const comment = commentOf(recordOf({ findings: [finding], changes: [change] }));

      // Only the comment's own lines start a block, a heading or a tag
      expect(structural(comment)).toEqual([
        '<!-- bfloo:review -->',
        `## ❌ bfloo review: failed: 1 danger blocks this pull request`,
        `### ${span}`,
        '<details>',
        '<summary>All changes (1)</summary>',
        `### ${span}`,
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
          type: 'constraint-made-again',
          table: hostileTable,
          before: constraint(hostile, hostile),
          after: constraint(hostile + 'x', hostile)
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
        }),
        hostile
      );
      const lines = comment.split('\n');
      // The comment's own lines, the only ones that may start with a tag, heading or mention: a
      // heading is the marker, the verdict, a table's name in a code span, or a block's own
      const own = [
        /^<!-- bfloo:review -->$/,
        /^## ❌ bfloo review: failed: \d+ dangers block this pull request$/,
        /^### (type )?`/,
        /^<details>$/,
        /^<summary>(All changes|Tables not compared) \(\d+\)<\/summary>$/,
        /^<\/details>$/
      ];
      const stray = structural(comment).filter(
        (line) => !own.some((pattern) => pattern.test(line))
      );

      expect(stray).toEqual([]);
      // Only the two blocks' own tags open or close anything
      expect(lines.filter((line) => /^<\/?details>$/.test(line)).length).toBe(4);
    });

    test('keeps the earlier name of a constraint made again under a new name in a code span', () => {
      const was = 'a`</details>b';
      const finding = foundConstraint(
        'constraint-made-again',
        'warning',
        {
          kind: 'unique',
          beforeName: was,
          afterName: 'new_name',
          referencesNamespace: null,
          referencesName: null
        },
        'new_name'
      );
      const comment = commentOf(recordOf({ findings: [finding] }));

      expect(flat(comment)).toContain('(it was ``a`</details>b``)');
      expect(structural(comment).filter((line) => line.includes('</details>'))).toEqual([]);
    });

    test('keeps a dropped field value of a changed column in one code span on one line', () => {
      // A long value with a backtick, a closing tag and spaces, so a wrap could split its span
      const before = `x\`</details> ${'long word '.repeat(30)}`;
      const changed: Change = {
        type: 'column-changed',
        table: at('t'),
        column: 'c',
        fields: { default: { before, after: null } }
      };
      const comment = commentOf(recordOf({ changes: [changed] }));
      const span = inlineCode(before);

      expect(span.startsWith('``x`</details> ')).toBe(true);
      expect(flat(comment)).toContain(`default dropped: ${span}`);
      // The span is whole on one line of the source, as wrapping never breaks inside one
      expect(comment.split('\n')).toContain(`  ${span}`);
      expect(structural(comment).filter((line) => line.includes('</details>'))).toEqual([]);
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

      expect(comment).toContain('`</details>` 1234567 →');
      expect(comment).toContain(
        '- `+` **`c`**: column added (``x`</details>``, default `|\\n<b>`)'
      );
      expect(comment).toContain('- `x.y`: created by the extension `</details>`.');
      // The one block's own closing tag is the only line that closes anything
      expect(comment.split('\n').filter((line) => line.startsWith('</')).length).toBe(1);
    });
  });

  describe('accepted dangers', () => {
    // The usual file at the repository's root
    const FILE = 'bfloo/accepted-dangers.yaml';

    // The comment of a review of the findings against the entries of a file, as `bfloo review`
    // builds it: the dangers the entries accept, what the texts add, and the comment
    function reviewed(
      findings: Finding[],
      entries: AcceptedDanger[],
      options: {
        file?: string;
        database?: string;
        earlier?: number[];
        exists?: boolean;
        uncommitted?: boolean;
      } = {}
    ): { comment: string; accepting: Accepting } {
      const path = options.file ?? FILE;
      const { accepted, accepting } = acceptingOf({
        file: {
          entries,
          earlier: options.earlier ?? [],
          path,
          shown: path,
          ...(options.exists === undefined ? {} : { exists: options.exists }),
          ...(options.uncommitted === undefined ? {} : { uncommitted: options.uncommitted })
        },
        findings,
        ...(options.database === undefined
          ? {}
          : { database: options.database, entryDatabase: options.database })
      });
      const record = recordOf({ findings, accepted });
      return { comment: commentOf(record, record.head.ref, accepting), accepting };
    }

    // An entry accepting `column-dropped`, with the given reason, at line 5
    function dropping(reason: string): AcceptedDanger {
      return { ...entryFor('column-dropped'), reason };
    }

    // The lines of the first fenced block of a comment, between its fences
    function fenced(comment: string): string[] {
      const lines = comment.split('\n');
      const open = lines.findIndex((line) => line.startsWith('```'));
      const close = lines.findIndex((line, at) => at > open && /^`{3,}$/.test(line));
      return lines.slice(open + 1, close);
    }

    // The entries a file's text holds; none when it has problems, which a test then fails on
    function entriesOf(text: string): AcceptedDanger[] {
      const read = readAcceptances(text);
      return 'entries' in read ? read.entries : [];
    }

    test('draws a review that accepted its danger, whole', () => {
      const { comment } = reviewed(
        [DANGERS['column-dropped']],
        [dropping('Unused since the March release; copied to the archive first.')]
      );

      expect(comment).toBe(
        [
          '<!-- bfloo:review -->',
          '## ⚠️ bfloo review: passed: 1 danger accepted',
          '',
          '`main` aaaaaaa → `feat/x` bbbbbbb',
          '',
          '_from where `feat/x` branched off `main`_',
          '',
          SCHEMAS,
          '',
          '| Changes | ❌ Dangers     | ⚠️ Warnings | ℹ️ Notes |',
          '| ------- | -------------- | ----------- | -------- |',
          '| 0       | 1 (1 accepted) | 0           | 0        |',
          '',
          ...SCOPE,
          '',
          '### `users`',
          '',
          '- ❌ **`nickname`**: dropped: its data is lost',
          `  ${link('column-dropped')},`,
          '  accepted in `bfloo/accepted-dangers.yaml` line 5: “Unused since the March release; copied to the',
          '  archive first.”',
          '',
          '**This pull request accepts 1 danger.** Approve it only if each reason holds.',
          ''
        ].join('\n')
      );
    });

    test('counts the dangers with how many were accepted, and only then', () => {
      const accepted = reviewed([DANGERS['column-dropped']], [dropping('Unused.')]).comment;
      const none = reviewed([DANGERS['column-dropped']], []).comment;

      expect(accepted).toContain('| 1 (1 accepted) |');
      expect(none).not.toContain('accepted)');
    });

    test('ends the danger’s bullet with its entry’s file, line and reason, the mark kept', () => {
      const { comment } = reviewed([DANGERS['column-dropped']], [dropping('Copied first.')]);

      expect(flat(comment)).toContain(
        `- ❌ **\`nickname\`**: dropped: its data is lost ${link('column-dropped')}, accepted in \`${FILE}\` line 5: “Copied first.”`
      );
    });

    test('tells the reviewer what is accepted, in the plural for several, and not otherwise', () => {
      const one = reviewed([DANGERS['column-dropped']], [dropping('Unused.')]).comment;
      const two = reviewed(
        [DANGERS['column-dropped'], DANGERS['table-dropped']],
        [dropping('Unused.'), entryFor('table-dropped')]
      ).comment;
      const none = reviewed([DANGERS['column-dropped']], []).comment;

      expect(one).toContain(
        '\n**This pull request accepts 1 danger.** Approve it only if each reason holds.\n'
      );
      expect(two).toContain('\n**This pull request accepts 2 dangers.** Approve');
      expect(none).not.toContain('This pull request accepts');
    });

    test('has no next step, as the review passed', () => {
      const { comment } = reviewed([DANGERS['column-dropped']], [dropping('Unused.')]);

      expect(comment).not.toContain('**Next:**');
      expect(comment).not.toContain('```');
    });

    test('names the file by its path from the repository’s root for a project in a subfolder', () => {
      const file = 'apps/api/bfloo/accepted-dangers.yaml';

      const passed = reviewed([DANGERS['column-dropped']], [dropping('Unused.')], { file });
      const failed = reviewed([DANGERS['table-dropped']], [], { file });

      expect(passed.comment.split('\n')[1]).toBe('## ⚠️ bfloo review: passed: 1 danger accepted');
      expect(flat(passed.comment)).toContain(`accepted in \`${file}\` line 5: “Unused.”`);
      expect(failed.comment).toContain(`or accept it: add this entry to \`${file}\`.\n`);
    });

    test('shows a reason with Markdown, a mention and a new line in it inert', () => {
      const reason =
        'Line one\n# not a heading <img src=x onerror=alert(1)> `tick` | pipe [x](http://evil.example) @octocat @org/team *bold* #12 https://evil.example ' +
        String.fromCodePoint(0x202e) +
        'end';

      const { comment } = reviewed([DANGERS['column-dropped']], [dropping(reason)]);

      // 1. Everything on one line, nothing that starts a block, a tag or a heading of its own
      expect(structural(comment)).toEqual([
        '<!-- bfloo:review -->',
        '## ⚠️ bfloo review: passed: 1 danger accepted',
        '### `users`'
      ]);

      const accepted = flat(comment)
        .split('\n')
        .find((line) => line.includes('accepted in'));

      expect(accepted).toContain(
        '“Line one `#` not a heading \\<img src=x onerror=alert(1)\\> \\`tick\\` \\| pipe `[x](http://evil.example)` `@octocat` `@org/team` \\*bold\\* `#12` `https://evil.example` \\\\u{202e}end”'
      );
    });

    test('puts every mention, link and address of a reason in a code span, so none pings anyone', () => {
      const { comment } = reviewed(
        [DANGERS['column-dropped']],
        [dropping('ask @octocat or a@b.example, see #12 and www.evil.example')]
      );

      expect(flat(comment)).toContain(
        '“ask `@octocat` or `a@b.example`, see `#12` and `www.evil.example`”'
      );
      expect(comment).not.toMatch(/(^|[^`])@octocat/);
    });

    test('keeps a long reason on wrapped lines that read as the one bullet', () => {
      const reason = 'Nobody has read nickname since the March release. '.repeat(4).trim();

      const { comment } = reviewed([DANGERS['column-dropped']], [dropping(reason)]);

      const lines = comment.split('\n');
      const start = lines.findIndex((line) => line.startsWith('- ❌'));

      expect(lines[start + 1]).toMatch(/^ {2}\S/);
      expect(flat(comment)).toContain(`“${reason}”`);
    });

    test('puts the entry to paste in a yaml block under the next step of a failed review, then the link', () => {
      const { comment } = reviewed([DANGERS['column-dropped']], []);

      expect(comment).toContain(
        [
          '**Next:** fix the danger, or accept it: add this entry to `bfloo/accepted-dangers.yaml`.',
          '',
          '```yaml',
          '  - code: column-dropped',
          '    schema: public',
          '    table: users',
          '    column: nickname',
          '    reason: <why it is safe>',
          '```',
          '',
          `[How to accept a danger](${ACCEPTED_DANGERS_DOCS})`,
          ''
        ].join('\n')
      );
    });

    test('puts no rule around the block and no link when there are no entries to paste', () => {
      const record = recordOf({ findings: [FINDINGS['column-dropped']] });
      const comment = commentOf(record);

      expect(comment).not.toContain('─');
      expect(comment).not.toContain('How to accept a danger');
      expect(comment).not.toContain('```');
    });

    test('never names the option that accepts at deploy', () => {
      const { comment } = reviewed([DANGERS['column-dropped']], []);

      expect(comment).not.toContain('--accept-danger');
      expect(comment).not.toContain('at deploy');
    });

    test('gives an entry that, written in the file, accepts the finding it was made for', () => {
      const findings = [
        DANGERS['column-dropped'],
        DANGERS['type-changed'],
        DANGERS['enum-label-removed']
      ];
      const { comment } = reviewed(findings, []);

      // Pasted under `dangers:` with the reasons written
      const pasted = fenced(comment)
        .map((line) => line.replace('<why it is safe>', 'Because.'))
        .join('\n');
      const entries = entriesOf(`dangers:\n${pasted}\n`);

      expect(matchDangers(findings, entries).accepted).toHaveLength(3);
    });

    test('gives a new file that, written as it is, accepts the findings it was made for', () => {
      const findings = [DANGERS['column-dropped'], DANGERS['type-changed']];
      const { comment } = reviewed(findings, [], { exists: false });

      // The block is the whole file: `dangers:` at column 0, the entries two spaces in
      const file = fenced(comment)
        .map((line) => line.replace('<why it is safe>', 'Because.'))
        .join('\n');

      expect(fenced(comment)[0]).toBe('dangers:');
      expect(matchDangers(findings, entriesOf(`${file}\n`)).accepted).toHaveLength(2);
    });

    test('names the database in the entry when the run named one', () => {
      const { comment } = reviewed([DANGERS['column-dropped']], [], { database: 'analytics' });

      expect(fenced(comment)).toEqual([
        '  - code: column-dropped',
        '    schema: public',
        '    table: users',
        '    column: nickname',
        '    database: analytics',
        '    reason: <why it is safe>'
      ]);
    });

    test('fences the entries longer than any backtick run inside them', () => {
      const record = recordOf({ findings: [FINDINGS['column-dropped']] });
      const accepting = { ...NO_ACCEPTING, entries: ['- code: x', '  column: "a ```` b"'] };

      const comment = commentOf(record, record.head.ref, accepting);

      expect(comment).toContain('\n`````yaml\n  - code: x\n    column: "a ```` b"\n`````\n');
    });

    test('says a near miss under the danger’s bullet, as the terminal does', () => {
      const { comment, accepting } = reviewed(
        [DANGERS['column-dropped']],
        [{ ...entryFor('column-dropped', { keys: { column: 'nikname' } }), line: 7 }]
      );

      expect(accepting.nearMisses).toHaveLength(1);
      expect(comment).toContain(
        [
          '### `users`',
          '',
          `- ❌ **\`nickname\`**: dropped: its data is lost`,
          `  ${link('column-dropped')}`,
          "  - `bfloo/accepted-dangers.yaml:7` names '`nikname`': did you mean `nickname`?",
          ''
        ].join('\n')
      );
    });

    test('says an entry for another database under the danger’s bullet, names in code spans', () => {
      const { comment, accepting } = reviewed(
        [DANGERS['column-dropped']],
        [{ ...entryFor('column-dropped', { database: 'analytics' }), line: 7 }]
      );

      expect(accepting.skipped).toHaveLength(1);
      expect(comment).toContain(
        [
          '### `users`',
          '',
          `- ❌ **\`nickname\`**: dropped: its data is lost`,
          `  ${link('column-dropped')}`,
          '  - `bfloo/accepted-dangers.yaml:7` accepts this for the database `analytics`; this run named no',
          '    database (`--db`)',
          ''
        ].join('\n')
      );
    });

    test('says which database the run checks when it names another', () => {
      const { comment } = reviewed(
        [DANGERS['column-dropped']],
        [{ ...entryFor('column-dropped', { database: 'analytics' }), line: 7 }],
        { database: 'main' }
      );

      expect(comment.replace(/\s+/g, ' ')).toContain(
        '`bfloo/accepted-dangers.yaml:7` accepts this for the database `analytics`; this run checks `main`'
      );
    });

    test('says no skipped match for an entry that applies, which accepts', () => {
      const { comment } = reviewed(
        [DANGERS['column-dropped']],
        [entryFor('column-dropped', { database: 'analytics' })],
        { database: 'analytics' }
      );

      expect(comment).not.toContain('accepts this for the database');
    });

    test('says to create the file when it is new, and the yaml block is the whole file', () => {
      const withFile = reviewed([DANGERS['column-dropped']], [], { exists: true });
      const newFile = reviewed([DANGERS['column-dropped']], [], { exists: false });

      expect(newFile.comment).toContain(
        '**Next:** fix the danger, or accept it: create `bfloo/accepted-dangers.yaml` with these lines.\n'
      );
      expect(withFile.comment).not.toContain('create `bfloo');
      expect(fenced(newFile.comment)).toEqual(['dangers:', ...fenced(withFile.comment)]);
      expect(newFile.comment).toContain(`[How to accept a danger](${ACCEPTED_DANGERS_DOCS})`);
    });

    test('never hints at changes not committed, which are the terminal’s alone', () => {
      const { comment } = reviewed([DANGERS['column-dropped']], [], { uncommitted: true });

      expect(comment).not.toContain('not committed');
    });

    test('says no near miss for a danger that was accepted', () => {
      const { comment } = reviewed(
        [DANGERS['column-dropped']],
        [dropping('Unused.'), entryFor('column-dropped', { keys: { column: 'nikname' } })]
      );

      expect(comment).not.toContain('did you mean');
    });

    test('says no near miss for an entry that names nothing', () => {
      const { comment } = reviewed([DANGERS['column-dropped']], [entryFor('table-dropped')]);

      expect(comment).not.toContain('did you mean');
    });

    test('says a danger accepted by the option in the words of the terminal', () => {
      // A record the way a gate makes it: a review record takes no `by: 'flag'` of its own
      const made = recordOf({ findings: [FINDINGS['column-dropped']] });
      const record = {
        ...made,
        findings: made.findings.map((finding): RecordFinding => ({
          ...finding,
          accepted: { by: 'flag' }
        })),
        counts: { ...made.counts, accepted: 1 }
      };

      const comment = flat(commentOf(record));

      expect(comment).toContain(', accepted by `--accept-danger`');
    });

    test('shows one accepted and one not: failed, counted both ways, only one entry to paste', () => {
      const { comment } = reviewed(
        [DANGERS['column-dropped'], DANGERS['table-dropped']],
        [dropping('Copied first.')]
      );

      // 1. A failure keeps its cross and counts the dangers nothing accepts
      expect(comment.split('\n')[1]).toBe(
        '## ❌ bfloo review: failed: 1 danger blocks this pull request'
      );
      expect(comment).toContain('| 2 (1 accepted) |');

      // 2. The accepted one with its reason, the other without
      const bullets = flat(comment)
        .split('\n')
        .filter((line) => line.startsWith('- ❌'));

      expect(bullets).toHaveLength(2);
      expect(bullets.filter((line) => line.includes('accepted in'))).toHaveLength(1);
      expect(bullets.find((line) => line.includes('accepted in'))).toContain('“Copied first.”');

      // 3. The reviewer line, the next step, and the entry for the danger left only
      expect(comment).toContain('**This pull request accepts 1 danger.**');
      expect(comment).toContain('**Next:** fix the danger, or accept it: add this entry to');
      expect(fenced(comment)).toEqual([
        '  - code: table-dropped',
        '    schema: public',
        '    table: users',
        '    reason: <why it is safe>'
      ]);
    });

    test('says an earlier entry’s bullet `accepted earlier in`, with the file, line and reason', () => {
      const { comment } = reviewed([DANGERS['column-dropped']], [dropping('Copied first.')], {
        earlier: [5]
      });

      expect(flat(comment)).toContain(
        `${link('column-dropped')}, accepted earlier in \`${FILE}\` line 5: “Copied first.”`
      );
      expect(comment).not.toContain('accepted in `');
    });

    test('puts no note under an earlier entry’s bullet: the closing line says it', () => {
      const { comment } = reviewed([DANGERS['column-dropped']], [dropping('Copied first.')], {
        earlier: [5]
      });

      expect(comment).not.toContain('is older than');
    });

    test('draws a review that only earlier entries accept, whole', () => {
      const { comment } = reviewed([DANGERS['column-dropped']], [dropping('Unused.')], {
        earlier: [5]
      });

      expect(comment).toBe(
        [
          '<!-- bfloo:review -->',
          '## ⚠️ bfloo review: passed: 1 danger accepted earlier',
          '',
          '`main` aaaaaaa → `feat/x` bbbbbbb',
          '',
          '_from where `feat/x` branched off `main`_',
          '',
          SCHEMAS,
          '',
          '| Changes | ❌ Dangers     | ⚠️ Warnings | ℹ️ Notes |',
          '| ------- | -------------- | ----------- | -------- |',
          '| 0       | 1 (1 accepted) | 0           | 0        |',
          '',
          ...SCOPE,
          '',
          '### `users`',
          '',
          '- ❌ **`nickname`**: dropped: its data is lost',
          `  ${link('column-dropped')},`,
          '  accepted earlier in `bfloo/accepted-dangers.yaml` line 5: “Unused.”',
          '',
          '**1 danger is accepted by an entry from before this pull request.** Check that its reason still',
          'holds for this change.',
          ''
        ].join('\n')
      );
    });

    test('says only the earlier closing line, and not the new one, when only earlier entries accept', () => {
      const { comment } = reviewed([DANGERS['column-dropped']], [dropping('Unused.')], {
        earlier: [5]
      });

      expect(comment).not.toContain('This pull request accepts');
      expect(comment).toContain(
        '**1 danger is accepted by an entry from before this pull request.** Check that its reason still\nholds for this change.'
      );
    });

    test('says both closing lines when new and earlier entries accept, each counting its own', () => {
      const { comment } = reviewed(
        [DANGERS['column-dropped'], DANGERS['table-dropped']],
        [dropping('Unused.'), entryFor('table-dropped', { line: 9 })],
        { earlier: [9] }
      );

      expect(comment).toContain(
        '**This pull request accepts 1 danger.** Approve it only if each reason holds.\n\n**1 danger is accepted by an entry from before this pull request.** Check that its reason still\nholds for this change.\n'
      );
      expect(comment.split('\n')[1]).toBe(
        '## ⚠️ bfloo review: passed: 2 dangers accepted, 1 of them earlier'
      );
    });

    test('puts the closing line of earlier entries in the plural for several', () => {
      const { comment } = reviewed(
        [DANGERS['column-dropped'], DANGERS['table-dropped']],
        [dropping('Unused.'), entryFor('table-dropped', { line: 9 })],
        { earlier: [5, 9] }
      );

      expect(comment).toContain(
        '**2 dangers are accepted by an entry from before this pull request.** Check that their reason still\nholds for this change.'
      );
      expect(comment).not.toContain('This pull request accepts');
    });

    test('counts only the new entries’ dangers in the line about what this pull request accepts', () => {
      const { comment } = reviewed(
        [DANGERS['column-dropped'], DANGERS['table-dropped'], DANGERS['not-null-added']],
        [
          dropping('Unused.'),
          entryFor('table-dropped', { line: 9 }),
          entryFor('not-null-added', { line: 13 })
        ],
        { earlier: [9] }
      );

      expect(comment).toContain('**This pull request accepts 2 dangers.** Approve');
      expect(comment).toContain('**1 danger is accepted by an entry from before');
    });

    test('puts the reviewer line after the findings and before the next step', () => {
      const { comment } = reviewed(
        [DANGERS['column-dropped'], DANGERS['table-dropped']],
        [dropping('Copied first.')]
      );

      expect(comment.indexOf('### `users`')).toBeLessThan(
        comment.indexOf('This pull request accepts')
      );
      expect(comment.indexOf('This pull request accepts')).toBeLessThan(
        comment.indexOf('**Next:**')
      );
    });
  });
});

// A reference from `public.profiles.<column>` onto `auth.users.id`, added by the change or not
function referenceOf(column: string, added: boolean | null): RecordReference {
  return {
    target: { schema: 'auth', name: ['users', 'id'] },
    from: { schema: 'public', table: 'profiles', columns: [column], name: `${column}_fkey` },
    kind: 'foreign_key',
    added
  };
}

describe('commentOf: the schemas and the references not checked (as of 2026-11-28)', () => {
  test('says the schemas compared in the config’s order and the ones not, under the direction', () => {
    const comment = commentOf(
      recordOf({
        schemas: {
          compared: ['public', 'app'],
          notCompared: ['auth', 'extensions', 'vault'],
          notFound: []
        }
      })
    );

    expect(comment).toContain(
      [
        '_from where `feat/x` branched off `main`_',
        '',
        '**Schemas compared (2):** `public` · `app` _(bfloo/config.yaml)_',
        '',
        '_Schemas not compared (3): `auth` · `extensions` · `vault`_',
        '',
        '| Changes'
      ].join('\n')
    );
  });

  test('puts the schemas no database has last in the comment, whatever the config listed first', () => {
    // A config of `pubic`, `public`, `app`: the record keeps the two lists apart
    const comment = commentOf(
      recordOf({
        schemas: { compared: ['public', 'app'], notCompared: [], notFound: ['pubic'] }
      })
    );

    expect(comment).toContain(
      '**Schemas compared (3):** `public` · `app` · `pubic` ⚠️ _in no database_ _(bfloo/config.yaml)_'
    );
  });

  test('marks a listed schema in no database in the comment’s own way', () => {
    const comment = commentOf(
      recordOf({
        schemas: { compared: ['public'], notCompared: [], notFound: ['pubic'] }
      })
    );

    expect(comment).toContain(
      '**Schemas compared (2):** `public` · `pubic` ⚠️ _in no database_ _(bfloo/config.yaml)_'
    );
    expect(comment).not.toContain('Schemas not compared');
  });

  test('says a line for a schema in no database under the schemas lines, with the link', () => {
    const comment = commentOf(
      recordOf({
        schemas: { compared: ['public'], notCompared: ['app'], notFound: ['pubic'] }
      })
    );

    expect(comment).toContain(
      [
        '_Schemas not compared (1): `app`_',
        '',
        "⚠️ '`pubic`' is in `bfloo/config.yaml` but in none of the databases: check its spelling.",
        '',
        `[Every config option](${CONFIG_DOCS})`,
        '',
        '| Changes'
      ].join('\n')
    );
  });

  test('says a line for each schema in no database and the link once', () => {
    const comment = commentOf(
      recordOf({
        schemas: {
          compared: [],
          notCompared: [],
          notFound: ['pubic', 'ap']
        }
      })
    );

    expect(comment.match(/is in `bfloo\/config\.yaml` but in none of the databases/g)).toHaveLength(
      2
    );
    expect(comment.split('[Every config option]')).toHaveLength(2);
  });

  test('says no such line when every listed schema is in a database', () => {
    const comment = commentOf(
      recordOf({ schemas: { compared: ['public'], notCompared: [], notFound: [] } })
    );

    expect(comment).not.toContain('check its spelling');
    expect(comment).not.toContain('Every config option');
  });

  test('lists a long list of schemas whole, wrapped at the comment’s width, never cut', () => {
    const notCompared = Array.from(
      { length: 40 },
      (_, n) => `schema_${String(n).padStart(2, '0')}`
    );
    const comment = commentOf(
      recordOf({ schemas: { compared: ['public'], notCompared, notFound: [] } })
    );
    const lines = comment.split('\n');
    const start = lines.findIndex((line) => line.startsWith('_Schemas not compared (40):'));

    expect(lines.slice(start, start + 12).every((line) => line.length <= COMMENT_WRAP_WIDTH)).toBe(
      true
    );
    expect(comment.replace(/\n(?!\n)/g, ' ')).toContain(
      `_Schemas not compared (40): ${notCompared.map((name) => `\`${name}\``).join(' · ')}_`
    );
  });

  test('leaves the lines out when the record names no schema', () => {
    const comment = commentOf(
      recordOf({ schemas: { compared: [], notCompared: [], notFound: [] } })
    );

    expect(comment).not.toContain('Schemas');
  });

  test('puts a name with a backtick or Markdown in it in a code span that holds it', () => {
    const comment = commentOf(
      recordOf({
        schemas: { compared: ['we`ird'], notCompared: ['*bold*', '[x](y)'], notFound: [] }
      })
    );

    expect(comment).toContain('**Schemas compared (1):** ``we`ird`` _(bfloo/config.yaml)_');
    expect(comment).toContain('_Schemas not compared (2): `*bold*` · `[x](y)`_');
  });

  test('lists the references the change adds in a closed details, each schema bold with its count', () => {
    const comment = commentOf(
      recordOf({
        references: [
          referenceOf('id', true),
          {
            target: { schema: 'extensions', name: ['citext'] },
            from: { schema: 'public', table: 'profiles', columns: ['handle'], name: null },
            kind: 'column_type',
            added: true
          },
          referenceOf('owner_id', false)
        ]
      })
    );

    expect(comment).toContain(
      [
        '<details>',
        '<summary>References not checked, as their schemas are not compared: 2 this change adds, 1 more unchanged</summary>',
        '',
        '- **`auth`** (1)',
        '  - `users`',
        '    - `id`',
        '      - `public.profiles.id`: foreign key `id_fkey`',
        '- **`extensions`** (1)',
        '  - `citext`',
        '    - `public.profiles.handle`: column type',
        '',
        '</details>'
      ].join('\n')
    );
    expect(comment).not.toContain('owner_id');
  });

  test('says the count alone, in italic and with no block, when the change adds none', () => {
    const comment = commentOf(
      recordOf({ references: [referenceOf('id', false), referenceOf('owner_id', false)] })
    );

    expect(comment).toContain(
      '\n_References not checked, as their schemas are not compared: 2 unchanged_\n'
    );
    expect(comment).not.toContain('<summary>References');
  });

  test('says no word of references when the record has none', () => {
    expect(commentOf(recordOf())).not.toContain('References');
  });

  test('puts the references after the findings and before the collapsed list of changes', () => {
    const comment = commentOf(
      recordOf({
        findings: [FINDINGS['column-dropped']],
        changes: [CHANGES['table-added']],
        references: [referenceOf('id', true)]
      })
    );

    expect(comment.indexOf('### `users`')).toBeLessThan(comment.indexOf('<summary>References'));
    expect(comment.indexOf('<summary>References')).toBeLessThan(
      comment.indexOf('<summary>All changes')
    );
  });

  test('escapes a name with a backtick in a reference as the comment escapes names', () => {
    const comment = commentOf(
      recordOf({
        references: [
          {
            target: { schema: 'au`th', name: ['us`ers'] },
            from: { schema: 'public', table: 'ta`ble', columns: [], name: 'ch`eck' },
            kind: 'check',
            added: true
          }
        ]
      })
    );

    expect(comment).toContain('- **``au`th``** (1)');
    expect(comment).toContain('  - ``us`ers``');
    expect(comment).toContain('    - ``public.ta`ble``: check ``ch`eck``');
  });

  test('cuts the references under the size limit, says how many it left out and that the record has them', () => {
    const references = Array.from({ length: 4000 }, (_, n) =>
      referenceOf(`column_with_a_long_name_${n}`, true)
    );
    const comment = commentOf(recordOf({ references, baseLeftOut: [OWN_TABLE] }));

    expect(comment.length).toBeLessThanOrEqual(COMMENT_MAX_CHARS);
    expect(comment).toContain(
      '<summary>References not checked, as their schemas are not compared: 4000 this change adds</summary>'
    );
    expect(comment).toContain('- **`auth`** (4000)');
    expect(comment).toMatch(/\n- and \d+ more references, see the review record\n\n<\/details>/);
    expect(comment).toContain('<summary>Tables not compared (1)</summary>');
  });

  test('gives the changes their room before the references, which are drawn above them', () => {
    const references = Array.from({ length: 2500 }, (_, n) =>
      referenceOf(`column_with_a_long_name_${n}`, true)
    );
    const changes = Array.from({ length: 29 }, (_, n): Change => ({
      type: 'table-added',
      table: at(`table_${n}`),
      tableKind: 'table'
    }));
    const comment = commentOf(
      recordOf({ references, changes, findings: [found('column-dropped', 'danger', 'c1')] })
    );

    expect(comment.length).toBeLessThanOrEqual(COMMENT_MAX_CHARS);
    expect(comment).toContain('<summary>All changes (29)</summary>');
    expect(comment).not.toContain('- and 28 more, see the review record');
    expect(comment).toMatch(/\n- and \d+ more references, see the review record\n/);
  });

  test('says the whole list when it fits', () => {
    const references = Array.from({ length: 50 }, (_, n) => referenceOf(`c${n}`, true));
    const comment = commentOf(recordOf({ references }));

    expect(comment).not.toContain('more reference');
    expect(comment.split('foreign key').length - 1).toBe(50);
  });
});
