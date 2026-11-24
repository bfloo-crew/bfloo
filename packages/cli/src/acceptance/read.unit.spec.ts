// `readAcceptances`: the file of accepted dangers read whole. What is fine (an empty file, only
// comments, `dangers: []`, every danger with its keys, an optional database, values kept exactly as
// written), and every refusal with its line and column, its place, our message and the text that
// puts it right: the shape of the file, a code that is unknown or no danger, a key the code takes
// no or doesn't know, a key it needs, a value that isn't text, a database, a reason, a danger
// written twice; every problem at once, a YAML problem alone

import { describe, expect, test } from 'bun:test';

import { plain } from '@bfloo/words';

import { REASON_MAX_LENGTH } from './constants.ts';
import { readAcceptances } from './read.ts';

// What a problem comes to in a spec: where, its place, its message as plain text, and its fix
interface Said {
  at: string;
  path: string | undefined;
  message: string;
  fix: readonly string[] | undefined;
}

// A file's text from its lines
function file(...lines: string[]): string {
  return `${lines.join('\n')}\n`;
}

// Every problem of a file, as a spec compares them; the entries when there is none
function problemsOf(text: string, databases?: readonly string[]): Said[] {
  const read = readAcceptances(text, databases);
  if (!('problems' in read)) {
    throw new Error(`Expected problems, read ${read.entries.length} entries.`);
  }
  return read.problems.map(({ line, column, path, message, fix }) => ({
    at: `${line}:${column}`,
    path,
    message: plain(message),
    fix
  }));
}

// The entries of a file that has no problem
function entriesOf(text: string, databases?: readonly string[]) {
  const read = readAcceptances(text, databases);
  if (!('entries' in read)) {
    throw new Error(`Expected entries, read problems: ${JSON.stringify(read.problems)}`);
  }
  return read.entries;
}

// An entry that is sound, each key on its own line under a list item, the lines after the first
// indented to the key
function entry(...lines: string[]): string[] {
  return lines.map((line, index) => (index === 0 ? `  - ${line}` : `    ${line}`));
}

// A sound `column-dropped` entry
const COLUMN_DROPPED = entry(
  'code: column-dropped',
  'schema: public',
  'table: users',
  'column: nickname',
  'reason: Unused since March.'
);

