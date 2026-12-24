// `renderGate`'s text, read whole as a person sees it, and `exitCodeOf`: the verdict for each
// outcome and each sentence, the two direction lines, the counts, the drift as a tree for each kind
// of difference, the findings and the changes, the rows counted of the target, the headings rule,
// the cuts, the next step, the footer and the record's file, in a pipe, on a terminal 80 columns
// wide and in 16 colours

import { describe, expect, test } from 'bun:test';

import { say } from '@bfloo/words';

import { type Accepting, acceptingOf, NO_ACCEPTING } from '../../acceptance/accepting.ts';
import { ACCEPTED_DANGERS_DOCS } from '../../acceptance/constants.ts';
import { DANGERS, entryFor } from '../../acceptance/match.fixtures.ts';
import { dangerSignature } from '../../acceptance/rules.ts';
import { CONFIG_DOCS } from '../../config/constants.ts';
import type { Change } from '../../diff/types.ts';
import type { Finding } from '../../findings/types.ts';
import { render } from '../../output/terminal.ts';
import { SHOWN_FINDINGS, SHOWN_LEFT_OUT } from '../../report/constants.ts';
import {
  at,
  CHANGES,
  constraint,
  enumAt,
  FINDINGS,
  found,
  foundIndex,
  gateRecordWith,
  indexOf,
  revision,
  STARTED_RUN
} from '../../review/review.fixtures.ts';
import type { FindingRows, NotCountedReason } from '../../review/types.ts';
import { FINDINGS_DOCS, NOT_CHECKED_LINE } from '../../test/manual.fixtures.ts';
import { SHOWN_DRIFT } from './constants.ts';
import { exitCodeOf, renderGate } from './report.ts';

// The line saying where each finding is told, as the report indents it
const DOCS_LINE = `  What each finding means: ${FINDINGS_DOCS}`;

// What every next step of a pass whose counts say the migration fails ends with (as of 2026-12-23)
const COUNTS_BEFORE =
  'The gate counts before the migration runs, and does not block on rows in this version.';

// The next step of such a pass whose rows fail and no sequence is outside its type, as it is
// indented
const ROWS_STEP = `  Next: if your migration changes these rows first, there is nothing to do. If not, change them, or make the migration do it. ${COUNTS_BEFORE}`;

// The lines that end every gate, after a blank line (as of 2026-11-23): which PostgreSQL it ran
// on (the fixtures' `16.11`), a blank line, then what was checked and what was not (the footer's
// groups are a blank line apart, as of 2026-11-28)
const SCOPE = [
  '  Replayed on PostgreSQL 16.11.',
  '',
  '  Checked: tables, columns, constraints, indexes and enum types.',
  `  ${NOT_CHECKED_LINE}`
];

// The line that says where accepting a danger is told, above the line of the findings' page
const ACCEPT_LINE = `  How to accept a danger: ${ACCEPTED_DANGERS_DOCS}`;

// The gate's way to accept a danger at deploy, for one danger, as the report indents it
const DEPLOY_LINE =
  '  Or accept it at deploy, in a job a person approved: bfloo gate --accept-danger';

// A reference of `public.profiles.id` onto `auth.users.id`
const REFERENCE = {
  target: { schema: 'auth', name: ['users', 'id'] },
  from: { schema: 'public', table: 'profiles', columns: ['id'], name: 'profiles_id_fkey' },
  kind: 'foreign_key' as const,
  added: null
};

// A rule above and below the entries, as a pipe shows it: 30 columns at the narrowest, two in
const RULE = `  ${'─'.repeat(30)}`;

// The direction lines of a gate with no drift, from the fixtures' record
const MATCHING = [
  '  production matches main aaaaaaa  ✓ no drift in what was checked',
  '  main aaaaaaa ──▶ feat/x bbbbbbb'
];

// The Schemas block of a gate on the fixtures' record, after a blank line: it compared `public`
// and saw no other schema (as of 2026-11-28)
const SCHEMAS = ['', '  Schemas', '    ✓ compared (1)   public   (bfloo/config.yaml)'];

// The file of accepted dangers as the report names it
const FILE = 'bfloo/accepted-dangers.yaml';

// A finding of a NOT NULL added to `orders.shipped_at`, which the gate counts
const NOT_NULL_ADDED = found(
  'not-null-added',
  'danger',
  'shipped_at',
  { expression: null },
  at('orders')
);

// What the gate counted for a finding of NULLs: 12 of 48,310 rows, unless the parts say otherwise
function nullsFound(parts: Partial<FindingRows> = {}): FindingRows {
  return {
    counted: 'null',
    count: 12,
    changed: null,
    sequenceValue: null,
    tableRows: 48_310,
    values: null,
    nameInTarget: null,
    query: 'SELECT * FROM public.orders WHERE shipped_at IS NOT DISTINCT FROM NULL LIMIT 100;',
    notCounted: null,
    ...parts
  };
}

// What the gate holds for a finding it did not count: no number, and the reason
function notCounted(reason: NotCountedReason): FindingRows {
  return {
    counted: 'null',
    count: null,
    changed: null,
    sequenceValue: null,
    tableRows: null,
    values: null,
    nameInTarget: null,
    query: null,
    notCounted: reason
  };
}

// The text of a gate as a pipe gets it
function shown(
  record: ReturnType<typeof gateRecordWith>,
  written?: string,
  headName?: string,
  accepting?: Accepting
): string {
  return render(renderGate(record, written, headName, accepting), 0);
}

// The lines of a gate as a pipe gets them, the final line break dropped
function linesOf(record: ReturnType<typeof gateRecordWith>): string[] {
  return shown(record).split('\n').slice(0, -1);
}

// The drift of a record in the lines of its section: those after the heading, up to the blank line
function driftLines(drift: Change[]): string[] {
  const lines = linesOf(gateRecordWith({ drift }));
  const from = lines.indexOf('  Drift on production') + 1;
  const to = lines.indexOf('', from);
  return lines.slice(from, to === -1 ? undefined : to);
}

describe('renderGate: the verdict', () => {
  test('says a gate with nothing to block passes', () => {
    const record = gateRecordWith();

    expect(shown(record)).toBe(
      [
        'bfloo gate · passed · nothing blocks this deploy',
        '',
        ...MATCHING,
        ...SCHEMAS,
        '',
        '  0 changes   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes',
        '',
        ...SCOPE,
        ''
      ].join('\n')
    );
    expect(exitCodeOf(record)).toBe(0);
  });

  test('says drift alone blocks, naming the environment and the base as typed', () => {
    const record = gateRecordWith({ drift: [CHANGES['table-removed']] });

    expect(linesOf(record)[0]).toBe(
      'bfloo gate · blocked · production has drifted from what main deploys'
    );
    expect(exitCodeOf(record)).toBe(1);
  });

  test.each([
    { dangers: 1, sentence: '1 danger is not accepted' },
    { dangers: 2, sentence: '2 dangers are not accepted' }
  ])('says $dangers danger(s) not accepted when a danger alone blocks', ({ dangers, sentence }) => {
    const record = gateRecordWith({
      findings: Array.from({ length: dangers }, () => FINDINGS['column-dropped'])
    });

    expect(linesOf(record)[0]).toBe(`bfloo gate · blocked · ${sentence}`);
    expect(exitCodeOf(record)).toBe(1);
  });

  test('shows a commit deployed that is given as a full hash short in the drift verdict', () => {
    const record = gateRecordWith({
      drift: [CHANGES['table-removed']],
      deployed: revision(
        '35e3b30aabbccddeeff001122334455667788990',
        '35e3b30aabbccddeeff001122334455667788990'
      )
    });

    expect(linesOf(record)[0]).toBe(
      'bfloo gate · blocked · production has drifted from what 35e3b30 deploys'
    );
  });

  test('says both when there is drift and a danger that is not accepted', () => {
    const record = gateRecordWith({
      drift: [CHANGES['table-removed']],
      findings: [FINDINGS['column-dropped']]
    });

    expect(linesOf(record)[0]).toBe(
      'bfloo gate · blocked · production has drifted, and 1 danger is not accepted'
    );
  });

  test('says drift alone when the dangers beside it were accepted: nothing lets drift through', () => {
    const record = gateRecordWith({
      drift: [CHANGES['table-removed']],
      findings: [FINDINGS['column-dropped']],
      acceptDanger: true
    });

    expect(linesOf(record)[0]).toBe(
      'bfloo gate · blocked · production has drifted from what main deploys'
    );
  });

  test.each([
    { dangers: 1, sentence: '1 danger accepted' },
    { dangers: 2, sentence: '2 dangers accepted' }
  ])(
    'says a pass with $dangers danger(s) the flag accepted by the count alone',
    ({ dangers, sentence }) => {
      const record = gateRecordWith({
        findings: Array.from({ length: dangers }, () => FINDINGS['column-dropped']),
        acceptDanger: true
      });

      expect(linesOf(record)[0]).toBe(`bfloo gate · passed · ${sentence}`);
      expect(exitCodeOf(record)).toBe(0);
    }
  );

  test('says a pass with a danger the file accepted, and one the file and the flag did, by the count alone', () => {
    const findings = [DANGERS['column-dropped'], DANGERS['table-dropped']];
    const { accepted } = acceptingOf({
      file: { entries: [entryFor('column-dropped')], earlier: [], path: FILE, shown: FILE },
      findings
    });

    const byFile = gateRecordWith({ findings: [DANGERS['column-dropped']], accepted });
    const byBoth = gateRecordWith({ findings, accepted, acceptDanger: true });

    expect(linesOf(byFile)[0]).toBe('bfloo gate · passed · 1 danger accepted');
    expect(linesOf(byBoth)[0]).toBe('bfloo gate · passed · 2 dangers accepted');
  });

  test('says a pass the file accepted only by an earlier entry says earlier', () => {
    const { accepted } = acceptingOf({
      file: {
        entries: [entryFor('column-dropped', { line: 3 })],
        earlier: [dangerSignature(entryFor('column-dropped'))],
        path: FILE,
        shown: FILE
      },
      findings: [DANGERS['column-dropped']]
    });

    const record = gateRecordWith({ findings: [DANGERS['column-dropped']], accepted });

    expect(linesOf(record)[0]).toBe('bfloo gate · passed · 1 danger accepted earlier');
    expect(exitCodeOf(record)).toBe(0);
  });

  test('says how many of the accepted dangers are earlier when a new entry accepts another', () => {
    const findings = [DANGERS['column-dropped'], DANGERS['table-dropped']];
    const { accepted } = acceptingOf({
      file: {
        entries: [entryFor('column-dropped', { line: 3 }), entryFor('table-dropped', { line: 9 })],
        earlier: [dangerSignature(entryFor('table-dropped'))],
        path: FILE,
        shown: FILE
      },
      findings
    });

    expect(linesOf(gateRecordWith({ findings, accepted }))[0]).toBe(
      'bfloo gate · passed · 2 dangers accepted, 1 of them earlier'
    );
  });

  test('says an earlier entry and the flag together, with how many are earlier', () => {
    const findings = [DANGERS['column-dropped'], DANGERS['table-dropped']];
    const { accepted } = acceptingOf({
      file: {
        entries: [entryFor('column-dropped', { line: 3 })],
        earlier: [dangerSignature(entryFor('column-dropped'))],
        path: FILE,
        shown: FILE
      },
      findings
    });

    expect(linesOf(gateRecordWith({ findings, accepted, acceptDanger: true }))[0]).toBe(
      'bfloo gate · passed · 2 dangers accepted, 1 of them earlier'
    );
  });

  test('passes with warnings and notes, which never block', () => {
    const record = gateRecordWith({
      findings: [FINDINGS['constraint-removed'], FINDINGS['index-added']]
    });

    expect(linesOf(record)[0]).toBe('bfloo gate · passed · nothing blocks this deploy');
    expect(exitCodeOf(record)).toBe(0);
  });

  test('shows the label as a red badge blocked, a green one passed, a yellow one passed with dangers accepted', () => {
    const blocked = render(renderGate(gateRecordWith({ drift: [CHANGES['table-removed']] })), 16);
    const passed = render(renderGate(gateRecordWith()), 16);
    const accepted = render(
      renderGate(gateRecordWith({ findings: [FINDINGS['column-dropped']], acceptDanger: true })),
      16
    );

    expect(blocked).toContain('\x1b[41m blocked \x1b[49m');
    expect(passed).toContain('\x1b[42m passed \x1b[49m');
    expect(accepted).toContain('\x1b[43m passed \x1b[49m');
  });
});

