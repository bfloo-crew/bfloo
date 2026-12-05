// What `bfloo init` shows, whole: the plan above its question, the summary for each thing found
// and each thing git says, a dry run, what to run next, the refusals, and the `--json` document.
// Most lines are compared as a person reads them, colour off; the tests that name the marks
// (paths, variables, commands, keys, and the marks before a note) compare the styled spans

import { describe, expect, test } from 'bun:test';

import { HANG } from '@bfloo/terminal';
import { asCommand, asKey, asName, asPath, asVariable, say } from '@bfloo/words';

import { CONFIG_DOCS } from '../../config/constants.ts';
import { mark } from '../../output/spans.ts';
import { render } from '../../output/terminal.ts';
import type { Text } from '../../output/types.ts';
import { planWith, planWithNothingFound } from './plan.fixtures.ts';
import {
  existsRefusal,
  initJson,
  insideRefusal,
  type JsonGit,
  planLines,
  planNotes,
  renderInit
} from './report.ts';
import type { FileGit, GitPlan, Plan } from './types.ts';

// A run that wrote the config, without the person seeing the plan first
const WRITTEN = { written: true, confirmed: false, text: '' };

// A dry run, its config's text a few lines
const DRY_RUN = { written: false, confirmed: false, text: 'databases: {}\n\nenvironments: {}\n' };

// The lines of any text, as a person reads them, colour off, one string per line
const shown = (text: Text) => render(text, 0).split('\n').slice(0, -1);

// The summary's lines, as a person reads them, colour off; a blank line at its end is the last
// line's break, as the report prints it
const summary = (...args: Parameters<typeof renderInit>) =>
  render(renderInit(...args), 0).split('\n');

// The commands a summary numbers as its next steps, in order: a step that is no command (a file to
// make readable) is left out
const commandsNamed = (lines: string[]) =>
  lines.flatMap((line) => {
    const [, command] = /^ {2}\d+\. (bfloo \w+)/.exec(line) ?? [];
    return command === undefined ? [] : [command];
  });

// A repository's git plan for the files given, each with its status
const repository = (
  files: FileGit[],
  more: { created?: boolean; configIgnoredBy?: string } = {}
): GitPlan => ({ found: 'repository', files, created: more.created ?? false, ...more });

// A git plan that keeps the common plan's file out already, so it notes only a ✓
const KEPT_OUT = repository([{ file: '.env.local', status: 'ignored' }]);

// The notes a written summary shows about what was found: its lines marked • – or ⚠, git saying
// only a ✓ as the plan's file is kept out of git already, each without its indent
const notesOf = (plan: Plan) =>
  summary({ ...plan, git: KEPT_OUT }, WRITTEN)
    .filter((line) => /^ {2}[•–⚠✗]/.test(line))
    .map((line) => line.trim());

// What a summary notes when no address was found
const NOTHING_FOUND = '• No PostgreSQL address in .env.local, .env.development, .env or your shell';

// The verdict line of a written summary
const DONE = 'bfloo init · done · wrote bfloo/config.yaml';

// The rows every summary of the common plan shows
const ROWS = [
  '  database      shop',
  '  schemas       public',
  '  environment   local, reads DATABASE_URL from .env.local'
];

// What to run next once an address was found
const NEXT = [
  '',
  '  Next',
  '  1. bfloo env    where each variable comes from',
  '  2. bfloo ping   connect, read-only, and check it',
  ''
];

// The notes a written summary of the common plan shows, as marked lines: the failures and the
// warnings first, the others after the rows
const gitLinesOf = (git: GitPlan, changes: Partial<Plan> = {}) =>
  summary(planWith({ git, ...changes }), WRITTEN)
    .filter((line) => /^ {2}[✓✗⚠•–]/.test(line))
    .map((line) => line.trim());