describe('what is fine', () => {
  test.each([
    ['an empty file', ''],
    ['a file of only blank lines', '\n\n'],
    ['a file of only comments', '# Dangers this project accepts.\n# None yet.\n'],
    ['an empty list', 'dangers: []\n'],
    ['nothing under dangers', file('dangers:', '  # - code: column-dropped')],
    ['a list with comments', file('# why', 'dangers: [] # none')]
  ])('reads %s as no entries', (_, text) => {
    expect(entriesOf(text)).toEqual([]);
  });

  test('reads an entry of every danger, with the keys its code takes, by the line it starts on', () => {
    const text = file(
      'dangers:',
      ...entry('code: table-dropped', 'schema: public', 'table: legacy', 'reason: Archived.'),
      ...COLUMN_DROPPED,
      ...entry(
        'code: column-replaced',
        'schema: public',
        'table: users',
        'column: email',
        'reason: Rebuilt.'
      ),
      ...entry(
        'code: not-null-added',
        'schema: public',
        'table: users',
        'column: name',
        'reason: Backfilled.'
      ),
      ...entry(
        'code: type-changed',
        'schema: public',
        'table: users',
        'column: age',
        'from: integer',
        'to: bigint',
        'reason: Widening.'
      ),
      ...entry(
        'code: type-changed-unknown',
        'schema: public',
        'table: users',
        'column: bio',
        'from: text',
        'to: citext',
        'reason: Same text.'
      ),
      ...entry(
        'code: enum-label-removed',
        'schema: public',
        'enum: order_status',
        'label: archived',
        'reason: Unused.'
      )
    );

    expect(
      entriesOf(text).map(({ code, keys, line }) => ({ code, keys: Object.keys(keys), line }))
    ).toEqual([
      { code: 'table-dropped', keys: ['schema', 'table'], line: 2 },
      { code: 'column-dropped', keys: ['schema', 'table', 'column'], line: 6 },
      { code: 'column-replaced', keys: ['schema', 'table', 'column'], line: 11 },
      { code: 'not-null-added', keys: ['schema', 'table', 'column'], line: 16 },
      { code: 'type-changed', keys: ['schema', 'table', 'column', 'from', 'to'], line: 21 },
      {
        code: 'type-changed-unknown',
        keys: ['schema', 'table', 'column', 'from', 'to'],
        line: 28
      },
      { code: 'enum-label-removed', keys: ['schema', 'enum', 'label'], line: 35 }
    ]);
  });

  test('keeps every value exactly as written: its case, its dots and capitals, its spaces', () => {
    const text = file(
      'dangers:',
      ...entry(
        'code: column-dropped',
        'schema: Billing.Archive',
        'table: "Order Items"',
        'column: " padded "',
        'reason: "  Kept, with  spaces. "'
      )
    );

    expect(entriesOf(text)).toEqual([
      {
        code: 'column-dropped',
        keys: { schema: 'Billing.Archive', table: 'Order Items', column: ' padded ' },
        reason: '  Kept, with  spaces. ',
        line: 2
      }
    ]);
  });

  test('takes a quoted number as text, and the keys in any order', () => {
    const text = file(
      'dangers:',
      ...entry(
        'reason: Gone.',
        'column: "2024"',
        'table: users',
        'schema: public',
        'code: column-dropped'
      )
    );

    expect(entriesOf(text)[0]?.keys).toEqual({ column: '2024', table: 'users', schema: 'public' });
  });

  test('takes a database named by the config’s rule, listed or, with no config known, any', () => {
    const text = file(
      'dangers:',
      ...entry(
        'code: column-dropped',
        'schema: public',
        'table: users',
        'column: nickname',
        'reason: Unused.',
        'database: analytics'
      )
    );

    expect(entriesOf(text, ['main', 'analytics'])[0]?.database).toBe('analytics');
    expect(entriesOf(text)[0]?.database).toBe('analytics');
  });

  test('leaves the database out of an entry that names none', () => {
    expect(entriesOf(file('dangers:', ...COLUMN_DROPPED), ['main'])[0]).not.toHaveProperty(
      'database'
    );
  });
});

describe('the shape of the file', () => {
  test('refuses a key besides dangers, with the one it likely meant and the line that renames it', () => {
    expect(problemsOf('dangrs: []\n')).toEqual([
      {
        at: '1:1',
        path: 'dangrs',
        message: "Unknown key 'dangrs': did you mean dangers?",
        fix: undefined
      }
    ]);
  });

  test('refuses an unknown key none is near to, saying the one key the file has', () => {
    expect(problemsOf(file('dangers: []', 'other: 1'))[0]).toEqual({
      at: '2:1',
      path: 'other',
      message: "Unknown key 'other': the keys here are dangers.",
      fix: undefined
    });
  });

  test('says the dangers are left out where the file is a mapping without them', () => {
    expect(problemsOf('{}\n')).toEqual([
      {
        at: '1:1',
        path: 'dangers',
        message: 'The file lists the dangers it accepts under dangers.',
        fix: [
          'dangers:',
          '  - code: column-dropped',
          '    schema: public',
          '    table: users',
          '    column: nickname',
          '    reason: <why it is safe>'
        ]
      }
    ]);
  });

  test.each([
    ['text', 'dangers: none'],
    ['a number', 'dangers: 5'],
    ['a mapping', 'dangers: { code: x }']
  ])('refuses dangers written as %s, at its value', (_, line) => {
    const [problem] = problemsOf(`${line}\n`);

    expect(problem).toMatchObject({
      at: '1:10',
      path: 'dangers',
      message: 'dangers is a list of the dangers the project accepts.'
    });
    expect(problem?.fix?.[0]).toBe('dangers:');
  });

  test('refuses a file that is a list or text, saying what the file holds', () => {
    expect(problemsOf('- code: column-dropped\n')[0]?.message).toBe(
      'The file holds the dangers the project accepts, under dangers.'
    );
    expect(problemsOf('just text\n')[0]?.message).toBe(
      'The file holds the dangers the project accepts, under dangers.'
    );
  });

  test('refuses an entry that is not a mapping, each one, at its place', () => {
    const problems = problemsOf(file('dangers:', '  - 5', '  - [a, b]', ...COLUMN_DROPPED));

    expect(problems.map(({ at, path, message }) => ({ at, path, message }))).toEqual([
      {
        at: '2:5',
        path: 'dangers[0]',
        message: 'A danger is a mapping: its code, what it is about and its reason.'
      },
      {
        at: '3:5',
        path: 'dangers[1]',
        message: 'A danger is a mapping: its code, what it is about and its reason.'
      }
    ]);
    expect(problems[0]?.fix?.[0]).toBe('- code: column-dropped');
  });
});