describe('renderGate: the deployed migrations removed or edited (as of 2026-12-23)', () => {
  // The run of a head that edits one migration of the commit deployed
  const EDITING = { ...STARTED_RUN, migrationsEdited: ['db/migrations/001_init.sql'] };

  test('passes in yellow, says how many in the verdict, and warns above the counts of the next gate', () => {
    const record = gateRecordWith({ run: EDITING });

    expect(linesOf(record).slice(0, 13)).toEqual([
      'bfloo gate · passed · nothing blocks this deploy; 1 merged migration edited',
      '',
      ...MATCHING,
      ...SCHEMAS,
      '',
      '  ⚠ 1 migration that main has is edited here',
      '      db/migrations/001_init.sql',
      '    A database that ran it does not run it again. To change what it did, add a new migration. The next gate can then report drift.',
      '',
      '  0 changes   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes'
    ]);
    expect(render(renderGate(record), 16)).toContain('\x1b[43m passed \x1b[49m');
    expect(exitCodeOf(record)).toBe(0);
  });

  test('ends the sentence of accepted dangers with it, and that of rows the migration fails on', () => {
    const accepted = gateRecordWith({
      run: EDITING,
      findings: [FINDINGS['column-dropped']],
      acceptDanger: true
    });
    const failing = gateRecordWith({
      run: EDITING,
      findings: [NOT_NULL_ADDED],
      rows: new Map([[0, nullsFound()]]),
      acceptDanger: true
    });

    expect(linesOf(accepted)[0]).toBe(
      'bfloo gate · passed · 1 danger accepted; 1 merged migration edited'
    );
    expect(linesOf(failing)[0]).toBe(
      'bfloo gate · passed · 1 danger accepted · the migration fails unless it changes rows in production first (1 count); 1 merged migration edited'
    );
  });

  test('says what blocks alone in the verdict of a blocked gate, and warns under it', () => {
    const record = gateRecordWith({ run: EDITING, drift: [CHANGES['table-removed']] });

    expect(linesOf(record)[0]).toBe(
      'bfloo gate · blocked · production has drifted from what main deploys'
    );
    expect(linesOf(record)).toContain('  ⚠ 1 migration that main has is edited here');
    expect(exitCodeOf(record)).toBe(1);
  });
});

describe('renderGate: a deployed commit with no migrations yet (as of 2026-12-23)', () => {
  // The run of a gate whose deployed commit has no migrations, taken as an empty database
  const FIRST = { ...STARTED_RUN, baseTakenAsEmpty: true };

  test('says it once as a note line under the direction lines, a blank line before it and one after', () => {
    expect(linesOf(gateRecordWith({ run: FIRST })).slice(0, 9)).toEqual([
      'bfloo gate · passed · nothing blocks this deploy',
      '',
      ...MATCHING,
      '',
      '  • main has no migrations yet: compared with an empty database',
      ...SCHEMAS
    ]);
  });

  test('names the deployed commit the way the gate’s other lines do', () => {
    const record = gateRecordWith({
      run: FIRST,
      deployed: revision('v1.2.0', '6d062a8e43eb0f1c2d3e4f5a6b7c8d9e0f1a2b3c')
    });

    expect(shown(record)).toContain(
      '• v1.2.0 has no migrations yet: compared with an empty database'
    );
  });

  test('changes neither the verdict, the outcome nor the exit code, a drift still blocks', () => {
    const drift = [CHANGES['table-removed']];
    const first = gateRecordWith({ run: FIRST, drift });
    const usual = gateRecordWith({ drift });

    expect(linesOf(first)[0]).toBe(linesOf(usual)[0]);
    expect(first.outcome).toBe('blocked');
    expect(exitCodeOf(first)).toBe(1);
    expect(exitCodeOf(gateRecordWith({ run: FIRST }))).toBe(0);
  });

  test('says nothing when the deployed commit was not taken as an empty database', () => {
    expect(shown(gateRecordWith())).not.toContain('no migrations yet');
  });
});

describe('renderGate: the direction and the counts', () => {
  test('draws the target matching the base, and the base going to the head, when there is no drift', () => {
    expect(linesOf(gateRecordWith()).slice(2, 4)).toEqual(MATCHING);
  });

  test('draws the target differing from the base, the differences counted at the right, when there is drift', () => {
    const record = gateRecordWith({
      drift: [CHANGES['table-removed'], CHANGES['column-added'], CHANGES['column-removed']]
    });

    expect(linesOf(record).slice(2, 4)).toEqual([
      '  production ≠ main aaaaaaa  ✗ 3 differences',
      '  main aaaaaaa ──▶ feat/x bbbbbbb'
    ]);
    expect(linesOf(gateRecordWith({ drift: [CHANGES['table-removed']] }))[2]).toBe(
      '  production ≠ main aaaaaaa  ✗ 1 difference'
    );
  });

  test('puts the differences at the right edge on a terminal 80 columns wide', () => {
    const record = gateRecordWith({ drift: [CHANGES['table-removed']] });
    const lines = render(renderGate(record), 0, 80).split('\n');

    expect(lines[2]).toBe(`  production ≠ main aaaaaaa${' '.repeat(39)}✗ 1 difference`);
  });

  test('puts the words of no drift at the right edge on a terminal 80 columns wide', () => {
    const lines = render(renderGate(gateRecordWith()), 0, 80).split('\n');

    expect(lines[2]).toBe(
      `  production matches main aaaaaaa${' '.repeat(17)}✓ no drift in what was checked`
    );
  });

  test('names the environment and the commit deployed as typed, the commits short, and no merge base', () => {
    const record = gateRecordWith({
      environment: 'eu-production',
      deployed: revision('v1.2.0', '6d062a8e43eb0f1c2d3e4f5a6b7c8d9e0f1a2b3c'),
      head: revision('HEAD', '751f3091a2b3c4d5e6f708192a3b4c5d6e7f8091')
    });
    const text = shown(record);

    expect(text).toContain(
      '  eu-production matches v1.2.0 6d062a8  ✓ no drift in what was checked\n'
    );
    expect(text).toContain('  v1.2.0 6d062a8 ──▶ HEAD 751f309\n');
    expect(text).not.toContain('branched off');
  });

  test.each([
    ['a short hash', '35e3b30'],
    ['a full hash', '35e3b30aabbccddeeff001122334455667788990']
  ])('shows a commit deployed that is given as %s once, at both ends of both lines', (_, ref) => {
    const commit = '35e3b30aabbccddeeff001122334455667788990';
    const record = gateRecordWith({
      deployed: revision(ref, commit),
      head: revision(ref, commit)
    });
    const text = shown(record);

    expect(text).toContain('  production matches 35e3b30  ✓ no drift in what was checked\n');
    expect(text).toContain('  35e3b30 ──▶ 35e3b30\n');
  });

  test('shows a commit deployed that is a name with its short hash, as before', () => {
    const record = gateRecordWith({
      deployed: revision('v1.4.0', '35e3b30aabbccddeeff001122334455667788990')
    });

    expect(shown(record)).toContain(
      '  production matches v1.4.0 35e3b30  ✓ no drift in what was checked\n'
    );
  });

  test('shows the name it is given for the head, not the ref as typed, and leaves the record alone', () => {
    const record = gateRecordWith({ head: revision('HEAD', 'b'.repeat(40)) });

    expect(shown(record, undefined, 'drop-nickname')).toContain(
      '  main aaaaaaa ──▶ drop-nickname bbbbbbb\n'
    );
    expect(shown(record)).toContain('  main aaaaaaa ──▶ HEAD bbbbbbb\n');
    expect(record.head.ref).toBe('HEAD');
  });

  test('counts the changes and each severity, a danger accepted counted as a danger and said', () => {
    const record = gateRecordWith({
      changes: [CHANGES['column-removed']],
      findings: [FINDINGS['column-dropped'], FINDINGS['default-removed']],
      acceptDanger: true
    });

    expect(linesOf(record)[8]).toBe(
      '  1 change   ✗ 1 danger (1 accepted)   ⚠ 0 warnings   • 1 note'
    );
  });

  test('says nothing of accepting when no danger was accepted', () => {
    const record = gateRecordWith({ findings: [FINDINGS['column-dropped']] });

    expect(linesOf(record)[8]).toBe('  0 changes   ✗ 1 danger   ⚠ 0 warnings   • 0 notes');
  });
});

describe('renderGate: the Schemas block', () => {
  test('puts the block under the two direction lines and above the counts', () => {
    const record = gateRecordWith({
      schemas: {
        compared: ['public', 'app'],
        notCompared: ['auth', 'extensions', 'vault'],
        notFound: []
      }
    });

    expect(linesOf(record).slice(2, 10)).toEqual([
      ...MATCHING,
      '',
      '  Schemas',
      '    ✓ compared (2)       public · app   (bfloo/config.yaml)',
      '    – not compared (3)   auth · extensions · vault',
      '',
      '  0 changes   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes'
    ]);
  });

  test('marks a typo and says it under the block with the link, leaving the verdict as it is', () => {
    const record = gateRecordWith({
      schemas: { compared: ['public'], notCompared: [], notFound: ['pubic'] }
    });

    expect(linesOf(record).slice(0, 12)).toEqual([
      'bfloo gate · passed · nothing blocks this deploy',
      '',
      ...MATCHING,
      '',
      '  Schemas',
      '    ✓ compared (2)   public · pubic ⚠ in no database   (bfloo/config.yaml)',
      '',
      "  ⚠ 'pubic' is in bfloo/config.yaml but in none of the databases: check its spelling.",
      `    ${CONFIG_DOCS}`,
      '',
      '  0 changes   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes'
    ]);
    expect(exitCodeOf(record)).toBe(0);
  });
});