// What git says of the project, each with the lines the summary shows for it
const GIT_SAYS: { case: string; git: GitPlan; changes?: Partial<Plan>; notes: string[] }[] = [
  {
    case: 'outside a repository',
    git: { found: 'outside' },
    notes: ['– Not in a git repository: .gitignore left alone']
  },
  {
    case: 'without git',
    git: { found: 'no_git' },
    notes: ["– git isn't installed: .gitignore not checked"]
  },
  {
    case: 'when git could not answer',
    git: { found: 'unreadable', message: 'detected dubious ownership' },
    notes: ["✗ git couldn't answer, so .gitignore wasn't changed: detected dubious ownership"]
  },
  {
    case: 'when git could not answer, with --no-gitignore',
    git: { found: 'unreadable', message: 'detected dubious ownership' },
    changes: { leaveGitignore: true },
    notes: ["– git couldn't answer: detected dubious ownership"]
  },
  {
    case: 'a file kept out already',
    git: KEPT_OUT,
    notes: ['✓ .env.local is kept out of git']
  },
  {
    case: 'a line added',
    git: repository([{ file: '.env.local', status: 'added' }]),
    notes: ['✓ .env.local added to .gitignore']
  },
  {
    case: 'a .gitignore made, in a project in another folder',
    git: repository([{ file: '.env.local', status: 'added' }], { created: true }),
    changes: { where: 'apps/api' },
    notes: ['✓ apps/api/.gitignore made, with .env.local']
  },
  {
    case: 'a file left with --no-gitignore',
    git: repository([{ file: '.env.local', status: 'left' }]),
    notes: ['⚠ Left .gitignore alone (--no-gitignore): add .env.local to it']
  },
  {
    case: 'a line that could not be added',
    git: repository([
      {
        file: '.env.local',
        status: 'failed',
        message: say`Can't add to ${asPath('.gitignore')}: permission denied.`
      }
    ]),
    notes: [
      "✗ Couldn't keep .env.local out of git: Can't add to .gitignore: permission denied. Add it to .gitignore yourself before you commit."
    ]
  },
  {
    case: 'a committed .env.local',
    git: repository([{ file: '.env.local', status: 'tracked' }]),
    notes: [
      "⚠ .env.local is committed to git: if it holds a password, rotate it, as git's history keeps it"
    ]
  },
  {
    case: 'the config kept out of git',
    git: repository([{ file: '.env.local', status: 'ignored' }], {
      configIgnoredBy: '*.yaml (.gitignore)'
    }),
    notes: [
      "⚠ git keeps bfloo/config.yaml out, by *.yaml (.gitignore): it won't be committed",
      '✓ .env.local is kept out of git'
    ]
  }
];

// A project git can't speak of, each with what `--json` says of git for it
const NO_REPOSITORY: { case: string; git: GitPlan; said: JsonGit }[] = [
  {
    case: 'outside a repository',
    git: { found: 'outside' },
    said: { status: 'outside', files: [], config_ignored_by: null }
  },
  {
    case: 'without git',
    git: { found: 'no_git' },
    said: { status: 'no_git', files: [], config_ignored_by: null }
  },
  {
    case: "when git can't answer",
    git: { found: 'unreadable', message: 'detected dubious ownership' },
    said: {
      status: 'unreadable',
      message: 'detected dubious ownership',
      files: [],
      config_ignored_by: null
    }
  }
];

