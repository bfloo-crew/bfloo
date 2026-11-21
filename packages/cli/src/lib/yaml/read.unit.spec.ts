// `readYaml`: a text's value and where each key and value is written, and what it refuses, every
// problem at once in the order of the text

import { describe, expect, test } from 'bun:test';

import { asKey } from '@bfloo/words';

import { readYaml } from './read.ts';

// Where readYaml places a path in a text read without a problem; undefined for one with problems
function placeOf(text: string, path: readonly PropertyKey[]) {
  const result = readYaml(text);
  return 'at' in result ? result.at(path) : undefined;
}

// Where each of a result's problems is, as [line, column]
function places(result: ReturnType<typeof readYaml>): [number, number][] {
  return 'problems' in result ? result.problems.map(({ line, column }) => [line, column]) : [];
}

// A file of mappings and a list, read without a problem
const PROJECT = [
  'databases:',
  '  main:',
  '    file: main.yaml',
  'env_files:',
  '  - .env',
  '  - .env.local',
  ''
].join('\n');

// What an alias is told, after the alias as written
const ALIAS =
  "reuses a value from elsewhere in the file, which this file doesn't allow: write the value out " +
  'here instead.';

describe('readYaml', () => {
  test('reads a file into its value', () => {
    expect(readYaml(PROJECT)).toEqual({
      value: { databases: { main: { file: 'main.yaml' } }, env_files: ['.env', '.env.local'] },
      at: expect.any(Function)
    });
  });

  // YAML 1.1 read `yes` as true and `0644` as an octal number; 1.2 reads what is written
  test('reads yes as text and a leading zero as a decimal, as YAML 1.2 does', () => {
    const file = readYaml('confirm: yes\nport: 05432\n');

    expect(file).toEqual({ value: { confirm: 'yes', port: 5432 }, at: expect.any(Function) });
  });

  test('reads an empty file as null', () => {
    expect(readYaml('')).toEqual({ value: null, at: expect.any(Function) });
  });

  test('reads << as a key like any other', () => {
    expect(readYaml('<<: { file: main.yaml }\n')).toEqual({
      value: { '<<': { file: 'main.yaml' } },
      at: expect.any(Function)
    });
  });

  test.each([
    {
      place: 'a nested key',
      text: PROJECT,
      path: ['databases', 'main', 'file'],
      key: { line: 3, column: 5 },
      value: { line: 3, column: 11 }
    },
    {
      place: 'a list item',
      text: PROJECT,
      path: ['env_files', 1],
      key: { line: 6, column: 5 },
      value: { line: 6, column: 5 }
    },
    {
      place: 'a key not written, as its nearest parent',
      text: PROJECT,
      path: ['databases', 'main', 'tls'],
      key: { line: 2, column: 3 },
      value: { line: 3, column: 5 }
    },
    {
      place: 'the top of the file',
      text: PROJECT,
      path: [],
      key: { line: 1, column: 1 },
      value: { line: 1, column: 1 }
    },
    {
      place: 'a key written as a number, by its text',
      text: 'ports:\n  1: one\n',
      path: ['ports', '1'],
      key: { line: 2, column: 3 },
      value: { line: 2, column: 6 }
    },
    {
      place: 'a key in a flow mapping',
      text: 'main: { file: main.yaml }\n',
      path: ['main', 'file'],
      key: { line: 1, column: 9 },
      value: { line: 1, column: 15 }
    },
    {
      place: 'a path through a value that is text, as the text',
      text: PROJECT,
      path: ['databases', 'main', 'file', 'name'],
      key: { line: 3, column: 5 },
      value: { line: 3, column: 11 }
    },
    {
      place: 'a list index past the end, as the list',
      text: PROJECT,
      path: ['env_files', 5],
      key: { line: 4, column: 1 },
      value: { line: 5, column: 3 }
    },
    {
      place: 'anything in an empty file, as its start',
      text: '',
      path: ['databases'],
      key: { line: 1, column: 1 },
      value: { line: 1, column: 1 }
    }
  ])('finds where $place is written', ({ text, path, key, value }) => {
    expect(placeOf(text, path)).toEqual({ key, value });
  });

  test.each([
    {
      text: 'a: 1\r\nb: &x 2\r\n',
      kind: 'Windows line endings',
      line: 2,
      column: 4
    },
    { text: '\uFEFFa: &x 1\n', kind: 'a byte-order mark', line: 1, column: 4 },
    { text: 'ключ: &x 1\n', kind: 'Cyrillic before it', line: 1, column: 7 },
    { text: '😀: &x 1\n', kind: 'an emoji before it, two units wide', line: 1, column: 5 }
  ])('places a problem as an editor does, with $kind', ({ text, line, column }) => {
    expect(places(readYaml(text))).toEqual([[line, column]]);
  });

  test('refuses a key written twice in one block', () => {
    const problems = readYaml('databases:\n  main: { file: a.yaml }\n  main: { file: b.yaml }\n');

    expect(problems).toEqual({
      problems: [
        {
          line: 3,
          column: 3,
          path: 'databases.main',
          message: ['The key ', asKey('main'), ' appears twice in this map: keep one.']
        }
      ]
    });
  });

  test('names a list item in the path of a problem inside it', () => {
    const problems = readYaml('env_files:\n  - a: 1\n    a: 2\n');

    expect(problems).toEqual({
      problems: [
        {
          line: 3,
          column: 5,
          path: 'env_files[0].a',
          message: ['The key ', asKey('a'), ' appears twice in this map: keep one.']
        }
      ]
    });
  });

  test('refuses more than one document', () => {
    expect(readYaml('version: 1\n---\nversion: 2\n')).toEqual({
      problems: [
        {
          line: 2,
          column: 1,
          message: ["The file holds more than one YAML document, split by '---': it must hold one."]
        }
      ]
    });
  });

  test('refuses an anchor and the alias that reuses it', () => {
    const problems = readYaml('tls: &strict { mode: verify-full }\nother: *strict\n');

    expect(problems).toEqual({
      problems: [
        {
          line: 1,
          column: 6,
          message: ["'&strict' marks a value for reuse, which this file doesn't allow: remove it."]
        },
        { line: 2, column: 8, message: [`'*strict' ${ALIAS}`] }
      ]
    });
  });

  test('finds an anchor where it is written, not in a comment that names it', () => {
    expect(places(readYaml('a: &x # note &x\n  y\n'))).toEqual([[1, 4]]);
  });

  // Aliases of aliases are how a short file expands into gigabytes; each is refused where it is
  // written, and the value is never built
  test('refuses every anchor and alias of a file built to expand', () => {
    const result = readYaml('a: &a [x, x]\nb: &b [*a, *a]\nc: [*b, *b]\n');

    expect(places(result)).toEqual([
      [1, 4],
      [2, 4],
      [2, 8],
      [2, 12],
      [3, 5],
      [3, 9]
    ]);
  });

  test.each([
    { tag: '!custom', text: 'file: !custom main.yaml\n', column: 7 },
    { tag: '!!str', text: 'port: !!str 5432\n', column: 7 },
    { tag: '!!timestamp', text: 'when: !!timestamp 2001-01-01\n', column: 7 },
    { tag: '!!set', text: 'names: !!set { a }\n', column: 8 },
    { tag: '!!binary', text: 'data: !!binary aGk=\n', column: 7 }
  ])('refuses the tag $tag', ({ tag, text, column }) => {
    expect(readYaml(text)).toEqual({
      problems: [
        {
          line: 1,
          column,
          message: [`'${tag}' sets a value's type, which this file doesn't allow: remove it.`]
        }
      ]
    });
  });

  // A config nests six levels at most; this is far past that, and past what a walk that calls
  // itself can take
  test('refuses values nested deeper than 64 levels, alone, without throwing', () => {
    const result = readYaml(`a: ${'['.repeat(10_000)}${']'.repeat(10_000)}\n`);

    expect(result).toEqual({
      problems: [
        {
          line: 1,
          column: 67,
          message: ['Values nest more than 64 levels deep here, far past what a file needs.']
        }
      ]
    });
  });

  // The mapping is the first level; 63 lists inside it make 64
  test('reads values nested 64 levels deep', () => {
    const result = readYaml(`a: ${'['.repeat(63)}${']'.repeat(63)}\n`);

    expect('problems' in result).toBe(false);
  });

  test('refuses a directive', () => {
    expect(readYaml('%YAML 1.1\n---\nconfirm: yes\n')).toEqual({
      problems: [
        {
          line: 1,
          column: 1,
          message: ["'%YAML 1.1' is a YAML directive, which this file doesn't use: remove it."]
        }
      ]
    });
  });

  test('refuses a key that is a list', () => {
    expect(readYaml('databases:\n  ? [a, b]\n  : 1\n')).toEqual({
      problems: [
        {
          line: 2,
          column: 5,
          path: 'databases',
          message: ['A key must be plain text, not a list or a mapping.']
        }
      ]
    });
  });

  test.each([
    {
      problem: 'a tab as indentation',
      text: 'databases:\n\tmain: {}\n',
      line: 2,
      column: 1,
      message: 'A tab indents this line: YAML indents with spaces.'
    },
    {
      problem: 'a list never closed',
      text: 'env_files: [\n',
      line: 2,
      column: 1,
      message:
        'A [ list must end with a ] and stay indented under its key: close it, or indent this line.'
    }
  ])('refuses $problem, in our words (`yamlWords`)', ({ text, line, column, message }) => {
    expect(readYaml(text)).toEqual({ problems: [{ line, column, message: [message] }] });
  });

  test('lists every problem, in the order of the text', () => {
    const result = readYaml('b:\n\tc: 1\na: *nothing\nb: 2\n');

    expect(places(result)).toEqual([
      [2, 1],
      [3, 4],
      [4, 1]
    ]);
  });
});
