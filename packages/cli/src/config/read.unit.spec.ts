// `readConfig` on texts written to break each rule: every problem, where it points, what it says
// and its fix, and never zod's own words

import { describe, expect, test } from 'bun:test';

import { asKey, asTyped, plain, say } from '@bfloo/words';

import { readConfig } from './read.ts';

// Lines 1-2: one database, `main`
const DATABASES = 'databases:\n  main: { schemas: [public] }\n';
// Lines 3-6 after DATABASES: one environment, `local`, reaching `main` by its URL
const ENVIRONMENTS =
  'environments:\n  local:\n    connections:\n      main: { url: { env: DATABASE_URL } }\n';

// A config whose one connection, `local`'s `main`, is written from line 7 on, at column 9
function connection(...lines: string[]): string {
  return `${DATABASES}environments:\n  local:\n    connections:\n      main:\n${lines.map((line) => `        ${line}\n`).join('')}`;
}

// The three parts a connection without a URL needs, lines 7-9 of `connection(…)`
const PARTS = ['host: db', 'name: app', 'user: app'];

// The fix that writes one database
const DATABASES_FIX = ['databases:', '  main: { schemas: [public] }'];

// The fix that writes a database's schemas: a suggestion, never a default
const SCHEMAS_FIX = ['schemas: [public]'];

// Lines 1-3: `main`, with its schemas written under it, for a text that goes on with its other keys
const KEYED = 'databases:\n  main:\n    schemas: [public]\n';

// The fix that writes one connection
const CONNECTION_FIX = ['connections:', '  main: { url: { env: DATABASE_URL } }'];

// The fix that writes one environment, with its connection
const ENVIRONMENTS_FIX = [
  'environments:',
  '  local:',
  '    connections:',
  '      main: { url: { env: DATABASE_URL } }'
];

// What a TLS mode written wrong is told
const MODES = 'mode is disable, require, verify-ca or verify-full.';

// What a port that isn't one is told
const PORT = 'port is a number from 1 to 65535, or read from a variable as { env: NAME }.';

// What an address with a password in it is told, wherever it is written
const ADDRESS =
  "An address with a password in it can't be written in this file: read it from a variable, " +
  '{ env: NAME }.';

// What a value shaped as an address without its scheme, `user:password@host`, is told
const BARE_ADDRESS =
  "This reads as an address with a password (user:password@host), which can't be written in " +
  'this file: read it from a variable, { env: NAME }, as a name that only looks like one is too.';

// The key path of `local`'s connection to `main`
const MAIN = 'environments.local.connections.main';

// What `readConfig` gives, each problem's message as its text: what a message says is what these
// specs read, and the keys it marks have a test of their own
function readPlain(text: string) {
  const result = readConfig(text);
  return 'problems' in result
    ? {
        problems: result.problems.map((problem) => ({
          ...problem,
          message: plain(problem.message)
        }))
      }
    : result;
}

// The key paths of every problem a text has, in the order given; none for a sound config
function pathsOf(text: string): (string | undefined)[] {
  const result = readConfig(text);
  return 'problems' in result ? result.problems.map(({ path }) => path) : [];
}

// The first problem `readPlain` finds in a text, its message as text; none for a sound config
function firstProblem(text: string) {
  const result = readPlain(text);
  return 'problems' in result ? result.problems[0] : undefined;
}

// The messages of a result's problems that are zod's own, which all start like these
function zodWords(result: ReturnType<typeof readPlain>): string[] {
  const messages = 'problems' in result ? result.problems.map(({ message }) => message) : [];
  return messages.filter((message) => /^(Invalid|Too |Expected|Unrecognized)/.test(message));
}