describe('planLines', () => {
  test('shows what would be written, the .gitignore line, and the notes, before "Write it?"', () => {
    const plan = planWith({
      found: { variables: ['DATABASE_URL'], files: ['.env.local', '.env'] },
      alsoSet: [{ variables: ['POSTGRES_URL'], files: ['.env.local'] }],
      git: repository([
        { file: '.env.local', status: 'add' },
        { file: '.env', status: 'add' }
      ])
    });

    expect(planLines(plan)).toEqual([
      say`bfloo init will write ${asPath('bfloo/config.yaml')}`,
      ['  ', 'database', '      ', HANG, asName('shop')],
      ['  ', 'schemas', '       ', HANG, asName('public')],
      [
        '  ',
        'environment',
        '   ',
        HANG,
        asName('local'),
        ', reads ',
        ...say`${asVariable('DATABASE_URL')} from ${asPath('.env.local')}, then ${asPath('.env')}`,
        ''
      ],
      [
        '  ',
        asPath('.gitignore'),
        '    ',
        HANG,
        ...say`gets ${asPath('.env.local')} and ${asPath('.env')}`
      ],
      [mark('note'), ' ', HANG, ...say`Same address also in ${asVariable('POSTGRES_URL')}`]
    ]);
  });

  test('leaves the notes out when asked to', () => {
    expect(shown(planLines(planWithNothingFound(), false))).toEqual([
      'bfloo init will write bfloo/config.yaml',
      '  database      shop',
      '  schemas       public',
      '  environment   local, reads DATABASE_URL from .env.local (not set yet)',
      '  .gitignore    gets .env.local'
    ]);
  });

  test('gives each note the mark the summary gives it', () => {
    expect(shown(planLines(planWithNothingFound()))).toContain(`${NOTHING_FOUND}`);
  });
});

