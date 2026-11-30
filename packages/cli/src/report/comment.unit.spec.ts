// `commentOf`: the marker first and the banner under it, the verdict's sentence, the compared line,
// the warning boxes, the groups of items and what follows the dangers, then, below a rule, the
// schemas, what was checked and the collapsed blocks; the size limit and hostile names that must
// not break the comment. Each part's own words are held by the specs of its module
// (`comment-verdict`, `comment-compared`, `comment-boxes`, `comment-items`, `comment-groups`,
// `comment-dangers`)

import { describe, expect, test } from 'bun:test';

import { asCommand, asPath, asVariable, say } from '@bfloo/words';

import { acceptingOf, NO_ACCEPTING } from '../acceptance/accepting.ts';
import { ACCEPTED_DANGERS_DOCS } from '../acceptance/constants.ts';
import { DANGERS, entryFor } from '../acceptance/match.fixtures.ts';
import { CONFIG_DOCS } from '../config/constants.ts';
import type { Change } from '../diff/types.ts';
import type { Finding } from '../findings/types.ts';
import { FINDINGS_DOCS } from '../review/constants.ts';
import { inlineCode } from '../review/inline-code.ts';
import {
  at,
  CHANGES,
  column,
  constraint,
  enumAt,
  FINDINGS,
  found,
  foundConstraint,
  foundEnum,
  foundIndex,
  indexOf,
  recordOf,
  revision,
  STARTED_RUN
} from '../review/review.fixtures.ts';
import type { RecordReference } from '../review/types.ts';
import type { SnapshotLeftOut } from '../snapshot/types.ts';
import { commentOf } from './comment.ts';
import { COMMENT_MAX_CHARS, COMMENT_WRAP_WIDTH } from './constants.ts';

// Where a development build's images are read from, which the fixtures' version makes
const IMAGES = 'https://raw.githubusercontent.com/Bfloo-App/bfloo/main/assets/comment';

// The banner of a verdict as the comment writes it
function banner(name: 'passed' | 'accepted' | 'failed', alt: string): string {
  return `<picture><source media="(max-width: 1219px)" srcset="${IMAGES}/banner-${name}-narrow.svg" width="280" height="48"><img src="${IMAGES}/banner-${name}.svg" width="720" height="48" alt="${alt}"></picture>`;
}

// The title of a group as the comment writes it
function title(icon: string, alt: string, words: string): string {
  return `### <picture><img src="${IMAGES}/${icon}-title.svg" width="19" height="22" align="absmiddle" alt="${alt}"></picture> ${words}`;
}

// The compared line with its icon, as the comment writes it
function compared(head: string, base: string): string {
  return `<picture><img src="${IMAGES}/compared.svg" width="14" height="16" align="absmiddle" alt="Compared:"></picture> Compared ${head} with ${base}`;
}

// A finding's code as the link that ends its item
function chip(code: string): string {
  return `[\`${code}\`](${FINDINGS_DOCS}#${code})`;
}

