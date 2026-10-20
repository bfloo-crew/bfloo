// `renderEnv`'s report, read whole as a person sees it, and `envJson`'s data, read whole as a script
// does: where each variable comes from, what is known of the files, and never a value

import { describe, expect, test } from 'bun:test';

import { HANG } from '@bfloo/terminal';

import { asPath, asVariable, say } from '../../lib/utils/words.ts';
import { render } from '../../output/terminal.ts';
import type { EnvFile } from '../../variables/env-files.ts';
import { type EnvironmentReport, envJson, renderEnv } from './report.ts';

// A `.env` file that was read and sets nothing
const READ: EnvFile = { found: 'file', values: new Map() };

// The report of `environments`, as a person reads it, every file listed read
function report(environments: EnvironmentReport[], files = new Map<string, EnvFile>()): string {
  return render(renderEnv(environments, files), 0);
}

describe('renderEnv', () => {
  test('shows each variable under its environment, the names lined up, never a value', () => {
    const text = report([
      {
        name: 'local',
        files: ['.env'],
        variables: [
          {
            name: 'DATABASE_URL',
            found: {
              value: 'the-value',
              source: { from: 'file', file: '.env', line: 3, cut: false }
            }
          }
        ]
      },
      {
        name: 'production',
        files: [],
        variables: [{ name: 'DB_HOST', found: { value: 'the-value', source: { from: 'shell' } } }]
      }
    ]);

    expect(text).toBe(
      ['local', '  DATABASE_URL  .env, line 3', 'production', '  DB_HOST       the shell', ''].join(
        '\n'
      )
    );
  });

  test('names the file whose value the shell hides', () => {
    const text = report([
      {
        name: 'production',
        files: ['.env'],
        variables: [
          {
            name: 'DB_PASSWORD',
            found: {
              value: 'the-value',
              source: { from: 'shell', hides: { file: '.env', line: 4 } }
            }
          }
        ]
      }
    ]);

    expect(text).toBe(
      'production\n  DB_PASSWORD  the shell (.env, line 4, has another value, not used)\n'
    );
  });

  test('says where a variable not set was looked for', () => {
    const text = report([
      {
        name: 'production',
        files: ['.env.production', '.env'],
        variables: [{ name: 'DB_USER', found: undefined }]
      }
    ]);

    expect(text).toBe(
      'production\n  DB_USER  not set: looked in the shell, .env.production and .env\n'
    );
  });

  test('says a variable was looked for in the shell alone when no file is listed', () => {
    const text = report([
      { name: 'local', files: [], variables: [{ name: 'DATABASE_URL', found: undefined }] }
    ]);

    expect(text).toBe('local\n  DATABASE_URL  not set: looked in the shell\n');
  });

  test.each([
    { place: 'the shell', empty: { from: 'shell' } as const, shown: 'the shell' },
    {
      place: 'a file',
      empty: { from: 'file', file: '.env', line: 2 } as const,
      shown: '.env, line 2'
    }
  ])('says where a variable is set but empty, in $place', ({ empty, shown }) => {
    const text = report([
      { name: 'local', files: ['.env'], variables: [{ name: 'DB_USER', found: undefined, empty }] }
    ]);

    expect(text).toBe(`local\n  DB_USER  set but empty in ${shown}\n`);
  });

  test("names a file without a line where the line isn't known", () => {
    const text = report([
      {
        name: 'local',
        files: ['.env'],
        variables: [
          {
            name: 'DB_USER',
            found: { value: 'app', source: { from: 'file', file: '.env', cut: false } }
          }
        ]
      }
    ]);

    expect(text).toBe('local\n  DB_USER  .env\n');
  });

  test('shows each environment name as a heading, and one that reads no variables', () => {
    const lines = renderEnv([{ name: 'local', files: [], variables: [] }], new Map());

    expect(lines).toEqual([[{ text: 'local', style: 'heading' }], ['  reads no variables']]);
    expect(render(lines, 16)).toBe('\x1b[1mlocal\x1b[22m\n  reads no variables\n');
  });

  test("marks each variable's name and each file, in its rows and in its notes", () => {
    const lines = renderEnv(
      [
        {
          name: 'production',
          files: ['.env.production', '.env'],
          variables: [
            {
              name: 'DB_PASSWORD',
              found: {
                value: 'the-value',
                source: { from: 'shell', hides: { file: '.env', line: 4 } }
              }
            },
            { name: 'DB_USER', found: undefined },
            {
              name: 'DB_NAME',
              found: { value: 'app', source: { from: 'file', file: '.env', line: 2, cut: true } }
            }
          ]
        }
      ],
      new Map<string, EnvFile>([
        ['.env.production', { found: 'missing' }],
        ['.env', READ]
      ])
    );

    expect(lines).toEqual([
      [{ text: 'production', style: 'heading' }],
      [
        '  ',
        asVariable('DB_PASSWORD'),
        '  ',
        HANG,
        ...say`the shell (${asPath('.env')}, line 4, has another value, not used)`
      ],
      [
        '  ',
        asVariable('DB_USER'),
        '      ',
        HANG,
        ...say`not set: looked in the shell, ${asPath('.env.production')} and ${asPath('.env')}`
      ],
      ['  ', asVariable('DB_NAME'), '      ', HANG, ...say`${asPath('.env')}, line 2`],
      [],
      say`${asPath('.env.production')} is listed but doesn't exist.`,
      say`${asVariable('DB_NAME')} in ${asPath('.env')}, line 2: the value stops at '#', and the rest is read as a comment. Quote the value to keep it.`
    ]);
  });

  test('paints a variable purple and a file cyan, where the stream shows 256 colours', () => {
    const lines = renderEnv(
      [
        {
          name: 'local',
          files: ['.env'],
          variables: [
            {
              name: 'DB_USER',
              found: { value: 'app', source: { from: 'file', file: '.env', line: 1, cut: false } }
            }
          ]
        }
      ],
      new Map()
    );

    expect(render(lines, 256).split('\n')[1]).toBe(
      '  \x1b[38;5;135mDB_USER\x1b[39m  \x1b[36m.env\x1b[39m, line 1'
    );
  });

  test('ends with each file listed but missing or unreadable, and each value a # cut short', () => {
    const text = report(
      [
        {
          name: 'production',
          files: ['.env.production', '.env.local', '.env'],
          variables: [
            {
              name: 'DB_NAME',
              found: { value: 'app', source: { from: 'file', file: '.env', line: 2, cut: true } }
            }
          ]
        }
      ],
      new Map<string, EnvFile>([
        ['.env.production', { found: 'missing' }],
        ['.env.local', { found: 'unreadable', reason: 'permission denied', code: 'EACCES' }],
        ['.env', READ]
      ])
    );

    expect(text).toBe(
      [
        'production',
        '  DB_NAME  .env, line 2',
        '',
        ".env.production is listed but doesn't exist.",
        ".env.local can't be read: permission denied.",
        "DB_NAME in .env, line 2: the value stops at '#', and the rest is read as a comment. " +
          'Quote the value to keep it.',
        ''
      ].join('\n')
    );
  });

  test('says what two environments share about a file once', () => {
    const cut = {
      name: 'DB_NAME',
      found: {
        value: 'app',
        source: { from: 'file', file: '.env', line: 2, cut: true } as const
      }
    };

    const text = report(
      [
        { name: 'local', files: ['.env', '.env.local'], variables: [cut] },
        { name: 'staging', files: ['.env', '.env.local'], variables: [cut] }
      ],
      new Map<string, EnvFile>([
        ['.env', READ],
        ['.env.local', { found: 'missing' }]
      ])
    );

    expect(text).toBe(
      [
        'local',
        '  DB_NAME  .env, line 2',
        'staging',
        '  DB_NAME  .env, line 2',
        '',
        ".env.local is listed but doesn't exist.",
        "DB_NAME in .env, line 2: the value stops at '#', and the rest is read as a comment. " +
          'Quote the value to keep it.',
        ''
      ].join('\n')
    );
  });
});

