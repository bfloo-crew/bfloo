// What `bfloo init` shows, whole: the plan above its question, the summary for each thing found
// and each thing git says, a dry run, what to run next, the refusals, and the `--json` document.
// Most lines are compared as a person reads them, colour off; the tests that name the marks
// (paths, variables, commands, keys, and the marks before a note) compare the styled spans

import { describe, expect, test } from 'bun:test';

import { type Ending, HANG, markSlot, VERBATIM } from '@bfloo/terminal';

import { CONFIG_DOCS } from '../../config/constants.ts';
import { asCommand, asKey, asPath, asVariable, say } from '../../lib/utils/words.ts';
import { render } from '../../output/terminal.ts';
import type { Line, StyledSpan, Text } from '../../output/types.ts';
import { planWith, planWithNothingFound } from './plan.fixtures.ts';
import {
  existsWords,
  initJson,
  insideWords,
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

// A note's mark as the summary styles it: the mark in its slot, styled as that mark
const mark = (key: Ending): StyledSpan => ({ text: markSlot(key), style: key });

// The common plan's rows as the summary styles them, DATABASE_URL and .env.local marked
const STYLED_ROWS: Line[] = [
  ['  ', 'engine', '       ', HANG, 'PostgreSQL 16'],
  ['  ', 'database', '     ', HANG, 'main'],
  [
    '  ',
    'environment',
    '  ',
    HANG,
    ...say`local reads ${asVariable('DATABASE_URL')} from ${asPath('.env.local')}`
  ]
];

// What to run next once an address was found, as the summary styles it: each command marked
const STYLED_NEXT: Line[] = [
  [],
  ['Next:'],
  ['  ', asCommand('bfloo env'), '      ', HANG, 'where each variable comes from'],
  ['  ', asCommand('bfloo check'), '    ', HANG, 'connect, read-only, and check it']
];

// A repository's git plan for the files given, each with its status
const repository = (
  files: FileGit[],
  more: { created?: boolean; configIgnoredBy?: string } = {}
): GitPlan => ({ found: 'repository', files, created: more.created ?? false, ...more });

// A git plan that keeps the common plan's file out already, so it notes only a ✓
const KEPT_OUT = repository([{ file: '.env.local', status: 'ignored' }]);

// The notes a written summary shows about what was found, its lines marked – or ⚠, git saying
// only a ✓ as the plan's file is kept out of git already
const notesOf = (plan: Plan) =>
  summary({ ...plan, git: KEPT_OUT }, WRITTEN).filter((line) => /^[–⚠]/.test(line));

// What a summary notes when no address was found
const NOTHING_FOUND = '– No PostgreSQL address in .env.local, .env.development, .env or your shell';

// The rows every summary of the common plan starts with
const ROWS = [
  '  engine       PostgreSQL 16',
  '  database     main',
  '  environment  local reads DATABASE_URL from .env.local'
];

// What to run next once an address was found
const NEXT = [
  '',
  'Next:',
  '  bfloo env      where each variable comes from',
  '  bfloo check    connect, read-only, and check it',
  ''
];

// The lines a written summary of the common plan shows between its rows and what's next: what git
// says, and init did
const gitLinesOf = (git: GitPlan, changes: Partial<Plan> = {}) =>
  summary(planWith({ git, ...changes }), WRITTEN).slice(ROWS.length + 1, -NEXT.length);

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
    notes: ['✓ Added .env.local to .gitignore']
  },
  {
    case: 'a .gitignore made, in a project in another folder',
    git: repository([{ file: '.env.local', status: 'added' }], { created: true }),
    changes: { where: 'apps/api' },
    notes: ['✓ Made apps/api/.gitignore with .env.local']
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
      '✓ .env.local is kept out of git',
      "⚠ git keeps bfloo/config.yaml out, by *.yaml (.gitignore): it won't be committed"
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
      ['  ', 'engine', '       ', HANG, 'PostgreSQL 16'],
      ['  ', 'database', '     ', HANG, 'main'],
      [
        '  ',
        'environment',
        '  ',
        HANG,
        ...say`local reads ${asVariable('DATABASE_URL')} from ${asPath('.env.local')}, then ${asPath('.env')}`
      ],
      [
        '  ',
        asPath('.gitignore'),
        '   ',
        HANG,
        ...say`gets ${asPath('.env.local')} and ${asPath('.env')}`
      ],
      [mark('skip'), ' ', HANG, ...say`Same address also in ${asVariable('POSTGRES_URL')}`]
    ]);
  });

  test('leaves the notes out when asked to', () => {
    expect(shown(planLines(planWithNothingFound(), false))).toEqual([
      'bfloo init will write bfloo/config.yaml',
      '  engine       PostgreSQL 16',
      '  database     main',
      '  environment  local reads DATABASE_URL from .env.local (not set yet)',
      '  .gitignore   gets .env.local'
    ]);
  });
});

