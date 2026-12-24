// `renderPing`'s report, read whole as a person sees it, and `pingJson`'s data, read whole as a
// script does: the verdict, each database reachable, failed or not set up as a row of one tree,
// the TLS in words, and the lines under a row

import { describe, expect, test } from 'bun:test';

import type { ServerFacts } from '@bfloo/database/connection/session';
import { asCommand, asName, asVariable, say } from '@bfloo/words';

import { render } from '../../output/terminal.ts';
import {
  type Checked,
  type CheckedEnvironment,
  lineOf,
  outcomeOf,
  pingJson,
  type Reached,
  renderPing
} from './report.ts';

// A database reached at localhost without TLS, as bfloo chooses for this machine
const LOCAL: Reached = {
  host: 'localhost',
  port: 5432,
  database: 'app',
  user: 'app',
  tls: { mode: 'disable', chosen: true },
  unverified: false,
  channelBinding: 'prefer'
};

// What a PostgreSQL 16.4 server says of an unencrypted session as the role app
const SERVER: ServerFacts = {
  versionNumber: 160_004,
  version: '16.4',
  role: 'app',
  database: 'app',
  superuser: false,
  tls: null,
  encoding: 'UTF8'
};

// A reachable database, reached and answered as given over the local defaults
function reachable(
  reached: Partial<Reached> = {},
  server: Partial<ServerFacts> = {},
  database = 'main'
): Checked {
  return {
    database,
    status: 'reachable',
    reached: { ...LOCAL, ...reached },
    server: { ...SERVER, ...server }
  };
}

// The report as a person reads it, in plain text
function shown(environments: CheckedEnvironment[], strict = false): string {
  return render(renderPing(environments, strict), 0);
}