describe('the code of an entry', () => {
  test('refuses an entry with no code, at the entry, with the line to write', () => {
    expect(problemsOf(file('dangers:', '  - reason: Because.', '    table: users'))).toEqual([
      {
        at: '2:5',
        path: 'dangers[0].code',
        message: 'Every danger names the danger it accepts, under code.',
        fix: ["code: <the danger's code>"]
      }
    ]);
  });

  test('refuses a code that is a note, a warning, or one of the codes that depend on the facts', () => {
    const text = file(
      'dangers:',
      '  - code: index-added',
      '    reason: a',
      '  - code: table-renamed',
      '    reason: b',
      '  - code: constraint-replaced',
      '    reason: c'
    );

    expect(problemsOf(text)).toEqual([
      {
        at: '2:11',
        path: 'dangers[0].code',
        message: "'index-added' is a note, not a danger: only dangers are accepted.",
        fix: undefined
      },
      {
        at: '4:11',
        path: 'dangers[1].code',
        message: "'table-renamed' is a warning, not a danger: only dangers are accepted.",
        fix: undefined
      },
      {
        at: '6:11',
        path: 'dangers[2].code',
        message:
          "'constraint-replaced' is a warning or a note, not a danger: only dangers are accepted.",
        fix: undefined
      }
    ]);
  });

  test('refuses an unknown code, with the nearest danger and the line that writes it', () => {
    expect(problemsOf(file('dangers:', '  - code: colum-dropped', '    reason: a'))).toEqual([
      {
        at: '2:11',
        path: 'dangers[0].code',
        message: "Unknown code 'colum-dropped': did you mean column-dropped?",
        fix: ['code: column-dropped']
      }
    ]);
  });

  test('refuses an unknown code none is near to, listing every danger that can be accepted', () => {
    const [problem] = problemsOf(file('dangers:', '  - code: remove-everything', '    reason: a'));

    expect(problem?.message).toBe(
      "Unknown code 'remove-everything': the dangers that can be accepted are table-dropped, column-dropped, column-replaced, not-null-added, type-changed, type-changed-unknown and enum-label-removed."
    );
    expect(problem?.fix).toBeUndefined();
  });

  test.each(['constructor', 'toString', '__proto__'])(
    'refuses %s as an unknown code, never as a key of the table',
    (code) => {
      expect(
        problemsOf(file('dangers:', `  - code: ${code}`, '    reason: a'))[0]?.message
      ).toStartWith(`Unknown code '${code}'`);
    }
  );

  test.each([
    ['a number', '5', 'code is text, and YAML reads this as a number: write it in quotes.'],
    ['true', 'true', 'code is text, and YAML reads this as true or false: write it in quotes.'],
    ['empty', '""', "code is empty: the danger's code."],
    ['nothing', '', "code is empty: the danger's code."],
    ['a mapping', '{ a: b }', "code is text: the danger's code."]
  ])('refuses a code that is %s, at its value', (_, written, message) => {
    const [problem] = problemsOf(file('dangers:', `  - code: ${written}`, '    reason: a'));

    expect(problem?.message).toBe(message);
    expect(problem?.path).toBe('dangers[0].code');
  });
});