describe('renderGate: the drift', () => {
  test('names the commit deployed once in the next step when it was given as a hash', () => {
    const record = gateRecordWith({
      drift: [CHANGES['table-removed']],
      deployed: revision('35e3b30', '35e3b30e43eb0f1c2d3e4f5a6b7c8d9e0f1a2b3c')
    });

    expect(shown(record)).toContain('If production is not at 35e3b30, give the commit');
  });

  test('tells the drift under its heading, as a tree by table, saying which side has what', () => {
    const record = gateRecordWith({
      drift: [
        { type: 'table-added', table: at('audit'), tableKind: 'table' },
        {
          type: 'column-changed',
          table: at('users'),
          column: { name: 'email' },
          fields: { notNull: { before: true, after: false } }
        },
        CHANGES['column-added']
      ]
    });

    expect(shown(record)).toBe(
      [
        'bfloo gate · blocked · production has drifted from what main deploys',
        '',
        '  production ≠ main aaaaaaa  ✗ 3 differences',
        '  main aaaaaaa ──▶ feat/x bbbbbbb',
        ...SCHEMAS,
        '',
        '  0 changes   ✗ 0 dangers   ⚠ 0 warnings   • 0 notes',
        '',
        '  Drift on production',
        '  ✗ audit   table only on production',
        '    users',
        '  ├─ ✗ email   differs: nullable on production, NOT NULL expected',
        '  └─ ✗ age     column only on production (integer, NOT NULL, default 0)',
        '',
        '  Next: put production right, or deploy what it holds. Nothing lets drift through. If production is not at main aaaaaaa, give the commit deployed there with --deployed.',
        '',
        ...SCOPE,
        ''
      ].join('\n')
    );
  });

  test('tells a table that is only on the target, and a table that is missing there', () => {
    expect(
      driftLines([
        { type: 'table-added', table: at('audit'), tableKind: 'table' },
        CHANGES['table-removed']
      ])
    ).toEqual([
      '  ✗ audit    table only on production',
      '  ✗ events   partitioned table missing on production'
    ]);
  });

  test('tells a column only on the target, one missing there, and one that differs', () => {
    expect(
      driftLines([CHANGES['column-added'], CHANGES['column-removed'], CHANGES['column-changed']])
    ).toEqual([
      '  users',
      '  ├─ ✗ age     column only on production (integer, NOT NULL, default 0)',
      '  ├─ ✗ email   column missing on production',
      '  └─ ✗ id      differs: type bigint on production, integer expected; NOT NULL on production, nullable expected; default 0 on production, none expected'
    ]);
  });

  test('shows a definition PostgreSQL printed on several lines on one, a line break in a string escaped', () => {
    const printed = "CASE\n    WHEN (a = 'x\ny'::text) THEN 1\n    ELSE 2\nEND";
    const row = "ROW(1, 'x'::text)::public.pair";
    const column = { type: 'column-changed', table: at('users'), column: { name: 'c' } } as const;

    expect(
      driftLines([
        { ...column, fields: { default: { before: null, after: printed } } },
        {
          ...column,
          fields: { default: { before: row, after: row } },
          differences: [{ part: 'default', kind: 'shape', before: row, after: row }]
        }
      ])
    ).toEqual([
      '  users',
      "  ├─ ✗ c   differs: default CASE WHEN (a = 'x\\u000ay'::text) THEN 1 ELSE 2 END on production, none expected",
      `  └─ ✗ c   differs: default ${row} on both, stored differently`
    ]);
  });

  test('tells a constraint only on the target, one missing there, and one that differs', () => {
    const changed: Change = {
      type: 'constraint-changed',
      table: at('pet'),
      before: constraint('pet_check', 'CHECK (age > 0)', { kind: 'check' }),
      after: constraint('pet_check', 'CHECK (age > 0)', { kind: 'check', validated: false }),
      fields: ['validated']
    };

    expect(
      driftLines([CHANGES['constraint-added'], CHANGES['constraint-removed'], changed])
    ).toEqual([
      '  pet',
      '  ├─ ✗ pet_clinic_fkey   foreign key only on production',
      '  └─ ✗ pet_check         check constraint differs: NOT VALID on production, validated expected',
      '  clinic',
      '  └─ ✗ clinic_name_key   unique constraint missing on production'
    ]);
  });

  test('tells an index only on the target, one missing there, and one that differs', () => {
    const changed: Change = {
      type: 'index-changed',
      table: at('pet'),
      before: indexOf('pet_name_idx', 'CREATE INDEX pet_name_idx ON public.pet (name)'),
      after: indexOf('pet_name_idx', 'CREATE INDEX pet_name_idx ON public.pet (name)', {
        valid: false
      }),
      fields: ['valid']
    };

    expect(driftLines([CHANGES['index-added'], CHANGES['index-removed'], changed])).toEqual([
      '  pet',
      '  ├─ ✗ pet_species_idx   index only on production',
      '  ├─ ✗ pet_name_key      unique index missing on production',
      '  └─ ✗ pet_name_idx      index differs: INVALID on production, valid expected'
    ]);
  });

  test('tells a partition on the target that is a plain table at the base, and the other way', () => {
    expect(driftLines([CHANGES['partition-attached']])).toEqual([
      '  ✗ events_2026   differs: a partition of events FOR VALUES FROM (1) TO (10) on production, not a partition expected'
    ]);
    expect(driftLines([CHANGES['partition-detached']])).toEqual([
      '  ✗ events_2026   differs: not a partition on production, a partition of events expected'
    ]);
  });

  test('tells a partitioned table the target splits by another key', () => {
    expect(driftLines([CHANGES['partition-key-changed']])).toEqual([
      '  ✗ events   differs: split by LIST (region) on production, RANGE (created_at) expected'
    ]);
  });

  test('tells a partition that covers other bounds on the target', () => {
    expect(driftLines([CHANGES['partition-bound-changed']])).toEqual([
      '  ✗ events_2026   differs: a partition of events with bounds FOR VALUES FROM (1) TO (20) on production, FOR VALUES FROM (1) TO (10) expected'
    ]);
  });

  test('tells an enum type only on the target, its labels, and a type missing there, under the type', () => {
    expect(
      driftLines([
        CHANGES['enum-added'],
        { type: 'enum-removed', enumType: enumAt('mood'), labels: ['a'] },
        CHANGES['enum-label-removed']
      ])
    ).toEqual([
      '  ✗ type status   enum type only on production, with NEW, DONE',
      '  └─ ✗ ARCHIVED   label missing on production',
      '  ✗ type mood     enum type missing on production'
    ]);
  });

  test('lists the first differences and counts the rest dim, in the singular for one', () => {
    const many = (count: number) =>
      linesOf(
        gateRecordWith({
          drift: Array.from({ length: count }, (_, index) => ({
            type: 'table-removed',
            table: at(`t${String(index).padStart(2, '0')}`),
            tableKind: 'table'
          }))
        })
      );

    expect(many(SHOWN_DRIFT + 2).filter((line) => line.includes('missing on'))).toHaveLength(
      SHOWN_DRIFT
    );
    expect(many(SHOWN_DRIFT + 2)).toContain(
      '  and 2 more differences: --record <file> writes them all'
    );
    expect(many(SHOWN_DRIFT + 1)).toContain(
      '  and 1 more difference: --record <file> writes them all'
    );
    expect(many(SHOWN_DRIFT).join('\n')).not.toContain('more difference');
  });

  test('says the record holds the rest when the run writes it: drift, findings, changes', () => {
    const drift = gateRecordWith({
      drift: Array.from({ length: SHOWN_DRIFT + 2 }, (_, index) => ({
        type: 'table-removed' as const,
        table: at(`t${String(index).padStart(2, '0')}`),
        tableKind: 'table' as const
      }))
    });
    const findings = gateRecordWith({
      findings: Array.from({ length: SHOWN_FINDINGS + 2 }, () => FINDINGS['default-removed'])
    });
    const changes = gateRecordWith({
      changes: Array.from({ length: SHOWN_FINDINGS + 2 }, (_, index) => ({
        type: 'table-added' as const,
        table: at(`t${String(index).padStart(2, '0')}`),
        tableKind: 'table' as const
      }))
    });

    expect(shown(drift, 'r.json')).toContain('  and 2 more differences: the record holds them all');
    expect(shown(findings, 'r.json')).toContain('  and 2 more findings: the record holds them all');
    expect(shown(changes, 'r.json')).toContain('  and 2 more changes: the record holds them all');
    expect(shown(findings)).toContain('  and 2 more findings: --record <file> writes them all');
  });

  test('never says no schema changes under a drift that blocks, and says nothing of changes beyond the counts', () => {
    const text = shown(gateRecordWith({ drift: [CHANGES['table-removed']] }));

    expect(text).not.toContain('No schema changes');
    expect(text).not.toContain('Changes');
    expect(text).toContain('0 changes');
  });
});