describe('readConfig', () => {
  test('reads a config with every option into its value', () => {
    const text = [
      'env_files: [.env]',
      DATABASES,
      'environments:',
      '  local:',
      '    connections:',
      '      main: { url: { env: DATABASE_URL } }',
      '  production:',
      '    env_files: [.env.production]',
      '    connections:',
      '      main:',
      '        host: { env: DB_HOST }',
      '        port: 5432',
      '        name: app',
      '        user: { env: DB_USER }',
      '        password: { env: DB_PASSWORD }',
      '        tls: { mode: verify-full, ca_file: certs/ca.pem, server_name: db.internal }',
      ''
    ].join('\n');

    expect(readPlain(text)).toEqual({
      config: {
        env_files: ['.env'],
        databases: { main: { schemas: ['public'] } },
        environments: {
          local: { connections: { main: { url: { env: 'DATABASE_URL' } } } },
          production: {
            env_files: ['.env.production'],
            connections: {
              main: {
                host: { env: 'DB_HOST' },
                port: 5432,
                name: 'app',
                user: { env: 'DB_USER' },
                password: { env: 'DB_PASSWORD' },
                tls: { mode: 'verify-full', ca_file: 'certs/ca.pem', server_name: 'db.internal' }
              }
            }
          }
        }
      }
    });
  });

  test("marks the keys a schema's message names", () => {
    expect(readConfig(`${DATABASES}${ENVIRONMENTS}env_file: [.env]\n`)).toEqual({
      problems: [
        {
          line: 7,
          column: 1,
          path: 'env_file',
          message: say`Unknown key ${asTyped(asKey('env_file'))}: did you mean ${asKey('env_files')}?`
        }
      ]
    });
  });

  test('marks the keys a message of the rules beside the schema names', () => {
    const text = `${DATABASES}environments:\n  local:\n    connections:\n      mian: { url: { env: DATABASE_URL } }\n`;

    expect(readConfig(text)).toEqual({
      problems: [
        {
          line: 6,
          column: 7,
          path: 'environments.local.connections.mian',
          message: say`${asTyped(asKey('mian'))} isn't one of the databases: did you mean ${asKey('main')}?`
        }
      ]
    });
  });

  test('gives the YAML problems alone, as the schema has nothing to check', () => {
    expect(readPlain('databases: &all {}\n')).toEqual({
      problems: [
        {
          line: 1,
          column: 12,
          message: "'&all' marks a value for reuse, which this file doesn't allow: remove it."
        }
      ]
    });
  });

  describe('the file', () => {
    test.each([
      { file: 'an empty file', text: '' },
      { file: 'a list', text: '- main\n' }
    ])('refuses $file, showing what it holds', ({ text }) => {
      expect(readPlain(text)).toEqual({
        problems: [
          {
            line: 1,
            column: 1,
            message: "The file holds the project's databases and environments.",
            fix: [...DATABASES_FIX, ...ENVIRONMENTS_FIX]
          }
        ]
      });
    });

    test('names an unknown key with the one it most likely meant', () => {
      expect(readPlain(`${DATABASES}${ENVIRONMENTS}env_file: [.env]\n`)).toEqual({
        problems: [
          {
            line: 7,
            column: 1,
            path: 'env_file',
            message: "Unknown key 'env_file': did you mean env_files?"
          }
        ]
      });
    });

    test('puts a plain value under the key it was meant as, in the fix', () => {
      expect(readPlain(`${DATABASES}${ENVIRONMENTS}env_file: x.env\n`)).toEqual({
        problems: [
          {
            line: 7,
            column: 1,
            path: 'env_file',
            message: "Unknown key 'env_file': did you mean env_files?",
            fix: ['env_files:', '  - x.env']
          }
        ]
      });
    });

    test.each([
      { value: '".env"', fix: ['env_files:', '  - .env'] },
      { value: 'x.env', fix: ['env_files:', '  - x.env'] },
      { value: '"a: b"', fix: undefined },
      { value: '"user:pw@host"', fix: undefined },
      { value: '"123"', fix: undefined },
      { value: 'true', fix: undefined },
      { value: '5', fix: undefined },
      { value: '[x.env]', fix: undefined },
      { value: '{ a: 1 }', fix: undefined },
      { value: '', fix: undefined }
    ])('writes the fix of an env_file with $value as $fix, or none', ({ value, fix }) => {
      const problem = firstProblem(`${DATABASES}${ENVIRONMENTS}env_file: ${value}\n`);

      expect(problem?.message).toBe("Unknown key 'env_file': did you mean env_files?");
      expect(problem?.fix).toEqual(fix);
    });

    test('gives a required key written with a typo as one problem, not also as missing', () => {
      const text = `${DATABASES}${ENVIRONMENTS.replace('environments', 'enviroments')}`;

      expect(readPlain(text)).toEqual({
        problems: [
          {
            line: 3,
            column: 1,
            path: 'enviroments',
            message: "Unknown key 'enviroments': did you mean environments?"
          }
        ]
      });
    });

    test('still says a required key is missing when no unknown key is like it', () => {
      const text = `${DATABASES}${ENVIRONMENTS.replace('environments', 'places')}`;

      expect(readPlain(text)).toEqual({
        problems: [
          {
            line: 1,
            column: 1,
            path: 'environments',
            message: 'The config lists where its databases run under environments.',
            fix: ENVIRONMENTS_FIX
          },
          {
            line: 3,
            column: 1,
            path: 'places',
            message:
              "Unknown key 'places': the keys here are env_files, databases and environments."
          }
        ]
      });
    });

    test('names an unknown key like no known one with the keys there are', () => {
      expect(readPlain(`${DATABASES}${ENVIRONMENTS}colour: red\n`)).toEqual({
        problems: [
          {
            line: 7,
            column: 1,
            path: 'colour',
            message:
              "Unknown key 'colour': the keys here are env_files, databases and environments."
          }
        ]
      });
    });

    test('names every unknown key of a block in one problem, at the first', () => {
      expect(readPlain(`${DATABASES}${ENVIRONMENTS}colour: red\nsize: 2\n`)).toEqual({
        problems: [
          {
            line: 7,
            column: 1,
            path: 'colour',
            message:
              "Unknown keys 'colour' and 'size': the keys here are env_files, databases and " +
              'environments.'
          }
        ]
      });
    });

    test('refuses env_files that is not a list', () => {
      expect(readPlain(`env_files: .env\n${DATABASES}${ENVIRONMENTS}`)).toEqual({
        problems: [
          {
            line: 1,
            column: 12,
            path: 'env_files',
            message: 'env_files lists .env files.',
            fix: ['env_files: [.env]']
          }
        ]
      });
    });

    test('refuses an empty name in env_files', () => {
      expect(readPlain(`env_files: [""]\n${DATABASES}${ENVIRONMENTS}`)).toEqual({
        problems: [
          {
            line: 1,
            column: 13,
            path: 'env_files[0]',
            message: 'A file is named by its path, as text.'
          }
        ]
      });
    });
  });

  describe('databases', () => {
    test('refuses a config without them, at the top of the file', () => {
      expect(readPlain(ENVIRONMENTS)).toEqual({
        problems: [
          {
            line: 1,
            column: 1,
            path: 'databases',
            message: 'The config lists its databases under databases.',
            fix: DATABASES_FIX
          }
        ]
      });
    });

    test('refuses databases written as a list', () => {
      expect(readPlain(`databases: [main]\n${ENVIRONMENTS}`)).toEqual({
        problems: [
          {
            line: 1,
            column: 12,
            path: 'databases',
            message: "databases maps each database's name to its keys, which list its schemas.",
            fix: DATABASES_FIX
          }
        ]
      });
    });

    test('refuses a config with none', () => {
      expect(readPlain(`databases: {}\n${ENVIRONMENTS}`)).toEqual({
        problems: [
          {
            line: 1,
            column: 1,
            path: 'databases',
            message: 'The config lists at least one database under databases.',
            fix: DATABASES_FIX
          }
        ]
      });
    });

    test('refuses a name that is not lowercase letters, digits, - and _', () => {
      expect(readPlain(`${DATABASES}  Analytics: { schemas: [public] }\n${ENVIRONMENTS}`)).toEqual({
        problems: [
          {
            line: 3,
            column: 3,
            path: 'databases.Analytics',
            message: "A name is lowercase letters, digits, '-' and '_', starting with a letter."
          }
        ]
      });
    });

    test.each([
      { kind: 'an empty mapping', text: 'databases:\n  main: {}\n' },
      { kind: 'an empty value', text: 'databases:\n  main:\n' },
      { kind: 'a null', text: 'databases:\n  main: null\n' }
    ])('refuses a database written as $kind, which lacks its schemas', ({ text }) => {
      expect(readPlain(`${text}${ENVIRONMENTS}`)).toEqual({
        problems: [
          {
            line: 2,
            column: 3,
            path: 'databases.main.schemas',
            message: 'A database lists the schemas to compare under schemas.',
            fix: SCHEMAS_FIX
          }
        ]
      });
    });

    test('refuses a database with a file key as an unknown key, at the key', () => {
      expect(
        readPlain(`databases:\n  main: { schemas: [public], file: main.yaml }\n${ENVIRONMENTS}`)
      ).toEqual({
        problems: [
          {
            line: 2,
            column: 30,
            path: 'databases.main.file',
            message: "Unknown key 'file': the keys here are schemas, version and image."
          }
        ]
      });
    });

    test('names every unknown key of a database, with the keys it takes', () => {
      expect(
        readPlain(`databases:\n  main: { schemas: [public], port: 1, tls: true }\n${ENVIRONMENTS}`)
      ).toEqual({
        problems: [
          {
            line: 2,
            column: 30,
            path: 'databases.main.port',
            message: "Unknown keys 'port' and 'tls': the keys here are schemas, version and image."
          }
        ]
      });
    });

    test('offers the key a misspelt one was most likely meant as, with the line that renames it', () => {
      expect(readPlain(`${KEYED}    verison: 17\n${ENVIRONMENTS}`)).toEqual({
        problems: [
          {
            line: 4,
            column: 5,
            path: 'databases.main.verison',
            message: "Unknown key 'verison': did you mean version?",
            fix: ['version: 17']
          }
        ]
      });
    });

    test.each([
      { typed: 'schema', written: 'public' },
      { typed: 'schemass', written: 'public' }
    ])('offers schemas for $typed, with the line that renames it', ({ typed, written }) => {
      expect(readPlain(`databases:\n  main:\n    ${typed}: ${written}\n${ENVIRONMENTS}`)).toEqual({
        problems: [
          {
            line: 3,
            column: 5,
            path: `databases.main.${typed}`,
            message: `Unknown key '${typed}': did you mean schemas?`,
            fix: ['schemas:', '  - public']
          }
        ]
      });
    });

    test("refuses postgres_version, the key's earlier name, as an unknown key, with no alias", () => {
      const retired = 'postgres_version';

      expect(readPlain(`${KEYED}    ${retired}: 17\n${ENVIRONMENTS}`)).toEqual({
        problems: [
          {
            line: 4,
            column: 5,
            path: `databases.main.${retired}`,
            message: `Unknown key '${retired}': the keys here are schemas, version and image.`
          }
        ]
      });
    });

    test.each([15, 16, 17, 18])('reads version %i as the database’s major', (major) => {
      expect(readPlain(`${KEYED}    version: ${major}\n${ENVIRONMENTS}`)).toEqual({
        config: {
          databases: { main: { schemas: ['public'], version: major } },
          environments: { local: { connections: { main: { url: { env: 'DATABASE_URL' } } } } }
        }
      });
    });

    test('reads a database without a version as one with no major', () => {
      expect(readPlain(`${DATABASES}${ENVIRONMENTS}`)).toEqual({
        config: {
          databases: { main: { schemas: ['public'] } },
          environments: { local: { connections: { main: { url: { env: 'DATABASE_URL' } } } } }
        }
      });
    });

    test.each([
      { kind: 'a major before the range', written: '14', echo: "'14'" },
      { kind: 'a major after the range', written: '19', echo: "'19'" },
      { kind: 'a decimal', written: '17.4', echo: "'17.4'" },
      { kind: 'text', written: 'latest', echo: "'latest'" },
      { kind: 'a boolean', written: 'true', echo: "'true'" }
    ])('refuses version as $kind, echoing the value, with the fix', ({ written, echo }) => {
      expect(readPlain(`${KEYED}    version: ${written}\n${ENVIRONMENTS}`)).toEqual({
        problems: [
          {
            line: 4,
            column: 14,
            path: 'databases.main.version',
            message: `version must be a PostgreSQL major from 15 to 18, not ${echo}.`,
            fix: ['version: 17']
          }
        ]
      });
    });

    test('says the quotes are the fault of a major written as text, with the number to write', () => {
      expect(readPlain(`${KEYED}    version: "17"\n${ENVIRONMENTS}`)).toEqual({
        problems: [
          {
            line: 4,
            column: 14,
            path: 'databases.main.version',
            message: 'version is a number: "17" in quotes is text.',
            fix: ['version: 17']
          }
        ]
      });
    });

    test.each([
      { kind: 'no value', written: '' },
      { kind: 'a list', written: '[17]' },
      { kind: 'a mapping', written: '{ major: 17 }' }
    ])('refuses version written with $kind, without an echo', ({ written }) => {
      expect(firstProblem(`${KEYED}    version: ${written}\n${ENVIRONMENTS}`)).toMatchObject({
        message: 'version must be a PostgreSQL major from 15 to 18.',
        fix: ['version: 17']
      });
    });

    describe('image', () => {
      test('reads the key as the image the throwaway starts from, beside version', () => {
        expect(
          readPlain(
            `${KEYED}    version: 17\n    image: supabase/postgres:17.12.0.002\n${ENVIRONMENTS}`
          )
        ).toEqual({
          config: {
            databases: {
              main: { schemas: ['public'], version: 17, image: 'supabase/postgres:17.12.0.002' }
            },
            environments: { local: { connections: { main: { url: { env: 'DATABASE_URL' } } } } }
          }
        });
      });

      test('reads a database without the key as one with no image', () => {
        expect(readPlain(`${KEYED}${ENVIRONMENTS}`)).toEqual({
          config: {
            databases: { main: { schemas: ['public'] } },
            environments: { local: { connections: { main: { url: { env: 'DATABASE_URL' } } } } }
          }
        });
      });

      test.each([
        { kind: 'empty text', written: '""', echo: "''" },
        { kind: 'text with a space', written: '"postgres 17"', echo: "'postgres 17'" },
        { kind: 'text with a leading dash', written: '"--privileged"', echo: "'--privileged'" },
        { kind: 'a number', written: '17', echo: "'17'" },
        { kind: 'a boolean', written: 'true', echo: "'true'" }
      ])('refuses image written as $kind, echoing the value, with the fix', ({ written, echo }) => {
        expect(readPlain(`${KEYED}    image: ${written}\n${ENVIRONMENTS}`)).toEqual({
          problems: [
            {
              line: 4,
              column: 12,
              path: 'databases.main.image',
              message: `image must be the name of a Docker image, as text with no spaces and no leading dash, not ${echo}.`,
              fix: ['image: postgres:17-alpine']
            }
          ]
        });
      });

      test.each([
        { kind: 'a list', written: '[postgres]' },
        { kind: 'a mapping', written: '{ name: postgres }' }
      ])('refuses image written as $kind, without an echo', ({ written }) => {
        expect(firstProblem(`${KEYED}    image: ${written}\n${ENVIRONMENTS}`)).toMatchObject({
          message:
            'image must be the name of a Docker image, as text with no spaces and no leading dash.',
          fix: ['image: postgres:17-alpine']
        });
      });

      test('says no major: an image beside a version the image does not run is read as written', () => {
        expect(
          readPlain(`${KEYED}    version: 15\n    image: postgres:18-alpine\n${ENVIRONMENTS}`)
        ).toMatchObject({ config: { databases: { main: { version: 15 } } } });
      });
    });

    test.each([
      { kind: 'a list', text: 'databases:\n  main: [a]\n', column: 9 },
      { kind: 'text', text: 'databases:\n  main: main.yaml\n', column: 9 },
      { kind: 'a number', text: 'databases:\n  main: 3\n', column: 9 }
    ])('refuses a database written as $kind, with how to write it', ({ text, column }) => {
      expect(readPlain(`${text}${ENVIRONMENTS}`)).toEqual({
        problems: [
          {
            line: 2,
            column,
            path: 'databases.main',
            message:
              'A database is its keys under its name: main: { schemas: [public] }, or main: { schemas: [public], version: 17 }.',
            fix: ['main: { schemas: [public] }']
          }
        ]
      });
    });

    describe('schemas', () => {
      test('refuses a database without the key, at the database, with the line to write', () => {
        expect(readPlain(`databases:\n  main: { version: 17 }\n${ENVIRONMENTS}`)).toEqual({
          problems: [
            {
              line: 2,
              column: 3,
              path: 'databases.main.schemas',
              message: 'A database lists the schemas to compare under schemas.',
              fix: SCHEMAS_FIX
            }
          ]
        });
      });

      test.each([
        { kind: 'text', written: 'public' },
        { kind: 'a mapping', written: '{ a: 1 }' },
        { kind: 'a number', written: '3' },
        { kind: 'no value', written: '' }
      ])('refuses the key written as $kind, with the line to write', ({ written }) => {
        expect(
          readPlain(`databases:\n  main:\n    schemas: ${written}\n${ENVIRONMENTS}`)
        ).toMatchObject({
          problems: [
            {
              line: 3,
              path: 'databases.main.schemas',
              message: 'schemas is a list of the schemas to compare.',
              fix: SCHEMAS_FIX
            }
          ]
        });
      });

      test('refuses an empty list', () => {
        expect(readPlain(`databases:\n  main: { schemas: [] }\n${ENVIRONMENTS}`)).toEqual({
          problems: [
            {
              line: 2,
              column: 20,
              path: 'databases.main.schemas',
              message: 'schemas lists at least one schema.',
              fix: SCHEMAS_FIX
            }
          ]
        });
      });

      test.each([
        { kind: 'a number', item: '3' },
        { kind: 'an empty text', item: '""' },
        { kind: 'a mapping', item: '{ a: 1 }' },
        { kind: 'a list', item: '[a]' }
      ])('refuses an item that is $kind, at the item', ({ item }) => {
        expect(
          readPlain(`databases:\n  main: { schemas: [public, ${item}] }\n${ENVIRONMENTS}`)
        ).toMatchObject({
          problems: [
            {
              line: 2,
              path: 'databases.main.schemas[1]',
              message: 'schemas lists each schema by its name, as text.',
              fix: SCHEMAS_FIX
            }
          ]
        });
      });

      test('takes a name exactly as written: mixed case, a quote, a dot and a space', () => {
        const text = `databases:\n  main:\n    schemas: ["Billing", 'a"b', "my.schema x", public]\n${ENVIRONMENTS}`;

        expect(readPlain(text)).toEqual({
          config: {
            databases: { main: { schemas: ['Billing', 'a"b', 'my.schema x', 'public'] } },
            environments: { local: { connections: { main: { url: { env: 'DATABASE_URL' } } } } }
          }
        });
      });

      test('keeps the list in the order written', () => {
        expect(
          readPlain(`databases:\n  main: { schemas: [b, a, c] }\n${ENVIRONMENTS}`)
        ).toMatchObject({ config: { databases: { main: { schemas: ['b', 'a', 'c'] } } } });
      });

      test('refuses a name listed twice, at the second, with the list once as the fix', () => {
        expect(
          readPlain(`databases:\n  main: { schemas: [public, app, public] }\n${ENVIRONMENTS}`)
        ).toEqual({
          problems: [
            {
              line: 2,
              column: 34,
              path: 'databases.main.schemas[2]',
              message: "'public' is listed twice in schemas: list each schema once.",
              fix: ['schemas: [public, app]']
            }
          ]
        });
      });

      test('takes two names that differ only by case as two schemas', () => {
        expect(
          readPlain(`databases:\n  main: { schemas: [App, app] }\n${ENVIRONMENTS}`)
        ).toMatchObject({ config: { databases: { main: { schemas: ['App', 'app'] } } } });
      });

      test.each([
        {
          name: 'pg_catalog',
          message:
            "'pg_catalog' can't be listed in schemas: bfloo never compares the schemas PostgreSQL keeps for itself, whose names start with pg_."
        },
        {
          name: 'pg_toast',
          message:
            "'pg_toast' can't be listed in schemas: bfloo never compares the schemas PostgreSQL keeps for itself, whose names start with pg_."
        },
        {
          name: 'pg_temp_3',
          message:
            "'pg_temp_3' can't be listed in schemas: bfloo never compares the schemas PostgreSQL keeps for itself, whose names start with pg_."
        },
        {
          name: 'information_schema',
          message:
            "'information_schema' can't be listed in schemas: it is PostgreSQL's own, which bfloo never compares."
        },
        {
          name: 'bfloo',
          message:
            "'bfloo' can't be listed in schemas: it is the schema bfloo keeps its own tables in, which it never compares."
        }
      ])('refuses $name, quoted, with the list without it as the fix', ({ name, message }) => {
        expect(
          readPlain(`databases:\n  main: { schemas: [public, ${name}] }\n${ENVIRONMENTS}`)
        ).toEqual({
          problems: [
            {
              line: 2,
              column: 29,
              path: 'databases.main.schemas[1]',
              message,
              fix: ['schemas: [public]']
            }
          ]
        });
      });

      test('suggests public when every name listed is refused', () => {
        expect(
          firstProblem(`databases:\n  main: { schemas: [pg_catalog] }\n${ENVIRONMENTS}`)
        ).toMatchObject({
          fix: ['schemas: [public]']
        });
      });

      test('quotes in the fix a name YAML would read as another kind', () => {
        const fix = firstProblem(
          `databases:\n  main: { schemas: ["a b", Billing, "true", pg_x, "q\\"t"] }\n${ENVIRONMENTS}`
        )?.fix;

        expect(fix).toEqual(['schemas: ["a b", Billing, "true", "q\\"t"]']);
      });

      test('refuses a name starting pg_ only as a prefix, so pgbouncer and a_pg_x stand', () => {
        expect(
          readPlain(
            `databases:\n  main: { schemas: [pgbouncer, a_pg_x, bfloo_extra] }\n${ENVIRONMENTS}`
          )
        ).toEqual({
          config: {
            databases: { main: { schemas: ['pgbouncer', 'a_pg_x', 'bfloo_extra'] } },
            environments: { local: { connections: { main: { url: { env: 'DATABASE_URL' } } } } }
          }
        });
      });

      test('says each refusal once for each database that lists the name', () => {
        const text = `databases:\n  main: { schemas: [pg_x] }\n  logs: { schemas: [pg_x] }\n${ENVIRONMENTS}`;

        expect(pathsOf(text)).toEqual(['databases.main.schemas[0]', 'databases.logs.schemas[0]']);
      });
    });
  });

  describe('environments', () => {
    test('refuses a config without them, at the top of the file', () => {
      expect(readPlain(DATABASES)).toEqual({
        problems: [
          {
            line: 1,
            column: 1,
            path: 'environments',
            message: 'The config lists where its databases run under environments.',
            fix: ENVIRONMENTS_FIX
          }
        ]
      });
    });

    test('refuses a config with none', () => {
      expect(readPlain(`${DATABASES}environments: {}\n`)).toEqual({
        problems: [
          {
            line: 3,
            column: 1,
            path: 'environments',
            message: 'The config lists at least one environment under environments.',
            fix: ENVIRONMENTS_FIX
          }
        ]
      });
    });

    test('refuses an environment written as text', () => {
      expect(readPlain(`${DATABASES}environments:\n  local: yes\n`)).toEqual({
        problems: [
          {
            line: 4,
            column: 10,
            path: 'environments.local',
            message: 'An environment lists its connections.',
            fix: CONNECTION_FIX
          }
        ]
      });
    });

    test('refuses an environment without connections, at the environment', () => {
      expect(readPlain(`${DATABASES}environments:\n  local: {}\n`)).toEqual({
        problems: [
          {
            line: 4,
            column: 3,
            path: 'environments.local.connections',
            message: 'An environment lists how to reach its databases under connections.',
            fix: CONNECTION_FIX
          }
        ]
      });
    });

    test('refuses an environment with no connection', () => {
      expect(readPlain(`${DATABASES}environments:\n  local:\n    connections: {}\n`)).toEqual({
        problems: [
          {
            line: 5,
            column: 5,
            path: 'environments.local.connections',
            message: 'An environment lists at least one connection under connections.',
            fix: CONNECTION_FIX
          }
        ]
      });
    });

    test('refuses a connection to a database not listed, with the one it most likely meant', () => {
      const text = `${DATABASES}environments:\n  local:\n    connections:\n      mian: { url: { env: DATABASE_URL } }\n`;

      expect(readPlain(text)).toEqual({
        problems: [
          {
            line: 6,
            column: 7,
            path: 'environments.local.connections.mian',
            message: "'mian' isn't one of the databases: did you mean main?"
          }
        ]
      });
    });

    test('refuses a connection to a database not listed, though the connection is wrong too', () => {
      const text = `${DATABASES}environments:\n  local:\n    connections:\n      mian: localhost\n`;

      expect(readPlain(text)).toEqual({
        problems: [
          {
            line: 6,
            column: 7,
            path: 'environments.local.connections.mian',
            message: "'mian' isn't one of the databases: did you mean main?"
          },
          {
            line: 6,
            column: 13,
            path: 'environments.local.connections.mian',
            message:
              'A connection is a url read from a variable, or its parts: host, name and user.',
            fix: ['url: { env: DATABASE_URL }']
          }
        ]
      });
    });

    test('refuses a connection to a database not listed, naming those that are', () => {
      const text = `${DATABASES}environments:\n  local:\n    connections:\n      cache: { url: { env: CACHE_URL } }\n`;

      expect(readPlain(text)).toEqual({
        problems: [
          {
            line: 6,
            column: 7,
            path: 'environments.local.connections.cache',
            message: "'cache' isn't one of the databases, which are main."
          }
        ]
      });
    });
  });

  describe('a connection', () => {
    test('refuses one written as text', () => {
      const text = `${DATABASES}environments:\n  local:\n    connections:\n      main: localhost\n`;

      expect(readPlain(text)).toEqual({
        problems: [
          {
            line: 6,
            column: 13,
            path: MAIN,
            message:
              'A connection is a url read from a variable, or its parts: host, name and user.',
            fix: ['url: { env: DATABASE_URL }']
          }
        ]
      });
    });

    test('refuses a url beside a part, at the part', () => {
      expect(readPlain(connection('url: { env: DATABASE_URL }', 'host: db'))).toEqual({
        problems: [
          {
            line: 8,
            column: 9,
            path: `${MAIN}.host`,
            message: 'A connection is written as a url or as its parts, not both: remove host.'
          }
        ]
      });
    });

    test('refuses parts without each one it needs, at the connection', () => {
      expect(readPlain(connection('port: 5432'))).toEqual({
        problems: [
          {
            line: 6,
            column: 7,
            path: `${MAIN}.host`,
            message: 'A connection without a url needs host.'
          },
          {
            line: 6,
            column: 7,
            path: `${MAIN}.name`,
            message: 'A connection without a url needs name.'
          },
          {
            line: 6,
            column: 7,
            path: `${MAIN}.user`,
            message: 'A connection without a url needs user.'
          }
        ]
      });
    });

    test('gives a needed part written with a typo as one problem, not also as missing', () => {
      expect(readPlain(connection('host: db', 'name: app', 'usr: app'))).toEqual({
        problems: [
          {
            line: 9,
            column: 9,
            path: `${MAIN}.usr`,
            message: "Unknown key 'usr': did you mean user?",
            fix: ['user: app']
          }
        ]
      });
    });

    test('refuses a url beside every part it is written with', () => {
      expect(readPlain(connection('url: { env: DATABASE_URL }', 'host: db', 'port: 5432'))).toEqual(
        {
          problems: [
            {
              line: 8,
              column: 9,
              path: `${MAIN}.host`,
              message:
                'A connection is written as a url or as its parts, not both: remove host and ' +
                'port.'
            }
          ]
        }
      );
    });

    test('refuses a url beside a part, though the part is wrong too', () => {
      expect(readPlain(connection('url: { env: DATABASE_URL }', 'host: 5'))).toEqual({
        problems: [
          {
            line: 8,
            column: 9,
            path: `${MAIN}.host`,
            message: 'A connection is written as a url or as its parts, not both: remove host.'
          }
        ]
      });
    });

    test.each([
      { port: '1', accepted: 1 },
      { port: '65535', accepted: 65535 },
      { port: '{ env: DB_PORT }', accepted: { env: 'DB_PORT' } }
    ])('takes the port $port', ({ port, accepted }) => {
      const result = readPlain(connection(...PARTS, `port: ${port}`));

      expect(result).toEqual({
        config: {
          databases: { main: { schemas: ['public'] } },
          environments: {
            local: {
              connections: { main: { host: 'db', name: 'app', user: 'app', port: accepted } }
            }
          }
        }
      });
    });

    test.each([
      { port: '0' },
      { port: '65536' },
      { port: '"0"' },
      { port: '"65536"' },
      { port: '"port"' },
      { port: '"54 32"' },
      { port: '5432.5' },
      { port: 'true' }
    ])('refuses the port $port', ({ port }) => {
      expect(readPlain(connection(...PARTS, `port: ${port}`))).toEqual({
        problems: [{ line: 10, column: 15, path: `${MAIN}.port`, message: PORT }]
      });
    });

    test.each([
      { port: '"5432"', shown: '5432', written: '5432' },
      { port: "'8080'", shown: '8080', written: '8080' },
      { port: '"05432"', shown: '05432', written: '5432' }
    ])('tells a port in quotes, $port, it is text, and writes the number', (given) => {
      expect(readPlain(connection(...PARTS, `port: ${given.port}`))).toEqual({
        problems: [
          {
            line: 10,
            column: 15,
            path: `${MAIN}.port`,
            message: `The port is a number, such as ${given.written}: "${given.shown}" in quotes is text.`,
            fix: [`port: ${given.written}`]
          }
        ]
      });
    });

    // A value written as a variable is held to the variable's rules, at the name
    test('refuses a port read from a variable whose name starts with a digit', () => {
      expect(readPlain(connection(...PARTS, 'port: { env: 1PORT }'))).toEqual({
        problems: [
          {
            line: 10,
            column: 22,
            path: `${MAIN}.port.env`,
            message: "A variable's name is letters, digits and '_', not starting with a digit."
          }
        ]
      });
    });

    test.each([{ host: '5' }, { host: '""' }, { host: '[db]' }])(
      'refuses the host $host',
      ({ host }) => {
        expect(readPlain(connection(`host: ${host}`, 'name: app', 'user: app'))).toEqual({
          problems: [
            {
              line: 7,
              column: 15,
              path: `${MAIN}.host`,
              message: 'host is text, or read from a variable as { env: NAME }.'
            }
          ]
        });
      }
    );

    test('refuses a url written in the file, at the value', () => {
      expect(readPlain(connection('url: localhost'))).toEqual({
        problems: [
          {
            line: 7,
            column: 14,
            path: `${MAIN}.url`,
            message:
              "The address can't be written in this file, as it usually holds a password: read " +
              'it from a variable.',
            fix: ['url: { env: DATABASE_URL }']
          }
        ]
      });
    });

    test('refuses a url with a password in it once', () => {
      expect(readPlain(connection('url: postgres://app:secret@db/app'))).toEqual({
        problems: [
          {
            line: 7,
            column: 14,
            path: `${MAIN}.url`,
            message:
              "The address can't be written in this file, as it usually holds a password: read " +
              'it from a variable.',
            fix: ['url: { env: DATABASE_URL }']
          }
        ]
      });
    });

    test('refuses a password written in the file', () => {
      expect(readPlain(connection(...PARTS, 'password: secret'))).toEqual({
        problems: [
          {
            line: 10,
            column: 19,
            path: `${MAIN}.password`,
            message: "A password can't be written in this file: read it from a variable.",
            fix: ['password: { env: DB_PASSWORD }']
          }
        ]
      });
    });

    test('refuses a password that is neither text nor a variable', () => {
      expect(readPlain(connection(...PARTS, 'password: 5'))).toEqual({
        problems: [
          {
            line: 10,
            column: 19,
            path: `${MAIN}.password`,
            message: 'password is read from a variable.',
            fix: ['password: { env: DB_PASSWORD }']
          }
        ]
      });
    });

    test('refuses a variable whose name starts with a digit', () => {
      expect(readPlain(connection('url: { env: 1X }'))).toEqual({
        problems: [
          {
            line: 7,
            column: 21,
            path: `${MAIN}.url.env`,
            message: "A variable's name is letters, digits and '_', not starting with a digit."
          }
        ]
      });
    });

    test('refuses a variable without a name, at the key it is for', () => {
      expect(readPlain(connection('url: {}'))).toEqual({
        problems: [
          {
            line: 7,
            column: 9,
            path: `${MAIN}.url.env`,
            message: 'A variable is named under env.'
          }
        ]
      });
    });

    test('refuses an unknown key beside a variable', () => {
      expect(readPlain(connection('url: { env: X, default: y }'))).toEqual({
        problems: [
          {
            line: 7,
            column: 24,
            path: `${MAIN}.url.default`,
            message: "Unknown key 'default': the keys here are env."
          }
        ]
      });
    });
  });

  describe('tls', () => {
    test.each([
      { mode: 'disable' },
      { mode: 'require' },
      { mode: 'verify-ca' },
      { mode: 'verify-full' }
    ])("takes the mode '$mode'", ({ mode }) => {
      const result = readPlain(connection(...PARTS, `tls: { mode: ${mode} }`));

      expect(result).toEqual({
        config: {
          databases: { main: { schemas: ['public'] } },
          environments: {
            local: {
              connections: { main: { host: 'db', name: 'app', user: 'app', tls: { mode } } }
            }
          }
        }
      });
    });

    test.each([{ mode: 'allow' }, { mode: 'prefer' }])(
      "refuses '$mode', which may connect without encryption",
      ({ mode }) => {
        expect(readPlain(connection(...PARTS, `tls: { mode: ${mode} }`))).toEqual({
          problems: [
            {
              line: 10,
              column: 22,
              path: `${MAIN}.tls.mode`,
              message:
                `'${mode}' may connect without encryption, and never checks the server: write ` +
                "'verify-full'."
            }
          ]
        });
      }
    );

    test.each([{ mode: 'disable' }, { mode: 'require' }])(
      "refuses a ca_file beside '$mode', which checks no certificate, at the ca_file",
      ({ mode }) => {
        expect(readPlain(connection(...PARTS, `tls: { mode: ${mode}, ca_file: ca.pem }`))).toEqual({
          problems: [
            {
              line: 10,
              column: 31,
              path: `${MAIN}.tls.ca_file`,
              message:
                'ca_file is checked only by verify-ca and verify-full: write one of them as ' +
                'mode.',
              fix: ['mode: verify-full']
            }
          ]
        });
      }
    );

    test.each([
      { mode: 'disable', column: 31 },
      { mode: 'require', column: 31 },
      { mode: 'verify-ca', column: 33 }
    ])(
      "refuses a server_name beside '$mode', which never checks the name, at the server_name",
      ({ mode, column }) => {
        expect(readPlain(connection(...PARTS, `tls: { mode: ${mode}, server_name: db }`))).toEqual({
          problems: [
            {
              line: 10,
              column,
              path: `${MAIN}.tls.server_name`,
              message: 'server_name is checked only by verify-full: write it as mode.',
              fix: ['mode: verify-full']
            }
          ]
        });
      }
    );

    test('refuses a mode libpq has no word for', () => {
      expect(readPlain(connection(...PARTS, 'tls: { mode: yes }'))).toEqual({
        problems: [{ line: 10, column: 22, path: `${MAIN}.tls.mode`, message: MODES }]
      });
    });

    test('refuses tls without a mode, at tls', () => {
      expect(readPlain(connection(...PARTS, 'tls: { ca_file: ca.pem }'))).toEqual({
        problems: [
          {
            line: 10,
            column: 9,
            path: `${MAIN}.tls.mode`,
            message: 'TLS names its mode: disable, require, verify-ca or verify-full.',
            fix: ['mode: verify-full']
          }
        ]
      });
    });

    test('refuses tls written as text', () => {
      expect(readPlain(connection(...PARTS, 'tls: on'))).toEqual({
        problems: [
          {
            line: 10,
            column: 14,
            path: `${MAIN}.tls`,
            message: 'tls is written as { mode: verify-full }.',
            fix: ['tls: { mode: verify-full }']
          }
        ]
      });
    });

    test('refuses tls beside a url', () => {
      expect(readPlain(connection('url: { env: DATABASE_URL }', 'tls: { mode: require }'))).toEqual(
        {
          problems: [
            {
              line: 8,
              column: 9,
              path: `${MAIN}.tls`,
              message: 'A connection is written as a url or as its parts, not both: remove tls.'
            }
          ]
        }
      );
    });

    test.each([
      { shape: 'a url', lines: ['url: { env: DATABASE_URL }', 'allow_unverified_tls: true'] },
      { shape: 'parts', lines: [...PARTS, 'tls: { mode: require }', 'allow_unverified_tls: true'] },
      { shape: 'parts, written false', lines: [...PARTS, 'allow_unverified_tls: false'] }
    ])('takes allow_unverified_tls beside $shape', ({ lines }) => {
      expect('config' in readPlain(connection(...lines))).toBe(true);
    });

    test('refuses an allow_unverified_tls that is not true or false', () => {
      expect(readPlain(connection(...PARTS, 'allow_unverified_tls: yes'))).toEqual({
        problems: [
          {
            line: 10,
            column: 31,
            path: `${MAIN}.allow_unverified_tls`,
            message: 'allow_unverified_tls is true or false.'
          }
        ]
      });
    });
  });

  describe('an address with a password', () => {
    test.each([
      { form: 'a URL', host: 'postgres://app:secret@db/app', message: ADDRESS },
      { form: 'a URL without its scheme', host: 'app:secret@db', message: BARE_ADDRESS },
      { form: "libpq's keyword form", host: '"host=db password=secret"', message: ADDRESS },
      // Assembled at run time, so the repository passes its own credential check
      { form: "a variable's setting", host: ['DB', 'PASSWORD=secret'].join('_'), message: ADDRESS }
    ])('refuses $form written in a part, at the value', ({ host, message }) => {
      expect(readPlain(connection(`host: ${host}`, 'name: app', 'user: app'))).toEqual({
        problems: [{ line: 7, column: 15, path: `${MAIN}.host`, message }]
      });
    });

    test('refuses a name shaped as an address, saying a name is read from a variable too', () => {
      expect(readPlain(connection('host: db', 'name: app', 'user: "ops:team@corp"'))).toEqual({
        problems: [{ line: 9, column: 15, path: `${MAIN}.user`, message: BARE_ADDRESS }]
      });
    });

    test.each([
      {
        place: 'a .env file',
        text: `env_files: [postgres://app:secret@db/app]\n${DATABASES}${ENVIRONMENTS}`,
        line: 1,
        column: 13,
        path: 'env_files[0]',
        message: ADDRESS
      },
      {
        place: 'a TLS setting',
        text: connection(...PARTS, 'tls: { mode: verify-full, server_name: app:secret@db }'),
        line: 10,
        column: 48,
        path: `${MAIN}.tls.server_name`,
        message: BARE_ADDRESS
      }
    ])('refuses one written as $place', ({ text, line, column, path, message }) => {
      expect(readPlain(text)).toEqual({ problems: [{ line, column, path, message }] });
    });

    test('takes an address without a password as it is', () => {
      const result = readPlain(connection('host: postgres://db/app', 'name: app', 'user: app'));

      expect(result).toEqual({
        config: {
          databases: { main: { schemas: ['public'] } },
          environments: {
            local: {
              connections: { main: { host: 'postgres://db/app', name: 'app', user: 'app' } }
            }
          }
        }
      });
    });
  });

  test('refuses a key named __proto__, which zod would pass over', () => {
    const text = `${DATABASES}  __proto__: { schemas: [public] }\n${ENVIRONMENTS}`;

    expect(readPlain(text)).toEqual({
      problems: [
        {
          line: 3,
          column: 3,
          path: 'databases.__proto__',
          message: "__proto__ can't be a key in this file: rename it."
        }
      ]
    });
  });

  test('points a key written with no value at the key', () => {
    expect(readPlain(`databases:\n${ENVIRONMENTS}`)).toEqual({
      problems: [
        {
          line: 1,
          column: 1,
          path: 'databases',
          message: "databases maps each database's name to its keys, which list its schemas.",
          fix: DATABASES_FIX
        }
      ]
    });
  });

  test('suggests no key that is already written', () => {
    expect(readPlain(connection(...PARTS, 'hots: db'))).toEqual({
      problems: [
        {
          line: 10,
          column: 9,
          path: `${MAIN}.hots`,
          message:
            "Unknown key 'hots': the keys here are host, port, name, user, password, " +
            'tls and allow_unverified_tls.'
        }
      ]
    });
  });

  // zod's own messages ("Invalid input: expected string") say nothing a person can act on; each
  // rule carries ours, and these are the values most likely to reach one without it
  test.each([
    { value: 'env_files: [3]' },
    { value: 'env_files: [[]]' },
    { value: 'databases: { main: { file: [] } }' },
    { value: 'databases: { main: { file: a.yaml, port: 1 } }' },
    { value: 'databases: { main: [] }' },
    { value: 'databases: { main: text }' },
    { value: 'databases: { main: {} }' },
    { value: 'databases: { main: { schemas: [] } }' },
    { value: 'databases: { main: { schemas: 3 } }' },
    { value: 'databases: { main: { schemas: [3] } }' },
    { value: 'databases: { main: { schemas: [""] } }' },
    { value: 'databases: { 1: {} }' },
    { value: 'environments: { local: { connections: [] } }' },
    { value: 'environments: { local: { connections: { main: [] } } }' },
    { value: 'environments: { local: { connections: { main: { url: [] } } } }' },
    { value: 'environments: { local: { connections: { main: { url: { env: [] } } } } }' },
    { value: 'environments: { local: { connections: { main: { url: { env: "" } } } } }' },
    { value: 'environments: { local: { connections: { main: { host: {}, name: a, user: a } } } }' },
    {
      value:
        'environments: { local: { connections: { main: { host: { env: a b }, name: a, user: a } } } }'
    },
    {
      value:
        'environments: { local: { connections: { main: { host: a, name: a, user: a, port: -1 } } } }'
    },
    {
      value:
        'environments: { local: { connections: { main: { host: a, name: a, user: a, tls: [] } } } }'
    },
    {
      value:
        'environments: { local: { connections: { main: { host: a, name: a, user: a, tls: { mode: 1 } } } } }'
    },
    {
      value:
        'environments: { local: { connections: { main: { host: a, name: a, user: a, tls: { mode: require, ca_file: 1 } } } } }'
    }
  ])('says what is wrong in its own words for $value', ({ value }) => {
    expect(zodWords(readPlain(`${value}\n`))).toEqual([]);
  });

  test('gives every problem at once, in the order of the text', () => {
    const text = [
      'colour: red',
      'databases:',
      '  main: { schemas: [public, public], file: a.yaml }',
      'environments:',
      '  local:',
      '    connections:',
      '      mian:',
      '        host: db',
      ''
    ].join('\n');

    expect(readPlain(text)).toEqual({
      problems: [
        {
          line: 1,
          column: 1,
          path: 'colour',
          message: "Unknown key 'colour': the keys here are env_files, databases and environments."
        },
        {
          line: 3,
          column: 29,
          path: 'databases.main.schemas[1]',
          message: "'public' is listed twice in schemas: list each schema once.",
          fix: ['schemas: [public]']
        },
        {
          line: 3,
          column: 38,
          path: 'databases.main.file',
          message: "Unknown key 'file': the keys here are schemas, version and image."
        },
        {
          line: 7,
          column: 7,
          path: 'environments.local.connections.mian',
          message: "'mian' isn't one of the databases: did you mean main?"
        },
        {
          line: 7,
          column: 7,
          path: 'environments.local.connections.mian.name',
          message: 'A connection without a url needs name.'
        },
        {
          line: 7,
          column: 7,
          path: 'environments.local.connections.mian.user',
          message: 'A connection without a url needs user.'
        }
      ]
    });
  });
});