describe('the keys of an entry', () => {
  test('refuses a key the code takes no, naming the code and the key, at the key', () => {
    const text = file(
      'dangers:',
      ...entry(
        'code: column-dropped',
        'schema: public',
        'table: users',
        'column: nickname',
        'from: integer',
        'to: bigint',
        'reason: Unused.'
      )
    );

    expect(problemsOf(text)).toEqual([
      {
        at: '6:5',
        path: 'dangers[0].from',
        message: "column-dropped takes no 'from'.",
        fix: undefined
      },
      {
        at: '7:5',
        path: 'dangers[0].to',
        message: "column-dropped takes no 'to'.",
        fix: undefined
      }
    ]);
  });

  test.each([
    ['table-dropped', 'column'],
    ['table-dropped', 'enum'],
    ['enum-label-removed', 'table'],
    ['type-changed', 'label']
  ])('refuses %s with a %s', (code, key) => {
    const text = file('dangers:', `  - code: ${code}`, `    ${key}: x`, '    reason: a');

    expect(problemsOf(text).map(({ message }) => message)).toContain(`${code} takes no '${key}'.`);
  });

  test('refuses an unknown key with the key it likely meant and the line that renames it', () => {
    const text = file(
      'dangers:',
      ...entry(
        'code: column-dropped',
        'schema: public',
        'table: users',
        'colum: nickname',
        'reason: Unused.'
      )
    );

    expect(problemsOf(text)).toEqual([
      {
        at: '5:5',
        path: 'dangers[0].colum',
        message: "Unknown key 'colum': did you mean column?",
        fix: ['column: nickname']
      }
    ]);
  });

  test('says the keys the code takes for an unknown key none is near to', () => {
    const text = file(
      'dangers:',
      ...entry(
        'code: table-dropped',
        'schema: public',
        'table: users',
        'owner: me',
        'reason: Unused.'
      )
    );

    expect(problemsOf(text)).toEqual([
      {
        at: '5:5',
        path: 'dangers[0].owner',
        message: "Unknown key 'owner': the keys here are code, schema, table, database and reason.",
        fix: undefined
      }
    ]);
  });

  test('says every key of every danger for an unknown key where the code is not known', () => {
    const text = file('dangers:', '  - code: nonsense-here', '    owner: me', '    reason: a');

    expect(problemsOf(text).map(({ message }) => message)).toContain(
      "Unknown key 'owner': the keys here are code, schema, table, column, from, to, enum, label, database and reason."
    );
  });

  test('takes every key of every danger while the code is not known', () => {
    const text = file('dangers:', '  - code: nonsense-here', '    label: x', '    reason: a');

    expect(problemsOf(text).map(({ message }) => message)).toEqual([
      expect.stringContaining("Unknown code 'nonsense-here'")
    ]);
  });

  test('names each unknown key as a problem of its own', () => {
    const text = file(
      'dangers:',
      ...entry('code: table-dropped', 'schema: s', 'table: t', 'reason: a', 'owner: me', 'size: 1')
    );

    expect(problemsOf(text).map(({ path }) => path)).toEqual([
      'dangers[0].owner',
      'dangers[0].size'
    ]);
  });

  test.each([
    ['table-dropped', ['schema', 'table']],
    ['column-dropped', ['schema', 'table', 'column']],
    ['column-replaced', ['schema', 'table', 'column']],
    ['not-null-added', ['schema', 'table', 'column']],
    ['type-changed', ['schema', 'table', 'column', 'from', 'to']],
    ['type-changed-unknown', ['schema', 'table', 'column', 'from', 'to']],
    ['enum-label-removed', ['schema', 'enum', 'label']]
  ])('needs every key of %s, each left out a problem with the line to write', (code, keys) => {
    const problems = problemsOf(file('dangers:', `  - code: ${code}`, '    reason: a'));

    // At one place, problems come in the order of their paths, as the config's do
    const inPathOrder = [...keys].sort();

    expect(problems.map(({ path }) => path)).toEqual(inPathOrder.map((key) => `dangers[0].${key}`));
    expect(problems.every(({ at }) => at === '2:5')).toBe(true);
    expect(problems.map(({ fix }) => fix?.[0]?.split(':')[0])).toEqual(inPathOrder);
  });

  test('says what a key left out is and what to write for it', () => {
    expect(problemsOf(file('dangers:', '  - code: column-dropped', '    reason: a'))).toEqual([
      {
        at: '2:5',
        path: 'dangers[0].column',
        message: "column-dropped needs column: the column's name.",
        fix: ['column: <the column>']
      },
      {
        at: '2:5',
        path: 'dangers[0].schema',
        message: "column-dropped needs schema: the object's schema.",
        fix: ['schema: <the schema>']
      },
      {
        at: '2:5',
        path: 'dangers[0].table',
        message: "column-dropped needs table: the table's name.",
        fix: ['table: <the table>']
      }
    ]);
  });

  test('says the types a type change needs, as PostgreSQL prints them', () => {
    const problems = problemsOf(
      file(
        'dangers:',
        ...entry('code: type-changed', 'schema: s', 'table: t', 'column: c', 'reason: a')
      )
    );

    expect(problems.map(({ message, fix }) => ({ message, fix }))).toEqual([
      {
        message: "type-changed needs from: the column's type before, as PostgreSQL prints it.",
        fix: ['from: <the type before>']
      },
      {
        message: "type-changed needs to: the column's type after, as PostgreSQL prints it.",
        fix: ['to: <the type after>']
      }
    ]);
  });

  test('says the enum type and the label an enum label removal needs', () => {
    const problems = problemsOf(
      file('dangers:', ...entry('code: enum-label-removed', 'schema: s', 'reason: a'))
    );

    expect(problems.map(({ message, fix }) => ({ message, fix }))).toEqual([
      {
        message: "enum-label-removed needs enum: the enum type's name.",
        fix: ['enum: <the enum type>']
      },
      {
        message: 'enum-label-removed needs label: the label removed.',
        fix: ['label: <the label>']
      }
    ]);
  });

  test('does not also say a key is left out when an unknown key beside it was meant as it', () => {
    const text = file(
      'dangers:',
      ...entry('code: table-dropped', 'schema: s', 'tabel: t', 'reason: a')
    );

    expect(problemsOf(text).map(({ message }) => message)).toEqual([
      "Unknown key 'tabel': did you mean table?"
    ]);
  });

  test('does not also say the reason or the code is left out when a key beside it was meant as it', () => {
    const reason = file(
      'dangers:',
      ...entry('code: table-dropped', 'schema: s', 'table: t', 'reson: a')
    );
    const code = file('dangers:', ...entry('cod: table-dropped', 'schema: s', 'reason: a'));

    expect(problemsOf(reason).map(({ message }) => message)).toEqual([
      "Unknown key 'reson': did you mean reason?"
    ]);
    expect(problemsOf(code).map(({ message }) => message)).toEqual([
      "Unknown key 'cod': did you mean code?"
    ]);
  });

  test('says a key is left out when the unknown key beside it is no near miss', () => {
    const text = file(
      'dangers:',
      ...entry('code: table-dropped', 'schema: s', 'owner: me', 'reason: a')
    );

    // The key left out is at the entry, which comes before the key written below it
    expect(problemsOf(text).map(({ path }) => path)).toEqual([
      'dangers[0].table',
      'dangers[0].owner'
    ]);
  });
});

