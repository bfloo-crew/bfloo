// `commentOf`: the marker first and the banner under it, the verdict's sentence, the compared line,
// the warning boxes, the groups of items and what follows the dangers, then, below a rule, the three
// closed dropdowns (the Equivalent SQL, the references not checked, what was checked and how it
// was run); the cut to GitHub's limit in the settled order, the whole text for the job summary and
// hostile names that must not break the comment. Each part's own words are held by the specs of its
// module (`comment-verdict`, `comment-compared`, `comment-boxes`, `comment-items`, `comment-groups`,
// `comment-dangers`, `comment-sql`, `references-markdown`, `comment-checked`, `comment-run`,
// `comment-cut`)

import { describe, expect, test } from 'bun:test';

import { acceptingOf, NO_ACCEPTING } from '../acceptance/accepting.ts';
import { ACCEPTED_DANGERS_DOCS } from '../acceptance/constants.ts';
import { DANGERS, entryFor } from '../acceptance/match.fixtures.ts';
import type { Change } from '../diff/types.ts';
import type { Finding } from '../findings/types.ts';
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
import type { RecordReference, ReviewInput, ScriptLine } from '../review/types.ts';
import type { SnapshotLeftOut } from '../snapshot/types.ts';
import { FINDINGS_DOCS } from '../test/manual.fixtures.ts';
import { commentOf } from './comment.ts';
import { COMMENT_MAX_CHARS, SUMMARY_MAX_BYTES } from './constants.ts';

// Where a development build's images are read from, which the fixtures' version makes
const IMAGES = 'https://raw.githubusercontent.com/bfloo-crew/bfloo/main/assets/comment';

// The banner of a verdict as the comment writes it
function banner(name: 'passed' | 'accepted' | 'failed', alt: string): string {
  return `<picture><source media="(max-width: 1219px)" srcset="${IMAGES}/banner-${name}-narrow.svg" width="280" height="48"><img src="${IMAGES}/banner-${name}.svg" width="720" height="48" alt="${alt}"></picture>`;
}

// The title of a group as the comment writes it
function title(icon: string, words: string): string {
  return `### <picture><img src="${IMAGES}/${icon}-title.svg" width="19" height="22" align="absmiddle" alt=""></picture> ${words}`;
}