describe('renderInit', () => {
  test('says the config was written, what it holds, what git now keeps out, and what to run next', () => {
    const plan = planWith({ git: repository([{ file: '.env.local', status: 'added' }]) });

    expect(summary(plan, WRITTEN)).toEqual([
      DONE,
      '',
      ...ROWS,
      '  ✓ .env.local added to .gitignore',
      ...NEXT
    ]);
  });

  test('marks the names, variables, paths and commands of the same summary, each by what it is', () => {
    const plan = planWith({ git: repository([{ file: '.env.local', status: 'added' }]) });

    expect(renderInit(plan, WRITTEN)).toEqual([
      [
        { text: 'bfloo init', style: 'command' },
        ' ',
        { label: 'done', tone: 'green' },
        ' ',
        'wrote ',
        asPath('bfloo/config.yaml')
      ],
      [],
      ['  ', 'database', '      ', HANG, asName('shop')],
      ['  ', 'schemas', '       ', HANG, asName('public')],
      [
        '  ',
        'environment',
        '   ',
        HANG,
        asName('local'),
        ', reads ',
        ...say`${asVariable('DATABASE_URL')} from ${asPath('.env.local')}`,
        ''
      ],
      [
        '  ',
        mark('ok'),
        ' ',
        HANG,
        ...say`${asPath('.env.local')} added to ${asPath('.gitignore')}`
      ],
      [],
      ['  ', { text: 'Next', style: 'heading' }],
      ['  ', '1.', ' ', asCommand('bfloo env'), '    ', HANG, 'where each variable comes from'],
      ['  ', '2.', ' ', asCommand('bfloo ping'), '   ', HANG, 'connect, read-only, and check it']
    ]);
  });

  test('says only what it did once the person saw the plan and confirmed it', () => {
    const plan = planWith({
      git: repository([{ file: '.env.local', status: 'added' }], { created: true })
    });

    expect(summary(plan, { ...WRITTEN, confirmed: true })).toEqual([
      DONE,
      '',
      '  ✓ .gitignore made, with .env.local',
      ...NEXT
    ]);
  });

  test('puts a warning or a failure first, right under the verdict, the failure before the warning, and says done with a warning', () => {
    const plan = planWith({
      unreadable: [{ file: '.env.development', reason: 'permission denied', code: 'EACCES' }],
      passedOver: [{ name: 'POSTGRES_URL', file: '.env' }],
      git: repository(
        [
          { file: '.env.local', status: 'added' },
          { file: '.env.x', status: 'failed', message: ['Nope.'] }
        ],
        { configIgnoredBy: '*.yaml (.gitignore)' }
      )
    });

    expect(summary(plan, WRITTEN)).toEqual([
      'bfloo init · done, with a warning · wrote bfloo/config.yaml',
      '',
      "  ✗ Couldn't keep .env.x out of git: Nope. Add it to .gitignore yourself before you commit.",
      "  ⚠ .env.development can't be read: permission denied, so it wasn't looked in",
      "  ⚠ git keeps bfloo/config.yaml out, by *.yaml (.gitignore): it won't be committed",
      '',
      ...ROWS,
      "  • POSTGRES_URL in .env isn't a PostgreSQL address, so it wasn't used",
      '  ✓ .env.local added to .gitignore',
      ...NEXT
    ]);
  });

  test('says done with a warning too when the plan the person confirmed held the warning', () => {
    const plan = planWith({
      unreadable: [{ file: '.env.development', reason: 'permission denied', code: 'EACCES' }],
      git: repository([{ file: '.env.local', status: 'added' }])
    });

    expect(summary(plan, { ...WRITTEN, confirmed: true }).slice(0, 4)).toEqual([
      'bfloo init · done, with a warning · wrote bfloo/config.yaml',
      '',
      '  ✓ .env.local added to .gitignore',
      ''
    ]);
  });

  test('colours the verdict label green when done, yellow with a warning or a dry run', () => {
    const toneOf = (plan: Plan, ending: typeof WRITTEN) => {
      const [verdict = []] = renderInit(plan, ending);
      return verdict.find((span) => typeof span === 'object' && 'tone' in span);
    };
    const warned = planWith({
      unreadable: [{ file: '.env.development', reason: 'permission denied', code: 'EACCES' }]
    });

    expect(toneOf(planWith(), WRITTEN)).toEqual({ label: 'done', tone: 'green' });
    expect(toneOf(planWith(), DRY_RUN)).toEqual({ label: 'dry run', tone: 'yellow' });
    expect(toneOf(warned, WRITTEN)).toEqual({ label: 'done, with a warning', tone: 'yellow' });
  });

  test('shows a dry run: what would be written and added, the text behind an edge, and that nothing was', () => {
    expect(summary(planWith(), DRY_RUN)).toEqual([
      'bfloo init · dry run · would write bfloo/config.yaml',
      '',
      ...ROWS,
      '  – Would add .env.local to .gitignore',
      '',
      '  │ databases: {}',
      '  │',
      '  │ environments: {}',
      '',
      '  Nothing written (--dry-run).',
      ''
    ]);
  });

  test('never wraps a line of a dry run, and dims its footer', () => {
    const lines = render(
      renderInit(planWith(), { ...DRY_RUN, text: `databases: ${'x'.repeat(60)}\n` }),
      16,
      30
    );

    expect(lines).toContain(`\x1b[2m│ \x1b[22mdatabases: ${'x'.repeat(60)}\n`);
    expect(lines).toContain('\x1b[2mNothing written (--dry-run).\x1b[22m');
  });

  test('lists the schemas, each as a name', () => {
    const plan = planWith({ schemas: ['public', 'App', 'a b'] });

    expect(summary(plan, WRITTEN)).toContain('  schemas       public, App and a b');
  });

  test('warns that the schemas are a starting point when the person was not asked, naming them', () => {
    const plan = planWith({ schemasAsked: false, git: repository([]) });

    expect(summary(plan, WRITTEN).slice(0, 4)).toEqual([
      'bfloo init · done, with a warning · wrote bfloo/config.yaml',
      '',
      '  ⚠ The schemas to compare, public, are a starting point, not read from your database (bfloo init never connects): check them in bfloo/config.yaml, and list every schema your migrations make',
      ''
    ]);
  });

  test('says nothing of the schemas as a starting point when the person was asked', () => {
    const plan = planWith({ schemasAsked: true });

    expect(summary(plan, WRITTEN).join('\n')).not.toContain('starting point');
  });

  test('says where it looked when nothing was found, and the line to add first', () => {
    expect(summary({ ...planWithNothingFound(), git: KEPT_OUT }, WRITTEN)).toEqual([
      DONE,
      '',
      '  database      shop',
      '  schemas       public',
      '  environment   local, reads DATABASE_URL from .env.local (not set yet)',
      `  ${NOTHING_FOUND}`,
      '  ✓ .env.local is kept out of git',
      '',
      '  Next',
      '  1. Add DATABASE_URL to .env.local:',
      '     DATABASE_URL=postgres://user:password@localhost:5432/database',
      '  2. bfloo ping   connect, read-only, and check it',
      ''
    ]);
  });

  test("says a file it couldn't read may hold the address, never that none is set", () => {
    const plan = planWithNothingFound({
      found: { variables: ['DATABASE_URL'], files: ['.env'] },
      unreadable: [{ file: '.env', reason: 'permission denied', code: 'EACCES' }],
      git: repository([{ file: '.env', status: 'ignored' }])
    });

    expect(summary(plan, WRITTEN)).toEqual([
      'bfloo init · done, with a warning · wrote bfloo/config.yaml',
      '',
      "  ⚠ .env can't be read: permission denied, so it wasn't looked in",
      '',
      '  database      shop',
      '  schemas       public',
      "  environment   local, reads DATABASE_URL from .env (can't be read)",
      '  • No PostgreSQL address in the files bfloo could read, or your shell',
      '  ✓ .env is kept out of git',
      '',
      '  Next',
      "  1. Make .env readable: bfloo couldn't look in it",
      '  2. bfloo env    where each variable comes from',
      '  3. bfloo ping   connect, read-only, and check it',
      ''
    ]);
  });

  test('says where to run what is next when the project is in another folder', () => {
    const plan = planWith({
      where: 'apps/api',
      config: 'apps/api/bfloo/config.yaml',
      git: { found: 'outside' }
    });

    expect(summary(plan, WRITTEN)).toEqual([
      'bfloo init · done · wrote apps/api/bfloo/config.yaml',
      '',
      ...ROWS,
      '  – Not in a git repository: apps/api/.gitignore left alone',
      '',
      '  Next, in apps/api:',
      '  1. bfloo env    where each variable comes from',
      '  2. bfloo ping   connect, read-only, and check it',
      ''
    ]);
  });

  test('marks the paths and variables of the notes about what was found', () => {
    const plan = planWith({
      unreadable: [{ file: '.env.development', reason: 'permission denied', code: 'EACCES' }],
      passedOver: [{ name: 'POSTGRES_URL', file: '.env' }, { name: 'DATABASE_URL' }],
      alternatives: [{ variables: ['PGHOST', 'PGUSER'], files: [] }]
    });

    expect(planNotes(plan)).toEqual([
      [
        mark('warn'),
        ' ',
        HANG,
        ...say`${asPath('.env.development')} can't be read: permission denied, so it wasn't looked in`
      ],
      [
        mark('note'),
        ' ',
        HANG,
        ...say`${asVariable('POSTGRES_URL')} in ${asPath('.env')} isn't a PostgreSQL address, so it wasn't used`
      ],
      [
        mark('warn'),
        ' ',
        HANG,
        ...say`${asVariable('DATABASE_URL')} in your shell isn't a PostgreSQL address, and hides the one in ${asPath('.env.local')} while it is set`
      ],
      [
        mark('note'),
        ' ',
        HANG,
        ...say`Also found ${asVariable('PGHOST')} and ${asVariable('PGUSER')} in your shell, not used: edit the connection in ${asPath('bfloo/config.yaml')} to use it`
      ]
    ]);
  });

  test('marks the file a committed .env is moved to, and the failure git gave', () => {
    const plan = planWith({
      found: { variables: ['DATABASE_URL'], files: ['.env'] },
      git: repository([
        { file: '.env', status: 'tracked' },
        {
          file: '.env.local',
          status: 'failed',
          message: say`Can't add to ${asPath('.gitignore')}: permission denied.`
        }
      ])
    });

    expect(renderInit(plan, WRITTEN).slice(2, 4)).toEqual([
      [
        '  ',
        mark('fail'),
        ' ',
        HANG,
        ...say`Couldn't keep ${asPath('.env.local')} out of git: Can't add to ${asPath('.gitignore')}: permission denied. Add it to ${asPath('.gitignore')} yourself before you commit.`
      ],
      [
        '  ',
        mark('warn'),
        ' ',
        HANG,
        ...say`${asPath('.env')} is committed to git: if it holds a password, move ${asVariable('DATABASE_URL')} to ${asPath('.env.local')}, list ${asPath('.env.local')} in ${asKey('env_files')}, keep it out of git, and rotate the password, as git's history keeps it`
      ]
    ]);
  });

  test.each([
    {
      case: 'an unreadable file',
      plan: planWith({
        unreadable: [{ file: '.env.development', reason: 'permission denied', code: 'EACCES' }]
      }),
      notes: ["⚠ .env.development can't be read: permission denied, so it wasn't looked in"]
    },
    {
      case: 'nothing for a .env that is a folder, a virtualenv',
      plan: planWith({ unreadable: [{ file: '.env', reason: 'it is a folder', code: 'EISDIR' }] }),
      notes: []
    },
    {
      case: 'an address passed over in a file',
      plan: planWith({ passedOver: [{ name: 'POSTGRES_URL', file: '.env' }] }),
      notes: ["• POSTGRES_URL in .env isn't a PostgreSQL address, so it wasn't used"]
    },
    {
      case: 'an address passed over in the shell',
      plan: planWith({ passedOver: [{ name: 'POSTGRES_URL' }] }),
      notes: ["• POSTGRES_URL in your shell isn't a PostgreSQL address, so it wasn't used"]
    },
    {
      case: "a shell's address that hides the file's the config reads",
      plan: planWith({ passedOver: [{ name: 'DATABASE_URL' }] }),
      notes: [
        "⚠ DATABASE_URL in your shell isn't a PostgreSQL address, and hides the one in .env.local while it is set"
      ]
    },
    {
      case: 'another address not used',
      plan: planWith({ alternatives: [{ variables: ['POSTGRES_URL'], files: ['.env'] }] }),
      notes: [
        '• Also found POSTGRES_URL in .env, not used: edit the connection in bfloo/config.yaml to use it'
      ]
    },
    {
      case: 'other names holding the same address',
      plan: planWith({
        alsoSet: [
          { variables: ['POSTGRES_URL'], files: ['.env.local'] },
          { variables: ['PGHOST', 'PGDATABASE', 'PGUSER'], files: ['.env.local'] }
        ]
      }),
      notes: ['• Same address also in POSTGRES_URL, and in PGHOST, PGDATABASE and PGUSER']
    },
    {
      case: 'an address above a project that has none',
      plan: planWithNothingFound({
        elsewhere: [{ file: '../../.env', variables: ['DATABASE_URL'] }]
      }),
      notes: [
        NOTHING_FOUND,
        '• ../../.env sets DATABASE_URL: list it in env_files if bfloo should read it'
      ]
    },
    {
      case: '.env a folder, without its unreadable note',
      plan: planWithNothingFound({
        envPassedOver: 'folder',
        unreadable: [{ file: '.env', reason: 'it is a folder', code: 'EISDIR' }]
      }),
      notes: [NOTHING_FOUND, '• .env is a folder, so the address goes in .env.local']
    },
    {
      case: '.env committed to git',
      plan: planWithNothingFound({ envPassedOver: 'tracked' }),
      notes: [NOTHING_FOUND, '• .env is committed to git, so the address goes in .env.local']
    },
    {
      case: 'variables from the shell alone',
      plan: planWith({
        source: 'shell',
        found: { variables: ['PGHOST', 'PGDATABASE', 'PGUSER'], files: [] }
      }),
      notes: ['⚠ Teammates and CI need PGHOST, PGDATABASE and PGUSER set in their shell too']
    }
  ])('notes $case', ({ plan, notes }) => {
    expect([...notesOf(plan)].sort()).toEqual([...notes].sort());
  });

  test.each(GIT_SAYS)('says what git says $case', ({ git, changes, notes }) => {
    expect(gitLinesOf(git, changes)).toEqual(notes);
  });

  test.each([
    {
      case: 'the file the address is read from: move it whole',
      files: ['.env'],
      note: "⚠ .env is committed to git: if it holds a password, move DATABASE_URL to .env.local, list .env.local in env_files, keep it out of git, and rotate the password, as git's history keeps it"
    },
    {
      case: 'a file another overrides: rotate it',
      files: ['.env.local', '.env'],
      note: "⚠ .env is committed to git: if it holds a password, rotate it, as git's history keeps it"
    }
  ])('says what to do about a committed .env, $case', ({ files, note }) => {
    const plan = planWith({
      found: { variables: ['DATABASE_URL'], files: [...files] },
      git: repository([{ file: '.env', status: 'tracked' }])
    });

    expect(summary(plan, WRITTEN)).toContain(`  ${note}`);
  });

  test('says to keep the password out of a committed file the address is still to be set in', () => {
    const plan = planWithNothingFound({
      git: repository([{ file: '.env.local', status: 'tracked' }])
    });

    expect(summary(plan, WRITTEN)).toContain(
      '  ⚠ .env.local is committed to git: keep the password out of it, in a file git ignores'
    );
  });
});