describe('the values of an entry', () => {
  test.each([
    ['a number', '12', 'schema is text, and YAML reads this as a number: write it in quotes.'],
    [
      'a switch',
      'false',
      'schema is text, and YAML reads this as true or false: write it in quotes.'
    ],
    ['empty', '""', "schema is empty: the object's schema."],
    ['nothing', '', "schema is empty: the object's schema."],
    ['a list', '[a]', "schema is text: the object's schema."]
  ])('refuses a key written as %s, at its value', (_, written, message) => {
    const text = file(
      'dangers:',
      ...entry('code: table-dropped', `schema: ${written}`, 'table: t', 'reason: a')
    );
    const [problem] = problemsOf(text);

    expect(problem?.message).toBe(message);
    expect(problem?.path).toBe('dangers[0].schema');
    expect(problem?.at).toMatch(/^3:/);
  });

  test('says what to write for a key left empty', () => {
    const text = file(
      'dangers:',
      ...entry('code: table-dropped', 'schema: s', 'table:', 'reason: a')
    );

    expect(problemsOf(text)).toEqual([
      {
        at: '4:5',
        path: 'dangers[0].table',
        message: "table is empty: the table's name.",
        fix: ['table: <the table>']
      }
    ]);
  });
});

describe('the reason of an entry', () => {
  test('refuses a reason left out, at the entry, with the line to write', () => {
    const text = file('dangers:', ...entry('code: table-dropped', 'schema: s', 'table: t'));

    expect(problemsOf(text)).toEqual([
      {
        at: '2:5',
        path: 'dangers[0].reason',
        message: 'Every danger says why it is safe, under reason.',
        fix: ['reason: <why it is safe>']
      }
    ]);
  });

  test.each([
    ['spaces', '"   "'],
    ['a tab and a line break', '"\\t\\n"'],
    ['empty', '""'],
    ['nothing', '']
  ])('refuses a reason that is %s, at its value', (_, written) => {
    const text = file(
      'dangers:',
      ...entry('code: table-dropped', 'schema: s', 'table: t', `reason: ${written}`)
    );

    const problems = problemsOf(text);

    expect(problems).toHaveLength(1);
    expect(problems[0]?.at).toMatch(/^5:/);
    expect(problems[0]).toMatchObject({
      path: 'dangers[0].reason',
      message: 'Every danger says why it is safe, under reason.',
      fix: ['reason: <why it is safe>']
    });
  });

  test('refuses the placeholder an entry to paste carries, left as it is, at its value', () => {
    const text = file(
      'dangers:',
      ...entry('code: table-dropped', 'schema: s', 'table: t', 'reason: <why it is safe>')
    );

    const problems = problemsOf(text);

    expect(problems).toHaveLength(1);
    expect(problems[0]?.at).toMatch(/^5:/);
    expect(problems[0]).toMatchObject({
      path: 'dangers[0].reason',
      message: 'reason still holds its placeholder: write why this danger is safe.'
    });
  });

  test('refuses a reason that is not text, as any key that is not', () => {
    const text = file(
      'dangers:',
      ...entry('code: table-dropped', 'schema: s', 'table: t', 'reason: 42')
    );

    expect(problemsOf(text)[0]?.message).toBe(
      'reason is text, and YAML reads this as a number: write it in quotes.'
    );
  });

  // An entry of a table dropped whose reason is the given text, in quotes
  function reasoned(reason: string): string {
    return file(
      'dangers:',
      ...entry('code: table-dropped', 'schema: s', 'table: t', `reason: "${reason}"`)
    );
  }

  test('takes a reason of exactly the most characters', () => {
    expect(entriesOf(reasoned('a'.repeat(REASON_MAX_LENGTH)))[0]?.reason).toHaveLength(
      REASON_MAX_LENGTH
    );
  });

  test('refuses a reason one character over, at its value, with no text to put it right', () => {
    const problems = problemsOf(reasoned('a'.repeat(REASON_MAX_LENGTH + 1)));

    expect(problems).toHaveLength(1);
    expect(problems[0]?.at).toMatch(/^5:/);
    expect(problems[0]).toEqual({
      at: problems[0]?.at ?? '',
      path: 'dangers[0].reason',
      message: `reason is at most ${REASON_MAX_LENGTH} characters: say why in a sentence or two, and link to the rest.`,
      fix: undefined
    });
  });

  test('counts code points: a character outside the basic plane is one', () => {
    expect(entriesOf(reasoned('😀'.repeat(REASON_MAX_LENGTH)))).toHaveLength(1);
    expect(problemsOf(reasoned('😀'.repeat(REASON_MAX_LENGTH + 1)))).toHaveLength(1);
  });

  test('says a reason too long beside the other problems of the file, never accepting its entry', () => {
    const text = file(
      'dangers:',
      ...entry(
        'code: table-dropped',
        'schema: s',
        'reason: "' + 'a'.repeat(REASON_MAX_LENGTH + 1) + '"'
      )
    );
    const problems = problemsOf(text);

    expect(problems.map(({ path }) => path)).toEqual(['dangers[0].table', 'dangers[0].reason']);
    expect(problems[1]?.message).toBe(
      `reason is at most ${REASON_MAX_LENGTH} characters: say why in a sentence or two, and link to the rest.`
    );
  });

  test('takes a reason with spaces inside it, kept as written', () => {
    const text = file(
      'dangers:',
      ...entry('code: table-dropped', 'schema: s', 'table: t', 'reason: " a  b "')
    );

    expect(entriesOf(text)[0]?.reason).toBe(' a  b ');
  });
});