describe('envJson', () => {
  test('gives each variable its status and place, and never its value', () => {
    const data = envJson(
      [
        {
          name: 'local',
          files: ['.env'],
          variables: [
            {
              name: 'DATABASE_URL',
              found: {
                value: 'the-value',
                source: { from: 'file', file: '.env', line: 3, cut: false }
              }
            },
            {
              name: 'DB_HOST',
              found: {
                value: 'the-value',
                source: { from: 'shell', hides: { file: '.env', line: 2 } }
              }
            },
            { name: 'DB_USER', found: { value: 'the-value', source: { from: 'shell' } } },
            {
              name: 'DB_PASSWORD',
              found: undefined,
              empty: { from: 'file', file: '.env', line: 5 }
            },
            { name: 'DB_PORT', found: undefined, empty: { from: 'shell' } },
            { name: 'API_KEY', found: undefined }
          ]
        }
      ],
      new Map([['.env', READ]])
    );

    expect(data).toEqual({
      environments: [
        {
          name: 'local',
          files: ['.env'],
          variables: [
            {
              name: 'DATABASE_URL',
              status: 'set',
              source: { from: 'file', file: '.env', line: 3, cut: false }
            },
            {
              name: 'DB_HOST',
              status: 'set',
              source: { from: 'shell', hides: { file: '.env', line: 2 } }
            },
            { name: 'DB_USER', status: 'set', source: { from: 'shell' } },
            {
              name: 'DB_PASSWORD',
              status: 'empty',
              where: { from: 'file', file: '.env', line: 5 }
            },
            { name: 'DB_PORT', status: 'empty', where: { from: 'shell' } },
            {
              name: 'API_KEY',
              status: 'not_set',
              looked_in: [{ from: 'shell' }, { from: 'file', file: '.env' }]
            }
          ]
        }
      ],
      files: [{ path: '.env', status: 'read' }]
    });
    expect(JSON.stringify(data)).not.toContain('the-value');
  });

  test("leaves a line out where it isn't known, and marks a value a # cut short", () => {
    const data = envJson(
      [
        {
          name: 'local',
          files: ['.env'],
          variables: [
            {
              name: 'DB_NAME',
              found: { value: 'app', source: { from: 'file', file: '.env', cut: true } }
            }
          ]
        }
      ],
      new Map([['.env', READ]])
    );

    expect(data.environments[0]?.variables).toEqual([
      { name: 'DB_NAME', status: 'set', source: { from: 'file', file: '.env', cut: true } }
    ]);
  });

  test('lists each file the environments read once, read, missing or unreadable with why', () => {
    const data = envJson(
      [
        { name: 'local', files: ['.env', '.env.local'], variables: [] },
        { name: 'staging', files: ['.env', '.env.d'], variables: [] }
      ],
      new Map<string, EnvFile>([
        ['.env', READ],
        ['.env.local', { found: 'missing' }],
        ['.env.d', { found: 'unreadable', reason: 'it is a folder', code: 'EISDIR' }]
      ])
    );

    expect(data.files).toEqual([
      { path: '.env', status: 'read' },
      { path: '.env.local', status: 'missing' },
      { path: '.env.d', status: 'unreadable', reason: 'it is a folder' }
    ]);
  });
});