describe('initJson', () => {
  test('gives the facts of a written config, every list there even when empty', () => {
    const plan = planWith({ git: repository([{ file: '.env.local', status: 'added' }]) });

    expect(initJson(plan, WRITTEN)).toEqual({
      project: '/work/shop',
      config: 'bfloo/config.yaml',
      written: true,
      engine: { name: 'postgresql' },
      database: 'shop',
      schemas: { names: ['public'], source: 'asked' },
      environment: 'local',
      connection: {
        found: 'files',
        variables: ['DATABASE_URL'],
        files: ['.env.local'],
        also_set: [],
        alternatives: [],
        passed_over: [],
        unreadable: [],
        elsewhere: []
      },
      git: {
        status: 'repository',
        files: [{ file: '.env.local', status: 'added' }],
        config_ignored_by: null
      },
      next: ['bfloo env', 'bfloo ping']
    });
  });

  test('gives every list filled, each from its own field, and each git status', () => {
    const plan = planWith({
      found: { variables: ['DATABASE_URL'], files: ['.env.local', '.env'] },
      alsoSet: [{ variables: ['POSTGRES_URL'], files: ['.env.local'] }],
      alternatives: [{ variables: ['PGHOST', 'PGDATABASE', 'PGUSER'], files: [] }],
      passedOver: [{ name: 'POSTGRES_URL', file: '.env' }, { name: 'DATABASE_URL' }],
      unreadable: [{ file: '.env.development', reason: 'permission denied', code: 'EACCES' }],
      elsewhere: [{ file: '../.env', variables: ['DATABASE_URL'] }],
      git: repository(
        [
          { file: '.env.local', status: 'tracked' },
          {
            file: '.env',
            status: 'failed',
            message: say`Can't add to ${asPath('.gitignore')}: permission denied.`
          }
        ],
        { configIgnoredBy: '*.yaml (.gitignore)' }
      )
    });

    expect(initJson(plan, WRITTEN)).toMatchObject({
      connection: {
        variables: ['DATABASE_URL'],
        files: ['.env.local', '.env'],
        also_set: [{ variables: ['POSTGRES_URL'], files: ['.env.local'] }],
        alternatives: [{ variables: ['PGHOST', 'PGDATABASE', 'PGUSER'], files: [] }],
        passed_over: [
          { name: 'POSTGRES_URL', file: '.env' },
          { name: 'DATABASE_URL', file: null }
        ],
        unreadable: [{ file: '.env.development', reason: 'permission denied' }],
        elsewhere: [{ file: '../.env', variables: ['DATABASE_URL'] }]
      },
      git: {
        status: 'repository',
        files: [
          { file: '.env.local', status: 'tracked' },
          {
            file: '.env',
            status: 'failed',
            message: "Can't add to .gitignore: permission denied."
          }
        ],
        config_ignored_by: '*.yaml (.gitignore)'
      }
    });
  });

  test('says the schemas were asked, or are a starting point when the person was not', () => {
    const asked = planWith({ schemas: ['public', 'app'], schemasAsked: true });
    const unasked = planWith({ schemas: ['public'], schemasAsked: false });

    expect(initJson(asked, WRITTEN).schemas).toEqual({
      names: ['public', 'app'],
      source: 'asked'
    });
    expect(initJson(unasked, WRITTEN).schemas).toEqual({
      names: ['public'],
      source: 'starting_point'
    });
  });

  test('gives a dry run the text, and a line to be added as would_add', () => {
    expect(initJson(planWith(), DRY_RUN)).toMatchObject({
      written: false,
      git: { files: [{ file: '.env.local', status: 'would_add' }] },
      text: DRY_RUN.text
    });
  });

  test.each(NO_REPOSITORY)('gives no git files $case', ({ git, said }) => {
    expect(initJson(planWith({ git }), WRITTEN).git).toEqual(said);
  });

  test('gives with no address found only the ping to run, its variable and file to set first', () => {
    expect(initJson(planWithNothingFound(), WRITTEN)).toMatchObject({
      connection: { found: 'none', variables: ['DATABASE_URL'], files: ['.env.local'] },
      next: ['bfloo ping']
    });
  });

  // The text and the JSON name the same commands, in each case of the plan
  test.each<{ case: string; plan: Plan; next: string[] }>([
    { case: 'an address found', plan: planWith(), next: ['bfloo env', 'bfloo ping'] },
    { case: 'no address, every file read', plan: planWithNothingFound(), next: ['bfloo ping'] },
    {
      case: 'no address, a file that could not be read',
      plan: planWithNothingFound({
        found: { variables: ['DATABASE_URL'], files: ['.env'] },
        unreadable: [{ file: '.env', reason: 'permission denied', code: 'EACCES' }]
      }),
      next: ['bfloo env', 'bfloo ping']
    }
  ])('gives the commands the text names, with $case', ({ plan, next }) => {
    expect(initJson(plan, WRITTEN).next).toEqual(next);
    expect(commandsNamed(summary(plan, WRITTEN))).toEqual(next);
  });
});