describe('renderGate: the findings and the changes', () => {
  test('tells the findings as a tree under their table, as a review does, with no heading alone', () => {
    const record = gateRecordWith({
      changes: [CHANGES['column-removed']],
      findings: [FINDINGS['column-dropped'], FINDINGS['default-removed']]
    });

    const { accepting } = acceptingOf({
      file: { entries: [], earlier: [], path: FILE, shown: FILE },
      findings: record.findings
    });

    expect(shown(record, undefined, undefined, accepting)).toBe(
      [
        'bfloo gate · blocked · 1 danger is not accepted',
        '',
        ...MATCHING,
        ...SCHEMAS,
        '',
        '  1 change   ✗ 1 danger   ⚠ 0 warnings   • 1 note',
        '',
        '  users',
        '  ├─ ✗ email    dropped: its data is lost  column-dropped',
        "  └─ • status   loses its default 'new'::text: an insert that leaves it out no longer gets that value  default-removed",
        '',
        `  Next: fix the danger, or accept it: add this entry to ${FILE} in a pull request.`,
        '',
        RULE,
        '  - code: column-dropped',
        '    schema: public',
        '    table: users',
        '    column: email',
        '    reason: <why it is safe>',
        RULE,
        '',
        DEPLOY_LINE,
        ACCEPT_LINE,
        DOCS_LINE,
        '',
        ...SCOPE,
        ''
      ].join('\n')
    );
    expect(shown(record)).not.toContain('Findings');
  });

  test('puts the findings under their own heading when the drift is shown above them', () => {
    const record = gateRecordWith({
      drift: [CHANGES['table-removed']],
      findings: [FINDINGS['column-dropped']]
    });
    const lines = linesOf(record);

    expect(lines).toContain('  Drift on production');
    expect(lines.indexOf('  Findings')).toBeGreaterThan(lines.indexOf('  Drift on production'));
    expect(lines[lines.indexOf('  Findings') - 1]).toBe('');
    expect(lines[lines.indexOf('  Findings') + 1]).toBe('  users');
  });

  test('ends the words of a danger the flag accepted with the flag, and no other finding’s', () => {
    const record = gateRecordWith({
      findings: [FINDINGS['column-dropped'], FINDINGS['default-removed']],
      acceptDanger: true
    });
    const text = shown(record);

    expect(text).toContain('dropped: its data is lost (accepted, --accept-danger)  column-dropped');
    expect(text).not.toContain('value (accepted');
  });

  test('ends each danger with its own way: the file’s entry line, or the flag', () => {
    const findings = [DANGERS['column-dropped'], DANGERS['table-dropped']];
    const { accepted, accepting } = acceptingOf({
      file: {
        entries: [entryFor('column-dropped', { line: 9 })],
        earlier: [],
        path: FILE,
        shown: FILE
      },
      findings
    });
    const text = shown(
      gateRecordWith({ findings, accepted, acceptDanger: true }),
      undefined,
      undefined,
      accepting
    );

    expect(text).toContain(`dropped: its data is lost (accepted, ${FILE}:9)  column-dropped`);
    expect(text).toContain('dropped: its data is lost (accepted, --accept-danger)  table-dropped');
  });

  test('ends a danger an earlier entry accepted with `accepted earlier`, and the note that it was deployed', () => {
    const findings = [DANGERS['column-dropped']];
    const { accepted, accepting } = acceptingOf({
      file: {
        entries: [entryFor('column-dropped', { line: 9 })],
        earlier: [dangerSignature(entryFor('column-dropped'))],
        path: FILE,
        shown: FILE
      },
      findings
    });

    const text = shown(gateRecordWith({ findings, accepted }), undefined, undefined, accepting);

    expect(text).toContain(
      `dropped: its data is lost (accepted earlier, ${FILE}:9)  column-dropped\n`
    );
    expect(text).toContain('the entry was already deployed: check that its reason still holds\n');
  });

  test('puts no note under a danger a new entry accepted', () => {
    const findings = [DANGERS['column-dropped']];
    const { accepted, accepting } = acceptingOf({
      file: {
        entries: [entryFor('column-dropped', { line: 9 })],
        earlier: [],
        path: FILE,
        shown: FILE
      },
      findings
    });

    const text = shown(gateRecordWith({ findings, accepted }), undefined, undefined, accepting);

    expect(text).toContain(`(accepted, ${FILE}:9)`);
    expect(text).not.toContain('already deployed');
  });

  test('puts a note under a danger blocked that an entry nearly names by a name: the commit deployed has it under another, and the entry to paste, with the database', () => {
    const findings = [DANGERS['column-dropped']];
    const { accepted, accepting } = acceptingOf({
      file: {
        entries: [entryFor('column-dropped', { keys: { column: 'nickname2' }, line: 7 })],
        earlier: [],
        path: FILE,
        shown: FILE
      },
      findings,
      database: 'main',
      entryDatabase: 'main',
      matching: 'final_type'
    });

    const text = shown(gateRecordWith({ findings, accepted }), undefined, undefined, accepting);

    expect(text).toContain(
      `${FILE}:7 accepts it as nickname2; the commit deployed, main aaaaaaa, has it as nickname: accept it under that name for this deploy`
    );
    expect(text).not.toContain('did you mean');
    expect(text).toContain(
      '    column: nickname\n    database: main\n    reason: <why it is safe>'
    );
  });

  test.each([
    ['schema', 'public'],
    ['table', 'users'],
    ['column', 'id']
  ])(
    'words a near miss on %s of a type change as the name the commit deployed has',
    (key, found) => {
      const findings = [DANGERS['type-changed']];
      const { accepting } = acceptingOf({
        file: {
          entries: [
            entryFor('type-changed', { keys: { [key]: 'other', from: 'smallint' }, line: 2 })
          ],
          earlier: [],
          path: FILE,
          shown: FILE
        },
        findings,
        matching: 'final_type'
      });

      const text = shown(gateRecordWith({ findings }), undefined, undefined, accepting);

      expect(text).toContain(
        `${FILE}:2 accepts it as other; the commit deployed, main aaaaaaa, has it as ${found}: accept it under that name for this deploy`
      );
    }
  );

  test('keeps a review’s words for a near miss on the final type of a type change', () => {
    const findings = [DANGERS['type-changed']];
    const { accepting } = acceptingOf({
      file: {
        entries: [
          entryFor('type-changed', { keys: { from: 'smallint', to: 'numeric(10,2)' }, line: 2 })
        ],
        earlier: [],
        path: FILE,
        shown: FILE
      },
      findings,
      matching: 'final_type'
    });

    const text = shown(gateRecordWith({ findings }), undefined, undefined, accepting);

    expect(text).toContain(`${FILE}:2 names 'numeric(10,2)': did you mean bigint?`);
    expect(text).not.toContain('the commit deployed,');
  });

  test('says a type change accepted by its final type, with what the entry says it went from', () => {
    const findings = [DANGERS['type-changed']];
    const { accepted, accepting } = acceptingOf({
      file: {
        entries: [entryFor('type-changed', { keys: { from: 'smallint' }, line: 2 })],
        earlier: [],
        path: FILE,
        shown: FILE
      },
      findings,
      matching: 'final_type'
    });

    const text = shown(gateRecordWith({ findings, accepted }), undefined, undefined, accepting);

    expect(text).toContain(
      `(accepted by its final type, ${FILE}:2; the entry says from smallint)  type-changed\n`
    );
    expect(text.split('\n')[0]).toContain('passed');
    expect(text).not.toContain('already deployed');
  });

  test('says accepted earlier by its final type for an earlier entry, with the note under it', () => {
    const findings = [DANGERS['type-changed']];
    const { accepted, accepting } = acceptingOf({
      file: {
        entries: [entryFor('type-changed', { keys: { from: 'smallint' }, line: 2 })],
        earlier: [dangerSignature(entryFor('type-changed', { keys: { from: 'smallint' } }))],
        path: FILE,
        shown: FILE
      },
      findings,
      matching: 'final_type'
    });

    const text = shown(gateRecordWith({ findings, accepted }), undefined, undefined, accepting);

    expect(text).toContain(
      `(accepted earlier by its final type, ${FILE}:2; the entry says from smallint)  type-changed\n`
    );
    expect(text).toContain('the entry was already deployed: check that its reason still holds\n');
  });

  test('reads a type change whose from matched too as an exact match, whichever the way', () => {
    const findings = [DANGERS['type-changed']];
    const { accepted, accepting } = acceptingOf({
      file: {
        entries: [entryFor('type-changed', { line: 2 })],
        earlier: [],
        path: FILE,
        shown: FILE
      },
      findings,
      matching: 'final_type'
    });

    const text = shown(gateRecordWith({ findings, accepted }), undefined, undefined, accepting);

    expect(text).toContain(`(accepted, ${FILE}:2)  type-changed\n`);
    expect(text).not.toContain('final type');
  });

  test('says the same verdict and counts for a match by its final type as for an exact one', () => {
    const findings = [DANGERS['type-changed']];
    const make = (from: string) => {
      const { accepted, accepting } = acceptingOf({
        file: {
          entries: [entryFor('type-changed', { keys: { from }, line: 2 })],
          earlier: [],
          path: FILE,
          shown: FILE
        },
        findings,
        matching: 'final_type'
      });
      return shown(gateRecordWith({ findings, accepted }), undefined, undefined, accepting);
    };

    const [exactLines, typeLines] = [make('integer'), make('smallint')].map((text) =>
      text.split('\n').filter((line) => !line.includes('(accepted'))
    );

    expect(typeLines).toEqual(exactLines);
  });

  test('puts no note under a danger the flag accepted though an entry nearly names it', () => {
    const findings = [DANGERS['column-dropped']];
    const { accepted, accepting } = acceptingOf({
      file: {
        entries: [entryFor('column-dropped', { keys: { column: 'nikname' } })],
        earlier: [],
        path: FILE,
        shown: FILE
      },
      findings
    });

    const text = shown(
      gateRecordWith({ findings, accepted, acceptDanger: true }),
      undefined,
      undefined,
      accepting
    );

    expect(text).not.toContain('did you mean');
  });

  test('tells the changes as a tree when there are no findings, under a heading with drift above them', () => {
    const alone = gateRecordWith({ changes: [CHANGES['table-added']] });
    const beside = gateRecordWith({
      changes: [CHANGES['table-added']],
      drift: [CHANGES['table-removed']]
    });

    expect(shown(alone)).toContain('\n  + users   table added\n');
    expect(shown(alone)).not.toContain('Changes\n');
    expect(linesOf(beside)).toContain('  Changes');
    expect(shown(beside)).toContain('  + users   table added\n');
  });

  test('lists the first findings and counts the rest', () => {
    const record = gateRecordWith({
      findings: Array.from({ length: SHOWN_FINDINGS + 2 }, () => FINDINGS['default-removed'])
    });
    const lines = linesOf(record);

    expect(lines.filter((line) => line.includes('default-removed'))).toHaveLength(SHOWN_FINDINGS);
    expect(lines).toContain('  and 2 more findings: --record <file> writes them all');
  });
});