describe('the database of an entry', () => {
  // An entry of a column dropped, naming this database as written
  function naming(written: string): string {
    return file('dangers:', ...COLUMN_DROPPED, `    database: ${written}`);
  }

  test.each(['Analytics', '1db', 'my db', '-x', 'a.b'])(
    'refuses %p, which the config’s rule for a name refuses, at its value',
    (name) => {
      const [problem] = problemsOf(naming(`"${name}"`), ['main']);

      expect(problem?.message).toBe(
        `'${name}' isn't a database name. A name is lowercase letters, digits, '-' and '_', starting with a letter.`
      );
      expect(problem?.path).toBe('dangers[0].database');
      expect(problem?.at).toBe('7:15');
    }
  );

  test('refuses a database the config does not list, with the nearest and the line that writes it', () => {
    expect(problemsOf(naming('analitics'), ['main', 'analytics'])).toEqual([
      {
        at: '7:15',
        path: 'dangers[0].database',
        message:
          "'analitics' isn't one of the databases in bfloo/config.yaml: did you mean analytics?",
        fix: ['database: analytics']
      }
    ]);
  });

  test('lists the config’s databases for one none is near to', () => {
    expect(problemsOf(naming('staging'), ['main', 'analytics'])[0]?.message).toBe(
      "'staging' isn't one of the databases in bfloo/config.yaml, which are main and analytics."
    );
  });

  test('leaves out the fix when the database it likely meant cannot be written plain', () => {
    const [problem] = problemsOf(naming('nul'), ['null']);

    expect(problem?.message).toContain('did you mean null?');
    expect(problem?.fix).toBeUndefined();
  });

  test('checks no name against the config where no config is known', () => {
    expect(entriesOf(naming('whatever'))[0]?.database).toBe('whatever');
    expect(problemsOf(naming('"Whatever"'))[0]?.message).toContain("isn't a database name");
  });

  test.each([
    ['empty', '""', "database is empty: the database's name in the config."],
    ['a number', '5', 'database is text, and YAML reads this as a number: write it in quotes.']
  ])('refuses a database that is %s', (_, written, message) => {
    expect(problemsOf(naming(written), ['main'])[0]?.message).toBe(message);
  });
});

