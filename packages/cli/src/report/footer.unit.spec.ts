// `reportFooter`: the warning of git submodules, once and first, when the repository has them, the
// line of the PostgreSQL the replay ran on, the references not checked, a line for each table left
// out (the first ones and how many more), the two lines of what was checked and what was not, then
// the files written, the note of rows not read and the command's last lines, in groups a blank
// line apart with no title over any, all dim but the references' trees, a table's name in the look
// of a path

import { describe, expect, test } from 'bun:test';

import { asCommand, asPath, asVariable, say } from '@bfloo/words';

import { render } from '../output/terminal.ts';
import type { RecordReference } from '../review/types.ts';
import { NOT_CHECKED_LINE } from '../test/manual.fixtures.ts';
import { SHOWN_LEFT_OUT } from './constants.ts';
import { type FooterNotes, reportFooter as footerOf } from './footer.ts';
import { gateReferencesLines, reviewReferencesLines } from './references-lines.ts';

// `reportFooter` for a record made by a development build, `0.0.0-dev`, which every call below
// is: its arguments are the function's but the version of bfloo that made the record
function reportFooter(
  leftOut: Parameters<typeof footerOf>[0],
  files: Parameters<typeof footerOf>[1],
  engineVersion: Parameters<typeof footerOf>[2],
  submodules: Parameters<typeof footerOf>[3],
  references: Parameters<typeof footerOf>[4],
  notes?: FooterNotes
): ReturnType<typeof footerOf> {
  return footerOf(leftOut, files, engineVersion, submodules, references, '0.0.0-dev', notes);
}

// A table bfloo left out as its own
const OWN = { namespace: 'bfloo', name: 'runs', why: 'bfloo' as const };

// The version the replay ran on in these specs
const VERSION = '16.11';

// The line that says which PostgreSQL the replay ran on, which every footer starts with
const REPLAYED = 'Replayed on PostgreSQL 16.11.';

// The two lines of what was checked and what was not, which every footer ends its facts with
const SCOPE = ['Checked: tables, columns, constraints, indexes and enum types.', NOT_CHECKED_LINE];

// The words of the second line before its link, which the footer dims
const NOT_CHECKED_WORDS = 'Not checked: functions, triggers, views, grants and 25 other kinds:';

// The warning of a repository with git submodules, as the terminal's footer says it
const WARNING =
  '⚠ this repository has git submodules; the replay does not check them out, so migrations inside one are not run';

// A reference of `public.profiles.id` onto `auth.users.id`, added by the change or not
function foreignKey(added: boolean | null): RecordReference {
  return {
    target: { schema: 'auth', name: ['users', 'id'] },
    from: { schema: 'public', table: 'profiles', columns: ['id'], name: 'profiles_id_fkey' },
    kind: 'foreign_key',
    added
  };
}

// A reference of the column `public.profiles.handle` onto the type `extensions.citext`
function columnType(added: boolean | null): RecordReference {
  return {
    target: { schema: 'extensions', name: ['citext'] },
    from: { schema: 'public', table: 'profiles', columns: ['handle'], name: null },
    kind: 'column_type',
    added
  };
}

// A footer with no references, no tables left out and no file written, as a plain run has
function plainFooter(): string {
  return render(reportFooter([], [], VERSION, false, []), 0);
}