describe('renderInit', () => {
  test('says what it wrote, how, what git now keeps out, and what to run next', () => {
    const plan = planWith({ git: repository([{ file: '.env.local', status: 'added' }]) });

    expect(renderInit(plan, WRITTEN)).toEqual([
      [mark('succeed'), ' ', HANG, 'Wrote ', asPath('bfloo/config.yaml')],
      ...STYLED_ROWS,
      [
        mark('succeed'),
        ' ',
        HANG,
        ...say`Added ${asPath('.env.local')} to ${asPath('.gitignore')}`
      ],
      ...STYLED_NEXT
    ]);
  });

  test('shows the plain text of the same summary, as a person without colour reads it', () => {
    const plan = planWith({ git: repository([{ file: '.env.local', status: 'added' }]) });

    expect(summary(plan, WRITTEN)).toEqual([
      '✓ Wrote bfloo/config.yaml',
      ...ROWS,
      '✓ Added .env.local to .gitignore',
      ...NEXT
    ]);
  });

  test('says only what it did once the person saw the plan and confirmed it', () => {
    const plan = planWith({
      git: repository([{ file: '.env.local', status: 'added' }], { created: true })
    });

    expect(summary(plan, { ...WRITTEN, confirmed: true })).toEqual([
      '✓ Wrote bfloo/config.yaml',
      '✓ Made .gitignore with .env.local',
      ...NEXT
    ]);
  });

  test('shows a dry run: what would be written and added, the text, and that nothing was', () => {
    expect(renderInit(planWith(), DRY_RUN)).toEqual([
      [mark('skip'), ' ', HANG, 'Would write ', asPath('bfloo/config.yaml')],
      ...STYLED_ROWS,
      [
        mark('skip'),
        ' ',
        HANG,
        ...say`Would add ${asPath('.env.local')} to ${asPath('.gitignore')}`
      ],
      [],
      ['  databases: {}', VERBATIM],
      [],
      ['  environments: {}', VERBATIM],
      [],
      ['Nothing written (--dry-run).']
    ]);
  });

  test('says where it looked when nothing was found, and the line to add first', () => {
    expect(renderInit({ ...planWithNothingFound(), git: KEPT_OUT }, WRITTEN)).toEqual([
      [mark('succeed'), ' ', HANG, 'Wrote ', asPath('bfloo/config.yaml')],
      ['  ', 'engine', '       ', HANG, 'PostgreSQL 16'],
      ['  ', 'database', '     ', HANG, 'main'],
      [
        '  ',
        'environment',
        '  ',
        HANG,
        ...say`local reads ${asVariable('DATABASE_URL')} from ${asPath('.env.local')} (not set yet)`
      ],
      [
        mark('skip'),
        ' ',
        HANG,
        ...say`No PostgreSQL address in ${asPath('.env.local')}, ${asPath('.env.development')}, ${asPath('.env')} or your shell`
      ],
      [mark('succeed'), ' ', HANG, ...say`${asPath('.env.local')} is kept out of git`],
      [],
      ['Next:'],
      ['  1. ', HANG, ...say`Add ${asVariable('DATABASE_URL')} to ${asPath('.env.local')}:`],
      [
        ...say`       ${asVariable('DATABASE_URL')}=postgres://user:password@localhost:5432/database`,
        VERBATIM
      ],
      ['  2. ', asCommand('bfloo check'), '    ', HANG, 'connect, read-only, and check it']
    ]);
  });

  test("says a file it couldn't read may hold the address, never that none is set", () => {
    const plan = planWithNothingFound({
      found: { variables: ['DATABASE_URL'], files: ['.env'] },
      unreadable: [{ file: '.env', reason: 'permission denied', code: 'EACCES' }],
      git: repository([{ file: '.env', status: 'ignored' }])
    });

    expect(summary(plan, WRITTEN)).toEqual([
      '✓ Wrote bfloo/config.yaml',
      '  engine       PostgreSQL 16',
      '  database     main',
      '  environment  local reads DATABASE_URL from .env (not found)',
      "⚠ .env can't be read: permission denied, so it wasn't looked in",
      '– No PostgreSQL address in the files bfloo could read, or your shell',
      '✓ .env is kept out of git',
      '',
      'Next:',
      "  1. Make .env readable: bfloo couldn't look in it",
      '  2. bfloo env      where each variable comes from',
      '  3. bfloo check    connect, read-only, and check it',
      ''
    ]);
  });

  test('says where to run what is next when the project is in another folder', () => {
    const plan = planWith({
      where: 'apps/api',
      config: 'apps/api/bfloo/config.yaml',
      git: { found: 'outside' }
    });

    expect(renderInit(plan, WRITTEN)).toEqual([
      [mark('succeed'), ' ', HANG, 'Wrote ', asPath('apps/api/bfloo/config.yaml')],
      ...STYLED_ROWS,
      [
        mark('skip'),
        ' ',
        HANG,
        ...say`Not in a git repository: ${asPath('apps/api/.gitignore')} left alone`
      ],
      [],
      say`Next, in ${asPath('apps/api')}:`,
      ...STYLED_NEXT.slice(2)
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
        mark('skip'),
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
        mark('skip'),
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

    expect(renderInit(plan, WRITTEN).slice(4, 6)).toEqual([
      [
        mark('fail'),
        ' ',
        HANG,
        ...say`Couldn't keep ${asPath('.env.local')} out of git: Can't add to ${asPath('.gitignore')}: permission denied. Add it to ${asPath('.gitignore')} yourself before you commit.`
      ],
      [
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
      notes: ["– POSTGRES_URL in .env isn't a PostgreSQL address, so it wasn't used"]
    },
    {
      case: 'an address passed over in the shell',
      plan: planWith({ passedOver: [{ name: 'POSTGRES_URL' }] }),
      notes: ["– POSTGRES_URL in your shell isn't a PostgreSQL address, so it wasn't used"]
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
        '– Also found POSTGRES_URL in .env, not used: edit the connection in bfloo/config.yaml to use it'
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
      notes: ['– Same address also in POSTGRES_URL, and in PGHOST, PGDATABASE and PGUSER']
    },
    {
      case: 'an address above a project that has none',
      plan: planWithNothingFound({
        elsewhere: [{ file: '../../.env', variables: ['DATABASE_URL'] }]
      }),
      notes: [
        NOTHING_FOUND,
        '– ../../.env sets DATABASE_URL: list it in env_files if bfloo should read it'
      ]
    },
    {
      case: '.env a folder, without its unreadable note',
      plan: planWithNothingFound({
        envPassedOver: 'folder',
        unreadable: [{ file: '.env', reason: 'it is a folder', code: 'EISDIR' }]
      }),
      notes: [NOTHING_FOUND, '– .env is a folder, so the address goes in .env.local']
    },
    {
      case: '.env committed to git',
      plan: planWithNothingFound({ envPassedOver: 'tracked' }),
      notes: [NOTHING_FOUND, '– .env is committed to git, so the address goes in .env.local']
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
    expect(notesOf(plan)).toEqual([...notes]);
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

    expect(summary(plan, WRITTEN)).toContain(note);
  });

  test('says to keep the password out of a committed file the address is still to be set in', () => {
    const plan = planWithNothingFound({
      git: repository([{ file: '.env.local', status: 'tracked' }])
    });

    expect(summary(plan, WRITTEN)).toContain(
      '⚠ .env.local is committed to git: keep the password out of it, in a file git ignores'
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
      engine: { name: 'postgresql', version: '16' },
      database: 'main',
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
      next: ['bfloo env', 'bfloo check']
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

  test('gives with no address found only the check to run, its variable and file to set first', () => {
    expect(initJson(planWithNothingFound(), WRITTEN)).toMatchObject({
      connection: { found: 'none', variables: ['DATABASE_URL'], files: ['.env.local'] },
      next: ['bfloo check']
    });
  });
});

describe('the refusals', () => {
  test('say a config is here, how to see and test it, and how to add to it', () => {
    expect(existsWords('bfloo/config.yaml')).toEqual([
      say`${asPath('bfloo/config.yaml')} is here already.`,
      say`${asCommand('bfloo env')} shows what it reads and ${asCommand('bfloo check')} tests it; to add a database or an environment, edit it: ${CONFIG_DOCS}`
    ]);
  });

  test('say the folder belongs to a project above, which bfloo already works in', () => {
    expect(insideWords('../..', '../../bfloo/config.yaml')).toEqual([
      say`This folder already belongs to the bfloo project in ${asPath('../..')} (${asPath('../../bfloo/config.yaml')}).`,
      say`bfloo works from here: run ${asCommand('bfloo check')}. A second project here would hide that one.`,
      say`To add a database or an environment, edit ${asPath('../../bfloo/config.yaml')}.`
    ]);
  });

  test('say the project is here, not "in .", when the folder is the one bfloo runs in', () => {
    expect(insideWords('.', 'bfloo/config.yaml')[0]).toEqual(
      say`This folder already belongs to the bfloo project here (${asPath('bfloo/config.yaml')}).`
    );
  });
});