describe('renderPing', () => {
  test('shows the verdict, then each environment as a root with its databases under it, every outcome in its row', () => {
    expect(
      shown([
        {
          name: 'local',
          connections: [
            reachable(),
            {
              database: 'analytics',
              status: 'failed',
              kind: 'connection',
              message: ['localhost:5433 refused the connection']
            }
          ]
        },
        {
          name: 'production',
          connections: [
            { database: 'main', status: 'not_set_up', variables: ['PRODUCTION_DATABASE_URL'] }
          ]
        }
      ])
    ).toBe(
      [
        'bfloo ping · 1 failed · 1 of 2 databases reached; 1 not set up here',
        '',
        '  local',
        '  ├─ ✓ main        PostgreSQL 16.4   localhost:5432/app   app   no TLS, this machine',
        '  └─ ✗ analytics   localhost:5433 refused the connection',
        '                   Next: bfloo env --env local shows where its variables come from',
        '  production',
        "  └─ – main        not set up here: PRODUCTION_DATABASE_URL isn't set",
        ''
      ].join('\n')
    );
  });

  // A failed connection's phrase, and under it what to do: the failure's own, else where to look
  test.each([
    {
      case: "the failure's own next",
      extra: { next: ['start PostgreSQL there, or check the host and port'] },
      lines: [
        '  └─ ✗ main   localhost:5433 refused the connection',
        '              Next: start PostgreSQL there, or check the host and port'
      ]
    },
    {
      case: 'a next with a command in it, as for a wrong password',
      extra: {
        next: say`check ${asVariable('DB_PASSWORD')} with ${asCommand('bfloo env --env local')}`
      },
      lines: [
        '  └─ ✗ main   localhost:5433 refused the connection',
        '              Next: check DB_PASSWORD with bfloo env --env local'
      ]
    },
    {
      case: 'no next of its own, where to look for its variables',
      extra: {},
      lines: [
        '  └─ ✗ main   localhost:5433 refused the connection',
        '              Next: bfloo env --env local shows where its variables come from'
      ]
    }
  ])('shows a failed connection with $case', ({ extra, lines }) => {
    expect(
      shown([
        {
          name: 'local',
          connections: [
            {
              database: 'main',
              status: 'failed',
              kind: 'connection',
              message: ['localhost:5433 refused the connection'],
              ...extra
            }
          ]
        }
      ])
    ).toBe(
      ['bfloo ping · 1 failed · 0 of 1 database reached', '', '  local', ...lines, ''].join('\n')
    );
  });

  test.each([
    {
      tls: 'verified in full',
      reached: { tls: { mode: 'verify-full', chosen: true } },
      words: 'TLS 1.3, server verified'
    },
    {
      tls: 'with its signer verified',
      reached: { tls: { mode: 'verify-ca', chosen: false } },
      words: 'TLS 1.3, signer verified, name not checked'
    },
    {
      tls: 'unverified on this machine',
      reached: { tls: { mode: 'require', chosen: false } },
      words: 'TLS 1.3, server not verified, this machine'
    }
  ] as const)('says TLS $tls in words, its row ok', ({ reached, words }) => {
    expect(shown([{ name: 'local', connections: [reachable(reached, { tls: 'TLSv1.3' })] }])).toBe(
      [
        'bfloo ping · reached · the database reached',
        '',
        '  local',
        `  └─ ✓ main   PostgreSQL 16.4   localhost:5432/app   app   ${words}`,
        ''
      ].join('\n')
    );
  });

  test('marks a row ✓ and says the config allows it, for TLS that leaves the server unchecked, the verdict green', () => {
    const lines = renderPing(
      [
        {
          name: 'staging',
          connections: [
            reachable(
              { tls: { mode: 'require', chosen: false }, unverified: true },
              { tls: 'TLSv1.3' }
            )
          ]
        }
      ],
      false
    );

    expect(render(lines, 0)).toBe(
      [
        'bfloo ping · reached · the database reached',
        '',
        '  staging',
        '  └─ ✓ main   PostgreSQL 16.4   localhost:5432/app   app   TLS 1.3, server not verified, allowed in the config',
        ''
      ].join('\n')
    );
    expect(lines[0]).toContainEqual({ label: 'reached', tone: 'green' });
  });

  // Behind a pooler, the server's own session may be plain while bfloo's is encrypted: the mode,
  // which pg holds the connection to, says it is encrypted
  test('says TLS whose version the server reports none of as encrypted, by its mode', () => {
    expect(
      shown([
        {
          name: 'production',
          connections: [
            reachable({ host: 'db.example.com', tls: { mode: 'verify-full', chosen: true } })
          ]
        }
      ])
    ).toContain('TLS (version not reported), server verified');
  });

  test('says the server is not verified, as the config allows, for verify-ca with no authority', () => {
    expect(
      shown([
        {
          name: 'staging',
          connections: [
            reachable(
              { host: 'db', tls: { mode: 'verify-ca', chosen: false }, unverified: true },
              { tls: 'TLSv1.3' }
            )
          ]
        }
      ])
    ).toContain(
      '  └─ ✓ main   PostgreSQL 16.4   db:5432/app   app   TLS 1.3, server not verified, allowed in the config\n'
    );
  });

  test('says no TLS, as the connection allows, with a ✓ row and no glyph in the words', () => {
    expect(
      shown([
        {
          name: 'staging',
          connections: [
            reachable({ host: 'db', tls: { mode: 'disable', chosen: false }, unverified: true })
          ]
        }
      ])
    ).toContain(
      '  └─ ✓ main   PostgreSQL 16.4   db:5432/app   app   no TLS, allowed in the config\n'
    );
  });

  test('says a superuser role so, and writes an IPv6 host in brackets', () => {
    expect(
      shown([
        {
          name: 'local',
          connections: [reachable({ host: '::1' }, { role: 'postgres', superuser: true })]
        }
      ])
    ).toContain('PostgreSQL 16.4   [::1]:5432/app   postgres (superuser)   no TLS, this machine');
  });

  test("notes under its row an address asking for channel binding, which pg can't insist on", () => {
    expect(
      shown([{ name: 'local', connections: [reachable({ channelBinding: 'require' })] }])
    ).toBe(
      [
        'bfloo ping · reached · the database reached',
        '',
        '  local',
        '  └─ ✓ main   PostgreSQL 16.4   localhost:5432/app   app   no TLS, this machine',
        '              channel binding: required, but it is used only when the server offers it',
        ''
      ].join('\n')
    );
  });

  test('writes the text that puts a failure right as Fix: and lines behind an edge, with no next step', () => {
    expect(
      shown([
        {
          name: 'production',
          connections: [
            {
              database: 'main',
              status: 'failed',
              kind: 'weak_tls',
              message: say`${asVariable('DATABASE_URL')} asks for sslmode=require: … configuration file with:`,
              fix: ['allow_unverified_tls: true', '  nested: 1']
            }
          ]
        }
      ])
    ).toBe(
      [
        'bfloo ping · 1 failed · 0 of 1 database reached',
        '',
        '  production',
        '  └─ ✗ main   DATABASE_URL asks for sslmode=require: … configuration file with:',
        '              Fix:',
        '              │ allow_unverified_tls: true',
        '              │   nested: 1',
        ''
      ].join('\n')
    );
  });

  test('never wraps a fix line, on a terminal as narrow as 30 columns', () => {
    const lines = renderPing(
      [
        {
          name: 'production',
          connections: [
            {
              database: 'main',
              status: 'failed',
              kind: 'weak_tls',
              message: ['Refused.'],
              fix: ['allow_unverified_tls: true # a line longer than the terminal is']
            }
          ]
        }
      ],
      false
    );

    expect(render(lines, 0, 30)).toContain(
      '              │ allow_unverified_tls: true # a line longer than the terminal is\n'
    );
  });

  test('gives a failure that is not the connection no next step: its words say what to change', () => {
    expect(
      shown([
        {
          name: 'local',
          connections: [
            { database: 'main', status: 'failed', kind: 'settings', message: ['Bad port.'] },
            {
              database: 'old',
              status: 'failed',
              kind: 'unsupported_version',
              message: ['PostgreSQL 12.']
            }
          ]
        }
      ])
    ).not.toContain('Next:');
  });

  test('marks a database not set up as failed when --env named its environment, saying where its variables are looked for', () => {
    expect(
      shown(
        [
          {
            name: 'production',
            connections: [
              { database: 'main', status: 'not_set_up', variables: ['HOST', 'USER', 'PASSWORD'] }
            ]
          }
        ],
        true
      )
    ).toBe(
      [
        'bfloo ping · 1 failed · 0 of 1 database reached',
        '',
        '  production',
        "  └─ ✗ main   HOST, USER and PASSWORD aren't set",
        "              Next: bfloo env --env production shows where they're looked for",
        ''
      ].join('\n')
    );
  });

  test("says it's, not they're, of one variable", () => {
    expect(
      shown(
        [
          {
            name: 'production',
            connections: [{ database: 'main', status: 'not_set_up', variables: ['URL'] }]
          }
        ],
        true
      )
    ).toContain("shows where it's looked for");
  });

  test.each([
    {
      outcome: 'every one reachable',
      connections: [reachable(), reachable({}, {}, 'analytics'), reachable({}, {}, 'reports')],
      label: 'reached',
      said: 'all 3 databases reached'
    },
    {
      outcome: 'one only, reachable',
      connections: [reachable()],
      label: 'reached',
      said: 'the database reached'
    },
    {
      outcome: 'every one checked reachable, and some not set up',
      connections: [
        reachable(),
        reachable({}, {}, 'analytics'),
        { database: 'reports', status: 'not_set_up', variables: ['A'] },
        { database: 'audit', status: 'not_set_up', variables: ['B'] }
      ],
      label: 'reached',
      said: 'all 2 databases reached; 2 not set up here'
    },
    {
      outcome: 'some failed',
      connections: [
        reachable(),
        { database: 'a', status: 'failed', kind: 'connection', message: ['No.'] },
        { database: 'b', status: 'failed', kind: 'connection', message: ['No.'] }
      ],
      label: '2 failed',
      said: '1 of 3 databases reached'
    },
    {
      outcome: 'nothing checked, as the one database has variables not set',
      connections: [{ database: 'main', status: 'not_set_up', variables: ['A'] }],
      label: 'nothing checked',
      said: 'no database could be tried: its variables are not set'
    },
    {
      outcome: 'nothing checked, as every database has variables not set',
      connections: [
        { database: 'main', status: 'not_set_up', variables: ['A'] },
        { database: 'audit', status: 'not_set_up', variables: ['B'] }
      ],
      label: 'nothing checked',
      said: 'no database could be tried: their variables are not set'
    },
    {
      outcome: 'nothing checked, as there is no database',
      connections: [],
      label: 'nothing checked',
      said: 'no environment is set up here'
    }
  ] satisfies { outcome: string; connections: Checked[]; label: string; said: string }[])(
    'opens with the verdict: $outcome',
    ({ connections, label, said }) => {
      expect(shown([{ name: 'local', connections }]).split('\n')[0]).toBe(
        `bfloo ping · ${label} · ${said}`
      );
    }
  );

  // Nothing could be tried as the variables are not set: the report says where to look, as it
  // does for a database not set up when `--env` named its environment (as of 2026-12-23)
  test('says where the variables are looked for when no database could be tried for want of them', () => {
    expect(
      shown([
        {
          name: 'prod',
          connections: [{ database: 'main', status: 'not_set_up', variables: ['DATABASE_URL'] }]
        }
      ])
    ).toBe(
      [
        'bfloo ping · nothing checked · no database could be tried: its variables are not set',
        '',
        '  prod',
        "  └─ – main   not set up here: DATABASE_URL isn't set",
        '',
        '  Next: bfloo env shows where each variable is looked for',
        ''
      ].join('\n')
    );
  });

  test('says no next step once some database was tried, or when none is set up to try', () => {
    const notSetUp: Checked = { database: 'b', status: 'not_set_up', variables: ['B'] };

    expect(shown([{ name: 'local', connections: [reachable(), notSetUp] }])).not.toContain('Next:');
    expect(shown([{ name: 'local', connections: [] }])).not.toContain('Next:');
  });

  test('colours the verdict label red for a failure or nothing checked, green for all reached', () => {
    const toneOf = (connections: Checked[]) => {
      const [verdict = []] = renderPing([{ name: 'local', connections }], false);
      return verdict.find((span) => typeof span === 'object' && 'tone' in span);
    };

    expect(toneOf([reachable()])).toEqual({ label: 'reached', tone: 'green' });
    expect(
      toneOf([{ database: 'a', status: 'failed', kind: 'connection', message: ['No.'] }])
    ).toEqual({ label: '1 failed', tone: 'red' });
    expect(toneOf([{ database: 'a', status: 'not_set_up', variables: ['A'] }])).toEqual({
      label: 'nothing checked',
      tone: 'red'
    });
  });

  test('writes no summary line at the end', () => {
    expect(
      shown([{ name: 'local', connections: [reachable()] }])
        .trimEnd()
        .split('\n')
        .at(-1)
    ).toBe('  └─ ✓ main   PostgreSQL 16.4   localhost:5432/app   app   no TLS, this machine');
  });
});

