// `writeYaml`: a value as YAML text that reads back as the same value, short mappings on one line,
// and the comments its writer chooses, where it chooses them

import { describe, expect, test } from 'bun:test';

import { readYaml } from './read.ts';
import { writeYaml, yamlScalar } from './write.ts';

// A value of every kind a file holds: mappings, short and not, a list, and scalars
const PROJECT = {
  databases: { main: {} },
  env_files: ['.env', '.env.local'],
  port: 5432,
  live: false
};

// One object, given more than once in a value, which YAML would otherwise write as an alias
const SHARED = { name: 'a', size: 1 };

// The value a text reads back as, or its problems
function readBack(text: string): unknown {
  const read = readYaml(text);
  return 'problems' in read ? read.problems : read.value;
}

// A writer's comments, by each key's path written with dots (`main.port`)
function commentsAt(table: Readonly<Record<string, readonly string[]>>) {
  return (path: readonly PropertyKey[]) => table[path.map(String).join('.')];
}

// The path of each key writeYaml asks a comment for, in the order it asks
function pathsAsked(value: unknown): PropertyKey[][] {
  const asked: PropertyKey[][] = [];
  writeYaml(value, {
    above: (path) => {
      asked.push([...path]);
      return undefined;
    }
  });
  return asked;
}

describe('writeYaml', () => {
  test('writes short mappings on one line, and lists and longer mappings a line per entry', () => {
    expect(writeYaml(PROJECT)).toBe(
      [
        'databases:',
        '  main: {}',
        'env_files:',
        '  - .env',
        '  - .env.local',
        'port: 5432',
        'live: false',
        ''
      ].join('\n')
    );
  });

  test('writes an empty mapping below the top as {} on its line, and reads it back', () => {
    const value = { databases: { main: {}, analytics: {} } };
    const text = writeYaml(value);

    expect(text).toBe(['databases:', '  main: {}', '  analytics: {}', ''].join('\n'));
    expect(readBack(text)).toEqual(value);
  });

  test.each([
    { kind: 'every kind of value', value: PROJECT },
    { kind: 'text that looks like a boolean', value: { live: 'true' } },
    { kind: 'text that looks like a number', value: { port: '5432' } },
    { kind: 'text holding a colon and a hash', value: { file: 'a: b #c' } },
    { kind: 'text with spaces and quotes', value: { file: `my "schema" 'file'.yaml` } },
    { kind: 'a path past any line width', value: { file: `${'folder/'.repeat(30)}main.yaml` } },
    { kind: 'a list of mappings', value: { items: [{ name: 'a' }, { name: 'b', size: 2 }] } },
    { kind: 'one object given twice', value: { first: SHARED, second: SHARED, list: [SHARED] } }
  ])('writes $kind so it reads back the same', ({ value }) => {
    expect(readBack(writeYaml(value))).toEqual(value);
  });

  test('writes the top a line per key, even when every value is a scalar', () => {
    expect(writeYaml({ port: 5432, live: false })).toBe('port: 5432\nlive: false\n');
  });

  test('writes the header at the top, a blank line below it', () => {
    expect(writeYaml({ port: 5432 }, { header: ['The project.', 'Every option: the docs.'] })).toBe(
      ['# The project.', '# Every option: the docs.', '', 'port: 5432', ''].join('\n')
    );
  });

  test('writes a comment above each key chosen, a blank line before all but the first', () => {
    const above = commentsAt({
      databases: ['About databases.'],
      env_files: ['About env_files.'],
      live: ['About live.']
    });

    expect(writeYaml(PROJECT, { above })).toBe(
      [
        '# About databases.',
        'databases:',
        '  main: {}',
        '',
        '# About env_files.',
        'env_files:',
        '  - .env',
        '  - .env.local',
        'port: 5432',
        '',
        '# About live.',
        'live: false',
        ''
      ].join('\n')
    );
  });

  test('asks for the comment of each key by its path, list items by their index', () => {
    expect(pathsAsked({ a: { b: 1 }, c: [{ d: 2 }] })).toEqual([
      ['a'],
      ['a', 'b'],
      ['c'],
      ['c', 0, 'd']
    ]);
  });

  test('writes a mapping with a commented key a line per entry, the comment over two lines', () => {
    const above = commentsAt({ 'main.port': ['The port,', 'as a number.'] });

    expect(writeYaml({ main: { port: 5432 } }, { above })).toBe(
      ['main:', '  # The port,', '  # as a number.', '  port: 5432', ''].join('\n')
    );
  });
});

