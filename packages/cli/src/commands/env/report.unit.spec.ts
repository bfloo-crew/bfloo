// `renderEnv`'s report, read whole as a person sees it, and `envJson`'s data, read whole as a script
// does: the verdict, where each variable comes from as a tree, what is known of the files, what
// to do next, and never a value

import { describe, expect, test } from 'bun:test';

import { asVariable } from '@bfloo/words';

import { render } from '../../output/terminal.ts';
import type { EnvFile } from '../../variables/env-files.ts';
import { type EnvironmentReport, envJson, renderEnv } from './report.ts';

// A `.env` file that was read and sets nothing
const READ: EnvFile = { found: 'file', values: new Map() };

// A variable found in `.env`, at a line
function fromFile(name: string, line: number, cut = false): EnvironmentReport['variables'][number] {
  return {
    name,
    found: { value: 'the-value', source: { from: 'file', file: '.env', line, cut } }
  };
}

// The report of `environments`, as a person reads it, in plain text
function report(
  environments: EnvironmentReport[],
  files = new Map<string, EnvFile>(),
  asked?: string
): string {
  return render(renderEnv(environments, files, asked), 0);
}

// The label of the verdict line for a variable not set, with `--env`
const RED = { label: '1 not set', tone: 'red' } as const;

// The label of the verdict line for a variable not set, without `--env`
const YELLOW = { label: '1 not set', tone: 'yellow' } as const;

// The label of the verdict line when every variable is set
const GREEN = { label: 'all set', tone: 'green' } as const;

// The label of the verdict line of an environment with one variable, set or not
function badgeOf(asked: string | undefined, set: boolean) {
  const variable = set ? fromFile('A', 1) : { name: 'A', found: undefined };
  const [verdict = []] = renderEnv(
    [{ name: 'local', files: [], variables: [variable] }],
    new Map(),
    asked
  );
  return verdict.find((span) => typeof span === 'object' && 'tone' in span);
}