describe('renderPing, in colour', () => {
  test('paints each mark in its colour, each name bold, a variable purple, the edge of a fix dim', () => {
    const lines = render(
      renderPing(
        [
          {
            name: 'local',
            connections: [
              reachable(),
              {
                database: 'stats',
                status: 'failed',
                kind: 'weak_tls',
                message: ['Refused.'],
                fix: ['a: 1']
              },
              { database: 'audit', status: 'not_set_up', variables: ['AUDIT_URL'] }
            ]
          }
        ],
        false
      ),
      256
    ).split('\n');

    expect(lines.slice(2)).toEqual([
      '  \x1b[1mlocal\x1b[22m',
      '  \x1b[2m├─ \x1b[22m\x1b[32m✓\x1b[39m \x1b[1mmain\x1b[22m    PostgreSQL 16.4   localhost:5432/app   app   no TLS, this machine',
      '  \x1b[2m├─ \x1b[22m\x1b[31m✗\x1b[39m \x1b[1mstats\x1b[22m   Refused.',
      '  \x1b[2m│  \x1b[22m          Fix:',
      '  \x1b[2m│  \x1b[22m          \x1b[2m│ \x1b[22ma: 1',
      "  \x1b[2m└─ \x1b[22m\x1b[90m–\x1b[39m \x1b[1maudit\x1b[22m   not set up here: \x1b[38;5;135mAUDIT_URL\x1b[39m isn't set",
      ''
    ]);
  });
});