describe('renderGate: the rows counted of the target', () => {
  test('puts the block under the findings, a blank line between, and the link of the findings after it', () => {
    const record = gateRecordWith({
      findings: [
        NOT_NULL_ADDED,
        found('not-null-validated', 'warning', 'due_at', {}, at('invoices'))
      ],
      acceptDanger: true,
      rows: new Map([
        [0, nullsFound({ nameInTarget: 'public.orders.shipped' })],
        [1, notCounted('gave_way')]
      ])
    });
    const lines = linesOf(record);
    const heading = lines.indexOf('  Rows in production');

    expect(lines.slice(heading - 2, heading + 6)).toEqual([
      '  └─ ⚠ due_at   has its NOT NULL validated: the migration fails if any row holds NULL  not-null-validated',
      '',
      '  Rows in production',
      '    ✗ orders.shipped_at (public.orders.shipped in production)   12 of 48,310 rows hold NULL: the migration fails unless it fills them first',
      '    – invoices.due_at                                           not counted: another session needed the table',
      '',
      ROWS_STEP,
      DOCS_LINE
    ]);
  });

  test('puts the block before the next step of a gate that is blocked, as the findings’ tree is above it', () => {
    const record = gateRecordWith({
      findings: [NOT_NULL_ADDED],
      rows: new Map([[0, nullsFound()]])
    });
    const lines = linesOf(record);
    const heading = lines.indexOf('  Rows in production');

    expect(lines[0]).toBe('bfloo gate · blocked · 1 danger is not accepted');
    expect(lines.findIndex((line) => line.startsWith('  └─ ✗ shipped_at'))).toBeLessThan(heading);
    expect(lines[heading - 1]).toBe('');
    expect(lines[heading + 2]).toBe('');
    expect(lines[heading + 3]).toStartWith('  ⚠ Accepting lets the gate pass');
    expect(lines[heading + 4]).toStartWith('  Next: fix the danger');
  });

  test('says the sentence of a count that failed, by the finding’s place', () => {
    const record = gateRecordWith({
      findings: [NOT_NULL_ADDED, found('not-null-added', 'danger', 'paid_at', {}, at('orders'))],
      acceptDanger: true,
      rows: new Map([
        [0, notCounted('failed')],
        [1, notCounted('failed')]
      ])
    });

    const text = render(
      renderGate(
        record,
        undefined,
        undefined,
        undefined,
        undefined,
        {},
        {
          problems: new Map([[1, say`relation "public.orders" does not exist`]]),
          leafNames: new Map(),
          partitions: new Map(),
          tables: new Map(),
          referenced: new Map(),
          labels: new Map(),
          checkedAgain: new Map()
        }
      ),
      0
    );

    expect(text).toContain(
      [
        '  Rows in production',
        '    – orders.shipped_at   not counted: the count could not be made',
        '    – orders.paid_at      not counted: relation "public.orders" does not exist',
        ''
      ].join('\n')
    );
  });

  test('says production differs when the gate counted nothing for the drift, under the drift and the findings', () => {
    const record = gateRecordWith({
      drift: [CHANGES['table-removed']],
      findings: [NOT_NULL_ADDED],
      rows: new Map([[0, notCounted('drift')]])
    });
    const lines = linesOf(record);

    expect(lines.indexOf('  Rows in production')).toBeGreaterThan(lines.indexOf('  Findings'));
    expect(lines).toContain(
      '    – orders.shipped_at   not counted: production differs from the deployed commit'
    );
  });

  test('names the environment of the run in the heading and in a line', () => {
    const record = gateRecordWith({
      environment: 'staging',
      findings: [NOT_NULL_ADDED],
      rows: new Map([[0, notCounted('drift')]])
    });

    expect(linesOf(record)).toEqual(
      expect.arrayContaining([
        '  Rows in staging',
        '    – orders.shipped_at   not counted: staging differs from the deployed commit'
      ])
    );
  });

  test('shows no block when no finding was counted: with --no-rows, or for a kind not counted', () => {
    const none = gateRecordWith({ findings: [NOT_NULL_ADDED, FINDINGS['column-dropped']] });

    expect(shown(none)).not.toContain('Rows in');
    expect(shown(gateRecordWith())).not.toContain('Rows in');
  });

  test('leaves the verdict and the exit code as they are whatever was counted', () => {
    const findings = [NOT_NULL_ADDED];
    const without = gateRecordWith({ findings });
    const withNone = gateRecordWith({ findings, rows: new Map([[0, nullsFound({ count: 0 })]]) });
    const withSome = gateRecordWith({ findings, rows: new Map([[0, nullsFound()]]) });

    expect([without, withNone, withSome].map((record) => linesOf(record)[0])).toEqual([
      'bfloo gate · blocked · 1 danger is not accepted',
      'bfloo gate · blocked · 1 danger is not accepted',
      'bfloo gate · blocked · 1 danger is not accepted'
    ]);
    expect([without, withNone, withSome].map(exitCodeOf)).toEqual([1, 1, 1]);
  });

  test('paints the heading bold, as the drift’s, and each mark in its colour, in colour', () => {
    const record = gateRecordWith({
      findings: [NOT_NULL_ADDED],
      acceptDanger: true,
      rows: new Map([[0, nullsFound()]])
    });

    const text = render(renderGate(record), 16);

    expect(text).toContain('\x1b[1mRows in production\x1b[22m\n    \x1b[31m✗\x1b[39m ');
  });
});

