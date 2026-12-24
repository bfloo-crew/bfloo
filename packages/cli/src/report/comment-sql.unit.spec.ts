// `sqlStatements` and `sqlFold`: the record's script paired with the items the statements belong
// to, and the Equivalent SQL drawn as one block in a closed dropdown, each statement under the label
// of its item, the block cut to its first statements with a comment that counts the rest

import { describe, expect, test } from 'bun:test';

import { at, recordChangeFor } from '../review/review.fixtures.ts';
import type { RecordChange, ScriptLine } from '../review/types.ts';
import type { CommentItem, CommentItems } from './comment-items.ts';
import { sqlFold, type SqlStatement, sqlStatements, sqlUnitCount } from './comment-sql.ts';
import type { CommentGroup } from './types.ts';

// The two comment lines every script starts with, as the block has them
const NOTE = [
  '-- Written by the Bfloo CLI from the difference between the two schemas, in an order that runs.',
  '-- These are not the statements the migrations ran.'
];

// A change as a record holds it, told apart from the others by the table's name
function change(name: string): RecordChange {
  return recordChangeFor({ type: 'table-added', table: at(name), tableKind: 'table' });
}

// An item that stands for the given changes
function item(...changes: RecordChange[]): CommentItem {
  return { schema: 'public', text: 'An item.', notes: [], changes };
}

// A group of items
function group(name: CommentGroup, ...items: CommentItem[]): CommentItems {
  return { group: name, items };
}

// A statement under a label
function statement(label: string, sql: string): SqlStatement {
  return { label, sql };
}

describe('sqlStatements', () => {
  // Three changes: a danger's, a warning's second item, and an added table
  const [first, second, third] = [change('a'), change('b'), change('c')];
  const changes = [first, second, third].flatMap((one) => (one === undefined ? [] : [one]));
  const groups = [
    group('danger', item(...changes.slice(0, 1))),
    group('warning', item(), item(...changes.slice(1, 2))),
    group('added', item(...changes.slice(2, 3)))
  ];

  test('puts each line of the script under the item of the change that wrote it, in the script’s order', () => {
    const script: ScriptLine[] = [
      { sql: 'DROP A;', change: 2 },
      { sql: 'DROP B;', change: 0 },
      { sql: 'DROP C;', change: 1 },
      { sql: 'DROP D;', change: 0 }
    ];

    expect(sqlStatements(script, changes, groups)).toEqual([
      statement('Added 1', 'DROP A;'),
      statement('Danger 1', 'DROP B;'),
      statement('Warning 2', 'DROP C;'),
      statement('Danger 1', 'DROP D;')
    ]);
  });

  test('names an item by its place in its group, the numbers the group draws', () => {
    const [first] = sqlStatements([{ sql: 'X;', change: 1 }], changes, groups);

    expect(first?.label).toBe('Warning 2');
  });

  test('puts the lines of a finding’s changes, the ones it takes in, under the finding’s item', () => {
    const script: ScriptLine[] = [
      { sql: 'ONE;', change: 0 },
      { sql: 'TWO;', change: 1 }
    ];

    expect(sqlStatements(script, changes, [group('danger', item(...changes.slice(0, 2)))])).toEqual(
      [statement('Danger 1', 'ONE;'), statement('Danger 1', 'TWO;')]
    );
  });

  test('leaves out the lines of a change no item shows', () => {
    const script: ScriptLine[] = [
      { sql: 'SHOWN;', change: 0 },
      { sql: 'HIDDEN;', change: 1 }
    ];

    expect(sqlStatements(script, changes, [group('danger', item(...changes.slice(0, 1)))])).toEqual(
      [statement('Danger 1', 'SHOWN;')]
    );
  });

  test('leaves out a line that points at no change', () => {
    expect(sqlStatements([{ sql: 'X;', change: 9 }], changes, groups)).toEqual([]);
  });

  test('is empty for an empty script', () => {
    expect(sqlStatements([], changes, groups)).toEqual([]);
  });
});

