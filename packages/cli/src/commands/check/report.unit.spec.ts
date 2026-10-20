// `renderCheck`'s report, read whole as a person sees it, and `checkJson`'s data, read whole as a
// script does: each database reachable, failed or not set up, the TLS in words, and the outcome

import { describe, expect, test } from 'bun:test';

import { HANG, VERBATIM } from '@bfloo/terminal';

import type { ServerFacts } from '../../connection/session.ts';
import { asCommand, asVariable, say } from '../../lib/utils/words.ts';
import { render } from '../../output/terminal.ts';
import {
  type Checked,
  type CheckedEnvironment,
  checkJson,
  outcomeOf,
  type Reached,
  renderCheck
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
  tls: null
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
  return render(renderCheck(environments, strict), 0);
}

describe('renderCheck', () => {
  test('shows each environment, its databases in line, and every outcome, then counts them', () => {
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
              message: ['localhost:5433 refused the connection: is PostgreSQL running there?']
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
        'local',
        '  main       ✓ PostgreSQL 16.4 · localhost:5432/app, role app · no TLS (this machine)',
        '  analytics  ✗ localhost:5433 refused the connection: is PostgreSQL running there?',
        'production',
        "  main       – not set up here: PRODUCTION_DATABASE_URL isn't set (bfloo env --env production shows where it's looked for)",
        '',
        "1 of 2 connections failed; 1 connection isn't set up here.",
        ''
      ].join('\n')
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
      words: 'TLS 1.3, server not verified (this machine)'
    },
    {
      tls: 'unverified, as the connection allows',
      reached: { tls: { mode: 'require', chosen: false }, unverified: true },
      words: '⚠ TLS 1.3, server not verified (allowed in the config)'
    }
  ] as const)('says TLS $tls in words', ({ reached, words }) => {
    expect(shown([{ name: 'local', connections: [reachable(reached, { tls: 'TLSv1.3' })] }])).toBe(
      `local\n  main  ✓ PostgreSQL 16.4 · localhost:5432/app, role app · ${words}\n\n1 connection is reachable.\n`
    );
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
    ).toBe(
      'production\n  main  ✓ PostgreSQL 16.4 · db.example.com:5432/app, role app · TLS (version not reported), server verified\n\n1 connection is reachable.\n'
    );
  });

  test('says no TLS, as the connection allows, with a warning', () => {
    expect(
      shown([
        {
          name: 'staging',
          connections: [
            reachable({ host: 'db', tls: { mode: 'disable', chosen: false }, unverified: true })
          ]
        }
      ])
    ).toBe(
      'staging\n  main  ✓ PostgreSQL 16.4 · db:5432/app, role app · ⚠ no TLS (allowed in the config)\n\n1 connection is reachable.\n'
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
    ).toBe(
      'local\n  main  ✓ PostgreSQL 16.4 · [::1]:5432/app, role postgres, superuser · no TLS (this machine)\n\n1 connection is reachable.\n'
    );
  });

  test("notes below its line an address asking for channel binding, which pg can't insist on", () => {
    expect(
      shown([{ name: 'local', connections: [reachable({ channelBinding: 'require' })] }])
    ).toBe(
      [
        'local',
        '  main  ✓ PostgreSQL 16.4 · localhost:5432/app, role app · no TLS (this machine)',
        '          channel binding: required, but pg binds only when the server offers it',
        '',
        '1 connection is reachable.',
        ''
      ].join('\n')
    );
  });

  test('writes the text that puts a failure right below it, indented', () => {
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
              fix: ['allow_unverified_tls: true']
            }
          ]
        }
      ])
    ).toBe(
      [
        'production',
        '  main  ✗ DATABASE_URL asks for sslmode=require: … configuration file with:',
        '            allow_unverified_tls: true',
        '',
        '1 of 1 connection failed.',
        ''
      ].join('\n')
    );
  });

  test('marks a database not set up as failed when --env named its environment', () => {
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
        'production',
        "  main  ✗ HOST, USER and PASSWORD aren't set (bfloo env --env production shows where they're looked for)",
        '',
        '1 of 1 connection failed.',
        ''
      ].join('\n')
    );
  });

  test.each([
    {
      outcome: 'every one reachable',
      connections: [reachable(), reachable({}, {}, 'analytics'), reachable({}, {}, 'reports')],
      said: 'All 3 connections are reachable.'
    },
    {
      outcome: 'every one checked reachable, and some not set up',
      connections: [
        reachable(),
        reachable({}, {}, 'analytics'),
        { database: 'reports', status: 'not_set_up', variables: ['A'] },
        { database: 'audit', status: 'not_set_up', variables: ['B'] }
      ],
      said: "All 2 connections are reachable; 2 connections aren't set up here."
    },
    {
      outcome: 'nothing checked',
      connections: [{ database: 'main', status: 'not_set_up', variables: ['A'] }],
      said: 'Nothing could be checked here: no environment is set up.'
    }
  ] satisfies { outcome: string; connections: Checked[]; said: string }[])(
    'ends with the outcome: $outcome',
    ({ connections, said }) => {
      expect(
        shown([{ name: 'local', connections }])
          .trimEnd()
          .split('\n')
          .at(-1)
      ).toBe(said);
    }
  );
});