describe('yamlScalar', () => {
  test('writes text that reads back as itself as it is', () => {
    expect(yamlScalar('public')).toBe('public');
    expect(yamlScalar('<why it is safe>')).toBe('<why it is safe>');
  });

  test.each([
    { kind: 'a number', text: '5432' },
    { kind: 'a boolean', text: 'true' },
    { kind: 'null', text: 'null' },
    { kind: 'nothing', text: '' },
    { kind: 'a colon and a hash', text: 'a: b #c' },
    { kind: 'a leading space', text: ' lead' }
  ])('quotes text that looks like $kind', ({ text }) => {
    const written = yamlScalar(text);

    expect(written.startsWith('"') || written.startsWith("'")).toBe(true);
    expect(readBack(`key: ${written}\n`)).toEqual({ key: text });
  });

  test.each([
    { kind: 'a no-break space', text: 'users\u00a0' },
    { kind: 'an em space', text: 'users\u2003' },
    { kind: 'an ideographic space', text: 'users\u3000' },
    { kind: 'a line separator', text: 'users\u2028' },
    { kind: 'a no-break space and a line break', text: 'users\u00a0\n' },
    { kind: 'a line break, then a no-break space', text: 'users\n\u00a0' }
  ])('keeps $kind at the end of the text, so it reads back as the same string', ({ text }) => {
    const written = yamlScalar(text);

    expect(written).not.toContain('\n');
    expect(readBack(`key: ${written}\n`)).toEqual({ key: text });
  });

  test('writes text with a line break on one line, double-quoted, and reads it back', () => {
    const written = yamlScalar('first\nsecond\r\nthird');

    expect(written).not.toContain('\n');
    expect(written).not.toContain('\r');
    expect(readBack(`key: ${written}\n`)).toEqual({ key: 'first\nsecond\r\nthird' });
  });

  test('writes a long text with a line break on one line', () => {
    const text = `${'word '.repeat(12)}\n${'word '.repeat(12)}`;
    const written = yamlScalar(text);

    expect(written).not.toContain('\n');
    expect(readBack(`key: ${written}\n`)).toEqual({ key: text });
  });

  test.each([
    { kind: 'a zero-width space', char: '\u200b', code: '\\u200b' },
    { kind: 'a bidirectional control', char: '\u202e', code: '\\u202e' },
    { kind: 'a soft hyphen', char: '\u00ad', code: '\\u00ad' },
    { kind: 'a line separator', char: '\u2028', code: '\\u2028' },
    { kind: 'a control', char: '\u0085', code: '\\u0085' },
    { kind: 'a tag character above the first plane', char: '\u{e0041}', code: '\\U000e0041' }
  ])('writes $kind as its code between double quotes, and reads it back', ({ char, code }) => {
    const written = yamlScalar(`a "${char}\\b`);

    expect(written).toBe(`"a \\"${code}\\\\b"`);
    expect(readBack(`key: ${written}\n`)).toEqual({ key: `a "${char}\\b` });
  });

  test.each([{ text: '---' }, { text: '...' }])(
    'writes the document marker $text on one line and reads it back',
    ({ text }) => {
      const written = yamlScalar(text);

      expect(written).not.toContain('\n');
      expect(readBack(`key: ${written}\n`)).toEqual({ key: text });
    }
  );

  test('writes a path past any line width on one line', () => {
    const path = `${'folder/'.repeat(30)}main.yaml`;

    expect(yamlScalar(path)).toBe(path);
  });
});