describe('renderEnv', () => {
  test('shows the verdict, each environment as a root saying what it reads, each variable under it, never a value', () => {
    const text = report([
      { name: 'local', files: ['.env.local', '.env'], variables: [fromFile('DATABASE_URL', 3)] },
      {
        name: 'production',
        files: [],
        variables: [{ name: 'DB_HOST', found: { value: 'the-value', source: { from: 'shell' } } }]
      }
    ]);

    expect(text).toBe(
      [
        'bfloo env · all set · 2 environments read 2 variables',
        '',
        '  local        reads .env.local, then .env',
        '  └─ ✓ DATABASE_URL   .env, line 3',
        '  production   reads only the shell',
        '  └─ ✓ DB_HOST        the shell',
        ''
      ].join('\n')
    );
    expect(text).not.toContain('the-value');
  });

  test('says what the one environment reads in the verdict, and that it reads no variable when it has none', () => {
    expect(report([{ name: 'local', files: ['.env'], variables: [fromFile('A', 1)] }])).toContain(
      'bfloo env · all set · local reads 1 variable\n'
    );
    expect(report([{ name: 'local', files: [], variables: [] }])).toBe(
      [
        'bfloo env · all set · local reads no variables',
        '',
        '  local   reads only the shell',
        ''
      ].join('\n')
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

    expect(text).toContain(
      '  └─ ✓ DB_PASSWORD   the shell (.env, line 4, has another value, not used)\n'
    );
  });

  test('marks a variable not set ✗ and says where it was looked for, then what to do next', () => {
    const text = report([
      {
        name: 'production',
        files: ['.env.production', '.env'],
        variables: [{ name: 'DB_USER', found: undefined }]
      }
    ]);

    expect(text).toBe(
      [
        'bfloo env · 1 not set · production reads 1 variable',
        '',
        '  production   reads .env.production, then .env',
        '  └─ ✗ DB_USER   not set: looked in the shell, .env.production and .env',
        '',
        '  Next: set it in the shell or in a file the environment reads, then bfloo ping',
        ''
      ].join('\n')
    );
  });

  test('says a variable was looked for in the shell alone when no file is listed', () => {
    const text = report([
      { name: 'local', files: [], variables: [{ name: 'DATABASE_URL', found: undefined }] }
    ]);

    expect(text).toContain('  └─ ✗ DATABASE_URL   not set: looked in the shell\n');
  });

  test.each([
    { place: 'the shell', empty: { from: 'shell' } as const, shown: 'the shell' },
    {
      place: 'a file',
      empty: { from: 'file', file: '.env', line: 2 } as const,
      shown: '.env, line 2'
    }
  ])('marks a variable set but empty in $place ✗, as it counts as not set', ({ empty, shown }) => {
    const text = report([
      { name: 'local', files: ['.env'], variables: [{ name: 'DB_USER', found: undefined, empty }] }
    ]);

    expect(text).toContain(`  └─ ✗ DB_USER   set but empty in ${shown}\n`);
    expect(text).toContain('bfloo env · 1 not set ·');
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

    expect(text).toContain('  └─ ✓ DB_USER   .env\n');
  });

  test('marks a value an unquoted # cut short ⚠, saying what it does under it, as a warning of its own', () => {
    const text = report([
      { name: 'local', files: ['.env'], variables: [fromFile('DB_NAME', 2, true)] }
    ]);

    expect(text).toBe(
      [
        'bfloo env · all set · local reads 1 variable',
        '',
        '  local   reads .env',
        '  └─ ⚠ DB_NAME   .env, line 2',
        "                 the value stops at '#', and the rest is read as a comment. Quote the value to keep it.",
        ''
      ].join('\n')
    );
  });

  test('says each cut value under its own row, as each is its own', () => {
    const text = report([
      {
        name: 'local',
        files: ['.env'],
        variables: [fromFile('A', 1, true), fromFile('B', 2, true)]
      }
    ]);

    expect(text.match(/the value stops at '#'/g)).toHaveLength(2);
  });

  test("ends with each file listed but missing as a note, and each that can't be read as a warning, once each", () => {
    const text = report(
      [
        { name: 'local', files: ['.env', '.env.local', '.env.d'], variables: [] },
        { name: 'staging', files: ['.env.local'], variables: [] }
      ],
      new Map<string, EnvFile>([
        ['.env', READ],
        ['.env.local', { found: 'missing' }],
        ['.env.d', { found: 'unreadable', reason: 'permission denied', code: 'EACCES' }]
      ])
    );

    expect(text).toBe(
      [
        'bfloo env · all set · 2 environments read no variables',
        '',
        '  local     reads .env, then .env.local, then .env.d',
        '  staging   reads .env.local',
        '',
        "  • .env.local is listed but doesn't exist",
        "  ⚠ .env.d can't be read: permission denied",
        ''
      ].join('\n')
    );
  });

  test.each([
    { case: 'red with --env, for a variable not set', asked: 'local', set: false, badge: RED },
    {
      case: 'yellow without it, for a variable not set',
      asked: undefined,
      set: false,
      badge: YELLOW
    },
    { case: 'green when every variable is set', asked: 'local', set: true, badge: GREEN }
  ])('colours the label $case', ({ asked, set, badge }) => {
    expect(badgeOf(asked, set)).toEqual(badge);
  });

  test('says what to do next for each variable not set, then bfloo ping for the environment asked about', () => {
    const text = report(
      [
        {
          name: 'local',
          files: [],
          variables: [
            { name: 'A', found: undefined },
            { name: 'B', found: undefined }
          ]
        }
      ],
      new Map(),
      'local'
    );

    expect(text).toContain(
      '  Next: set them in the shell or in a file the environment reads, then bfloo ping --env local\n'
    );
  });

  test('has no next step when every variable is set', () => {
    expect(
      report([{ name: 'local', files: ['.env'], variables: [fromFile('A', 1)] }])
    ).not.toContain('Next');
  });

  test('puts no summary of variables not set after the report', () => {
    expect(
      report(
        [{ name: 'local', files: [], variables: [{ name: 'A', found: undefined }] }],
        undefined,
        'local'
      )
    ).not.toContain("isn't set in");
  });
});

describe('renderEnv, by meaning', () => {
  test("marks each variable's name as a variable, and each file and command in its rows, notes and next step", () => {
    const [verdict, , ...rest] = renderEnv(
      [
        {
          name: 'local',
          files: ['.env'],
          variables: [fromFile('A', 1), { name: 'B', found: undefined }]
        }
      ],
      new Map<string, EnvFile>([['.env', { found: 'missing' }]]),
      undefined
    );

    expect(verdict).toContainEqual({ label: '1 not set', tone: 'yellow' });
    expect(rest.flat()).toContainEqual(asVariable('A'));
    expect(rest.flat()).toContainEqual(asVariable('B'));
    expect(rest.flat()).toContainEqual({ text: 'bfloo ping', style: 'command' });
  });
});

describe('renderEnv, in colour', () => {
  test('paints a variable purple and a file cyan, a mark in its colour, where the stream shows 256 colours', () => {
    const lines = render(
      renderEnv(
        [{ name: 'local', files: ['.env'], variables: [fromFile('DB_USER', 1)] }],
        new Map(),
        undefined
      ),
      256
    ).split('\n');

    expect(lines.slice(2, 4)).toEqual([
      '  \x1b[1mlocal\x1b[22m   reads \x1b[36m.env\x1b[39m',
      '  \x1b[2m└─ \x1b[22m\x1b[32m✓\x1b[39m \x1b[38;5;135mDB_USER\x1b[39m   \x1b[36m.env\x1b[39m, line 1'
    ]);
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