describe('lineOf', () => {
  test('says how a database ended, and its words, as a spinner settles on them', () => {
    const missing: Checked = { database: 'a', status: 'not_set_up', variables: ['A'] };

    expect(lineOf(reachable(), false)).toEqual({
      ending: 'succeed',
      words: ['PostgreSQL 16.4   localhost:5432/app   app   no TLS, this machine']
    });
    expect(lineOf(missing, false).ending).toBe('skip');
    expect(lineOf(missing, true).ending).toBe('fail');
    expect(
      lineOf({ database: 'a', status: 'failed', kind: 'connection', message: ['No.'] }, false)
    ).toEqual({ ending: 'fail', words: ['No.'] });
  });

  test('leaves the command out of the words of a database not set up: only the report says where to look', () => {
    const missing: Checked = { database: 'a', status: 'not_set_up', variables: ['A'] };

    expect(lineOf(missing, true).words).toEqual(say`${asVariable('A')} isn't set`);
  });
});

describe('outcomeOf', () => {
  test.each([
    { strict: false, counted: { checked: 1, failed: 0, notSetUp: 1 } },
    { strict: true, counted: { checked: 2, failed: 1, notSetUp: 0 } }
  ])(
    'counts a database not set up as a failure only when strict is $strict',
    ({ strict, counted }) => {
      const environments: CheckedEnvironment[] = [
        {
          name: 'local',
          connections: [reachable(), { database: 'b', status: 'not_set_up', variables: ['B'] }]
        }
      ];

      expect(outcomeOf(environments, strict)).toEqual(counted);
    }
  );
});