// The compared line with its icon, as the comment writes it
function compared(head: string, base: string): string {
  return `<picture><img src="${IMAGES}/compared.svg" width="14" height="16" align="absmiddle" alt=""></picture> Compared ${head} with ${base}`;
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
// marker, the pictures, the titles, a schema's heading with its name in a code span, the alerts, the
// dropdowns' tags and summaries (which hold counts and the server's version alone), and the titles
// of the parts of "What was checked"
const OWN_LINES = [
  /^<!-- bfloo:review -->$/,
  /^<picture>/,
  /^### <picture>/,
  /^#### Changes to `/,
  /^> \[!WARNING\]$/,
  /^> (Schema `|This pull request (moves|removes|edits)|- `)/,
  /^<details>$/,
  /^<\/details>$/,
  /^<summary>Entries to copy into <code>[^<>&]*<\/code><\/summary>$/,
  /^<summary>Equivalent SQL<\/summary>$/,
  /^<summary>\d+ new references? into schemas not compared(, \d+ more unchanged)?<\/summary>$/,
  /^<summary>What was checked: \d+ of \d+ schemas?, on PostgreSQL [\d.]+<\/summary>$/,
  /^#### \d+ (schemas?|tables?) (compared|not compared|not found)$/,
  /^#### \d+ references? into schemas not compared$/,
  /^#### (Checked|Not checked|How it was run)$/,
  /^<a name="bfloo-not-checked"><\/a>$/
];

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

// The names the compared line is told of a pull request from `step-2` into `main`, with the link
const NAMES = {
  headBranch: 'step-2',
  baseBranch: 'main',
  repositoryUrl: 'https://github.com/bfloo-crew/bfloo'
};

// The base of that pull request, where the head branched off it
const BASE = revision('main', '3fddeb138b6f1ffa4714bd3f1cdcf6549d6f4719');

// The head of that pull request
const HEAD = revision('step-2', 'f1e68391e4e1faeadc5401d6904163e463d49256');

// The link to the config's file at the head commit, which "How it was run" names
const CONFIG_LINK = `[\`bfloo/config.yaml\`](https://github.com/bfloo-crew/bfloo/blob/${HEAD.commit}/bfloo/config.yaml)`;

// The two commits "How it was run" names, as the pull request above gives them
const COMMITS = `Commits [\`f1e6839\`](https://github.com/bfloo-crew/bfloo/commit/${HEAD.commit}), the tip of \`step-2\`, and [\`3fddeb1\`](https://github.com/bfloo-crew/bfloo/commit/${BASE.commit}), where it branched off \`main\``;

// The comment lines every Equivalent SQL starts its block with
const SQL_NOTE = [
  '-- Written by the Bfloo CLI from the difference between the two schemas, in an order that runs.',
  '-- These are not the statements the migrations ran.'
];

// The parts of "What was checked" after the schemas, for a record of the fixtures: what was and was
// not checked, and how the review was run, told with the pull request above
const CHECKED_AND_RUN = [
  '#### Checked',
  '',
  '- tables: plain and partitioned tables, and their partitions',
  '- columns: the type, default, NOT NULL, identity, generation and collation of each',
  '- constraints: primary key, unique, foreign key, check and exclusion constraints',
  '- indexes: the indexes of tables, not those of materialized views',
  '- enum types: the labels and their order',
  '',
  '<a name="bfloo-not-checked"></a>',
  '',
  '#### Not checked',
  '',
  '- views: views and materialized views, and the indexes of a materialized view',
  '- functions: functions, procedures and aggregates',
  '- triggers: triggers and event triggers',
  '- rules: rewrite rules (CREATE RULE)',
  "- sequences: a sequence's definition, also of the one behind an identity column, and its current value",
  "- domains: a domain's base type, default, NOT NULL and checks",
  '- composite types: the attributes of a composite type',
  '- range types: range types and multirange types',
  '- base types: types made in C with CREATE TYPE, and shell types',
  '- casts and operators: casts, operators, operator classes and operator families',
  '- collations and conversions: collations themselves, and encoding conversions',
  '- text search: configurations, dictionaries, parsers and templates',
  '- languages and access methods: procedural languages, transforms, and access methods themselves',
  '- statistics objects: extended statistics (CREATE STATISTICS)',
  '- foreign data: foreign-data wrappers, foreign servers, user mappings and foreign tables',
  '- publications and subscriptions: what logical replication publishes and subscribes to',
  '- extensions: the extension itself, its version and its schema',
  '- schemas: a schema itself: that it is made, renamed or dropped, its owner and its privileges',
  "- table options: a table's storage parameters, access method, replica identity and CLUSTER ON, unlogged or logged, and the tablespace of a table or an index",
  "- column options: storage, compression, statistics target (an index's too), per-column settings, and the name of a NOT NULL constraint",
  '- inheritance: INHERITS parents and typed tables',
  '- comments and security labels: COMMENT ON and SECURITY LABEL',
  "- row security: a table's two row-level security flags (enabled and forced) and its policies",
  '- owners: who owns a table, a type or another object',
  '- grants: privileges given by GRANT and taken by REVOKE',
  '- default privileges: ALTER DEFAULT PRIVILEGES',
  '- roles: roles and their memberships',
  '- cluster objects: tablespaces, databases, the settings of the server, a role or a database, replication origins',
  '- rows: the data in tables, large objects and planner statistics',
  '',
  '#### How it was run',
  '',
  "- PostgreSQL 16.11, the Bfloo CLI's default",
  '- Image `postgres:16` (`sha256:cccccccccccc…`), the image the Bfloo CLI pins',
  `- Schemas compared, from \`schemas\` in ${CONFIG_LINK}`,
  `- ${COMMITS}`,
  '- Bfloo CLI 0.0.0-dev',
  ''
];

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

// A change that adds a table with the given number in its name
function added(n: number): Change {
  return { type: 'table-added', table: at(`table_number_${n}`), tableKind: 'table' };
}

// A change that renames a table, a plain change of the Changed group
function renamed(n: number): Change {
  return { type: 'table-renamed', before: at(`before_${n}`), after: at(`after_${n}`) };
}

// A change that removes a table, a plain change of the Removed group
function removed(n: number): Change {
  return { type: 'table-removed', table: at(`gone_number_${n}`), tableKind: 'table' };
}

// The script of the first `count` changes, three statements each, as long as a real table's are
function scriptOf(count: number): ScriptLine[] {
  return Array.from({ length: count }, (_, change) =>
    ['one', 'two', 'three'].map((word) => ({
      sql: `ALTER TABLE public.table_number_${change} ADD COLUMN ${word}_column_with_a_name text NOT NULL DEFAULT '';`,
      change
    }))
  ).flat();
}

// The lines of a comment that are a list's closing line, "and N more, in this run's job summary"
function moreLines(comment: string): string[] {
  return comment.split('\n').filter((line) => /^- and \d+ more, in /.test(line));
}

// The number of the first closing line's count, 0 when there is none
function leftOutOf(line: string | undefined): number {
  return Number(/^- and (\d+) more/.exec(line ?? '')?.[1] ?? 0);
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

  test('draws a failed review whole: the banner, the sentence, what was compared, the boxes, the groups, the next step and the three dropdowns', () => {
    const dropped: Change = {
      type: 'column-removed',
      table: at('orders', 'trading'),
      column: column('note', 'text')
    };
    const findings = [
      {
        ...found(
          'column-dropped',
          'danger',
          'note',
          { type: 'text', virtual: false },
          at('orders', 'trading')
        ),
        changes: [dropped]
      },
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
      run: {
        ...STARTED_RUN,
        submodulesMoved: ['vendor/billing-db'],
        migrationsRemoved: ['db/migrations/002_drop_phone.sql']
      },
      findings,
      accepted,
      changes: [
        dropped,
        { type: 'table-added', table: at('positions', 'trading'), tableKind: 'table' },
        {
          type: 'column-added',
          table: at('trades', 'market'),
          column: column('maker_side', 'ref.side')
        }
      ],
      references: [
        {
          target: { schema: 'auth', name: ['accounts', 'id'] },
          from: {
            schema: 'trading',
            table: 'positions',
            columns: ['account_id'],
            name: 'positions_account_id_fkey'
          },
          kind: 'foreign_key',
          added: true
        },
        referenceOf('owner_id', false)
      ]
    });
    const script: ScriptLine[] = [
      { sql: 'ALTER TABLE trading.orders DROP COLUMN note;', change: 0 },
      { sql: 'ALTER TABLE market.trades ADD COLUMN maker_side ref.side;', change: 2 },
      { sql: 'CREATE TABLE trading.positions (instrument_id integer PRIMARY KEY);', change: 1 }
    ];

    expect(commentOf(record, accepting, {}, NAMES, { script })).toBe(
      [
        '<!-- bfloo:review -->',
        banner('failed', 'bfloo review failed'),
        '',
        '**Failed:** 2 dangers block this pull request.',
        '',
        compared(
          '[`step-2`](https://github.com/bfloo-crew/bfloo/tree/step-2)',
          '[`main`](https://github.com/bfloo-crew/bfloo/tree/main)'
        ),
        '',
        '> [!WARNING]',
        '> This pull request removes a migration that `main` has: `db/migrations/002_drop_phone.sql`. A database that ran it keeps what it did. To undo it, add a new migration.',
        '',
        '> [!WARNING]',
        '> Schema `pubic` is in the `schemas` list of `bfloo/config.yaml`, but the migrations make no schema of that name, so nothing was compared for it. Correct the name in the list, or remove it.',
        '',
        '> [!WARNING]',
        '> This pull request moves the submodule `vendor/billing-db`. The replay does not check submodules out, so migrations inside it were not run.',
        '',
        title('danger', '3 Dangers, 1 accepted'),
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
        title('warning', '1 Warning'),
        '',
        '#### Changes to `market` schema',
        '',
        `1. Table **\`ohlc\`** renamed from \`candles\`: code that still uses the old name fails. ${chip('table-renamed')}`,
        '',
        title('note', '1 Note'),
        '',
        '#### Changes to `trading` schema',
        '',
        `1. Index **\`fills_order_id_idx\`** on \`fills\` added: if it is not built CONCURRENTLY, writes to \`fills\` wait until it is done. ${chip('index-added')}`,
        '',
        '---',
        '',
        title('added', '2 Added'),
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
        '<details>',
        '<summary>Equivalent SQL</summary>',
        '',
        '```sql',
        ...SQL_NOTE,
        '',
        '-- Danger 3',
        'ALTER TABLE trading.orders DROP COLUMN note;',
        '',
        '-- Added 1',
        'ALTER TABLE market.trades ADD COLUMN maker_side ref.side;',
        '',
        '-- Added 2',
        'CREATE TABLE trading.positions (instrument_id integer PRIMARY KEY);',
        '```',
        '',
        '</details>',
        '',
        '<details>',
        '<summary>1 new reference into schemas not compared, 1 more unchanged</summary>',
        '',
        '- **`auth.accounts.id`**',
        '  - foreign key `positions_account_id_fkey` on column `trading.positions.account_id`',
        '',
        '</details>',
        '',
        '<details>',
        '<summary>What was checked: 3 of 3 schemas, on PostgreSQL 16.11</summary>',
        '',
        '#### 3 schemas compared',
        '',
        '- `ref`',
        '- `market`',
        '- `trading`',
        '',
        '#### 1 schema not found',
        '',
        '- `pubic`',
        '',
        '#### 2 references into schemas not compared',
        '',
        '- 1 new in this change, listed in the dropdown above',
        '- 1 unchanged',
        '',
        ...CHECKED_AND_RUN,
        '</details>',
        ''
      ].join('\n')
    );
  });

  test('draws a pass with a change and no finding whole, the SQL under the change’s item', () => {
    const record = recordOf({ base: BASE, head: HEAD, changes: [CHANGES['table-added']] });
    const script: ScriptLine[] = [{ sql: 'CREATE TABLE public.users (id integer);', change: 0 }];

    expect(commentOf(record, NO_ACCEPTING, {}, NAMES, { script })).toBe(
      [
        '<!-- bfloo:review -->',
        banner('passed', 'bfloo review passed'),
        '',
        '**Passed:** nothing destructive or risky found in tables, columns, constraints, indexes and enum types.',
        '',
        compared(
          '[`step-2`](https://github.com/bfloo-crew/bfloo/tree/step-2)',
          '[`main`](https://github.com/bfloo-crew/bfloo/tree/main)'
        ),
        '',
        title('added', '1 Added'),
        '',
        '#### Changes to `public` schema',
        '',
        '1. Table **`users`** added.',
        '',
        '---',
        '',
        '<details>',
        '<summary>Equivalent SQL</summary>',
        '',
        '```sql',
        ...SQL_NOTE,
        '',
        '-- Added 1',
        'CREATE TABLE public.users (id integer);',
        '```',
        '',
        '</details>',
        '',
        '<details>',
        '<summary>What was checked: 1 of 1 schema, on PostgreSQL 16.11</summary>',
        '',
        '#### 1 schema compared',
        '',
        '- `public`',
        '',
        ...CHECKED_AND_RUN,
        '</details>',
        ''
      ].join('\n')
    );
  });

  test.each([
    {
      of: 'a database',
      record: recordOf({ database: 'billing' }),
      folder: '',
      words: ' for the database `billing`',
      anchor: 'bfloo-not-checked-database-billing'
    },
    {
      of: 'a project in a folder',
      record: recordOf(),
      folder: 'apps/api/',
      words: ' in `apps/api`',
      anchor: 'bfloo-not-checked-dir-apps_2f_api'
    },
    {
      of: 'a database of a project in a folder',
      record: recordOf({ database: 'billing' }),
      folder: 'apps/api/',
      words: ' for the database `billing` in `apps/api`',
      anchor: 'bfloo-not-checked-dir-apps_2f_api-database-billing'
    }
  ])(
    'says in the compared line that it is about $of, and links to an anchor of its own',
    ({ record, folder, words, anchor }) => {
      const comment = commentOf(
        record,
        { ...NO_ACCEPTING, file: `${folder}bfloo/accepted-dangers.yaml` },
        {},
        { headBranch: 'step-2', baseBranch: 'main' }
      );

      expect(comment).toStartWith('<!-- bfloo:review -->\n');
      expect(comment).toContain(`${compared('`step-2`', '`main`')}${words}\n`);
      expect(comment).toContain(`[What it does not check](#user-content-${anchor})\n`);
      expect(comment).toContain(`\n<a name="${anchor}"></a>\n\n#### Not checked\n`);
    }
  );

  test('draws a pass that changes nothing with no group and no SQL, and the last dropdown kept', () => {
    expect(commentOf(recordOf({ base: BASE, head: HEAD }), NO_ACCEPTING, {}, NAMES)).toBe(
      [
        '<!-- bfloo:review -->',
        banner('passed', 'bfloo review passed'),
        '',
        '**Passed:** no change to the tables, columns, constraints, indexes and enum types compared. [What it does not check](#user-content-bfloo-not-checked)',
        '',
        compared(
          '[`step-2`](https://github.com/bfloo-crew/bfloo/tree/step-2)',
          '[`main`](https://github.com/bfloo-crew/bfloo/tree/main)'
        ),
        '',
        '---',
        '',
        '<details>',
        '<summary>What was checked: 1 of 1 schema, on PostgreSQL 16.11</summary>',
        '',
        '#### 1 schema compared',
        '',
        '- `public`',
        '',
        ...CHECKED_AND_RUN,
        '</details>',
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
    const lines = commentOf(record, accepting).split('\n');

    expect(lines.slice(0, 18)).toEqual([
      '<!-- bfloo:review -->',
      banner('accepted', 'bfloo review passed with dangers accepted'),
      '',
      '**Passed:** 1 danger accepted by `bfloo/accepted-dangers.yaml`. Approve this pull request only if its reason holds.',
      '',
      compared('`f1e6839`', '`3fddeb1`'),
      '',
      title('danger', '1 Danger, 1 accepted'),
      '',
      '#### Changes to `public` schema',
      '',
      `1. Column **\`users.nickname\`** dropped: its data is lost. ${chip('column-dropped')}`,
      '   - Accepted in `bfloo/accepted-dangers.yaml` line 5: “Unused since the March release.”',
      '',
      '**This pull request accepts 1 danger.** Approve it only if each reason holds.',
      '',
      '---',
      ''
    ]);
  });

  describe('the top', () => {
    test('shows the images of a release at the tag of its version', () => {
      const failed = commentOf(
        recordOf({ findings: [FINDINGS['column-dropped']], version: '0.1.0' })
      );

      expect(failed.split('\n')[1]).toContain(
        'https://raw.githubusercontent.com/bfloo-crew/bfloo/v0.1.0/assets/comment/banner-failed.svg'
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

    test('says once, in a note under the compared line and before the warnings, that the base has no migrations yet (as of 2026-12-23)', () => {
      const record = recordOf({
        schemas: { compared: ['public'], notCompared: [], notFound: ['pubic'] },
        run: { ...STARTED_RUN, baseTakenAsEmpty: true },
        findings: [FINDINGS['column-dropped']]
      });
      const comment = commentOf(record, undefined, {}, { baseBranch: 'main' });
      const lines = comment.split('\n');
      const note = lines.indexOf('> [!NOTE]');

      expect(lines[note - 2]).toContain('Compared');
      expect(lines.slice(note, note + 4)).toEqual([
        '> [!NOTE]',
        '> `main` has no migrations yet, so this pull request was compared with an empty database.',
        '',
        '> [!WARNING]'
      ]);
      expect(comment.split('has no migrations yet').length - 1).toBe(1);
    });

    test('has no note when the base was not taken as an empty database', () => {
      expect(commentOf(recordOf({ findings: [FINDINGS['column-dropped']] }))).not.toContain(
        '[!NOTE]'
      );
    });

    test('has no table of counts, no heading with the verdict and no direction line', () => {
      const comment = commentOf(recordOf({ findings: [FINDINGS['column-dropped']] }));

      expect(comment).not.toContain('| Changes');
      expect(comment).not.toContain('\n## ');
      expect(comment).not.toContain('branched off the base');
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

  describe('the folds at the end', () => {
    test('follow the groups after one rule, in this order: the SQL, the references, what was checked', () => {
      const comment = commentOf(
        recordOf({
          findings: [FINDINGS['column-dropped']],
          changes: [CHANGES['table-added']],
          references: [referenceOf('id', true)]
        }),
        NO_ACCEPTING,
        {},
        {},
        { script: [{ sql: 'CREATE TABLE public.users (id integer);', change: 0 }] }
      );
      const rule = comment.lastIndexOf('\n---\n');

      expect(comment.indexOf('1 Danger')).toBeLessThan(rule);
      expect(rule).toBeLessThan(comment.indexOf('<summary>Equivalent SQL</summary>'));
      expect(comment.indexOf('<summary>Equivalent SQL</summary>')).toBeLessThan(
        comment.indexOf('<summary>1 new reference')
      );
      expect(comment.indexOf('<summary>1 new reference')).toBeLessThan(
        comment.indexOf('<summary>What was checked')
      );
      expect(
        comment
          .split('\n---\n')
          .at(-1)
          ?.split('\n')
          .filter((line) => line === '<details>')
      ).toHaveLength(3);
    });

    test('are all closed', () => {
      const comment = commentOf(
        recordOf({ changes: [CHANGES['table-added']], references: [referenceOf('id', true)] }),
        NO_ACCEPTING,
        {},
        {},
        { script: [{ sql: 'CREATE TABLE public.users (id integer);', change: 0 }] }
      );

      expect(comment).not.toContain('<details open');
    });

    test('leave out the SQL when there is no script, or no change an item shows', () => {
      expect(commentOf(recordOf({ changes: [CHANGES['table-added']] }))).not.toContain(
        'Equivalent SQL'
      );
      expect(commentOf(recordOf())).not.toContain('Equivalent SQL');
    });

    test('leave out the references when the change adds none, the count kept in what was checked', () => {
      const comment = commentOf(recordOf({ references: [referenceOf('id', false)] }));

      expect(comment).not.toContain('<summary>1 new');
      expect(comment).toContain('#### 1 reference into schemas not compared');
      expect(comment).toContain('- none new in this change');
      expect(comment).toContain('- 1 unchanged');
    });

    test('say no word of references when the record has none', () => {
      expect(commentOf(recordOf())).not.toContain('references');
    });

    test('say the version as the server named it, the record’s own', () => {
      const comment = commentOf(recordOf({ engineVersion: '16.4' }));

      expect(comment).toContain(
        '<summary>What was checked: 1 of 1 schema, on PostgreSQL 16.4</summary>'
      );
      expect(comment).toContain("- PostgreSQL 16.4, the Bfloo CLI's default");
      expect(comment).not.toContain('16.11');
    });

    test('say that git submodules are not checked out, once, as the last line of what was not checked', () => {
      const comment = commentOf(recordOf({ submodules: true }));

      expect(comment).toContain(
        '- rows: the data in tables, large objects and planner statistics\n- migrations inside a git submodule: the replay does not check submodules out\n'
      );
      expect(comment.split('git submodule').length - 1).toBe(1);
    });

    test('say no word of submodules for a repository with none', () => {
      expect(commentOf(recordOf())).not.toContain('submodule');
    });

    test('say where the version and the image came from when the config chose them', () => {
      const comment = commentOf(
        recordOf({
          engineVersion: '17.12',
          head: HEAD,
          run: {
            ...STARTED_RUN,
            majorFrom: 'config',
            image: { name: 'supabase/postgres:17.12.0.002', digest: null, from: 'config' }
          }
        }),
        NO_ACCEPTING,
        {},
        { repositoryUrl: 'https://github.com/bfloo-crew/bfloo' }
      );

      expect(comment).toContain(`- PostgreSQL 17.12, from \`version\` in ${CONFIG_LINK}`);
      expect(comment).toContain(
        `- Image \`supabase/postgres:17.12.0.002\`, from \`image\` in ${CONFIG_LINK}`
      );
    });

    test('say a database that was given, and the image the config names that it made unused', () => {
      const comment = commentOf(
        recordOf({
          engineVersion: '17.12',
          run: { ...STARTED_RUN, majorFrom: 'database', image: null, database: 'given' }
        }),
        NO_ACCEPTING,
        {
          variable: 'BFLOO_REPLAY_DATABASE_URL',
          imageNotUsed: {
            image: 'supabase/postgres:17.12.0.002',
            databases: ['main'],
            variable: 'BFLOO_REPLAY_DATABASE_URL'
          }
        }
      );

      expect(comment).toContain(
        '- PostgreSQL 17.12, the version of the database given in `BFLOO_REPLAY_DATABASE_URL`'
      );
      expect(comment).toContain('- On the database given in `BFLOO_REPLAY_DATABASE_URL`');
      expect(comment).toContain(
        '- Image `supabase/postgres:17.12.0.002` not used: `image` in `bfloo/config.yaml` names it for `main`, but a database was given'
      );
    });

    test('link the config of a project in a folder at its path from the repository’s root', () => {
      const comment = commentOf(
        recordOf({ head: HEAD, run: { ...STARTED_RUN, majorFrom: 'config' } }),
        { ...NO_ACCEPTING, file: 'apps/api/bfloo/accepted-dangers.yaml' },
        {},
        { repositoryUrl: 'https://github.com/bfloo-crew/bfloo' }
      );

      expect(comment).toContain(
        `from \`version\` in [\`apps/api/bfloo/config.yaml\`](https://github.com/bfloo-crew/bfloo/blob/${HEAD.commit}/apps/api/bfloo/config.yaml)`
      );
    });

    test('list the tables left out in what was checked, each with why', () => {
      const comment = commentOf(
        recordOf({
          baseLeftOut: [
            { namespace: 'bfloo', name: 'runs', why: 'bfloo' },
            { namespace: 'public', name: '_prisma_migrations', why: 'bookkeeping', tool: 'Prisma' },
            { namespace: 'public', name: 'spatial_ref_sys', why: 'extension', extension: 'postgis' }
          ]
        })
      );

      expect(comment).toContain('#### 3 tables not compared');
      expect(comment).toContain("- `bfloo.runs`, the Bfloo CLI's own table");
      expect(comment).toContain("- `_prisma_migrations`, a migration tool's own table");
      expect(comment).toContain('- `spatial_ref_sys`, made by the extension `postgis`');
    });

    test('tell a record with only left-out tables as no change', () => {
      const comment = commentOf(recordOf({ baseLeftOut: [OWN_TABLE] }));

      expect(comment).toContain('**Passed:** no change to the');
      expect(comment.split('<details>').length - 1).toBe(1);
    });

    test('list the schemas not compared whole in what was checked', () => {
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
        '<summary>What was checked: 2 of 5 schemas, on PostgreSQL 16.11</summary>'
      );
      expect(comment).toContain(
        '#### 3 schemas not compared\n\n- `auth`\n- `extensions`\n- `vault`\n'
      );
    });
  });

  describe('the cut to the limit', () => {
    // A record of the given number of plain changes, each with a script of three statements
    function withScript(count: number, parts: Partial<ReviewInput> = {}) {
      return {
        record: recordOf({ changes: Array.from({ length: count }, (_, n) => added(n)), ...parts }),
        script: scriptOf(count)
      };
    }

    test('stays within the limit with a link on every finding', () => {
      expect(commentOf(recordOf({ findings: Object.values(FINDINGS) })).length).toBeLessThanOrEqual(
        COMMENT_MAX_CHARS
      );
    });

    test('says nothing of more when everything fits', () => {
      const { record, script } = withScript(2);
      const comment = commentOf(record, NO_ACCEPTING, {}, {}, { script });

      expect(moreLines(comment)).toEqual([]);
      expect(comment).not.toContain('more statements');
    });

    test('cuts the SQL first, ending its block with a comment that counts the statements left out', () => {
      const { record, script } = withScript(400, {
        references: [referenceOf('id', true)]
      });
      const whole = commentOf(record, NO_ACCEPTING, {}, {}, { script, summary: true });
      const comment = commentOf(record, NO_ACCEPTING, {}, {}, { script });
      const [, shown] =
        /-- and (\d+) more statements, in this run's job summary\n```/.exec(comment) ?? [];

      expect(whole.length).toBeGreaterThan(COMMENT_MAX_CHARS);
      expect(comment.length).toBeLessThanOrEqual(COMMENT_MAX_CHARS);
      expect(Number(shown)).toBeGreaterThan(0);
      // Nothing else is cut: every item and every reference stays
      expect(moreLines(comment)).toEqual([]);
      expect(comment.split('\n').filter((line) => /^\d+\. Table /.test(line))).toHaveLength(400);
      expect(comment).toContain('- **`auth.users.id`**');
      // The SQL kept is the script's first statements, whole
      expect(comment).toContain(
        '-- Added 1\nALTER TABLE public.table_number_0 ADD COLUMN one_column'
      );
      expect(
        comment.split('\n').filter((line) => line.startsWith('ALTER TABLE')).length + Number(shown)
      ).toBe(1200);
    });

    test('cuts the references when the SQL alone did not do, the SQL block left with its note and its count', () => {
      const references = Array.from({ length: 3000 }, (_, n) =>
        referenceOf(`column_with_a_long_name_${n}`, true)
      );
      const { record, script } = withScript(400, { references });
      const comment = commentOf(record, NO_ACCEPTING, {}, {}, { script });

      expect(comment.length).toBeLessThanOrEqual(COMMENT_MAX_CHARS);
      expect(comment).toContain(
        `\`\`\`sql\n${SQL_NOTE.join('\n')}\n\n-- and 1200 more statements, in this run's job summary\n\`\`\``
      );
      expect(comment).toContain('<summary>3000 new references into schemas not compared</summary>');
      expect(leftOutOf(moreLines(comment)[0])).toBeGreaterThan(0);
      expect(comment.split('\n').filter((line) => /^\d+\. Table /.test(line))).toHaveLength(400);
    });

    test('cuts the schemas not compared before the tables, and both before the groups', () => {
      const schemas = Array.from(
        { length: 3000 },
        (_, n) => `schema_${String(n).padStart(4, '0')}`
      );
      const tables = Array.from({ length: 3000 }, (_, n): SnapshotLeftOut => ({
        namespace: 'bfloo',
        name: `table_${n}`,
        why: 'bfloo'
      }));
      const references = Array.from({ length: 3000 }, (_, n) =>
        referenceOf(`column_with_a_long_name_${n}`, true)
      );
      const { record, script } = withScript(400, {
        references,
        baseLeftOut: tables,
        schemas: { compared: ['public'], notCompared: schemas, notFound: [] }
      });
      const comment = commentOf(record, NO_ACCEPTING, {}, {}, { script });
      const [referencesMore, schemasMore, tablesMore] = moreLines(comment);

      expect(comment.length).toBeLessThanOrEqual(COMMENT_MAX_CHARS);
      // The references are cut to none, then the schemas, and the tables only as far as needed
      expect(referencesMore).toStartWith('- and 3000 more');
      expect(schemasMore).toStartWith('- and 3000 more');
      expect(leftOutOf(tablesMore)).toBeGreaterThan(0);
      expect(comment).toContain('#### 3000 schemas not compared');
      expect(comment).toContain('#### 3000 tables not compared');
      expect(comment.split('\n').filter((line) => /^\d+\. Table /.test(line))).toHaveLength(400);
    });

    test('cuts the notes after the lists of what was checked, and keeps the title’s count whole', () => {
      const notes = Array.from({ length: 1500 }, (_, n) =>
        found('default-removed', 'note', `d${n}`, { before: '1' })
      );
      const schemas = Array.from(
        { length: 3000 },
        (_, n) => `schema_${String(n).padStart(4, '0')}`
      );
      const comment = commentOf(
        recordOf({
          findings: notes,
          changes: Array.from({ length: 400 }, (_, n) => added(n)),
          schemas: { compared: ['public'], notCompared: schemas, notFound: [] }
        })
      );
      const lines = moreLines(comment);

      expect(comment.length).toBeLessThanOrEqual(COMMENT_MAX_CHARS);
      expect(comment).toContain('</picture> 1500 Notes\n');
      // The notes come first in the comment, the schemas not compared in the last dropdown
      expect(leftOutOf(lines[0])).toBeGreaterThan(0);
      expect(lines[1]).toStartWith('- and 3000 more');
      expect(comment.split('\n').filter((line) => /^\d+\. Table /.test(line))).toHaveLength(400);
    });

    test('cuts Added first, then Changed, then Removed, each title’s count whole', () => {
      const changes = [
        ...Array.from({ length: 600 }, (_, n) => removed(n)),
        ...Array.from({ length: 600 }, (_, n) => renamed(n)),
        ...Array.from({ length: 600 }, (_, n) => added(n))
      ];
      const comment = commentOf(recordOf({ changes }));
      const count = (pattern: RegExp) =>
        comment.split('\n').filter((line) => pattern.test(line)).length;
      const [changedMore, addedMore] = moreLines(comment);

      expect(comment.length).toBeLessThanOrEqual(COMMENT_MAX_CHARS);
      expect(comment).toContain('</picture> 600 Removed\n');
      expect(comment).toContain('</picture> 600 Changed\n');
      expect(comment).toContain('</picture> 600 Added\n');
      // Removed whole, Changed cut, Added to none
      expect(count(/^\d+\. Table \*\*`gone_number_/)).toBe(600);
      expect(count(/^\d+\. Table \*\*`after_/)).toBeLessThan(600);
      expect(count(/^\d+\. Table \*\*`table_number_/)).toBe(0);
      expect(leftOutOf(changedMore)).toBeGreaterThan(0);
      expect(addedMore).toStartWith('- and 600 more');
    });

    test('cuts the warnings, then the dangers, and the dangers only when nothing else is left to cut', () => {
      const warnings = Array.from({ length: 1500 }, (_, n) =>
        found('column-renamed', 'warning', `w${n}`, { before: 'a', after: `w${n}` })
      );
      const dangers = Array.from({ length: 5 }, (_, n) =>
        found('column-dropped', 'danger', `c${n}`)
      );
      const comment = commentOf(recordOf({ findings: [...warnings, ...dangers] }));

      expect(comment.split('dropped: its data is lost').length - 1).toBe(5);
      expect(comment).toContain('</picture> 1500 Warnings\n');
      expect(comment.split('renamed from').length - 1).toBeLessThan(1500);
      expect(comment.length).toBeLessThanOrEqual(COMMENT_MAX_CHARS);
    });

    test('keeps the entries to copy whole while the dangers alone are cut', () => {
      const dangers = Array.from({ length: 300 }, (_, n) =>
        found('column-dropped', 'danger', `c${n}`)
      );
      const comment = commentOf(recordOf({ findings: dangers }), {
        ...NO_ACCEPTING,
        entries: dangers.flatMap((_, n) => [
          '- code: column-dropped',
          '  schema: public',
          '  table: users',
          `  column: c${n}`,
          '  reason: <why it is safe>'
        ])
      });

      expect(comment.length).toBeLessThanOrEqual(COMMENT_MAX_CHARS);
      expect(comment.split('# Danger ').length - 1).toBe(300);
      expect(comment).toContain('</picture> 300 Dangers\n');
      expect(comment.split('dropped: its data is lost').length - 1).toBeLessThan(300);
      expect(comment).not.toContain('more entries');
      expect(comment).toContain('**Next:**');
    });

    test('cuts the entries last, with the dangers cut to none, ending them with a comment that counts the rest', () => {
      const dangers = Array.from({ length: 3000 }, (_, n) =>
        found('column-dropped', 'danger', `c${n}`)
      );
      const comment = commentOf(recordOf({ findings: dangers }), {
        ...NO_ACCEPTING,
        entries: dangers.flatMap((_, n) => [
          '- code: column-dropped',
          '  schema: public',
          '  table: users',
          `  column: c${n}`,
          '  reason: <why it is safe>'
        ])
      });
      const [, left] =
        / {2}# and (\d+) more entries, in this run's job summary\n```/.exec(comment) ?? [];

      expect(comment.length).toBeLessThanOrEqual(COMMENT_MAX_CHARS);
      expect(comment).toContain('</picture> 3000 Dangers\n');
      expect(comment).toContain("- and 3000 more, in this run's job summary");
      expect(comment.split('dropped: its data is lost').length - 1).toBe(0);
      expect(Number(left)).toBeGreaterThan(0);
      expect(comment.split('# Danger ').length - 1 + Number(left)).toBe(3000);
      expect(comment).toContain('**Next:** fix the dangers');
    });

    test('never cuts the banner, the sentence, the compared line, the boxes or each title’s count', () => {
      const comment = commentOf(
        recordOf({
          schemas: { compared: ['public'], notCompared: [], notFound: ['pubic'] },
          run: { ...STARTED_RUN, submodulesMoved: ['vendor/x'] },
          findings: Array.from({ length: 3000 }, (_, n) =>
            found('column-dropped', 'danger', `c${n}`)
          ),
          changes: Array.from({ length: 3000 }, (_, n) => added(n))
        })
      );
      const lines = comment.split('\n');

      expect(lines[1]).toBe(banner('failed', 'bfloo review failed'));
      expect(lines[3]).toBe('**Failed:** 3000 dangers block this pull request.');
      expect(lines[5]).toContain('Compared');
      expect(comment.split('> [!WARNING]').length - 1).toBe(2);
      expect(comment).toContain('</picture> 3000 Dangers\n');
      expect(comment).toContain('</picture> 3000 Added\n');
    });

    test('links each closing line to the run when its address is given, and says plain words without it', () => {
      const { record, script } = withScript(400, {
        references: Array.from({ length: 3000 }, (_, n) =>
          referenceOf(`column_with_a_long_name_${n}`, true)
        )
      });
      const run = 'https://github.com/bfloo-crew/bfloo/actions/runs/42';
      const linked = commentOf(record, NO_ACCEPTING, {}, {}, { script, runUrl: run });
      const plain = commentOf(record, NO_ACCEPTING, {}, {}, { script });

      expect(linked).toMatch(
        /\n- and \d+ more, in \[this run's job summary\]\(https:\/\/github\.com\/bfloo-crew\/bfloo\/actions\/runs\/42\)\n/
      );
      expect(plain).toMatch(/\n- and \d+ more, in this run's job summary\n/);
      // A code block holds no link: the SQL's closing comment is plain words either way
      expect(linked).toContain("-- and 1200 more statements, in this run's job summary\n");
    });

    test('is whole for the job summary: nothing cut, whatever the size', () => {
      const { record, script } = withScript(1500, {
        references: Array.from({ length: 1500 }, (_, n) =>
          referenceOf(`column_with_a_long_name_${n}`, true)
        )
      });
      const whole = commentOf(record, NO_ACCEPTING, {}, {}, { script, summary: true });

      expect(whole.length).toBeGreaterThan(COMMENT_MAX_CHARS);
      expect(moreLines(whole)).toEqual([]);
      expect(whole).not.toContain('more statements');
      expect(whole.split('\n').filter((line) => /^\d+\. Table /.test(line))).toHaveLength(1500);
      expect(whole.split('\n').filter((line) => line.startsWith('ALTER TABLE'))).toHaveLength(4500);
      // One for each reference, and one in what `constraints` covers in the Checked list
      expect(whole.split('foreign key').length - 1).toBe(1501);
    });

    test('is the same text whole and cut when it fits', () => {
      const { record, script } = withScript(3);

      expect(commentOf(record, NO_ACCEPTING, {}, {}, { script, summary: true })).toBe(
        commentOf(record, NO_ACCEPTING, {}, {}, { script })
      );
    });

    describe('the job summary’s own limit', () => {
      // A script of twelve statements, each of 90,000 bytes in 45,000 characters, so the text is
      // over the limit in bytes while its length in characters is far under it
      const long = Array.from({ length: 12 }, (_, change) => ({
        sql: `SELECT '${'é'.repeat(45000)}'; -- ${change};`,
        change: 0
      }));
      const record = recordOf({ changes: [added(0)] });
      const run = 'https://github.com/bfloo-crew/bfloo/actions/runs/42';

      test('cuts a summary over the limit, measured in bytes, and says “and N more” with no link', () => {
        const summary = commentOf(
          record,
          NO_ACCEPTING,
          {},
          {},
          { script: long, runUrl: run, summary: true }
        );

        expect(summary.length).toBeLessThan(SUMMARY_MAX_BYTES);
        expect(Buffer.byteLength(summary, 'utf8')).toBeLessThanOrEqual(SUMMARY_MAX_BYTES);
        expect(summary).toMatch(/\n-- and 1 more statement\n```/);
        expect(summary).not.toContain('job summary');
        expect(summary).not.toContain(run);
      });

      test('cuts the next list in the same order once the SQL is gone, its closing line only counting', () => {
        // 300 references of 4,000 characters each: over the limit alone
        const references = Array.from({ length: 300 }, (_, n) =>
          referenceOf(`${'c'.repeat(4000)}_${n}`, true)
        );
        const summary = commentOf(
          recordOf({ changes: [added(0)], references }),
          NO_ACCEPTING,
          {},
          {},
          { script: scriptOf(1), summary: true }
        );

        expect(Buffer.byteLength(summary, 'utf8')).toBeLessThanOrEqual(SUMMARY_MAX_BYTES);
        expect(summary).toContain('\n-- and 3 more statements\n```');
        expect(summary).toMatch(/\n- and \d+ more\n/);
        expect(summary).not.toContain('job summary');
      });

      test('leaves a summary under the limit whole, the same text with or without the run’s address', () => {
        const { record: small, script } = withScript(1500, {
          references: Array.from({ length: 1500 }, (_, n) =>
            referenceOf(`column_with_a_long_name_${n}`, true)
          )
        });
        const whole = commentOf(small, NO_ACCEPTING, {}, {}, { script, summary: true });

        expect(Buffer.byteLength(whole, 'utf8')).toBeLessThan(SUMMARY_MAX_BYTES);
        expect(whole).not.toContain('more statements');
        expect(commentOf(small, NO_ACCEPTING, {}, {}, { script, summary: true, runUrl: run })).toBe(
          whole
        );
      });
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
      // The limit holds the comment's own text, the lists of what was checked included: the 34
      // names of the two lists, each with what it covers, are about 2,450 characters of its 6,400
      // (as of 2026-12-04), so the limit is 7,000, not the 5,000 it was with sixteen bare names
      expect(comment.length).toBeLessThan(7000);
    });

    test('holds the limit when every change carries a very long partition bound', () => {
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
      expect(moreLines(comment).length).toBeGreaterThan(0);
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

    test('adds no line, tag or heading wherever a finding, change, schema, reference or left-out entry holds it', () => {
      // Every text field of every finding, change and left-out entry is the hostile text
      const findings = Object.values(FINDINGS).map((finding) => hostileFinding(finding, hostile));
      const hostileTable = at(hostile, hostile);
      const hostileColumn = { ...column(hostile, hostile), default: hostile };
      const changes: Change[] = [
        { type: 'table-added', table: hostileTable, tableKind: 'table' },
        { type: 'table-added', table: hostileTable, tableKind: 'table', parent: hostileTable },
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
          column: { name: hostile },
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
      const references: RecordReference[] = [
        {
          target: { schema: hostile, name: [hostile, hostile] },
          from: { schema: hostile, table: hostile, columns: [hostile], name: hostile },
          kind: 'foreign_key',
          added: true
        },
        {
          target: { schema: hostile, name: [hostile] },
          from: { schema: hostile, table: hostile, columns: [], name: hostile },
          kind: 'index',
          added: false
        }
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
          run: {
            ...STARTED_RUN,
            submodulesMoved: [hostile],
            migrationsRemoved: [hostile],
            migrationsEdited: [hostile, `${hostile}y`]
          },
          findings,
          changes,
          references,
          baseLeftOut: leftOut
        }),
        undefined,
        undefined,
        { headBranch: hostile, baseBranch: hostile, repositoryUrl: 'https://github.com/o/r' }
      );
      const stray = structural(comment).filter((line) => !OWN_LINES.some((own) => own.test(line)));

      expect(stray).toEqual([]);
      // Every dropdown's own tags are the only ones that open or close anything
      expect(comment.split('\n').filter((line) => line === '<details>')).toHaveLength(2);
      expect(comment.split('\n').filter((line) => line === '</details>')).toHaveLength(2);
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
      expect(structural(comment).filter((line) => line.includes('</details>'))).toEqual([
        '</details>'
      ]);
    });

    test('keeps a dropped field value of a changed column in one code span on one line', () => {
      const before = `x\`</details> ${'long word '.repeat(30)}`;
      const changed: Change = {
        type: 'column-changed',
        table: at('t'),
        column: { name: 'c' },
        fields: { default: { before, after: null } }
      };
      const comment = commentOf(recordOf({ changes: [changed] }));

      expect(comment).toContain(`default dropped: ${inlineCode(before)}.`);
      expect(structural(comment).filter((line) => line.includes('</details>'))).toEqual([
        '</details>'
      ]);
    });

    test('keeps a hostile type, default and left-out name in code spans', () => {
      const addedColumn: Change = {
        type: 'column-added',
        table: at('t'),
        column: { ...column('c', 'x`</details>'), default: '|\n<b>' }
      };
      const comment = commentOf(
        recordOf({
          changes: [addedColumn],
          baseLeftOut: [{ namespace: 'x', name: 'y', why: 'extension', extension: '</details>' }]
        })
      );

      expect(comment).toContain('1. Column **`t.c`** added (``x`</details>``, default `|\\n<b>`).');
      expect(comment).toContain('- `x.y`, made by the extension `</details>`');
      // The one dropdown's own closing tag is the only line that closes anything
      expect(comment.split('\n').filter((line) => line.startsWith('</')).length).toBe(1);
    });

    test('keeps a hostile statement of the script inside its fence, whatever it holds', () => {
      const statement = '-- x\n```\n<details>\n# @octocat';
      const comment = commentOf(
        recordOf({ changes: [CHANGES['table-added']] }),
        NO_ACCEPTING,
        {},
        {},
        { script: [{ sql: statement, change: 0 }] }
      );
      const open = comment.indexOf('````sql');

      expect(open).toBeGreaterThan(-1);
      expect(comment.indexOf('\n````\n', open)).toBeGreaterThan(comment.indexOf('# @octocat'));
    });
  });
});

describe('commentOf: the links follow the record’s version', () => {
  test('writes every manual and image address at the tag of the record, none on main', () => {
    const findings = [DANGERS['column-dropped'], DANGERS['table-dropped']];
    const { accepted, accepting } = acceptingOf({
      file: {
        entries: [entryFor('column-dropped')],
        earlier: [],
        path: 'bfloo/accepted-dangers.yaml',
        shown: 'bfloo/accepted-dangers.yaml'
      },
      findings
    });
    const record = recordOf({
      version: '0.1.0',
      findings,
      accepted,
      schemas: { compared: ['public'], notCompared: [], notFound: ['pubic'] }
    });

    const comment = commentOf(record, accepting);
    const manual = comment.match(/github\.com\/bfloo-crew\/bfloo\/blob\/[^/\s)]+\/manual\/cli\//g);
    const images = comment.match(
      /raw\.githubusercontent\.com\/bfloo-crew\/bfloo\/[^/\s)]+\/assets\//g
    );

    // The comment reaches each kind of link: so a comment that draws none cannot pass
    expect(manual?.length).toBeGreaterThan(0);
    expect(images?.length).toBeGreaterThan(0);
    expect(comment).toContain('how to accept a danger');
    expect(comment).toContain('/v0.1.0/manual/cli/accepted-dangers.md');
    expect(comment).toContain('/v0.1.0/manual/cli/findings.md#column-dropped');
    // Each address is at the record's tag, none on the development ref
    expect(manual?.filter((address) => !address.includes('/blob/v0.1.0/'))).toEqual([]);
    expect(images?.filter((address) => !address.includes('/bfloo/v0.1.0/'))).toEqual([]);
    expect(comment).not.toMatch(/bfloo-crew\/bfloo\/(?:blob\/)?main\/(?:manual|assets)\//);
  });
});