describe('renderGate: counts that say the migration fails', () => {
  // A warning finding of NULLs, which passes without an entry, with `rows` for it
  const WARNED = found('not-null-validated', 'warning', 'due_at', {}, at('invoices'));

  // A gate that passes, its first finding counted as given
  function counting(
    rows: FindingRows,
    finding: Parameters<typeof found>[0] = 'not-null-validated'
  ) {
    return gateRecordWith({
      findings: [found(finding, 'warning', 'due_at', {}, at('invoices'))],
      rows: new Map([[0, rows]])
    });
  }

  test.each([
    {
      counts: 1,
      sentence: 'the migration fails unless it changes rows in production first (1 count)'
    },
    {
      counts: 2,
      sentence: 'the migration fails unless it changes rows in production first (2 counts)'
    }
  ])('says $sentence on a pass', ({ counts, sentence }) => {
    const findings = Array.from({ length: counts }, () => WARNED);
    const rows = new Map(findings.map((_, index) => [index, nullsFound()]));

    expect(linesOf(gateRecordWith({ findings, rows }))[0]).toBe(
      `bfloo gate · passed · ${sentence}`
    );
  });

  test('says it after the accepted dangers, with a dot between', () => {
    const record = gateRecordWith({
      findings: [NOT_NULL_ADDED],
      acceptDanger: true,
      rows: new Map([[0, nullsFound()]])
    });

    expect(linesOf(record)[0]).toBe(
      'bfloo gate · passed · 1 danger accepted · the migration fails unless it changes rows in production first (1 count)'
    );
    expect(exitCodeOf(record)).toBe(0);
  });

  test('paints the label yellow, and green again when nothing fails', () => {
    const failing = render(renderGate(counting(nullsFound())), 16);
    const clear = render(renderGate(counting(nullsFound({ count: 0 }))), 16);

    expect(failing).toContain('\x1b[43m passed \x1b[49m');
    expect(clear).toContain('\x1b[42m passed \x1b[49m');
  });

  test('adds the next step before the findings link, and only on such a pass', () => {
    const lines = linesOf(counting(nullsFound()));
    const at = lines.indexOf(ROWS_STEP);

    expect(at).toBeGreaterThan(-1);
    expect(lines[at + 1]).toBe(DOCS_LINE);
    expect(shown(counting(nullsFound({ count: 0 })))).not.toContain('Next:');
    expect(shown(counting(notCounted('gave_way')))).not.toContain('Next:');
  });

  test('leaves a blocked gate as it was: its sentence, its label and its next step', () => {
    const record = gateRecordWith({
      findings: [NOT_NULL_ADDED],
      rows: new Map([[0, nullsFound()]])
    });
    const text = shown(record);

    expect(linesOf(record)[0]).toBe('bfloo gate · blocked · 1 danger is not accepted');
    expect(text).not.toContain('the migration fails unless it changes rows in');
    expect(text).not.toContain('does not block on rows');
    expect(render(renderGate(record), 16)).toContain('\x1b[41m blocked \x1b[49m');
  });

  test.each([[31], [0]])(
    'says no failure for a narrower type that only rounds %p rows or whose expression can overflow',
    (changed) => {
      const narrowed = found(
        'type-changed',
        'warning',
        'value',
        { before: 'numeric(10,4)', after: 'numeric(8,2)' },
        at('rates')
      );
      const counts = (count: number, changed: number): FindingRows => ({
        counted: 'not_fitting',
        count,
        changed,
        sequenceValue: null,
        tableRows: 9120,
        values: null,
        nameInTarget: null,
        query: null,
        notCounted: null
      });
      const checkedAgain = new Map([
        [
          0,
          {
            again: [{ name: 'rates_value_check', table: null }],
            overflows: [
              { name: { name: 'rates_value_check', table: null }, type: 'integer' as const }
            ]
          }
        ]
      ]);

      const record = gateRecordWith({
        findings: [narrowed],
        rows: new Map([[0, counts(0, changed)]])
      });
      const text = render(
        renderGate(
          record,
          undefined,
          undefined,
          undefined,
          undefined,
          {},
          {
            problems: new Map(),
            leafNames: new Map(),
            partitions: new Map(),
            tables: new Map(),
            referenced: new Map(),
            labels: new Map(),
            checkedAgain
          }
        ),
        0
      );

      expect(text).toContain('rates_value_check');
      expect(text).not.toContain('the migration fails unless it changes rows in');
      expect(text).not.toContain('Next: if your migration');
      expect(exitCodeOf(record)).toBe(0);
    }
  );

  describe('the sequence of an identity column (as of 2026-12-20)', () => {
    // A bigint column made an integer, counted: the rows that fail, and where its sequence is
    function sequenced(
      table: string,
      before: string,
      count: number,
      sequenceValue: string | null
    ): [Finding, FindingRows] {
      const finding = found(
        'type-changed',
        'danger',
        'id',
        { before, after: before === 'bigint' ? 'integer' : 'smallint' },
        at(table)
      );
      const rows: FindingRows = {
        counted: 'not_fitting',
        count,
        changed: 0,
        sequenceValue,
        tableRows: 48_310,
        values: null,
        nameInTarget: null,
        query: null,
        notCounted: null
      };
      return [finding, rows];
    }

    // A passed gate that accepted what it counted, from the findings and their counts
    function passing(...counts: [Finding, FindingRows][]) {
      return gateRecordWith({
        findings: counts.map(([finding]) => finding),
        acceptDanger: true,
        rows: new Map(counts.map(([, rows], index) => [index, rows]))
      });
    }

    test('counts a sequence outside its type, with no row failing, as a failure of the migration', () => {
      const record = passing(sequenced('users', 'bigint', 0, '3000000000'));

      expect(linesOf(record)[0]).toBe(
        'bfloo gate · passed · 1 danger accepted · the migration fails unless it changes a sequence in production first (1 count)'
      );
      expect(exitCodeOf(record)).toBe(0);
      expect(render(renderGate(record), 16)).toContain('\x1b[43m passed \x1b[49m');
    });

    test('says nothing is to be done if the migration sets the sequence lower, else to set it, when no row fails', () => {
      const record = passing(sequenced('users', 'bigint', 0, '3000000000'));

      expect(shown(record)).toContain(
        `  Next: if your migration sets the sequence lower first, there is nothing to do. If not, set the sequence lower, or make the migration do it. ${COUNTS_BEFORE}\n`
      );
    });

    test('says the same of the rows and the sequence together, when rows fail too', () => {
      const record = passing(sequenced('users', 'bigint', 2, '3000000000'));

      expect(shown(record)).toContain(
        `  Next: if your migration changes these rows and sets the sequence lower first, there is nothing to do. If not, change the rows and set the sequence lower, or make the migration do both. ${COUNTS_BEFORE}\n`
      );
    });

    test('says higher for a sequence below its type', () => {
      const record = passing(sequenced('users', 'bigint', 0, '-3000000000'));

      expect(shown(record)).toContain(
        `  Next: if your migration sets the sequence higher first, there is nothing to do. If not, set the sequence higher, or make the migration do it. ${COUNTS_BEFORE}\n`
      );
    });

    test('says the sequences, lower, for several that are all above their types', () => {
      const record = passing(
        sequenced('users', 'bigint', 0, '3000000000'),
        sequenced('orders', 'bigint', 0, '4000000000')
      );

      expect(linesOf(record)[0]).toContain(
        'the migration fails unless it changes sequences in production first (2 counts)'
      );
      expect(shown(record)).toContain(
        `  Next: if your migration sets the sequences lower first, there is nothing to do. If not, set the sequences lower, or make the migration do it. ${COUNTS_BEFORE}\n`
      );
    });

    test('says higher for several that are all below their types', () => {
      const record = passing(
        sequenced('users', 'bigint', 0, '-3000000000'),
        sequenced('orders', 'bigint', 0, '-4000000000')
      );

      expect(shown(record)).toContain(
        `  Next: if your migration sets the sequences higher first, there is nothing to do. If not, set the sequences higher, or make the migration do it. ${COUNTS_BEFORE}\n`
      );
    });

    test('says to values that fit for sequences that are above and below', () => {
      const record = passing(
        sequenced('users', 'bigint', 0, '3000000000'),
        sequenced('orders', 'bigint', 0, '-4000000000')
      );

      expect(shown(record)).toContain(
        `  Next: if your migration sets the sequences to values that fit first, there is nothing to do. If not, set the sequences to values that fit, or make the migration do it. ${COUNTS_BEFORE}\n`
      );
    });

    test('keeps the text of rows alone for rows that fail beside a sequence that fits', () => {
      const record = passing(sequenced('users', 'bigint', 2, null));

      expect(shown(record)).toContain(`${ROWS_STEP}\n`);
    });

    test('counts no failure for a sequence that fits and no row that fails', () => {
      const record = passing(sequenced('users', 'bigint', 0, null));

      expect(linesOf(record)[0]).toBe('bfloo gate · passed · 1 danger accepted');
      expect(shown(record)).not.toContain('Next: if your migration');
    });

    test('says rows and sequences together, with the sequences of the findings that fail only', () => {
      const record = passing(
        sequenced('users', 'bigint', 2, null),
        sequenced('orders', 'bigint', 0, '3000000000')
      );

      expect(shown(record)).toContain(
        `  Next: if your migration changes these rows and sets the sequence lower first, there is nothing to do. If not, change the rows and set the sequence lower, or make the migration do both. ${COUNTS_BEFORE}\n`
      );
      expect(linesOf(record)[0]).toContain(
        'the migration fails unless it changes rows and a sequence in production first (2 counts)'
      );
    });

    test('says rows and sequences, in the plural, for rows beside several sequences', () => {
      const record = passing(
        sequenced('users', 'bigint', 2, null),
        sequenced('orders', 'bigint', 0, '3000000000'),
        sequenced('items', 'bigint', 0, '-3000000000')
      );

      expect(linesOf(record)[0]).toContain(
        'the migration fails unless it changes rows and sequences in production first (3 counts)'
      );
    });

    test('keeps rows alone, and a sequence alone, as they were said', () => {
      expect(
        linesOf(
          passing(sequenced('users', 'bigint', 2, null), sequenced('o', 'bigint', 3, null))
        )[0]
      ).toContain('the migration fails unless it changes rows in production first (2 counts)');
      expect(linesOf(passing(sequenced('users', 'bigint', 0, '3000000000')))[0]).toContain(
        'the migration fails unless it changes a sequence in production first (1 count)'
      );
    });

    // A blocked gate, which accepted nothing, from the findings and their counts
    function blocked(...counts: [Finding, FindingRows][]) {
      return gateRecordWith({
        findings: counts.map(([finding]) => finding),
        rows: new Map(counts.map(([, rows], index) => [index, rows]))
      });
    }

    // The two lines above a blocked gate's next step: the warning and the next step itself
    function aboveNext(record: ReturnType<typeof gateRecordWith>): string[] {
      const lines = linesOf(record);
      const next = lines.findIndex((line) => line.startsWith('  Next: fix the danger'));

      return lines.slice(next - 1, next + 1);
    }

    test('warns above the next step of a blocked gate that accepting does not make safe: the rows', () => {
      const record = blocked(sequenced('users', 'bigint', 2, null));

      expect(aboveNext(record)[0]).toBe(
        '  ⚠ Accepting lets the gate pass, but the migration still fails unless it changes the rows counted above first'
      );
      expect(aboveNext(record)[1]).toStartWith('  Next: fix the danger');
    });

    test('warns of the sequence alone when no row fails', () => {
      const record = blocked(sequenced('users', 'bigint', 0, '3000000000'));

      expect(aboveNext(record)[0]).toBe(
        '  ⚠ Accepting lets the gate pass, but the migration still fails unless it sets the sequence first'
      );
    });

    test('warns of the sequences, in the plural, for several', () => {
      const record = blocked(
        sequenced('users', 'bigint', 0, '3000000000'),
        sequenced('orders', 'bigint', 0, '-4000000000')
      );

      expect(aboveNext(record)[0]).toBe(
        '  ⚠ Accepting lets the gate pass, but the migration still fails unless it sets the sequences first'
      );
    });

    test('warns of the rows and the sequence both, when both fail', () => {
      const record = blocked(
        sequenced('users', 'bigint', 2, null),
        sequenced('orders', 'bigint', 0, '3000000000')
      );

      expect(aboveNext(record)[0]).toBe(
        '  ⚠ Accepting lets the gate pass, but the migration still fails unless it changes the rows counted above and sets the sequence first'
      );
    });

    test('says no such thing when no count says the migration fails', () => {
      const record = blocked(sequenced('users', 'bigint', 0, null));

      expect(shown(record)).not.toContain('Accepting lets the gate pass');
      expect(aboveNext(record)[0]).not.toStartWith('  ⚠');
    });

    // The note of a count of 0, as the report indents it
    const ZERO_NOTE =
      '  • A danger blocks even when its count is 0: rows can change before the migration runs';

    test('notes above the next step that a blocked danger counted at 0 still blocks', () => {
      const record = blocked(sequenced('users', 'bigint', 0, null));

      expect(aboveNext(record)).toEqual([ZERO_NOTE, expect.stringMatching(/^ {2}Next: fix/)]);
      expect(linesOf(record)[0]).toBe('bfloo gate · blocked · 1 danger is not accepted');
      expect(exitCodeOf(record)).toBe(1);
    });

    test('wraps the note under its own text, the mark kept on its first line', () => {
      const lines = render(renderGate(blocked(sequenced('users', 'bigint', 0, null))), 0, 50).split(
        '\n'
      );
      const at = lines.findIndex((line) => line.startsWith('  • A danger blocks'));

      expect(lines[at + 1]).toStartWith('    ');
      expect(lines[at + 1]).not.toStartWith('     ');
    });

    test('notes it once, for one danger counted at 0 among others counted above it', () => {
      const record = blocked(
        sequenced('users', 'bigint', 0, null),
        [NOT_NULL_ADDED, nullsFound({ count: 0 })],
        [NOT_NULL_ADDED, nullsFound({ count: 0, counted: 'value' })]
      );

      expect(linesOf(record).filter((line) => line === ZERO_NOTE)).toHaveLength(1);
    });

    test('keeps the note for a danger counted at 0 beside another counted above 0 that fails nothing', () => {
      const record = blocked(
        [NOT_NULL_ADDED, nullsFound({ count: 0 })],
        [FINDINGS['table-dropped'], nullsFound({ counted: 'all', count: 5 })]
      );

      expect(linesOf(record)).toContain(ZERO_NOTE);
    });

    test('leaves it out when a count says the migration fails: the warning is shown instead', () => {
      const record = blocked(
        sequenced('users', 'bigint', 0, null),
        sequenced('orders', 'bigint', 2, null)
      );

      expect(linesOf(record)).not.toContain(ZERO_NOTE);
      expect(shown(record)).toContain('Accepting lets the gate pass');
    });

    test('leaves it out when no refused danger was counted at 0', () => {
      const uncounted = gateRecordWith({ findings: [NOT_NULL_ADDED] });
      const lost = blocked([FINDINGS['table-dropped'], nullsFound({ counted: 'all', count: 5 })]);

      expect(linesOf(uncounted)).not.toContain(ZERO_NOTE);
      expect(linesOf(lost)).not.toContain(ZERO_NOTE);
    });

    test('leaves it out for a count that was not made, and for rows that change', () => {
      const [finding] = sequenced('users', 'bigint', 0, null);
      const unmade = gateRecordWith({
        findings: [finding],
        rows: new Map([[0, notCounted('time_limit')]])
      });
      const rounded = found(
        'type-changed',
        'danger',
        'amount',
        { before: 'numeric(10,2)', after: 'smallint' },
        at('orders')
      );
      const changed = gateRecordWith({
        findings: [rounded],
        rows: new Map([[0, { ...sequenced('users', 'bigint', 0, null)[1], changed: 3 }]])
      });

      expect(linesOf(unmade)).not.toContain(ZERO_NOTE);
      expect(linesOf(changed)).not.toContain(ZERO_NOTE);
    });

    test('leaves it out for a danger that was accepted, whatever it counted', () => {
      const [zero, rows] = sequenced('users', 'bigint', 0, null);
      const base = gateRecordWith({
        findings: [zero, FINDINGS['table-dropped']],
        rows: new Map([
          [0, rows],
          [1, nullsFound({ counted: 'all', count: 5 })]
        ])
      });
      const [first, second] = base.findings;
      const record = {
        ...base,
        findings: [{ ...first, accepted: { by: 'flag' as const } }, second],
        counts: { ...base.counts, accepted: 1 }
      };

      expect(linesOf(record)).not.toContain(ZERO_NOTE);
    });

    test('leaves it out beside drift, and for a pass', () => {
      const [finding, rows] = sequenced('users', 'bigint', 0, null);
      const drifted = gateRecordWith({
        findings: [finding],
        rows: new Map([[0, rows]]),
        drift: [CHANGES['table-removed']]
      });

      expect(linesOf(drifted)).not.toContain(ZERO_NOTE);
      expect(linesOf(passing(sequenced('users', 'bigint', 0, null)))).not.toContain(ZERO_NOTE);
    });

    test('says no such thing for a pass, whose next step is the rows’, nor for drift', () => {
      expect(shown(passing(sequenced('users', 'bigint', 2, null)))).not.toContain(
        'Accepting lets the gate pass'
      );

      const drifted = gateRecordWith({
        findings: [sequenced('users', 'bigint', 2, null)[0]],
        rows: new Map([[0, sequenced('users', 'bigint', 2, null)[1]]]),
        drift: [CHANGES['table-removed']]
      });

      expect(shown(drifted)).not.toContain('Accepting lets the gate pass');
    });

    test('leaves the verdict, the counts and the exit code of the blocked gate as they are', () => {
      const record = blocked(sequenced('users', 'bigint', 2, null));

      expect(linesOf(record)[0]).toBe('bfloo gate · blocked · 1 danger is not accepted');
      expect(exitCodeOf(record)).toBe(1);
    });

    test('wraps the warning under its own text, the mark kept on its first line', () => {
      const lines = render(renderGate(blocked(sequenced('users', 'bigint', 2, null))), 0, 60).split(
        '\n'
      );
      const at = lines.findIndex((line) => line.startsWith('  ⚠ Accepting'));

      expect(lines.slice(at, at + 3)).toEqual([
        '  ⚠ Accepting lets the gate pass, but the migration still',
        '    fails unless it changes the rows counted above first',
        expect.stringMatching(/^ {2}Next: /)
      ]);
    });
  });

  test('leaves a pass whose only count is what a drop loses as it was', () => {
    const lost: FindingRows = { ...nullsFound(), counted: 'all', count: 5 };
    const record = gateRecordWith({
      findings: [FINDINGS['table-dropped']],
      acceptDanger: true,
      rows: new Map([[0, lost]])
    });

    expect(linesOf(record)[0]).toBe('bfloo gate · passed · 1 danger accepted');
    expect(shown(record)).not.toContain('Next: if your migration');
    expect(render(renderGate(record), 16)).toContain('\x1b[43m passed \x1b[49m');
  });
});