// The lines of a comment that start a heading, a tag, a mention or an alert: the only lines that
// may do more than continue a paragraph or a list
function structural(comment: string): string[] {
  return comment.split('\n').filter((line) => /^[<#@>]/.test(line));
}

// The comment's own lines, the only ones that may start with a tag, heading, mention or alert: the
// marker, the pictures, the titles, a schema's heading with its name in a code span, the alerts,
// and the blocks' own tags
const OWN_LINES = [
  /^<!-- bfloo:review -->$/,
  /^<picture>/,
  /^### <picture>/,
  /^#### Changes to `/,
  /^> \[!WARNING\]$/,
  /^> (Schema `|This pull request moves|- `)/,
  /^<details>$/,
  /^<summary>Tables not compared \(\d+\)<\/summary>$/,
  /^<\/details>$/
];

// A comment with each wrapped line joined into the one line it is on the page: a line that starts
// with two spaces continues the line before it
function flat(comment: string): string {
  return comment.replace(/\n {2}(?=\S)/g, ' ');
}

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

// A table bfloo left out as its own, for a record that has one left out
const OWN_TABLE: SnapshotLeftOut = { namespace: 'bfloo', name: 'runs', why: 'bfloo' };

// The comment's line of the schemas compared, for the fixtures' record: it compared `public` and
// saw no other schema
const SCHEMAS = '**Schemas compared (1):** `public` _(bfloo/config.yaml)_';

// The comment's lines of what the replay did and did not read, on PostgreSQL 16.11 (the
// fixtures'), wrapped at `COMMENT_WRAP_WIDTH`
const SCOPE = [
  '_Checked: tables, columns, constraints, indexes and enum types. Not checked: views, functions,',
  'triggers, sequences, policies, roles, grants and rows. Replayed on PostgreSQL 16.11._'
];

// The names the compared line is told of a pull request from `step-2` into `main`, with the link
const NAMES = {
  headBranch: 'step-2',
  baseBranch: 'main',
  repositoryUrl: 'https://github.com/Bfloo-App/bfloo'
};

// The base of that pull request, where the head branched off it
const BASE = revision('main', '3fddeb138b6f1ffa4714bd3f1cdcf6549d6f4719');

// The head of that pull request
const HEAD = revision('step-2', 'f1e68391e4e1faeadc5401d6904163e463d49256');

// A reference into a schema not compared
function referenceOf(columnName: string, added: boolean | null): RecordReference {
  return {
    target: { schema: 'auth', name: ['users', 'id'] },
    from: {
      schema: 'public',
      table: 'profiles',
      columns: [columnName],
      name: `${columnName}_fkey`
    },
    kind: 'foreign_key',
    added
  };
}

describe('commentOf', () => {
  test('starts with the marker on its own first line, the banner under it, and ends with one newline', () => {
    const comment = commentOf(recordOf());
    const lines = comment.split('\n');

    expect(lines[0]).toBe('<!-- bfloo:review -->');
    expect(lines[1]).toBe(banner('passed', 'bfloo review passed'));
    expect(comment.endsWith('\n')).toBe(true);
    expect(comment.endsWith('\n\n')).toBe(false);
  });

  test('draws a failed review whole: the banner, the sentence, what was compared, the boxes, the groups, the next step and the rest', () => {
    const findings = [
      found(
        'column-dropped',
        'danger',
        'note',
        { type: 'text', virtual: false },
        at('orders', 'trading')
      ),
      foundEnum('enum-label-removed', 'danger', { label: 'new' }, enumAt('order_status', 'ref')),
      found('table-dropped', 'danger', null, { kind: 'table' }, at('candles', 'market')),
      found(
        'table-renamed',
        'warning',
        null,
        { before: 'candles', after: 'ohlc' },
        at('ohlc', 'market')
      ),
      foundIndex(
        'index-added',
        'note',
        { unique: false },
        'fills_order_id_idx',
        at('fills', 'trading')
      )
    ];
    const { accepted, accepting } = acceptingOf({
      file: {
        entries: [
          {
            ...entryFor('column-dropped', {
              keys: { schema: 'trading', table: 'orders', column: 'note' }
            }),
            reason: 'The notes moved to order_notes.'
          }
        ],
        earlier: [],
        path: 'bfloo/accepted-dangers.yaml',
        shown: 'bfloo/accepted-dangers.yaml'
      },
      findings
    });
    const record = recordOf({
      base: BASE,
      head: HEAD,
      schemas: { compared: ['ref', 'market', 'trading'], notCompared: [], notFound: ['pubic'] },
      run: { ...STARTED_RUN, submodulesMoved: ['vendor/billing-db'] },
      findings,
      accepted,
      changes: [
        { type: 'table-added', table: at('positions', 'trading'), tableKind: 'table' },
        {
          type: 'column-added',
          table: at('trades', 'market'),
          column: column('maker_side', 'ref.side')
        }
      ]
    });

    expect(commentOf(record, accepting, {}, NAMES)).toBe(
      [
        '<!-- bfloo:review -->',
        banner('failed', 'bfloo review failed'),
        '',
        '**Failed:** 2 dangers block this pull request.',
        '',
        compared(
          '[`step-2`](https://github.com/Bfloo-App/bfloo/tree/step-2)',
          '[`main`](https://github.com/Bfloo-App/bfloo/tree/main)'
        ),
        '',
        '> [!WARNING]',
        '> Schema `pubic` is in the `schemas` list of `bfloo/config.yaml`, but the migrations make no schema of that name, so nothing was compared for it. Correct the name in the list, or remove it.',
        '',
        '> [!WARNING]',
        '> This pull request moves the submodule `vendor/billing-db`. The replay does not check submodules out, so migrations inside it were not run.',
        '',
        title('danger', 'Danger', '3 Dangers, 1 accepted'),
        '',
        '#### Changes to `ref` schema',
        '',
        `1. Enum type **\`order_status\`** label \`new\` removed: the migration fails if any row still holds it. ${chip('enum-label-removed')}`,
        '',
        '#### Changes to `market` schema',
        '',
        `2. Table **\`candles\`** dropped: its data is lost. ${chip('table-dropped')}`,
        '',
        '#### Changes to `trading` schema',
        '',
        `3. Column **\`orders.note\`** dropped: its data is lost. ${chip('column-dropped')}`,
        '   - Accepted in `bfloo/accepted-dangers.yaml` line 5: “The notes moved to order\\_notes.”',
        '',
        '**This pull request accepts 1 danger.** Approve it only if each reason holds.',
        '',
        `**Next:** fix the dangers, or accept them by adding these entries to \`bfloo/accepted-dangers.yaml\` ([how to accept a danger](${ACCEPTED_DANGERS_DOCS})).`,
        '',
        '<details>',
        '<summary>Entries to copy into <code>bfloo/accepted-dangers.yaml</code></summary>',
        '',
        '```yaml',
        '  # Danger 1',
        '  - code: enum-label-removed',
        '    schema: ref',
        '    enum: order_status',
        '    label: new',
        '    reason: <why it is safe>',
        '  # Danger 2',
        '  - code: table-dropped',
        '    schema: market',
        '    table: candles',
        '    reason: <why it is safe>',
        '```',
        '',
        '</details>',
        '',
        title('warning', 'Warning', '1 Warning'),
        '',
        '#### Changes to `market` schema',
        '',
        `1. Table **\`ohlc\`** renamed from \`candles\`: code that still uses the old name fails. ${chip('table-renamed')}`,
        '',
        title('note', 'Note', '1 Note'),
        '',
        '#### Changes to `trading` schema',
        '',
        `1. Index **\`fills_order_id_idx\`** on \`fills\` added: writes to \`fills\` wait while it is built, unless it is built CONCURRENTLY. ${chip('index-added')}`,
        '',
        '---',
        '',
        title('added', 'Added', '2 Added'),
        '',
        '#### Changes to `market` schema',
        '',
        '1. Column **`trades.maker_side`** added (`ref.side`).',
        '',
        '#### Changes to `trading` schema',
        '',
        '2. Table **`positions`** added.',
        '',
        '---',
        '',
        '**Schemas compared (4):** `ref` · `market` · `trading` · `pubic` ⚠️ _in no',
        'database_ _(bfloo/config.yaml)_',
        '',
        "⚠️ '`pubic`' is in `bfloo/config.yaml` but in none of the databases: check its spelling.",
        '',
        `[Every config option](${CONFIG_DOCS})`,
        '',
        ...SCOPE,
        ''
      ].join('\n')
    );
  });

  test('draws a pass with a change and no finding whole', () => {
    const record = recordOf({ base: BASE, head: HEAD, changes: [CHANGES['table-added']] });

    expect(commentOf(record, NO_ACCEPTING, {}, { headBranch: 'step-2', baseBranch: 'main' })).toBe(
      [
        '<!-- bfloo:review -->',
        banner('passed', 'bfloo review passed'),
        '',
        '**Passed:** nothing destructive or risky found in tables, columns, constraints, indexes and enum types.',
        '',
        compared('`step-2`', '`main`'),
        '',
        title('added', 'Added', '1 Added'),
        '',
        '#### Changes to `public` schema',
        '',
        '1. Table **`users`** added.',
        '',
        '---',
        '',
        SCHEMAS,
        '',
        ...SCOPE,
        ''
      ].join('\n')
    );
  });

  test('draws a pass that changes nothing without a group or a rule between', () => {
    expect(commentOf(recordOf({ base: BASE, head: HEAD }))).toBe(
      [
        '<!-- bfloo:review -->',
        banner('passed', 'bfloo review passed'),
        '',
        '**Passed:** no change to the tables, columns, constraints, indexes and enum types compared.',
        '',
        compared('`f1e6839`', '`3fddeb1`'),
        '',
        '---',
        '',
        SCHEMAS,
        '',
        ...SCOPE,
        ''
      ].join('\n')
    );
  });

  test('draws a pass that accepted its danger whole, the amber banner and the line under the item', () => {
    const findings = [DANGERS['column-dropped']];
    const { accepted, accepting } = acceptingOf({
      file: {
        entries: [{ ...entryFor('column-dropped'), reason: 'Unused since the March release.' }],
        earlier: [],
        path: 'bfloo/accepted-dangers.yaml',
        shown: 'bfloo/accepted-dangers.yaml'
      },
      findings
    });
    const record = recordOf({ base: BASE, head: HEAD, findings, accepted });

    expect(commentOf(record, accepting)).toBe(
      [
        '<!-- bfloo:review -->',
        banner('accepted', 'bfloo review passed with dangers accepted'),
        '',
        '**Passed:** 1 danger accepted by `bfloo/accepted-dangers.yaml`. Approve this pull request only if its reason holds.',
        '',
        compared('`f1e6839`', '`3fddeb1`'),
        '',
        title('danger', 'Danger', '1 Danger, 1 accepted'),
        '',
        '#### Changes to `public` schema',
        '',
        `1. Column **\`users.nickname\`** dropped: its data is lost. ${chip('column-dropped')}`,
        '   - Accepted in `bfloo/accepted-dangers.yaml` line 5: “Unused since the March release.”',
        '',
        '**This pull request accepts 1 danger.** Approve it only if each reason holds.',
        '',
        '---',
        '',
        SCHEMAS,
        '',
        ...SCOPE,
        ''
      ].join('\n')
    );
  });

  describe('the top', () => {
    test('shows the images of a release at the tag of its version', () => {
      const failed = commentOf(
        recordOf({ findings: [FINDINGS['column-dropped']], version: '0.1.0' })
      );

      expect(failed.split('\n')[1]).toContain(
        'https://raw.githubusercontent.com/Bfloo-App/bfloo/v0.1.0/assets/comment/banner-failed.svg'
      );
      expect(failed).toContain('/v0.1.0/assets/comment/compared.svg');
      expect(failed).toContain('/v0.1.0/assets/comment/danger-title.svg');
    });

    test('names the two commits when the run was given no branch', () => {
      const comment = commentOf(recordOf({ base: BASE, head: HEAD }));

      expect(comment).toContain('Compared `f1e6839` with `3fddeb1`\n');
    });

    test('puts the warning boxes under the compared line and above the first group', () => {
      const record = recordOf({
        schemas: { compared: ['public'], notCompared: [], notFound: ['pubic'] },
        findings: [FINDINGS['column-dropped']]
      });
      const lines = commentOf(record).split('\n');
      const box = lines.indexOf('> [!WARNING]');

      expect(lines[box - 2]).toContain('Compared');
      expect(lines.findIndex((line) => line.startsWith('### '))).toBeGreaterThan(box);
    });

    test('has no box when nothing is to warn of', () => {
      expect(commentOf(recordOf({ findings: [FINDINGS['column-dropped']] }))).not.toContain(
        '[!WARNING]'
      );
    });

    test('has no table of counts, no heading with the verdict and no direction line', () => {
      const comment = commentOf(recordOf({ findings: [FINDINGS['column-dropped']] }));

      expect(comment).not.toContain('| Changes');
      expect(comment).not.toContain('\n## ');
      expect(comment).not.toContain('branched off');
      expect(comment).not.toContain('No schema changes.');
    });
  });

  describe('the groups', () => {
    test('list the dangers, the warnings and the notes, then a rule, then the plain changes', () => {
      const comment = commentOf(
        recordOf({
          findings: [
            FINDINGS['default-removed'],
            FINDINGS['table-renamed'],
            FINDINGS['table-dropped']
          ],
          changes: [CHANGES['table-added'], CHANGES['column-removed'], CHANGES['column-renamed']]
        })
      );
      const titles = comment.split('\n').filter((line) => line.startsWith('### '));

      expect(titles.map((line) => line.split('</picture> ')[1])).toEqual([
        '1 Danger',
        '1 Warning',
        '1 Note',
        '1 Removed',
        '1 Changed',
        '1 Added'
      ]);
      expect(comment.split('\n---\n')).toHaveLength(3);
      expect(comment.indexOf('1 Note')).toBeLessThan(comment.indexOf('\n---\n'));
      expect(comment.indexOf('\n---\n')).toBeLessThan(comment.indexOf('1 Removed'));
    });

    test('put the next step after the dangers and before the warnings, the folded entries under it', () => {
      const comment = commentOf(
        recordOf({ findings: [FINDINGS['table-dropped'], FINDINGS['table-renamed']] }),
        {
          ...NO_ACCEPTING,
          entries: ['- code: table-dropped', '  schema: public', '  table: users']
        }
      );

      expect(comment.indexOf('1 Danger')).toBeLessThan(comment.indexOf('**Next:**'));
      expect(comment.indexOf('**Next:**')).toBeLessThan(comment.indexOf('<details>'));
      expect(comment.indexOf('</details>')).toBeLessThan(comment.indexOf('1 Warning'));
    });

    test('have no next step after a pass', () => {
      expect(commentOf(recordOf({ findings: [FINDINGS['table-renamed']] }))).not.toContain(
        '**Next:**'
      );
    });

    test('keep a danger the file names, with its entry’s line under it, in the Dangers group', () => {
      const findings = [DANGERS['column-dropped'], DANGERS['table-dropped']];
      const { accepted, accepting } = acceptingOf({
        file: {
          entries: [{ ...entryFor('column-dropped'), reason: 'Unused.' }],
          earlier: [],
          path: 'apps/api/bfloo/accepted-dangers.yaml',
          shown: 'bfloo/accepted-dangers.yaml'
        },
        findings
      });
      const comment = commentOf(recordOf({ findings, accepted }), {
        ...accepting,
        file: 'apps/api/bfloo/accepted-dangers.yaml'
      });

      expect(comment).toContain('2 Dangers, 1 accepted');
      expect(comment).toContain('1. Column **`users.nickname`** dropped');
      expect(comment).toContain(
        '   - Accepted in `apps/api/bfloo/accepted-dangers.yaml` line 5: “Unused.”'
      );
      expect(comment).toContain('**Failed:** 1 danger blocks this pull request.');
      expect(comment).toContain('<code>apps/api/bfloo/accepted-dangers.yaml</code>');
    });
  });

  describe('what was checked', () => {
    test('is one italic line under the rule, wrapped as the comment is', () => {
      const lines = commentOf(recordOf({ changes: [CHANGES['table-added']] })).split('\n');
      const rule = lines.lastIndexOf('---');

      expect(lines.slice(rule, rule + 6)).toEqual(['---', '', SCHEMAS, '', ...SCOPE]);
      expect(SCOPE.every((line) => line.length <= COMMENT_WRAP_WIDTH)).toBe(true);
    });

    test('reads as the one line the page draws, joined as Markdown joins a wrapped paragraph', () => {
      expect(SCOPE.join(' ')).toBe(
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
      expect(comment.split('git submodules')).toHaveLength(2);
    });

    test('says where the major came from after the version, when the run says it', () => {
      const comment = commentOf(recordOf({ engineVersion: '17.4' }), undefined, {
        source: say`(${asCommand('--engine-version')})`
      });

      // The line is wrapped, so the sentence may break at any of its spaces
      expect(comment.replaceAll('\n', ' ')).toContain(
        ' Replayed on PostgreSQL 17.4 (--engine-version)._ '
      );
    });

    test('says the image the config gave, in the footer’s words, after the version', () => {
      const comment = commentOf(recordOf({ engineVersion: '17.12' }), undefined, {
        source: say`(${asPath('bfloo/config.yaml')})`,
        image: 'supabase/postgres:17.12.0.002'
      });

      expect(comment.replace(/\n(?=\S)/g, ' ').replaceAll('\n', ' ')).toContain(
        'Replayed on PostgreSQL 17.12 (bfloo/config.yaml), on the image supabase/postgres:17.12.0.002 (bfloo/config.yaml).'
      );
    });

    test('says the note of an unused image after the scope line, with the link', () => {
      const comment = commentOf(recordOf({ engineVersion: '17.12' }), undefined, {
        source: say`(${asVariable('BFLOO_REPLAY_DATABASE_URL')})`,
        imageNotUsed: {
          image: 'supabase/postgres:17.12.0.002',
          databases: ['main'],
          variable: 'BFLOO_REPLAY_DATABASE_URL'
        }
      });
      const paragraphs = comment
        .trimEnd()
        .split('\n\n')
        .map((paragraph) => paragraph.replaceAll('\n', ' '));
      const scope = paragraphs.findIndex((paragraph) => paragraph.startsWith('_Checked:'));

      expect(paragraphs[scope + 1]).toBe(
        `ℹ️ \`bfloo/config.yaml\` names the image \`supabase/postgres:17.12.0.002\` for \`main\`; the run used the database given in \`BFLOO_REPLAY_DATABASE_URL\`, so the image was not used. [Every config option](${CONFIG_DOCS})`
      );
    });

    test('says no such note when the run has none', () => {
      const comment = commentOf(recordOf(), undefined, { image: 'supabase/postgres:17.12.0.002' });

      expect(comment).not.toContain('so the image was not used');
    });

    test.each([
      { name: 'a pass with no changes', record: recordOf() },
      { name: 'a pass with findings', record: recordOf({ findings: [FINDINGS['table-renamed']] }) },
      { name: 'a failure', record: recordOf({ findings: [FINDINGS['column-dropped']] }) }
    ])('is in $name, once, below the groups', ({ record }) => {
      const comment = commentOf(record);

      expect(comment).toContain(`\n\n${SCOPE.join('\n')}\n`);
      expect(comment.split('Not checked:')).toHaveLength(2);
      expect(comment.indexOf('Not checked:')).toBeGreaterThan(comment.lastIndexOf('\n---\n'));
    });
  });

  describe('the blocks below the rule', () => {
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

    test('tell a record with only left-out tables as no change, with the block', () => {
      const comment = commentOf(recordOf({ baseLeftOut: [OWN_TABLE] }));

      expect(comment).toContain('**Passed:** no change to the');
      expect(comment).toContain('<summary>Tables not compared (1)</summary>');
      expect(comment.split('<details>').length - 1).toBe(1);
    });

    test('have no block of every change: the groups hold them', () => {
      const comment = commentOf(
        recordOf({
          findings: [FINDINGS['column-dropped']],
          changes: [CHANGES['table-added'], CHANGES['column-removed']]
        })
      );

      expect(comment).not.toContain('All changes');
      expect(comment).not.toContain('<details>');
    });

    test('put the references before the tables left out', () => {
      const comment = commentOf(
        recordOf({ references: [referenceOf('id', true)], baseLeftOut: [OWN_TABLE] })
      );

      expect(comment.indexOf('<summary>References')).toBeLessThan(
        comment.indexOf('<summary>Tables not compared')
      );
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

    test('cuts the list of changes to the budget, says how many more there are and keeps the title’s count', () => {
      const changes = Array.from({ length: 3000 }, (_, n) => added(n));
      const comment = commentOf(recordOf({ changes }));

      expect(comment.length).toBeLessThanOrEqual(COMMENT_MAX_CHARS);
      expect(comment.split('\n')[0]).toBe('<!-- bfloo:review -->');
      expect(comment).toContain('</picture> 3000 Added\n');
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
        }),
        {
          ...NO_ACCEPTING,
          entries: danger.flatMap((_, n) => [
            '- code: column-dropped',
            '  schema: public',
            '  table: users',
            `  column: c${n}`,
            '  reason: <why it is safe>'
          ])
        }
      );

      expect(comment.length).toBeLessThanOrEqual(COMMENT_MAX_CHARS);
      expect(comment).toContain('</picture> 200 Dangers\n');
      expect(comment).toContain('</picture> 1500 Notes\n');
      expect(comment).toContain('</picture> 3000 Added\n');
      expect(comment.split('dropped: its data is lost').length - 1).toBe(200);
      expect(comment).toMatch(/\n- and \d+ more, see the review record\n/);
      expect(comment).toContain('<summary>Tables not compared (3000)</summary>');
      expect(comment).toContain('**Next:**');
      expect(comment.split('# Danger ').length - 1).toBe(200);
    });

    test('keeps every danger before any warning when the room runs out', () => {
      const dangers = Array.from({ length: 5 }, (_, n) =>
        found('column-dropped', 'danger', `c${n}`)
      );
      const warnings = Array.from({ length: 1500 }, (_, n) =>
        found('column-renamed', 'warning', `w${n}`, { before: 'a', after: `w${n}` })
      );
      const comment = commentOf(recordOf({ findings: [...warnings, ...dangers] }));

      expect(comment.split('dropped: its data is lost').length - 1).toBe(5);
      expect(comment).toContain('</picture> 1500 Warnings\n');
      expect(comment.split('renamed from').length - 1).toBeLessThan(1500);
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

      expect(comment).toContain('removed: queries that used it may get slower');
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

    test('keeps the room of both collapsed blocks when the groups would fill the comment', () => {
      const leftOut = Array.from({ length: 3000 }, (_, n): SnapshotLeftOut => ({
        namespace: 'bfloo',
        name: `t${n}`,
        why: 'bfloo'
      }));
      const references = Array.from({ length: 2500 }, (_, n) =>
        referenceOf(`column_with_a_long_name_${n}`, true)
      );
      const comment = commentOf(
        recordOf({
          references,
          baseLeftOut: leftOut,
          changes: Array.from({ length: 3000 }, (_, n) => added(n))
        })
      );

      // Both blocks keep their summary, whatever the groups took
      expect(comment.length).toBeLessThanOrEqual(COMMENT_MAX_CHARS);
      expect(comment).toContain('<summary>Tables not compared (3000)</summary>');
      expect(comment).toMatch(/\n- and \d+ more references, see the review record\n/);
    });

    test('gives the groups their room before the references, which are drawn above the tables left out', () => {
      const references = Array.from({ length: 2500 }, (_, n) =>
        referenceOf(`column_with_a_long_name_${n}`, true)
      );
      const changes = Array.from({ length: 29 }, (_, n) => added(n));
      const comment = commentOf(
        recordOf({ references, changes, findings: [found('column-dropped', 'danger', 'c1')] })
      );

      expect(comment.length).toBeLessThanOrEqual(COMMENT_MAX_CHARS);
      expect(comment.split('table_number_').length - 1).toBe(29);
      expect(comment).toMatch(/\n- and \d+ more references, see the review record\n/);
    });
  });

  describe('hostile names', () => {
    // One name holding a backtick, a closing tag, a pipe, a newline, a heading, a mention and a tag
    const hostile = 'a`b</details>|c\n# @octocat <img src=x onerror=alert(1)>';

    test('keeps a hostile column in one code span on one line', () => {
      const finding = found('column-dropped', 'danger', hostile, {}, at('t'));
      const comment = commentOf(recordOf({ findings: [finding] }));

      expect(comment).toContain(
        `1. Column **${inlineCode(`t.${hostile}`)}** dropped: its data is lost.`
      );
    });

    test('keeps a hostile table and schema in one code span, in the item and in the schema’s heading', () => {
      const finding = found('column-dropped', 'danger', 'c', {}, at(hostile, hostile));
      const comment = commentOf(recordOf({ findings: [finding] }));

      expect(comment).toContain(`#### Changes to ${inlineCode(hostile)} schema`);
      expect(comment).toContain(`1. Column **${inlineCode(`${hostile}.c`)}** dropped`);
    });

    test('adds no line, tag or block of its own for hostile names', () => {
      const finding = found('column-dropped', 'danger', hostile, {}, at(hostile, hostile));
      const change = { ...CHANGES['column-removed'], table: at(hostile, hostile) };
      const comment = commentOf(
        recordOf({ findings: [finding], changes: [change] }),
        undefined,
        undefined,
        { headBranch: hostile, baseBranch: hostile, repositoryUrl: 'https://github.com/o/r' }
      );

      expect(
        structural(comment).filter((line) => !OWN_LINES.some((own) => own.test(line)))
      ).toEqual([]);
      expect(comment.split('\n').filter((line) => line.includes('Compared'))).toHaveLength(1);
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
          schemas: {
            compared: [hostile],
            notCompared: [`${hostile}y`],
            notFound: [`${hostile}z`]
          },
          run: { ...STARTED_RUN, submodulesMoved: [hostile] },
          findings,
          changes,
          baseLeftOut: leftOut
        })
      );
      const stray = structural(comment).filter((line) => !OWN_LINES.some((own) => own.test(line)));

      expect(stray).toEqual([]);
      // Only the one block's own tags open or close anything
      expect(comment.split('\n').filter((line) => /^<\/?details>$/.test(line))).toHaveLength(2);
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

      expect(comment).toContain('(it was ``a`</details>b``)');
      expect(structural(comment).filter((line) => line.includes('</details>'))).toEqual([]);
    });

    test('keeps a dropped field value of a changed column in one code span on one line', () => {
      const before = `x\`</details> ${'long word '.repeat(30)}`;
      const changed: Change = {
        type: 'column-changed',
        table: at('t'),
        column: 'c',
        fields: { default: { before, after: null } }
      };
      const comment = commentOf(recordOf({ changes: [changed] }));

      expect(comment).toContain(`default dropped: ${inlineCode(before)}.`);
      expect(structural(comment).filter((line) => line.includes('</details>'))).toEqual([]);
    });

    test('keeps a hostile type, default and left-out name in code spans', () => {
      const added: Change = {
        type: 'column-added',
        table: at('t'),
        column: { ...column('c', 'x`</details>'), default: '|\n<b>' }
      };
      const comment = commentOf(
        recordOf({
          changes: [added],
          baseLeftOut: [{ namespace: 'x', name: 'y', why: 'extension', extension: '</details>' }]
        })
      );

      expect(comment).toContain('1. Column **`t.c`** added (``x`</details>``, default `|\\n<b>`).');
      expect(comment).toContain('- `x.y`: created by the extension `</details>`.');
      // The one block's own closing tag is the only line that closes anything
      expect(comment.split('\n').filter((line) => line.startsWith('</')).length).toBe(1);
    });
  });
});

describe('commentOf: the schemas and the references not checked (as of 2026-11-28)', () => {
  test('says the schemas compared in the config’s order and the ones not, below the rule', () => {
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
        '---',
        '',
        '**Schemas compared (2):** `public` · `app` _(bfloo/config.yaml)_',
        '',
        '_Schemas not compared (3): `auth` · `extensions` · `vault`_',
        '',
        SCOPE[0]
      ].join('\n')
    );
  });

  test('puts the schemas no database has last in the comment, whatever the config listed first', () => {
    const comment = commentOf(
      recordOf({
        schemas: { compared: ['public', 'app'], notCompared: [], notFound: ['pubic'] }
      })
    );

    expect(comment).toContain(
      '**Schemas compared (3):** `public` · `app` · `pubic` ⚠️ _in no database_ _(bfloo/config.yaml)_'
    );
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
        SCOPE[0]
      ].join('\n')
    );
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

  test('puts the references below the rule, after the line of what was checked', () => {
    const comment = commentOf(
      recordOf({
        findings: [FINDINGS['column-dropped']],
        changes: [CHANGES['table-added']],
        references: [referenceOf('id', true)]
      })
    );

    expect(comment.indexOf('1 Danger')).toBeLessThan(comment.indexOf('\n---\n'));
    expect(comment.lastIndexOf('\n---\n')).toBeLessThan(comment.indexOf('<summary>References'));
    expect(comment.indexOf('Not checked:')).toBeLessThan(comment.indexOf('<summary>References'));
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

  test('says the whole list when it fits', () => {
    const references = Array.from({ length: 50 }, (_, n) => referenceOf(`c${n}`, true));
    const comment = commentOf(recordOf({ references }));

    expect(comment).not.toContain('more reference');
    expect(comment.split('foreign key').length - 1).toBe(50);
  });
});
