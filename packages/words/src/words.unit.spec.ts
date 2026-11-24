// Words for a person: parts marked as paths, variables, commands and keys; `say` building a
// sentence from a template, `sentence` from a list, `joinedWords` listing items, `listedKeys`
// listing keys, `startingSentence` opening one, and `plain` reading it back as text

import { describe, expect, test } from 'bun:test';

import {
  asCommand,
  asKey,
  asName,
  asPath,
  asTyped,
  asVariable,
  joinedWords,
  listedKeys,
  plain,
  say,
  sentence,
  startingSentence
} from './words.ts';

// A variable, marked
const VARIABLE = asVariable('DATABASE_URL');

// A file, marked
const FILE = asPath('.env.local');

// A command, marked
const COMMAND = asCommand('git status');

// A key, marked
const KEY = asKey('servers.main.port');

describe('marks', () => {
  test('mark text as a path, a variable, a command, a key or a name', () => {
    expect([FILE, VARIABLE, COMMAND, KEY, asName('production')]).toEqual([
      { text: '.env.local', style: 'path' },
      { text: 'DATABASE_URL', style: 'variable' },
      { text: 'git status', style: 'command' },
      { text: 'servers.main.port', style: 'key' },
      { text: 'production', style: 'name' }
    ]);
  });

  test('read back as plain text with the name unquoted', () => {
    expect(plain(say`The environment ${asName('prod')} isn't there.`)).toBe(
      "The environment prod isn't there."
    );
  });
});

describe('asTyped', () => {
  test('puts plain text between single quotes, in the words and read back plain alike', () => {
    expect(asTyped('nowhere')).toEqual(["'nowhere'"]);
    expect(plain(say`${asTyped('nowhere')} names no commit here`)).toBe(
      "'nowhere' names no commit here"
    );
  });

  test('keeps the mark of a name, a path or a variable inside the quotes', () => {
    expect(asTyped(asName('analitics'))).toEqual(["'", { text: 'analitics', style: 'name' }, "'"]);
    expect(asTyped(FILE)).toEqual(["'", FILE, "'"]);
    expect(say`--pass-env can't give ${asTyped(asVariable('PGHOST'))}`).toEqual([
      "--pass-env can't give '",
      { text: 'PGHOST', style: 'variable' },
      "'"
    ]);
  });

  test('quotes an empty value', () => {
    expect(plain(asTyped(''))).toBe("''");
  });

  test('leaves a quote inside the value as typed', () => {
    expect(plain(asTyped("it's"))).toBe("'it's'");
  });
});

describe('say', () => {
  test('splices each value in where it stands, the text around it plain', () => {
    expect(say`Set ${VARIABLE} in ${FILE}, then run ${COMMAND}.`).toEqual([
      'Set ',
      VARIABLE,
      ' in ',
      FILE,
      ', then run ',
      COMMAND,
      '.'
    ]);
  });

  test('joins plain text to the text beside it, and leaves empty text out', () => {
    expect(say`${''}a ${'b'} c${''}`).toEqual(['a b c']);
  });

  test('splices words in whole, joining their plain text to the text around', () => {
    expect(say`Read ${say`${VARIABLE} from`} ${FILE}`).toEqual(['Read ', VARIABLE, ' from ', FILE]);
  });

  test('gives no parts for an empty sentence', () => {
    expect(say``).toEqual([]);
  });
});

describe('sentence', () => {
  test('lays words and lists of them end to end, as say does', () => {
    expect(sentence([FILE, ', then ', [asPath('.env')], ''])).toEqual([
      FILE,
      ', then ',
      asPath('.env')
    ]);
  });
});

describe('joinedWords', () => {
  test.each([
    { case: 'no items', items: [], joined: [] },
    { case: 'one item', items: [VARIABLE], joined: [VARIABLE] },
    { case: 'two items', items: [VARIABLE, FILE], joined: [VARIABLE, ' and ', FILE] },
    {
      case: 'three items',
      items: [VARIABLE, FILE, COMMAND],
      joined: [VARIABLE, ', ', FILE, ' and ', COMMAND]
    }
  ])('lists $case as a sentence does', ({ items, joined }) => {
    expect(joinedWords(items)).toEqual(joined);
  });

  test('joins the last by the word given, plain items among them', () => {
    expect(joinedWords([FILE, 'your shell'], 'or')).toEqual([FILE, ' or your shell']);
  });
});

describe('listedKeys', () => {
  test.each([
    { keys: [], listed: [] },
    { keys: ['host'], listed: [asKey('host')] },
    { keys: ['host', 'user'], listed: [asKey('host'), ' and ', asKey('user')] },
    {
      keys: ['a', 'b', 'c'],
      listed: [asKey('a'), ', ', asKey('b'), ' and ', asKey('c')]
    }
  ])('lists $keys, each marked as a key and never quoted', ({ keys, listed }) => {
    expect(listedKeys(keys)).toEqual(listed);
  });
});

describe('startingSentence', () => {
  test('gives plain first text a capital, the rest of the words as they are', () => {
    expect(startingSentence(say`the file ${FILE} is missing`)).toEqual([
      'The file ',
      FILE,
      ' is missing'
    ]);
  });

  test('leaves a marked first word as written', () => {
    expect(startingSentence([KEY, ' is missing'])).toEqual([KEY, ' is missing']);
  });

  test('gives nothing for no words', () => {
    expect(startingSentence([])).toEqual([]);
  });

  test('leaves a first word that has a capital already', () => {
    expect(startingSentence(['The file'])).toEqual(['The file']);
  });

  test('leaves a first character that is no letter', () => {
    expect(startingSentence(["'x' is missing"])).toEqual(["'x' is missing"]);
  });
});

describe('plain', () => {
  test('reads a sentence back as text, its marks dropped', () => {
    expect(plain(say`Set ${VARIABLE} in ${FILE}.`)).toBe('Set DATABASE_URL in .env.local.');
  });
});