describe('renderGate: what to do next and the links', () => {
  test('says to put the target right when there is drift, and that nothing lets drift through', () => {
    const record = gateRecordWith({ drift: [CHANGES['table-removed']] });

    expect(shown(record)).toContain(
      '  Next: put production right, or deploy what it holds. Nothing lets drift through. If production is not at main aaaaaaa, give the commit deployed there with --deployed.\n'
    );
  });

  test('names the environment, the deployed ref and its short commit in the drift’s second sentence', () => {
    const record = gateRecordWith({
      environment: 'eu-production',
      deployed: revision('v1.2.0', '35e3b30a2b3c4d5e6f708192a3b4c5d6e7f80910'),
      drift: [CHANGES['table-removed']]
    });

    expect(shown(record)).toContain(
      'If eu-production is not at v1.2.0 35e3b30, give the commit deployed there with --deployed.\n'
    );
  });

  test('does not say the second sentence without drift, whatever else blocks', () => {
    const blocked = gateRecordWith({ findings: [FINDINGS['column-dropped']] });

    expect(shown(blocked)).not.toContain('--deployed');
    expect(shown(gateRecordWith())).not.toContain('--deployed');
  });

  test('says the drift’s step, not the danger’s, when there is both', () => {
    const record = gateRecordWith({
      drift: [CHANGES['table-removed']],
      findings: [FINDINGS['column-dropped']]
    });
    const text = shown(record);

    expect(text).toContain('Next: put production right');
    expect(text).not.toContain('accept it');
    expect(text).not.toContain('│');
  });

  test.each([
    {
      dangers: 1,
      step: 'fix the danger, or accept it: add this entry to',
      or: 'Or accept it at deploy'
    },
    {
      dangers: 2,
      step: 'fix the dangers, or accept them: add these entries to',
      or: 'Or accept them at deploy'
    }
  ])('says the danger’s step without drift, for $dangers danger(s)', ({ dangers, step, or }) => {
    const findings = Array.from({ length: dangers }, () => DANGERS['column-dropped']);
    const { accepting } = acceptingOf({
      file: { entries: [], earlier: [], path: FILE, shown: FILE },
      findings
    });
    const text = shown(gateRecordWith({ findings }), undefined, undefined, accepting);

    expect(text).toContain(`  Next: ${step} ${FILE} in a pull request.\n`);
    expect(text).toContain(`\n  ${or}, in a job a person approved: bfloo gate --accept-danger\n`);
  });

  test('names the file as a person is shown it, from where bfloo runs', () => {
    const record = gateRecordWith({ findings: [FINDINGS['column-dropped']] });
    const accepting = {
      ...NO_ACCEPTING,
      entries: ['- code: column-dropped'],
      file: '../bfloo/accepted-dangers.yaml'
    };

    expect(shown(record, undefined, undefined, accepting)).toContain(
      'add this entry to ../bfloo/accepted-dangers.yaml in a pull request'
    );
  });

  test('says to create the file with these lines, shown whole from dangers: at the margin, when it is new', () => {
    const findings = [DANGERS['column-dropped']];
    const { accepted, accepting } = acceptingOf({
      file: { entries: [], earlier: [], path: FILE, shown: FILE },
      findings
    });

    const text = shown(gateRecordWith({ findings, accepted }), undefined, undefined, {
      ...accepting,
      newFile: true
    });

    expect(text).toContain(
      [
        `  Next: fix the danger, or accept it: create ${FILE} with these lines in a pull request.`,
        '',
        RULE,
        'dangers:',
        '  - code: column-dropped',
        '    schema: public',
        '    table: users',
        '    column: nickname',
        '    reason: <why it is safe>',
        RULE,
        '',
        DEPLOY_LINE,
        ACCEPT_LINE,
        DOCS_LINE,
        ''
      ].join('\n')
    );
  });

  test('keeps the deploy line but has no rules and no link when there are no entries to show', () => {
    const text = shown(gateRecordWith({ findings: [FINDINGS['column-dropped']] }));

    expect(text).not.toContain(RULE);
    expect(text).toContain('Next: fix the danger.');
    expect(text).toContain('Or accept it at deploy, in a job a person approved');
    expect(text).not.toContain('How to accept a danger');
  });

  test('says nothing of accepting for a gate blocked by drift, which nothing lets through', () => {
    const { accepting } = acceptingOf({
      file: { entries: [], earlier: [], path: FILE, shown: FILE },
      findings: [DANGERS['column-dropped']]
    });

    const text = shown(
      gateRecordWith({ drift: [CHANGES['table-removed']], findings: [DANGERS['column-dropped']] }),
      undefined,
      undefined,
      accepting
    );

    expect(text).not.toContain('at deploy');
    expect(text).not.toContain('How to accept a danger');
    expect(text).not.toContain(RULE);
  });

  test('says the next step for the dangers neither way accepted only', () => {
    const findings = [DANGERS['column-dropped'], DANGERS['table-dropped']];
    const { accepted, accepting } = acceptingOf({
      file: { entries: [entryFor('column-dropped')], earlier: [], path: FILE, shown: FILE },
      findings
    });

    const text = shown(gateRecordWith({ findings, accepted }), undefined, undefined, accepting);

    expect(text).toContain('Next: fix the danger, or accept it: add this entry to');
    expect(text).toContain('  - code: table-dropped');
    expect(text).not.toContain('  - code: column-dropped');
  });

  test('says no next step when it passed, with or without a danger accepted', () => {
    expect(shown(gateRecordWith())).not.toContain('Next');
    expect(
      shown(gateRecordWith({ findings: [FINDINGS['column-dropped']], acceptDanger: true }))
    ).not.toContain('Next');
  });

  test('names the page that tells each finding once when there is a finding, and none otherwise', () => {
    const some = gateRecordWith({ findings: [FINDINGS['table-renamed']] });

    expect(linesOf(some).filter((line) => line === DOCS_LINE)).toHaveLength(1);
    expect(shown(gateRecordWith({ changes: [CHANGES['table-added']] }))).not.toContain(
      'What each finding means'
    );
  });
});

describe('renderGate: an entry for another database, a new file and changes not committed', () => {
  const findings = [DANGERS['column-dropped']];

  // What a gate on the database `main` tells of the file with these entries
  function acceptingOn(entries: Parameters<typeof acceptingOf>[0]['file']['entries']) {
    return acceptingOf({
      file: { entries, earlier: [], path: FILE, shown: FILE },
      findings,
      database: 'main',
      entryDatabase: 'main'
    });
  }

  test('says under the blocked row which database the gate checks when an entry is for another', () => {
    const { accepted, accepting } = acceptingOn([
      entryFor('column-dropped', { database: 'analytics', line: 7 })
    ]);

    const text = shown(gateRecordWith({ findings, accepted }), undefined, undefined, accepting);

    expect(text).toContain(
      `  └─ ✗ nickname   dropped: its data is lost  column-dropped\n                  ${FILE}:7 accepts this for the database analytics; this run checks main\n`
    );
  });

  test('says to create the file in the next step when the commit holds none, and shows dangers: first', () => {
    const { accepted, accepting } = acceptingOn([]);

    const text = shown(gateRecordWith({ findings, accepted }), undefined, undefined, {
      ...accepting,
      newFile: true
    });

    expect(text).toContain(
      `  Next: fix the danger, or accept it: create ${FILE} with these lines in a pull request.\n\n${RULE}\ndangers:\n  - code: column-dropped\n`
    );
  });

  test('says nothing of creating a file when the commit holds it', () => {
    const { accepted, accepting } = acceptingOn([]);

    const text = shown(gateRecordWith({ findings, accepted }), undefined, undefined, accepting);

    expect(text).not.toContain('create');
    expect(text).not.toContain('dangers:');
  });

  test('hints at changes not committed above the next step, saying the gate reads the commit', () => {
    const { accepted, accepting } = acceptingOn([]);

    const text = shown(gateRecordWith({ findings, accepted }), undefined, 'main', {
      ...accepting,
      uncommitted: true
    });

    expect(text).toContain(
      `\n  • ${FILE} has changes that are not committed: the gate reads the commit (main bbbbbbb)\n\n  Next: fix the danger`
    );
  });

  test('shows a head given as a hash once in the hint', () => {
    const { accepted, accepting } = acceptingOn([]);

    const text = shown(gateRecordWith({ findings, accepted }), undefined, 'bbbbbbb', {
      ...accepting,
      uncommitted: true
    });

    expect(text).toContain('the gate reads the commit (bbbbbbb)\n');
  });

  test('says nothing of uncommitted changes when there are none', () => {
    const { accepted, accepting } = acceptingOn([]);

    expect(
      shown(gateRecordWith({ findings, accepted }), undefined, undefined, accepting)
    ).not.toContain('not committed');
  });
});