describe('a danger written twice', () => {
  test('names both lines, at the later entry', () => {
    const text = file('dangers:', ...COLUMN_DROPPED, ...COLUMN_DROPPED);

    expect(problemsOf(text)).toEqual([
      {
        at: '7:5',
        path: 'dangers[1]',
        message: 'The same danger is accepted twice, on lines 2 and 7: keep one entry.',
        fix: undefined
      }
    ]);
  });

  test('tells the same danger whatever its reason or the order of its keys', () => {
    const text = file(
      'dangers:',
      ...COLUMN_DROPPED,
      ...entry(
        'reason: Another.',
        'column: nickname',
        'table: users',
        'schema: public',
        'code: column-dropped'
      )
    );

    expect(problemsOf(text).map(({ message }) => message)).toEqual([
      'The same danger is accepted twice, on lines 2 and 7: keep one entry.'
    ]);
  });

  test('says each later entry against the first', () => {
    const text = file('dangers:', ...COLUMN_DROPPED, ...COLUMN_DROPPED, ...COLUMN_DROPPED);

    expect(problemsOf(text).map(({ message }) => message)).toEqual([
      'The same danger is accepted twice, on lines 2 and 7: keep one entry.',
      'The same danger is accepted twice, on lines 2 and 12: keep one entry.'
    ]);
  });

  test.each([
    ['another column', 'column: other'],
    ['another table', 'table: other'],
    ['another schema', 'schema: other'],
    ['a name in another case', 'column: Nickname'],
    ['a database', 'database: main']
  ])('takes two entries that differ by %s as two dangers', (_, change) => {
    const [key] = change.split(':');
    const other = COLUMN_DROPPED.filter((line) => !line.trimStart().startsWith(`${key}:`)).concat(
      `    ${change}`
    );

    expect(entriesOf(file('dangers:', ...COLUMN_DROPPED, ...other), ['main'])).toHaveLength(2);
  });

  test('takes the same keys under two codes as two dangers', () => {
    const replaced = COLUMN_DROPPED.map((line) =>
      line.replace('column-dropped', 'column-replaced')
    );

    expect(entriesOf(file('dangers:', ...COLUMN_DROPPED, ...replaced))).toHaveLength(2);
  });

  test('takes an entry for one database and one for every database as two dangers', () => {
    const named = [...COLUMN_DROPPED, '    database: analytics'];

    expect(entriesOf(file('dangers:', ...COLUMN_DROPPED, ...named), ['analytics'])).toHaveLength(2);
  });

  test('says the repeat alongside an entry’s own problems', () => {
    const noReason = COLUMN_DROPPED.filter((line) => !line.includes('reason'));
    const text = file('dangers:', ...COLUMN_DROPPED, ...noReason);

    expect(problemsOf(text).map(({ path }) => path)).toEqual(['dangers[1]', 'dangers[1].reason']);
  });
});