describe('pingJson, the message of a failed connection', () => {
  // A connection that failed with the phrase and next given, as its `--json` problem says it
  const messageOf = (failed: Partial<Extract<Checked, { status: 'failed' }>>) => {
    const [environment] = pingJson([
      {
        name: 'local',
        connections: [
          { database: 'main', status: 'failed', kind: 'connection', message: [], ...failed }
        ]
      }
    ]).environments;
    const [connection] = environment?.connections ?? [];
    return connection?.status === 'failed' ? connection.problem.message : undefined;
  };

  test.each([
    {
      case: 'a phrase and what to do, as one sentence',
      failed: {
        message: ['127.0.0.1:1 refused the connection'],
        next: ['start PostgreSQL there, or check the host and port']
      },
      message:
        '127.0.0.1:1 refused the connection: start PostgreSQL there, or check the host and port.'
    },
    {
      case: 'a phrase with no next, a sentence with a capital and a full stop',
      failed: {
        message: say`the server refused the password for ${asName('postgres')}, or has no role by that name`
      },
      message: 'The server refused the password for postgres, or has no role by that name.'
    },
    {
      case: 'the next this report was given for a wrong password',
      failed: {
        message: say`the server refused the password for ${asName('postgres')}, or has no role by that name`,
        next: say`check ${asVariable('DB_PASSWORD')} with ${asCommand('bfloo env --env local')}`
      },
      message:
        'The server refused the password for postgres, or has no role by that name: check DB_PASSWORD with bfloo env --env local.'
    }
  ])('is $case', ({ failed, message }) => {
    expect(messageOf(failed)).toBe(message);
  });

  // A failure of any other kind is a sentence already, as it has always been: no capital or full
  // stop is made of it
  test('leaves the message of another kind as it was written', () => {
    expect(
      messageOf({
        kind: 'unsupported_version',
        message: ['h:1 runs PostgreSQL 14.12: Bfloo supports PostgreSQL 15 to 18.']
      })
    ).toBe('h:1 runs PostgreSQL 14.12: Bfloo supports PostgreSQL 15 to 18.');
    expect(messageOf({ kind: 'settings', message: ['it asks for x, with:'] })).toBe(
      'it asks for x, with:'
    );
  });

  // A problem of the settings that has a next step (a value that is no address at all) says it as
  // a sentence after its own, in the field that holds the message
  test('adds the next step of a settings problem as a sentence after it', () => {
    expect(
      messageOf({
        kind: 'settings',
        message: say`${asVariable('DATABASE_URL')} isn't an address bfloo can read.`,
        next: say`check ${asVariable('DATABASE_URL')}: an address looks like postgres://user:password@localhost:5432/database`
      })
    ).toBe(
      "DATABASE_URL isn't an address bfloo can read. Check DATABASE_URL: an address looks like postgres://user:password@localhost:5432/database."
    );
  });
});