describe('renderGate: the footer', () => {
  test('lists the tables left out in short words, after the rest, dim in colour', () => {
    const record = gateRecordWith({
      baseLeftOut: [{ namespace: 'bfloo', name: 'runs', why: 'bfloo' }],
      targetLeftOut: Array.from({ length: SHOWN_LEFT_OUT }, (_, n) => ({
        namespace: 'public',
        name: `ext${String(n).padStart(2, '0')}`,
        why: 'extension' as const,
        extension: 'postgis'
      }))
    });
    const lines = linesOf(record);

    expect(lines).toContain("  Not compared: bfloo.runs (the Bfloo CLI's own table)");
    expect(lines.at(-4)).toBe('  and 1 more');
    expect(render(renderGate(record), 16)).toContain(
      "  \x1b[2mNot compared: \x1b[22m\x1b[36mbfloo.runs\x1b[39m\x1b[2m (the Bfloo CLI's own table)\x1b[22m\n"
    );
  });

  test('says nothing of left-out tables when there are none', () => {
    expect(shown(gateRecordWith())).not.toContain('Not compared');
  });

  test('says the config’s key it did not follow in one note line under the footer, with the link', () => {
    const text = render(
      renderGate(gateRecordWith(), 'out/record.json', undefined, undefined, {
        configured: 17,
        running: 16,
        database: 'main',
        environment: 'production'
      }),
      0
    );

    expect(text).toEndWith(
      [
        '  Wrote the record to out/record.json.',
        `  • bfloo/config.yaml says PostgreSQL 17 for main; production runs 16, which the gate replayed on. ${CONFIG_DOCS}`,
        ''
      ].join('\n')
    );
  });

  test('says the rows were not read in a note line under the record’s file, before the config’s note', () => {
    const text = render(
      renderGate(
        gateRecordWith(),
        'out/record.json',
        undefined,
        undefined,
        { configured: 17, running: 16, database: 'main', environment: 'production' },
        { rowsNotRead: true }
      ),
      0
    );

    expect(text).toEndWith(
      [
        '  Wrote the record to out/record.json.',
        '  • Rows not read: --no-rows',
        `  • bfloo/config.yaml says PostgreSQL 17 for main; production runs 16, which the gate replayed on. ${CONFIG_DOCS}`,
        ''
      ].join('\n')
    );
  });

  test('says nothing of rows not read when the gate was not told to skip them', () => {
    expect(shown(gateRecordWith())).not.toContain('Rows not read');
  });

  test('says the image the config gave after the version', () => {
    const text = render(
      renderGate(gateRecordWith(), undefined, undefined, undefined, undefined, {
        image: 'supabase/postgres:17.12.0.002'
      }),
      0
    );

    expect(text).toContain(
      '  Replayed on PostgreSQL 16.11, on the image supabase/postgres:17.12.0.002 (bfloo/config.yaml).'
    );
  });

  test('ends with the major’s note, then the note of an image not used', () => {
    const text = render(
      renderGate(
        gateRecordWith(),
        undefined,
        undefined,
        undefined,
        { configured: 17, running: 16, database: 'main', environment: 'production' },
        {
          imageNotUsed: {
            image: 'supabase/postgres:17.12.0.002',
            databases: ['main'],
            variable: 'BFLOO_REPLAY_DATABASE_URL'
          }
        }
      ),
      0
    );

    expect(text).toEndWith(
      [
        `  • bfloo/config.yaml says PostgreSQL 17 for main; production runs 16, which the gate replayed on. ${CONFIG_DOCS}`,
        `  • bfloo/config.yaml names the image supabase/postgres:17.12.0.002 for main; the run used the database given in BFLOO_REPLAY_DATABASE_URL, so the image was not used. ${CONFIG_DOCS}`,
        ''
      ].join('\n')
    );
  });

  test('draws the note’s mark as a note, the rest dim, in colour', () => {
    const text = render(
      renderGate(gateRecordWith(), undefined, undefined, undefined, {
        configured: 15,
        running: 18,
        database: 'main',
        environment: 'production'
      }),
      16
    );

    expect(text).toContain(
      '  \x1b[90m•\x1b[39m\x1b[2m \x1b[22m\x1b[36mbfloo/config.yaml\x1b[39m\x1b[2m says PostgreSQL 15 for \x1b[22m'
    );
    expect(text).toContain('\x1b[2m; \x1b[22m\x1b[1mproduction\x1b[22m\x1b[2m runs 18, which');
  });

  test('says nothing of the config when it has no note to give', () => {
    // The footer only: the Schemas block above it names the config's file, as it always does
    expect(shown(gateRecordWith()).split('Replayed on')[1]).not.toContain('config');
  });

  test('says where the record was written, last', () => {
    expect(shown(gateRecordWith(), 'out/record.json')).toEndWith(
      [...SCOPE, '', '  Wrote the record to out/record.json.', ''].join('\n')
    );
  });

  test('says what was checked and what was not in a gate that passed, was blocked or accepted', () => {
    const texts = [
      shown(gateRecordWith()),
      shown(gateRecordWith({ drift: [CHANGES['table-removed']] })),
      shown(gateRecordWith({ findings: [FINDINGS['column-dropped']] })),
      shown(gateRecordWith({ findings: [FINDINGS['column-dropped']], acceptDanger: true }))
    ];

    expect(texts.map((text) => text.split('\n').slice(-5))).toEqual(
      texts.map(() => [...SCOPE, ''])
    );
  });

  test('says the version the record holds, a blank line before the Checked line', () => {
    const lines = shown(gateRecordWith({ engineVersion: '16.4' })).split('\n');
    const replayed = lines.indexOf('  Replayed on PostgreSQL 16.4.');

    expect(replayed).toBeGreaterThan(0);
    expect(lines[replayed + 1]).toBe('');
    expect(lines[replayed + 2]).toStartWith('  Checked:');
  });

  test('says every reference of the replayed head, in a tree for each schema, whatever `added` says', () => {
    const references = [
      { ...REFERENCE, added: null },
      {
        target: { schema: 'extensions', name: ['citext'] },
        from: { schema: 'public', table: 'profiles', columns: ['handle'], name: null },
        kind: 'column_type' as const,
        added: null
      }
    ];

    expect(shown(gateRecordWith({ references })).split('\n').slice(-16)).toEqual([
      '',
      SCOPE[0],
      '',
      '  References not checked (2), as their schemas are not compared:',
      '    auth (1)',
      '    └─ users',
      '       └─ id',
      '          └─ public.profiles.id   foreign key profiles_id_fkey',
      '',
      '    extensions (1)',
      '    └─ citext',
      '       └─ public.profiles.handle   column type',
      '',
      SCOPE[2],
      SCOPE[3],
      ''
    ]);
  });

  test('says no word of references when the record has none', () => {
    expect(shown(gateRecordWith())).not.toContain('References');
  });

  test('puts the version after a blank line, below the link, then the tables left out, then what was checked', () => {
    const record = gateRecordWith({
      findings: [FINDINGS['column-dropped']],
      baseLeftOut: [{ namespace: 'bfloo', name: 'runs', why: 'bfloo' }]
    });
    const lines = shown(record).split('\n');
    const checked = lines.indexOf(SCOPE[0] ?? '');

    expect(lines[checked - 2]).toBe(DOCS_LINE);
    expect(lines[checked - 1]).toBe('');
    expect(lines[checked + 1]).toBe('');
    expect(lines[checked + 2]).toStartWith('  Not compared:');
    expect(lines[checked + 3]).toBe('');
    expect(lines[checked + 4]).toStartWith('  Checked:');
  });

  test('wraps the lines under themselves on a terminal 40 columns wide, and shows them dim in colour', () => {
    const lines = render(renderGate(gateRecordWith()), 0, 40).split('\n');

    expect(lines.slice(-9)).toEqual([
      '',
      '  Replayed on PostgreSQL 16.11.',
      '',
      '  Checked: tables, columns, constraints,',
      '  indexes and enum types.',
      '  Not checked: functions, triggers,',
      '  views, grants and 25 other kinds:',
      '  https://github.com/bfloo-crew/bfloo/blob/main/manual/cli/how-it-works.md#not-checked',
      ''
    ]);
    expect(render(renderGate(gateRecordWith()), 16)).toContain(
      `  \x1b[2m${SCOPE[0]?.trim()}\x1b[22m\n`
    );
  });

  test('says nothing of a record that was not written', () => {
    expect(shown(gateRecordWith())).not.toContain('Wrote');
  });
});

describe('renderGate: on a terminal', () => {
  test('wraps a long sentence of the tree under itself, the code at the right edge', () => {
    const record = gateRecordWith({
      findings: [foundIndex('index-added', 'note', {}, 'users_email_idx')]
    });
    const lines = render(renderGate(record), 0, 80).split('\n');

    expect(lines).toContain('  users');
    expect(lines).toContain(
      '  └─ • users_email_idx   index added: if it is not built CONCURRENTLY, writes to'
    );
    expect(lines).toContain(
      '                         users wait until it is done                 index-added'
    );
  });

  test('paints the heading bold and the mark of a difference red, in colour', () => {
    const text = render(renderGate(gateRecordWith({ drift: [CHANGES['table-removed']] })), 16);

    expect(text).toContain('\x1b[1mDrift on production\x1b[22m');
    expect(text).toContain('\x1b[31m✗\x1b[39m');
  });
});

describe('exitCodeOf', () => {
  test('is 1 for a blocked gate and 0 for one that passed', () => {
    expect(exitCodeOf(gateRecordWith({ drift: [CHANGES['table-removed']] }))).toBe(1);
    expect(exitCodeOf(gateRecordWith({ findings: [FINDINGS['column-dropped']] }))).toBe(1);
    expect(
      exitCodeOf(gateRecordWith({ findings: [FINDINGS['column-dropped']], acceptDanger: true }))
    ).toBe(0);
    expect(exitCodeOf(gateRecordWith())).toBe(0);
  });

  test('is 1 for drift whatever danger was accepted', () => {
    expect(
      exitCodeOf(
        gateRecordWith({
          drift: [CHANGES['table-removed']],
          findings: [FINDINGS['column-dropped']],
          acceptDanger: true
        })
      )
    ).toBe(1);
  });
});

describe('renderGate: the links follow the record’s version', () => {
  test('writes every manual address at the tag of the record, none on main', () => {
    const findings = [DANGERS['column-dropped'], DANGERS['table-dropped']];
    const { accepted, accepting } = acceptingOf({
      file: { entries: [entryFor('column-dropped')], earlier: [], path: FILE, shown: FILE },
      findings
    });
    const record = gateRecordWith({
      version: '0.1.0',
      findings,
      accepted,
      schemas: { compared: ['public'], notCompared: [], notFound: ['pubic'] }
    });

    const text = render(
      renderGate(
        record,
        undefined,
        undefined,
        accepting,
        { configured: 17, running: 16, database: 'main', environment: 'production' },
        {
          imageNotUsed: {
            image: 'supabase/postgres:17.12.0.002',
            databases: ['main'],
            variable: 'BFLOO_REPLAY_DATABASE_URL'
          }
        }
      ),
      0
    );
    const addresses = text.match(
      /github\.com\/bfloo-crew\/bfloo\/blob\/[^/\s)]+\/manual\/cli\/\S+/g
    );

    // The gate reaches each link it can give: the findings, accepting a danger, the typo, the
    // major's note, the note of an image not used and what is not checked (as of 2026-12-23), so a
    // report that draws none cannot pass
    expect(addresses?.length).toBe(6);
    expect(text).toContain('/v0.1.0/manual/cli/how-it-works.md#not-checked');
    expect(text).toContain('/v0.1.0/manual/cli/findings.md');
    expect(text).toContain('/v0.1.0/manual/cli/accepted-dangers.md');
    expect(text).toContain('/v0.1.0/manual/cli/config.md');
    expect(addresses?.filter((address) => !address.includes('/blob/v0.1.0/'))).toEqual([]);
    expect(text).not.toContain('/blob/main/');
  });
});