describe('renderCheck, by meaning', () => {
  test("marks each ending by itself, a skipped line's plain words skipped, its variables and command as they are", () => {
    expect(
      renderCheck(
        [
          {
            name: 'local',
            connections: [
              reachable(),
              {
                database: 'stats',
                status: 'failed',
                kind: 'connection',
                message: say`${asVariable('STATS_URL')} refused.`
              },
              { database: 'audit', status: 'not_set_up', variables: ['AUDIT_URL'] }
            ]
          }
        ],
        false
      )
    ).toEqual([
      [{ text: 'local', style: 'heading' }],
      [
        '  main   ',
        { text: '✓', style: 'succeed' },
        ' ',
        HANG,
        'PostgreSQL 16.4 · localhost:5432/app, role app · no TLS (this machine)'
      ],
      ['  stats  ', { text: '✗', style: 'fail' }, ' ', HANG, asVariable('STATS_URL'), ' refused.'],
      [
        '  audit  ',
        { text: '–', style: 'skip' },
        ' ',
        HANG,
        { text: 'not set up here: ', style: 'skipped' },
        asVariable('AUDIT_URL'),
        { text: " isn't set (", style: 'skipped' },
        asCommand('bfloo env --env local'),
        { text: " shows where it's looked for)", style: 'skipped' }
      ],
      [],
      ["1 of 2 connections failed; 1 connection isn't set up here."]
    ]);
  });

  test('marks the variables and the command of a database not set up, and leaves them unskipped when --env fails it', () => {
    expect(
      renderCheck(
        [
          {
            name: 'production',
            connections: [
              { database: 'main', status: 'not_set_up', variables: ['HOST', 'USER', 'PASSWORD'] }
            ]
          }
        ],
        true
      ).at(1)
    ).toEqual([
      '  main  ',
      { text: '✗', style: 'fail' },
      ' ',
      HANG,
      ...say`${asVariable('HOST')}, ${asVariable('USER')} and ${asVariable('PASSWORD')} aren't set (${asCommand('bfloo env --env production')} shows where they're looked for)`
    ]);
  });

  test('puts the text that fixes a failure on lines below its words, never wrapped', () => {
    const lines = renderCheck(
      [
        {
          name: 'production',
          connections: [
            {
              database: 'main',
              status: 'failed',
              kind: 'weak_tls',
              message: say`${asVariable('DATABASE_URL')} asks for sslmode=require.`,
              fix: ['allow_unverified_tls: true']
            }
          ]
        }
      ],
      false
    );

    expect(lines.slice(1, 3)).toEqual([
      [
        '  main  ',
        { text: '✗', style: 'fail' },
        ' ',
        HANG,
        ...say`${asVariable('DATABASE_URL')} asks for sslmode=require.`
      ],
      ['            allow_unverified_tls: true', VERBATIM]
    ]);
  });
});

describe('renderCheck, in colour', () => {
  test("paints each mark in the spinner's colour, a skipped line's words grey, each name bold, a variable purple", () => {
    const lines = render(
      renderCheck(
        [
          {
            name: 'local',
            connections: [
              reachable(),
              { database: 'stats', status: 'failed', kind: 'connection', message: ['Refused.'] },
              { database: 'audit', status: 'not_set_up', variables: ['AUDIT_URL'] }
            ]
          }
        ],
        false
      ),
      256
    ).split('\n');

    expect(lines.slice(0, 4)).toEqual([
      '\x1b[1mlocal\x1b[22m',
      '  main   \x1b[32m✓\x1b[39m PostgreSQL 16.4 · localhost:5432/app, role app · no TLS (this machine)',
      '  stats  \x1b[31m✗\x1b[39m Refused.',
      "  audit  \x1b[90m–\x1b[39m \x1b[90mnot set up here: \x1b[39m\x1b[38;5;135mAUDIT_URL\x1b[39m\x1b[90m isn't set (\x1b[39m\x1b[1mbfloo env --env local\x1b[22m\x1b[90m shows where it's looked for)\x1b[39m"
    ]);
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

describe('checkJson', () => {
  test('gives each database by its status, what the config reached apart from what the server said', () => {
    expect(
      checkJson([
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