describe('every problem at once', () => {
  test('says every problem of a file in the order of its text, each with its line and column', () => {
    const text = file(
      'dangers:',
      '  - code: column-dropped',
      '    schema: public',
      '    table: users',
      '    colum: nickname',
      '    from: integer',
      '    reason: "  "',
      '  - code: index-added',
      '    reason: x',
      '  - reason: y',
      '  - code: table-dropped',
      '    schema: s',
      '    table: t',
      '    reason: z',
      '    database: mian'
    );

    expect(problemsOf(text, ['main']).map(({ at, path }) => `${at} ${path}`)).toEqual([
      '5:5 dangers[0].colum',
      '6:5 dangers[0].from',
      '7:13 dangers[0].reason',
      '8:11 dangers[1].code',
      '10:5 dangers[2].code',
      '15:15 dangers[3].database'
    ]);
  });

  test('says the schema’s problems and an entry’s together', () => {
    const text = file('dangrs: []', 'dangers:', '  - 5', ...COLUMN_DROPPED.slice(0, 4));

    expect(problemsOf(text).map(({ path }) => path)).toEqual([
      'dangrs',
      'dangers[0]',
      'dangers[1].reason'
    ]);
  });

  test('stops at a YAML problem, which no schema can read past', () => {
    const problems = problemsOf('dangers: [\n');

    expect(problems).toHaveLength(1);
    expect(problems[0]?.at).toBe('2:1');
  });

  test.each([
    ['a key written twice', file('dangers: []', 'dangers: []')],
    ['more than one document', file('dangers: []', '---', 'dangers: []')],
    ['an anchor', file('dangers:', '  - &a code: table-dropped')],
    ['a tag', file('dangers:', '  - !!str code')]
  ])('refuses %s as the YAML reader does, nothing else besides', (_, text) => {
    const read = readAcceptances(text);

    expect('problems' in read).toBe(true);
  });
});