describe('reportFooter', () => {
  test('says the version, then what was checked and what was not, a blank line between', () => {
    expect(plainFooter()).toBe([REPLAYED, '', ...SCOPE, ''].join('\n'));
  });

  test('says once, above the version, that a repository with git submodules is not checked out', () => {
    const lines = render(reportFooter([], [], VERSION, true, []), 0).split('\n');

    expect(lines.slice(0, 3)).toEqual([WARNING, REPLAYED, '']);
    expect(lines.filter((line) => line.includes('submodules'))).toHaveLength(1);
  });

  test('says no word of submodules for a repository with none', () => {
    expect(plainFooter()).not.toContain('submodules');
  });

  test('warns of a checkout that stores a token above the version, after the submodules', () => {
    const lines = render(reportFooter([], [], VERSION, true, [], { tokenStored: true }), 0).split(
      '\n'
    );

    expect(lines.slice(0, 4)).toEqual([
      WARNING,
      '⚠ this checkout stores a git token, which your commands can read; its checkout step leaves it out with persist-credentials: false',
      REPLAYED,
      ''
    ]);
  });

  test('puts the warning above the tables left out and the files written too', () => {
    const lines = render(
      reportFooter([OWN], [['Wrote the record to out.json.']], VERSION, true, []),
      0
    ).split('\n');

    expect(lines[0]).toBe(WARNING);
    expect(lines[1]).toBe(REPLAYED);
    expect(lines.slice(-3)).toEqual(['', 'Wrote the record to out.json.', '']);
  });

  test('draws the warning with its mark in colour and the sentence dim', () => {
    const line = render(reportFooter([], [], VERSION, true, []), 16).split('\n')[0];

    expect(line).toStartWith('\x1b[33m⚠\x1b[39m');
    expect(line).toContain(`\x1b[2m${WARNING.slice(2)}\x1b[22m`);
  });

  test('says where the major came from after the version, when the command says it', () => {
    const lines = render(
      reportFooter([], [], '17.4', false, [], { source: say`(${asCommand('--engine-version')})` }),
      0
    ).split('\n');

    expect(lines[0]).toBe('Replayed on PostgreSQL 17.4 (--engine-version).');
    expect(lines[2]).toStartWith('Checked:');
  });

  test('says the variable after the version when the database given chose the major', () => {
    const lines = render(
      reportFooter([], [], '15.20', false, [], {
        source: say`(${asVariable('BFLOO_REPLAY_DATABASE_URL')})`
      }),
      0
    ).split('\n');

    expect(lines[0]).toBe('Replayed on PostgreSQL 15.20 (BFLOO_REPLAY_DATABASE_URL).');
  });

  test('says the image the config gave, with where it came from, after the version and its source', () => {
    const lines = render(
      reportFooter([], [], '17.12', false, [], {
        source: say`(${asPath('bfloo/config.yaml')})`,
        image: 'supabase/postgres:17.12.0.002'
      }),
      0
    ).split('\n');

    expect(lines[0]).toBe(
      'Replayed on PostgreSQL 17.12 (bfloo/config.yaml), on the image supabase/postgres:17.12.0.002 (bfloo/config.yaml).'
    );
  });

  test('says the encoding of a replay that was not in UTF8, after the version', () => {
    const lines = render(reportFooter([], [], '16.16', false, [], { encoding: 'LATIN1' }), 0).split(
      '\n'
    );

    expect(lines[0]).toBe('Replayed on PostgreSQL 16.16, in the encoding LATIN1.');
    expect(lines[2]).toStartWith('Checked:');
  });

  test('says nothing of the encoding when the command gives none or gives UTF8', () => {
    expect(render(reportFooter([], [], VERSION, false, [], {}), 0)).not.toContain('encoding');
    expect(
      render(reportFooter([], [], VERSION, false, [], { encoding: 'UTF8' }), 0).split('\n')[0]
    ).toBe(`Replayed on PostgreSQL ${VERSION}.`);
  });

  test('says no word of an image when the command gives none', () => {
    expect(render(reportFooter([], [], VERSION, false, [], {}), 0)).not.toContain('the image');
  });

  test('says no word of a config when the command gives no note', () => {
    expect(render(reportFooter([], [], VERSION, false, [], {}), 0)).not.toContain('config');
  });

  test('ends with the lines the command gives, right after the files written, a blank line before them', () => {
    const lines = render(
      reportFooter([], [['Wrote the record to out.json.']], VERSION, false, [], {
        after: [['• a note']]
      }),
      0
    ).split('\n');

    expect(lines.slice(-4)).toEqual(['', 'Wrote the record to out.json.', '• a note', '']);
  });

  test('says the rows were not read in one note line, after the files written and before the command’s lines', () => {
    const lines = render(
      reportFooter([], [['Wrote the record to out.json.']], VERSION, false, [], {
        rowsNotRead: true,
        after: [['• a note']]
      }),
      0
    ).split('\n');

    expect(lines.slice(-5)).toEqual([
      '',
      'Wrote the record to out.json.',
      '• Rows not read: --no-rows',
      '• a note',
      ''
    ]);
  });

  test('says nothing of rows when the gate counted them, and with the files alone, a blank line before the note', () => {
    const plainLines = render(reportFooter([], [], VERSION, false, [], {}), 0);
    const lines = render(reportFooter([], [], VERSION, false, [], { rowsNotRead: true }), 0).split(
      '\n'
    );

    expect(plainLines).not.toContain('Rows not read');
    expect(lines.slice(-3)).toEqual(['', '• Rows not read: --no-rows', '']);
  });

  test('draws the note’s mark as a note, its words dim and the option as a command, in colour', () => {
    const text = render(reportFooter([], [], VERSION, false, [], { rowsNotRead: true }), 16);

    expect(text).toEndWith(
      '\x1b[90m•\x1b[39m\x1b[2m \x1b[22m\x1b[2mRows not read: \x1b[22m\x1b[1m--no-rows\x1b[22m\n'
    );
  });

  test('draws the note of an unused image from its data, last, after the command’s lines', () => {
    const lines = render(
      reportFooter([], [['Wrote the record to out.json.']], VERSION, false, [], {
        after: [['• a note']],
        imageNotUsed: {
          image: 'supabase/postgres:17.12.0.002',
          databases: ['main'],
          variable: 'BFLOO_REPLAY_DATABASE_URL'
        }
      }),
      0
    ).split('\n');

    expect(lines.slice(-4, -1)).toEqual([
      'Wrote the record to out.json.',
      '• a note',
      expect.stringMatching(
        /^• bfloo\/config\.yaml names the image supabase\/postgres:17\.12\.0\.002 for main; the run used the database given in BFLOO_REPLAY_DATABASE_URL, so the image was not used\. https:/
      )
    ]);
  });

  test('says the version as the server named it, a blank line before the Checked line', () => {
    const lines = render(reportFooter([], [], '16.4', false, []), 0).split('\n');

    expect(lines.slice(0, 3)).toEqual(['Replayed on PostgreSQL 16.4.', '', SCOPE[0]]);
  });

  test('puts the tables left out between the version and what was checked, a blank line each side', () => {
    const lines = render(
      reportFooter([OWN], [['Wrote the record to out.json.']], VERSION, false, []),
      0
    ).split('\n');

    expect(lines).toEqual([
      REPLAYED,
      '',
      "Not compared: bfloo.runs (the Bfloo CLI's own table)",
      '',
      ...SCOPE,
      '',
      'Wrote the record to out.json.',
      ''
    ]);
  });

  test('shows the lines dim, with no other look but the link’s', () => {
    const lines = render(reportFooter([], [], VERSION, false, []), 16).split('\n');

    expect(lines.slice(0, 3)).toEqual([
      `\x1b[2m${REPLAYED}\x1b[22m`,
      '',
      `\x1b[2m${SCOPE[0]}\x1b[22m`
    ]);
    expect(lines[3]).toStartWith(`\x1b[2m${NOT_CHECKED_WORDS}\x1b[22m\x1b[2m \x1b[22m`);
    expect(lines[3]).not.toContain('\x1b[2mhttps');
  });

  test('ends the not checked line with the link to the manual’s section, nothing after it', () => {
    const lines = render(reportFooter([], [], VERSION, false, []), 0).split('\n');

    expect(lines[3]).toBe(
      'Not checked: functions, triggers, views, grants and 25 other kinds: https://github.com/bfloo-crew/bfloo/blob/main/manual/cli/how-it-works.md#not-checked'
    );
  });

  test('links the section of the version that made the record', () => {
    const lines = render(footerOf([], [], VERSION, false, [], '0.2.0', {}), 0).split('\n');

    expect(lines[3]).toEndWith(
      ' https://github.com/bfloo-crew/bfloo/blob/v0.2.0/manual/cli/how-it-works.md#not-checked'
    );
  });

  test('moves the link whole to the next line where it does not fit, with no stop after it', () => {
    const lines = render(reportFooter([], [], VERSION, false, []), 0, 100).split('\n');

    expect(lines.slice(3, 5)).toEqual([
      NOT_CHECKED_WORDS,
      'https://github.com/bfloo-crew/bfloo/blob/main/manual/cli/how-it-works.md#not-checked'
    ]);
  });

  test('tells each table left out in short words, in one group', () => {
    const lines = reportFooter(
      [
        OWN,
        { namespace: 'public', name: 'geo', why: 'extension', extension: 'postgis' },
        { namespace: 'drizzle', name: '__drizzle_migrations', why: 'bookkeeping', tool: 'Drizzle' }
      ],
      [['Wrote the record to out.json.']],
      VERSION,
      false,
      []
    );

    expect(render(lines, 0)).toBe(
      [
        REPLAYED,
        '',
        "Not compared: bfloo.runs (the Bfloo CLI's own table)",
        'Not compared: geo (created by the extension postgis)',
        "Not compared: drizzle.__drizzle_migrations (Drizzle's own table)",
        '',
        ...SCOPE,
        '',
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
    const lines = render(reportFooter(many, [], VERSION, false, []), 0).split('\n');

    expect(lines.filter((line) => line.startsWith('Not compared'))).toHaveLength(SHOWN_LEFT_OUT);
    expect(lines.at(-5)).toBe('and 3 more');
  });

  test('shows a table’s name as a path, in colour, in dim words', () => {
    const lines = reportFooter([OWN], [], VERSION, false, []);

    expect(render(lines.slice(2, 3), 16)).toBe(
      "\x1b[2mNot compared: \x1b[22m\x1b[36mbfloo.runs\x1b[39m\x1b[2m (the Bfloo CLI's own table)\x1b[22m\n"
    );
  });
});

describe('reportFooter: the references not checked', () => {
  test('puts a gate’s references between the version and the tables left out, a blank line each side', () => {
    const lines = render(
      reportFooter(
        [OWN],
        [['Wrote the record to out.json.']],
        VERSION,
        false,
        gateReferencesLines([foreignKey(null), columnType(null)])
      ),
      0
    );

    expect(lines).toBe(
      [
        REPLAYED,
        '',
        'References not checked (2), as their schemas are not compared:',
        '  auth (1)',
        '  └─ users',
        '     └─ id',
        '        └─ public.profiles.id   foreign key profiles_id_fkey',
        '',
        '  extensions (1)',
        '  └─ citext',
        '     └─ public.profiles.handle   column type',
        '',
        "Not compared: bfloo.runs (the Bfloo CLI's own table)",
        '',
        ...SCOPE,
        '',
        'Wrote the record to out.json.',
        ''
      ].join('\n')
    );
  });

  test('puts a review’s heading with its counts, and the tree of the added ones, in the same place', () => {
    const lines = render(
      reportFooter(
        [],
        [],
        VERSION,
        false,
        reviewReferencesLines([foreignKey(true), columnType(false)])
      ),
      0
    );

    expect(lines).toBe(
      [
        REPLAYED,
        '',
        'References not checked, as their schemas are not compared: 1 this change adds, 1 more unchanged',
        '  auth (1)',
        '  └─ users',
        '     └─ id',
        '        └─ public.profiles.id   foreign key profiles_id_fkey',
        '',
        ...SCOPE,
        ''
      ].join('\n')
    );
  });

  test('leaves the group out, and its blank line, when there is no reference', () => {
    expect(render(reportFooter([], [], VERSION, false, reviewReferencesLines([])), 0)).toBe(
      plainFooter()
    );
    expect(render(reportFooter([], [], VERSION, false, gateReferencesLines([])), 0)).toBe(
      plainFooter()
    );
  });

  test('draws only the heading dim: names bold, branches dim, the words plain', () => {
    const lines = render(
      reportFooter([], [], VERSION, false, gateReferencesLines([foreignKey(null)])),
      16
    ).split('\n');

    expect(lines[2]).toBe(
      '\x1b[2mReferences not checked (1), as their schemas are not compared:\x1b[22m'
    );
    expect(lines[3]).toBe('  \x1b[1mauth\x1b[22m (1)');
    expect(lines[4]).toBe('  \x1b[2m└─ \x1b[22m\x1b[1musers\x1b[22m');
    expect(lines[6]).toBe(
      '  \x1b[2m      └─ \x1b[22m\x1b[1mpublic.profiles.id\x1b[22m   foreign key \x1b[1mprofiles_id_fkey\x1b[22m'
    );
  });
});