describe('pingJson', () => {
  test('gives each database by its status, what the config reached apart from what the server said', () => {
    expect(
      pingJson([
        {
          name: 'local',
          connections: [
            reachable(
              { tls: { mode: 'verify-full', chosen: true } },
              { tls: 'TLSv1.3', role: 'app', superuser: true }
            ),
            // What the config reached and what the server answered set apart, every flag the other
            // way from the row above
            reachable(
              {
                host: 'db.example.com',
                database: 'configured_db',
                user: 'configured_role',
                tls: { mode: 'require', chosen: false },
                unverified: true
              },
              { role: 'answered_role', database: 'answered_db', version: '16.10' },
              'staging'
            ),
            {
              database: 'analytics',
              status: 'failed',
              kind: 'weak_tls',
              message: say`Refused by ${asVariable('DATABASE_URL')}.`,
              fix: ['allow_unverified_tls: true']
            },
            { database: 'reports', status: 'failed', kind: 'connection', message: ['Refused.'] },
            { database: 'audit', status: 'not_set_up', variables: ['AUDIT_URL'] }
          ]
        }
      ])
    ).toEqual({
      environments: [
        {
          name: 'local',
          connections: [
            {
              database: 'main',
              status: 'reachable',
              target: { host: 'localhost', port: 5432, database: 'app', role: 'app' },
              server: { version: '16.4', superuser: true },
              tls: {
                mode: 'verify-full',
                default: true,
                version: 'TLSv1.3',
                allowed_unverified: false
              }
            },
            {
              database: 'staging',
              status: 'reachable',
              target: {
                host: 'db.example.com',
                port: 5432,
                database: 'configured_db',
                role: 'configured_role'
              },
              server: { version: '16.10', superuser: false },
              tls: { mode: 'require', default: false, version: null, allowed_unverified: true }
            },
            {
              database: 'analytics',
              status: 'failed',
              problem: {
                kind: 'weak_tls',
                message: 'Refused by DATABASE_URL.',
                fix: ['allow_unverified_tls: true']
              }
            },
            {
              database: 'reports',
              status: 'failed',
              problem: { kind: 'connection', message: 'Refused.' }
            },
            { database: 'audit', status: 'not_set_up', variables: ['AUDIT_URL'] }
          ]
        }
      ]
    });
  });
});