describe('the refusals', () => {
  test('say a config is here, how to see and test it, how to add to it, and where the manual is', () => {
    const { text, message } = existsRefusal('bfloo/config.yaml');

    expect(render(text, 0)).toBe(
      [
        '✗ bfloo/config.yaml is here already',
        '',
        '  Next: bfloo env shows what it reads, bfloo ping tests it; to add a database or an environment, edit it.',
        `  ${CONFIG_DOCS}`,
        ''
      ].join('\n')
    );
    expect(message).toBe(
      `bfloo/config.yaml is here already. bfloo env shows what it reads, bfloo ping tests it; to add a database or an environment, edit it. ${CONFIG_DOCS}`
    );
  });

  test('say the folder belongs to a project above, naming it in words and its config as a field', () => {
    const { text, message } = insideRefusal('..', '../bfloo/config.yaml');

    expect(render(text, 0)).toBe(
      [
        '✗ This folder belongs to the Bfloo project in the folder above already',
        '',
        '  config   ../bfloo/config.yaml',
        '',
        '  Next: bfloo ping works from here. A second project here would hide that one.',
        ''
      ].join('\n')
    );
    expect(message).toBe(
      'This folder belongs to the Bfloo project in the folder above already (../bfloo/config.yaml). bfloo ping works from here. A second project here would hide that one.'
    );
  });

  test('say the project is in a path when it is further above, marked as one', () => {
    expect(render(insideRefusal('../..', '../../bfloo/config.yaml').text, 0)).toStartWith(
      '✗ This folder belongs to the Bfloo project in ../.. already\n'
    );
    expect(insideRefusal('../..', '../../bfloo/config.yaml').text[0]).toContainEqual(
      asPath('../..')
    );
  });

  test('say the project is here, not "in .", when the folder is the one bfloo runs in', () => {
    expect(render(insideRefusal('.', 'bfloo/config.yaml').text, 0)).toStartWith(
      '✗ This folder belongs to the Bfloo project here already\n'
    );
  });
});