describe('sqlFold', () => {
  test('draws no dropdown for no statement', () => {
    expect(sqlFold([], 0)).toEqual([]);
  });

  test('draws a closed dropdown of one sql block, the note first and a label before each item’s run', () => {
    expect(
      sqlFold(
        [
          statement('Danger 1', 'ALTER TYPE a RENAME TO b;'),
          statement('Danger 1', 'DROP TYPE b;'),
          statement('Added 1', 'CREATE TABLE t (id integer);')
        ],
        3
      )
    ).toEqual([
      '<details>',
      '<summary>Equivalent SQL</summary>',
      '',
      '```sql',
      ...NOTE,
      '',
      '-- Danger 1',
      'ALTER TYPE a RENAME TO b;',
      'DROP TYPE b;',
      '',
      '-- Added 1',
      'CREATE TABLE t (id integer);',
      '```',
      '',
      '</details>',
      ''
    ]);
  });

  test('repeats a label when the script comes back to an item after another’s statements', () => {
    const lines = sqlFold(
      [statement('Danger 1', 'A;'), statement('Added 1', 'B;'), statement('Danger 1', 'C;')],
      3
    );

    expect(lines.filter((line) => line.startsWith('-- Danger'))).toEqual([
      '-- Danger 1',
      '-- Danger 1'
    ]);
  });

  test('says in its note that the script is the Bfloo CLI’s, from the two schemas, and not the migrations’', () => {
    const lines = sqlFold([statement('Danger 1', 'A;')], 1);

    expect(lines[4]).toContain('Written by the Bfloo CLI');
    expect(lines[4]).toContain('difference between the two schemas');
    expect(lines[4]).toContain('in an order that runs');
    expect(lines[5]).toContain('not the statements the migrations ran');
  });

  test('keeps the first statements and ends the block with a comment that counts the rest', () => {
    const lines = sqlFold(
      [statement('Danger 1', 'A;'), statement('Danger 1', 'B;'), statement('Added 1', 'C;')],
      1
    );

    expect(lines.slice(3, -3)).toEqual([
      '```sql',
      ...NOTE,
      '',
      '-- Danger 1',
      'A;',
      '',
      "-- and 2 more statements, in this run's job summary",
      '```'
    ]);
  });

  test('says statement for one that is left out, and keeps only the note when it shows none', () => {
    expect(sqlFold([statement('Danger 1', 'A;')], 0).slice(3, -3)).toEqual([
      '```sql',
      ...NOTE,
      '',
      "-- and 1 more statement, in this run's job summary",
      '```'
    ]);
  });

  test('says nothing of more when every statement is shown', () => {
    expect(sqlFold([statement('Danger 1', 'A;')], 5).join('\n')).not.toContain('more statement');
  });

  describe('a comment line the Bfloo CLI wrote', () => {
    // What the script says for a change it cannot write as a statement
    const SAID = '-- PostgreSQL cannot make the table x partitioned in place';

    // A script: a statement, a comment with the statement it explains, and a last statement
    const script = [
      statement('Danger 1', 'A;'),
      statement('Added 1', SAID),
      statement('Added 1', 'CREATE TABLE x ();'),
      statement('Added 1', 'B;')
    ];

    // Whether the block shows the comment line and whether it shows the statement it explains
    function drawn(statements: SqlStatement[], shown: number): boolean[] {
      const text = sqlFold(statements, shown).join('\n');

      return [text.includes(SAID), text.includes('CREATE TABLE x ();')];
    }

    test('is one unit with the statement after it, so the cut never shows one without the other', () => {
      // 3 units: A; the comment with CREATE TABLE; B
      expect(sqlUnitCount(script)).toBe(3);
      expect(drawn(script, 0)).toEqual([false, false]);
      expect(drawn(script, 1)).toEqual([false, false]);
      expect(drawn(script, 2)).toEqual([true, true]);
      expect(drawn(script, 3)).toEqual([true, true]);
      expect(sqlFold(script, 2).join('\n')).toContain(`${SAID}\nCREATE TABLE x ();`);
    });

    test('counts only statements in what is left out: the comment line with its statement is one', () => {
      expect(sqlFold(script, 1).join('\n')).toContain(
        "\n-- and 2 more statements, in this run's job summary\n```"
      );
      expect(sqlFold(script, 2).join('\n')).toContain('-- and 1 more statement, in');
      expect(sqlFold(script, 2).join('\n')).not.toContain('statements, in');
    });

    test('stands alone when no statement of its item follows it, and is never counted', () => {
      const alone = [
        statement('Danger 1', 'A;'),
        statement('Added 1', SAID),
        statement('Warning 1', 'B;')
      ];

      expect(sqlUnitCount(alone)).toBe(3);

      // Cut after A; the comment line is dropped with B; only B is counted
      const cut = sqlFold(alone, 1).join('\n');

      expect(cut).not.toContain(SAID);
      expect(cut).toContain('-- and 1 more statement, in');
      // Cut after the comment alone: only the B; is counted
      expect(sqlFold(alone, 2).join('\n')).toContain(`-- Added 1\n${SAID}\n`);
      expect(sqlFold(alone, 2).join('\n')).toContain('-- and 1 more statement, in');
    });

    test('says nothing of more when only a comment line is left out', () => {
      const last = [statement('Danger 1', 'A;'), statement('Added 1', SAID)];

      expect(sqlUnitCount(last)).toBe(2);
      expect(sqlFold(last, 1).join('\n')).not.toContain('more');
    });

    test('keeps a run of comment lines with the statement after it', () => {
      const run = [
        statement('Added 1', '-- one'),
        statement('Added 1', '-- two'),
        statement('Added 1', 'C;')
      ];

      expect(sqlUnitCount(run)).toBe(1);
      expect(sqlFold(run, 1).join('\n')).toContain('-- one\n-- two\nC;');
    });
  });

  test('ends the cut block with a comment that only counts in the job summary’s text', () => {
    const lines = sqlFold(
      [statement('Danger 1', 'A;'), statement('Danger 1', 'B;'), statement('Danger 1', 'C;')],
      1,
      true
    );

    expect(lines.slice(-6, -3)).toEqual(['', '-- and 2 more statements', '```']);
  });

  // The lines of the block between its note and its closing fence, for one statement
  const shownAs = (sql: string): string[] => sqlFold([statement('Danger 1', sql)], 1).slice(8, -4);

  test('puts a statement PostgreSQL printed over several lines on one', () => {
    expect(
      shownAs('ALTER TABLE a ADD b integer DEFAULT \nCASE\n    WHEN true THEN 1\n    ELSE 2\nEND;')
    ).toEqual(['ALTER TABLE a ADD b integer DEFAULT CASE WHEN true THEN 1 ELSE 2 END;']);
  });

  // Each as SQL reads it back: the same value, the same name
  test.each([
    ['a line break in a string', "SELECT 'a\nb';", String.raw`SELECT E'a\u000ab';`],
    ['a joiner in a string', "SELECT 'a\u200db';", String.raw`SELECT E'a\u200db';`],
    ['a tag above the first plane', "SELECT 'a\u{e0041}';", String.raw`SELECT E'a\U000e0041';`],
    ['a backslash beside one', "SELECT 'a\\\u200db''c';", String.raw`SELECT E'a\\\u200db''c';`],
    ['an escape string', "SELECT E'a\\\\\u200db';", String.raw`SELECT E'a\\\u200db';`],
    ['a character it escapes', "SELECT E'a\\\nb';", String.raw`SELECT E'a\u000ab';`],
    ['a line break in a name', 'DROP TABLE "a\nb";', String.raw`DROP TABLE U&"a\000ab";`],
    ['a tag in a name', 'DROP TABLE "a\u{e0041}";', String.raw`DROP TABLE U&"a\+0e0041";`],
    ['a backslash in a name', 'DROP TABLE "\\\u200d";', String.raw`DROP TABLE U&"\\\200d";`]
  ])('writes what the block cannot show by a code SQL reads: %s', (_, sql, shown) => {
    expect(shownAs(sql)).toEqual([shown]);
  });

  test('leaves a string and a name the block can show as they are', () => {
    const sql = `ALTER TABLE "é a" ALTER b SET DEFAULT 'it''s \\ 🙂';`;

    expect(shownAs(sql)).toEqual([sql]);
  });

  test('takes no apostrophe of a comment line for a string', () => {
    const lines = sqlFold(
      [statement('Danger 1', "-- it isn't  made in place"), statement('Danger 1', 'A;')],
      1
    );

    expect(lines).toContain("-- it isn't  made in place");
  });

  test('fences the block longer than any run of backticks in a statement', () => {
    const lines = sqlFold([statement('Danger 1', 'CREATE TABLE "a```b" (id integer);')], 1);

    expect(lines[3]).toBe('````sql');
    expect(lines.at(-4)).toBe('````');
  });
});
