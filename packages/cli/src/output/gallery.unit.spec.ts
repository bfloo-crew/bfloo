// A small gallery of the designed layouts of the output, built from the shared pieces and compared
// whole, as plain text and in 16 colours, so a command that switches to the pieces can rely on
// what they look like together: the review's verdict, direction, counts and a two-item tree, then
// the next step and a footer, under a verdict that wraps like a terminal's; a review that
// accepts a danger (as of 2026-11-23), and a failed one with its entry to paste; the layouts of
// `ping`, `env` and `init`, each as its command's report puts it together; the errors of a run
// that made no tables and of a throwaway on another PostgreSQL (as of 2026-11-23); the help of
// `review` and of `gate`; and a gate given `--base` (as of 2026-11-23)

import { describe, expect, test } from 'bun:test';

import type { ServerFacts } from '@bfloo/database/connection/session';
import type { Settings } from '@bfloo/database/connection/settings';
import { asCommand, asKey, asName, asPath, asTyped, asVariable, say } from '@bfloo/words';

import { NO_ACCEPTING } from '../acceptance/accepting.ts';
import { ACCEPTED_DANGERS_DOCS, ACCEPTED_DANGERS_PROBLEM_DOCS } from '../acceptance/constants.ts';
import { GATE as GATE_COMMAND } from '../commands/gate/command.ts';
import { GATE_OPTIONS } from '../commands/gate/options.ts';
import { REVIEW as REVIEW_COMMAND } from '../commands/review/command.ts';
import { REVIEW_OPTIONS } from '../commands/review/options.ts';
import { CONFIG_DOCS, CONFIG_PROBLEM_DOCS } from '../config/constants.ts';
import type { Problem } from '../lib/problems.ts';
import { MANUAL_FOLDER } from '../manual/folder.ts';
import { missingOptions } from '../pipeline/options.ts';
import { refusal } from '../pipeline/refusal.ts';
import { noTablesProblem, replayProblemOf } from '../pipeline/replay-problem.ts';
import { type ThrowawaySource, throwawayVersionProblem } from '../pipeline/throwaway-version.ts';
import { exitCodesLine } from '../program/help.fixtures.ts';
import { commandHelp } from '../program/help.ts';
import { parse } from '../program/parse.ts';
import { optionsHelp } from '../program/wrong-call.ts';
import { acceptingAdvice, uncommittedNote } from '../report/accepting.ts';
import { deployedNameWords, earlierNoteWords, skippedWords } from '../report/review-words.ts';
import { checkedWords, notCheckedWords, replayedWords } from '../report/scope-words.ts';
import { VERSION } from '../version/version.ts';
import { countsLine } from './counts.ts';
import { directionLines } from './direction.ts';
import { errorBlock } from './error-block.ts';
import { footerLines } from './footer.ts';
import { columnLine, hung, indented } from './layout.ts';
import { urlLink } from './links.ts';
import { nextStep, nextSteps } from './next-step.ts';
import { renderProblems } from './problem-list.ts';
import { mark } from './spans.ts';
import { render } from './terminal.ts';
import { tree } from './tree.ts';
import type { Line, Outcome, Text } from './types.ts';
import { verdictLine } from './verdict.ts';

// The manual's page for the findings
const FINDINGS = `${MANUAL_FOLDER}findings.md`;

// A failed review as the design draws it: the verdict, the direction, the counts, a table with a
// danger and a note, what to do, a link, and a left-out table, each part moved in by the report
const REVIEW: Text = [
  verdictLine('review', { label: 'failed', tone: 'red' }, ['1 danger blocks this pull request']),
  [],
  ...directionLines({
    from: { name: 'main', commit: '6d062a8' },
    to: { name: 'drop-nickname', commit: '751f309' },
    kind: 'change',
    note: 'from where drop-nickname branched off main'
  }).map((line) => indented(line, 2)),
  [],
  indented(
    countsLine([
      { count: 2, singular: 'change' },
      { mark: 'fail', count: 1, singular: 'danger' },
      { mark: 'warn', count: 0, singular: 'warning' },
      { mark: 'note', count: 1, singular: 'note' }
    ]),
    2
  ),
  [],
  ...tree([
    {
      name: 'users',
      children: [
        {
          mark: 'fail',
          name: 'nickname',
          text: ['dropped: its data is lost'],
          code: 'column-dropped'
        },
        {
          mark: 'note',
          name: 'users_email_idx',
          text: [
            'index added: if it is not built CONCURRENTLY, writes to users wait until it is done'
          ],
          code: 'index-added'
        }
      ]
    }
  ]).map((line) => indented(line, 2)),
  [],
  indented(
    nextStep(['fix the danger, or accept it: add this entry to bfloo/accepted-dangers.yaml.']),
    2
  ),
  indented(['What each finding means: ', urlLink(FINDINGS)], 2),
  [],
  ...footerLines([
    replayedWords('16.11'),
    checkedWords(),
    notCheckedWords(),
    ['Not compared: ', asPath('drizzle.__drizzle_migrations'), " (Drizzle's own table)"]
  ]).map((line) => indented(line, 2))
];

// A review whose one danger the project's file accepts, as the design draws it: a yellow pass, the
// counts remarking what was accepted, the danger's row ending with where its entry is, the note
// beside it, and no next step, since nothing is left to do
const ACCEPTED_REVIEW: Text = [
  verdictLine('review', { label: 'passed', tone: 'yellow' }, ['1 danger accepted']),
  [],
  ...directionLines({
    from: { name: 'main', commit: '6d062a8' },
    to: { name: 'drop-nickname', commit: '751f309' },
    kind: 'change',
    note: 'from where drop-nickname branched off main'
  }).map((line) => indented(line, 2)),
  [],
  indented(
    countsLine([
      { count: 2, singular: 'change' },
      { mark: 'fail', count: 1, singular: 'danger', remark: '(1 accepted)' },
      { mark: 'warn', count: 0, singular: 'warning' },
      { mark: 'note', count: 1, singular: 'note' }
    ]),
    2
  ),
  [],
  ...tree([
    {
      name: 'users',
      children: [
        {
          mark: 'fail',
          name: 'nickname',
          text: [
            'dropped: its data is lost (accepted, ',
            asPath('bfloo/accepted-dangers.yaml:5'),
            ')'
          ],
          code: 'column-dropped'
        },
        {
          mark: 'note',
          name: 'users_email_idx',
          text: [
            'index added: if it is not built CONCURRENTLY, writes to users wait until it is done'
          ],
          code: 'index-added'
        }
      ]
    }
  ]).map((line) => indented(line, 2)),
  [],
  indented(['What each finding means: ', urlLink(FINDINGS)], 2)
];

// A review whose one danger an entry from before the pull request accepts, as the design draws it
// (as of 2026-11-23): the same yellow pass, saying it was accepted earlier, the row ending with
// `accepted earlier` and where its entry is, and a note under the row saying to check the reason
const ACCEPTED_EARLIER_REVIEW: Text = [
  verdictLine('review', { label: 'passed', tone: 'yellow' }, ['1 danger accepted earlier']),
  [],
  ...directionLines({
    from: { name: 'main', commit: '6d062a8' },
    to: { name: 'drop-nickname', commit: '751f309' },
    kind: 'change',
    note: 'from where drop-nickname branched off main'
  }).map((line) => indented(line, 2)),
  [],
  indented(
    countsLine([
      { count: 1, singular: 'change' },
      { mark: 'fail', count: 1, singular: 'danger', remark: '(1 accepted)' },
      { mark: 'warn', count: 0, singular: 'warning' },
      { mark: 'note', count: 0, singular: 'note' }
    ]),
    2
  ),
  [],
  ...tree([
    {
      name: 'users',
      children: [
        {
          mark: 'fail',
          name: 'nickname',
          text: [
            'dropped: its data is lost (accepted earlier, ',
            asPath('bfloo/accepted-dangers.yaml:5'),
            ')'
          ],
          code: 'column-dropped',
          after: [['the entry is older than this pull request: check that its reason still holds']]
        }
      ]
    }
  ]).map((line) => indented(line, 2)),
  [],
  indented(['What each finding means: ', urlLink(FINDINGS)], 2)
];

// A gate over one row, as the design draws the gate across several pull requests (as of
// 2026-11-23): the verdict, the direction from the commit deployed to the head, the counts with
// the one danger, the row and what goes under it, and the link to the findings
function gateFrame(
  verdict: 'passed' | 'failed',
  summary: Line,
  row: { name: string; text: Line; code: string; after?: Line[] }
): Text {
  return [
    verdictLine(
      'gate',
      verdict === 'passed' ? { label: 'passed', tone: 'yellow' } : { label: 'failed', tone: 'red' },
      summary
    ),
    [],
    ...directionLines({
      from: { name: 'main', commit: '35e3b30' },
      to: { name: 'main', commit: '751f309' },
      kind: 'change',
      note: 'from the commit deployed to the head'
    }).map((line) => indented(line, 2)),
    [],
    indented(
      countsLine([
        { count: 1, singular: 'change' },
        {
          mark: 'fail',
          count: 1,
          singular: 'danger',
          ...(verdict === 'passed' ? { remark: '(1 accepted)' } : {})
        },
        { mark: 'warn', count: 0, singular: 'warning' },
        { mark: 'note', count: 0, singular: 'note' }
      ]),
      2
    ),
    [],
    ...tree([{ name: 'users', children: [{ mark: 'fail', ...row }] }]).map((line) =>
      indented(line, 2)
    ),
    [],
    indented(['What each finding means: ', urlLink(FINDINGS)], 2)
  ];
}

// A gate that an entry accepts by a type change's final type, the net change from the commit
// deployed, with the type the entry says it went from (as of 2026-11-23)
const GATE_FINAL_TYPE: Text = gateFrame('passed', ['1 danger accepted'], {
  name: 'age',
  text: [
    'type changed: values may not fit (accepted by its final type, ',
    asPath('bfloo/accepted-dangers.yaml:2'),
    '; the entry says ',
    asKey('from'),
    ' ',
    asName('bigint'),
    ')'
  ],
  code: 'type-changed'
});

// The same with an entry the commit deployed already held: `accepted earlier by its final type`,
// and the gate's note under the row (as of 2026-11-23)
const GATE_FINAL_TYPE_EARLIER: Text = gateFrame('passed', ['1 danger accepted earlier'], {
  name: 'age',
  text: [
    'type changed: values may not fit (accepted earlier by its final type, ',
    asPath('bfloo/accepted-dangers.yaml:2'),
    '; the entry says ',
    asKey('from'),
    ' ',
    asName('bigint'),
    ')'
  ],
  code: 'type-changed',
  after: [earlierNoteWords('gate')]
});

// A blocked gate whose danger an entry names by another column name: the gate's note says what
// the commit deployed has, never that a rename happened (as of 2026-11-23)
const GATE_NAME_NEAR_MISS: Text = gateFrame('failed', ['1 danger blocks this deploy'], {
  name: 'nick',
  text: ['dropped: its data is lost'],
  code: 'column-dropped',
  after: [deployedNameWords('bfloo/accepted-dangers.yaml:2', 'nickname', 'main 35e3b30', 'nick')]
});

// A failed review as the design draws it for an entry to paste (as of 2026-11-24): a note under
// the blocked row that an entry for another database skipped it, the hint that the file has
// changes not committed, the next step for a file that is new, and the whole new file between two
// dim rules: `dangers:` at the margin, the entry two spaces in, no bar; then the link to how to
// accept a danger
const PASTE_REVIEW: Text = [
  verdictLine('review', { label: 'failed', tone: 'red' }, ['1 danger blocks this pull request']),
  [],
  ...directionLines({
    from: { name: 'main', commit: '6d062a8' },
    to: { name: 'drop-nickname', commit: '751f309' },
    kind: 'change',
    note: 'from where drop-nickname branched off main'
  }).map((line) => indented(line, 2)),
  [],
  indented(
    countsLine([
      { count: 1, singular: 'change' },
      { mark: 'fail', count: 1, singular: 'danger' },
      { mark: 'warn', count: 0, singular: 'warning' },
      { mark: 'note', count: 0, singular: 'note' }
    ]),
    2
  ),
  [],
  ...tree([
    {
      name: 'users',
      children: [
        {
          mark: 'fail',
          name: 'nickname',
          text: ['dropped: its data is lost'],
          code: 'column-dropped',
          after: [skippedWords('bfloo/accepted-dangers.yaml:7', 'analytics', undefined)]
        }
      ]
    }
  ]).map((line) => indented(line, 2)),
  [],
  ...uncommittedNote(
    { ...NO_ACCEPTING, uncommitted: true },
    'review',
    'drop-nickname',
    '751f309'
  ).map((line) => indented(line, 2)),
  [],
  ...acceptingAdvice(
    'review',
    1,
    {
      ...NO_ACCEPTING,
      newFile: true,
      entries: [
        '- code: column-dropped',
        '  schema: public',
        '  table: users',
        '  column: nickname',
        '  reason: <why it is safe>'
      ]
    },
    VERSION
  ).map((line) => ('flush' in line ? line.flush : indented(line, 2))),
  indented(['What each finding means: ', urlLink(FINDINGS)], 2)
];

// A ping with one database reached, one refused and one not set up, as the design draws it: the
// verdict, then one tree of environments and their databases, each failure with what to do next
const PING: Text = [
  verdictLine('ping', { label: '1 failed', tone: 'red' }, [
    '1 of 2 databases reached; 1 not set up here'
  ]),
  [],
  ...tree([
    {
      name: 'local',
      children: [
        {
          mark: 'ok',
          name: 'main',
          text: [
            'PostgreSQL 16.15   127.0.0.1:54703/postgres   postgres (superuser)   no TLS, this machine'
          ]
        },
        {
          mark: 'fail',
          name: 'analytics',
          text: ['the server refused the password for postgres, or has no role by that name'],
          after: [nextStep(['bfloo env --env local shows where its variables come from'])]
        }
      ]
    },
    {
      name: 'production',
      children: [
        {
          mark: 'skip',
          name: 'main',
          text: ["not set up here: PROD_DB_HOST, PROD_DB_USER and PROD_DB_PASSWORD aren't set"]
        }
      ]
    }
  ]).map((line) => indented(line, 2))
];

// An env report with one variable set and one not, as the design draws it: the verdict, one tree
// of an environment and its variables in the look of a variable, and what to do next
const ENV: Text = [
  verdictLine('env', { label: '1 not set', tone: 'yellow' }, ['local reads 2 variables']),
  [],
  ...tree([
    {
      name: 'local',
      text: ['reads ', asPath('.env')],
      children: [
        {
          mark: 'ok',
          name: 'DATABASE_URL',
          nameSpan: asVariable('DATABASE_URL'),
          text: [asPath('.env'), ', line 1']
        },
        {
          mark: 'fail',
          name: 'DB_PASSWORD',
          nameSpan: asVariable('DB_PASSWORD'),
          text: ['not set: looked in the shell and ', asPath('.env')]
        }
      ]
    }
  ]).map((line) => indented(line, 2)),
  [],
  indented(
    nextStep([
      'set it in the shell or in a file the environment reads, then ',
      asCommand('bfloo ping')
    ]),
    2
  )
];

// The problems of a config as the design draws them: an unknown key with the text that renames it,
// and a port in quotes
const CONFIG_PROBLEMS: Problem[] = [
  {
    line: 5,
    column: 5,
    path: 'environments.local.env_file',
    message: say`Unknown key ${asTyped(asKey('env_file'))}: did you mean ${asKey('env_files')}?`,
    fix: ['env_files:', '  - .env']
  },
  {
    line: 9,
    column: 7,
    path: 'environments.local.connections.main.port',
    message: ['The port is a number, such as 5432: "5432" in quotes is text.']
  }
];

// An init that wrote its config, as the design draws it: the verdict, the rows and what git did,
// and the commands to run next
const INIT: Text = [
  verdictLine('init', { label: 'done', tone: 'green' }, ['wrote ', asPath('bfloo/config.yaml')]),
  [],
  indented(columnLine(['database'], 14, [asName('shop')]), 2),
  indented(
    columnLine(['environment'], 14, [
      asName('local'),
      ', reads ',
      asVariable('DATABASE_URL'),
      ' from ',
      asPath('.env')
    ]),
    2
  ),
  indented(hung([mark('ok'), ' '], [asPath('.env'), ' added to ', asPath('.gitignore')]), 2),
  [],
  ...nextSteps([
    { command: 'bfloo env', meaning: ['where each variable comes from'] },
    { command: 'bfloo ping', meaning: ['connect, read-only, and check it'] }
  ]).map((line) => indented(line, 2))
];

// The problem of a call to `bfloo gate` with no options, as the command says it, or none
const MISSING_PROBLEM = missingOptions('gate', GATE_OPTIONS, {});

// A gate called without the options it needs, as the design draws a wrong call, in the words the
// command itself says: what is wrong, each option with its value as the help writes it and what
// it is, and where the options are listed
const MISSING_OPTIONS: Text = errorBlock({
  summary: MISSING_PROBLEM?.summary ?? [],
  fields: MISSING_PROBLEM?.fields ?? [],
  next: optionsHelp('gate')
});

// What the parser says of a review called with an option it doesn't take
const REFUSED_OPTION = parse(['--migrat', 'x'], REVIEW_OPTIONS, 'review');

// That call as an error, the nearest option the review does take named in the sentence
const UNKNOWN_OPTION: Text =
  'problem' in REFUSED_OPTION
    ? errorBlock({ summary: REFUSED_OPTION.problem.summary, next: REFUSED_OPTION.next })
    : [];

// The help of `bfloo review`, as the design draws it: from the command's own declarations
const REVIEW_HELP: Text = commandHelp('review', REVIEW_COMMAND);

// The help of `bfloo gate`, the same way (as of 2026-11-23)
const GATE_HELP: Text = commandHelp('gate', GATE_COMMAND);

// What the parser says of a gate called with `--base`, the review's option, as the gate declares
// it misnamed (as of 2026-11-23)
const MISNAMED_OPTION = parse(['--base', 'main'], GATE_OPTIONS, 'gate', GATE_COMMAND.misnamed);

// That call as an error, the option the gate calls it named in the sentence
const MISNAMED_BASE: Text =
  'problem' in MISNAMED_OPTION
    ? errorBlock({ summary: MISNAMED_OPTION.problem.summary, next: MISNAMED_OPTION.next })
    : [];

describe('the gallery of help', () => {
  test('draws the help of gate in a pipe, the deployed commit required and in the usage and every example', () => {
    const lines = render(GATE_HELP, 0).split('\n');

    expect(lines).toContain(
      '  bfloo gate --env <name> --deployed <ref> --migrate <command> [options]'
    );
    expect(lines).toContain('  --deployed <ref>      The commit deployed to the target now');
    expect(lines).toContain(
      '  bfloo gate --env production --deployed v1.4.0 --migrate "npx drizzle-kit migrate"'
    );
    expect(lines.join('\n')).not.toContain('--base');
  });

  test('draws the help of review in a pipe: a first line, usage, required, options, examples, exit codes, manual', () => {
    expect(render(REVIEW_HELP, 0)).toBe(
      [
        "bfloo review: replay a pull request's migrations on a throwaway database and report what they do",
        '',
        'Usage',
        '  bfloo review --base <ref> --migrate <command> [options]',
        '',
        'Required',
        "  --base <ref>          The pull request's base, a branch or a commit",
        '  --migrate <command>   The command that runs your migrations',
        '',
        'Options',
        "      --head <ref>               The pull request's head; HEAD when left out",
        "      --install <command>        A command to run first in each checkout, such as 'npm ci'",
        '      --url-variable <name>      The variable your tool reads the database address from; DATABASE_URL when left out',
        '      --time-limit <minutes>     Minutes each command may run; 10 when left out',
        "      --engine-image <image>     The throwaway PostgreSQL's image; the config's image, else the pinned postgres image of the major the replay needs, when left out",
        "      --engine-version <major>   The PostgreSQL major to replay on, 15 to 18; when left out, the config's, the given database's, else 16",
        '      --db <name>                The database this run checks, by its name in the config; its schemas, version and image are the ones the review uses, and only accepted dangers naming it, or no database, apply',
        "      --comment <file>           Write the pull request comment's Markdown to this file, cut to fit GitHub's limit",
        "      --summary <file>           Write the same Markdown to this file for the job's summary, whole unless past GitHub's 1 MiB",
        "      --record <file>            Write the review record's JSON to this file",
        "      --head-branch <name>       The pull request's head branch, which the comment names in its compared line; the head's commit when left out",
        "      --base-branch <name>       The pull request's base branch, which the comment names in its compared line; the base's commit when left out",
        "      --repository-url <url>     The repository's address, such as https://github.com/owner/repo, which the comment's compared line links to; no link when left out",
        "      --run-url <url>            The address of this run, such as https://github.com/owner/repo/actions/runs/1, which the comment's cut lists link to as the run's job summary; plain words when left out",
        '      --json                     Print it as JSON, for scripts and agents',
        '  -h, --help                     Show this help',
        '',
        'Examples',
        '  bfloo review --base main --migrate "npx prisma migrate deploy"',
        '  bfloo review --base main --install "npm ci" --migrate "npx drizzle-kit migrate" --comment comment.md',
        '',
        exitCodesLine(
          '0 passed',
          '1 a danger nothing accepts',
          '2 a wrong call',
          '4 could not be made'
        ),
        `Manual       ${MANUAL_FOLDER}review.md`,
        ''
      ].join('\n')
    );
  });

  test('is painted in 16 colours at 100 columns: bold calls and options, dim labels, a link, a wrapped description under its column', () => {
    const lines = render(REVIEW_HELP, 16, 100, true).split('\n');
    const page = `${MANUAL_FOLDER}review.md`;
    const urlLine = lines.findIndex((line) => line.includes('--url-variable <name>'));

    expect(lines[0]).toStartWith('\x1b[1mbfloo review\x1b[22m: replay');
    expect(lines).toContain(
      '  \x1b[1mbfloo review --base <ref> --migrate <command>\x1b[22m [options]'
    );
    expect(lines).toContain(
      "  \x1b[1m--base <ref>\x1b[22m          The pull request's base, a branch or a commit"
    );
    expect(lines[urlLine]).toBe(
      '      \x1b[1m--url-variable <name>\x1b[22m      The variable your tool reads the database address from;'
    );
    expect(lines[urlLine + 1]).toBe('                                 DATABASE_URL when left out');
    expect(lines).toContain(
      `\x1b[2mExit codes\x1b[22m   ${exitCodesLine('0 passed', '1 a danger nothing accepts', '2 a wrong call', '4 could not be made').slice('Exit codes   '.length)}`
    );
    expect(lines).toContain(
      `\x1b[2mManual\x1b[22m       \x1b]8;;${page}\x1b\\\x1b[4m\x1b[34m${page}\x1b[39m\x1b[24m\x1b]8;;\x1b\\`
    );
  });
});

describe('the gallery of wrong calls', () => {
  test('draws the options a call left out as one error: a field for each, the next step last, in a pipe', () => {
    expect(render(MISSING_OPTIONS, 0)).toBe(
      [
        '✗ bfloo gate needs 3 more options',
        '',
        '  --env <name>          the environment in the config whose database is the target',
        '  --deployed <ref>      the commit deployed to the target now',
        '  --migrate <command>   the command that runs your migrations',
        '',
        '  Next: bfloo gate --help lists every option.',
        ''
      ].join('\n')
    );
  });

  test('draws an unknown option with the nearest one, its name unquoted, in a pipe', () => {
    expect(render(UNKNOWN_OPTION, 0)).toBe(
      [
        '✗ bfloo review has no option --migrat. Did you mean --migrate?',
        '',
        '  Next: bfloo review --help lists every option.',
        ''
      ].join('\n')
    );
  });

  test('draws --base given to a gate with the option the gate calls it, in a pipe', () => {
    expect(render(MISNAMED_BASE, 0)).toBe(
      [
        '✗ bfloo gate has no option --base. Did you mean --deployed?',
        '',
        '  Next: bfloo gate --help lists every option.',
        ''
      ].join('\n')
    );
  });

  test('paints the summary bold after a red mark, its commands bold and whole, the labels dim, in 16 colours', () => {
    const lines = render(MISSING_OPTIONS, 16, 80).split('\n');

    expect(lines[0]).toBe('\x1b[31m✗\x1b[39m \x1b[1mbfloo gate needs 3 more options\x1b[22m');
    expect(lines[2]).toStartWith('  \x1b[2m--env <name>\x1b[22m');
    expect(lines.at(-2)).toBe('  Next: \x1b[1mbfloo gate --help\x1b[22m lists every option.');
  });
});

describe('the gallery of ping, env and init', () => {
  test('draws a ping as the verdict and one tree of environments and databases, in a pipe', () => {
    expect(render(PING, 0)).toBe(
      [
        'bfloo ping · 1 failed · 1 of 2 databases reached; 1 not set up here',
        '',
        '  local',
        '  ├─ ✓ main        PostgreSQL 16.15   127.0.0.1:54703/postgres   postgres (superuser)   no TLS, this machine',
        '  └─ ✗ analytics   the server refused the password for postgres, or has no role by that name',
        '                   Next: bfloo env --env local shows where its variables come from',
        '  production',
        "  └─ – main   not set up here: PROD_DB_HOST, PROD_DB_USER and PROD_DB_PASSWORD aren't set",
        ''
      ].join('\n')
    );
  });

  test('draws an env report as the verdict, one tree of the environment and its variables, and the next step, in a pipe', () => {
    expect(render(ENV, 0)).toBe(
      [
        'bfloo env · 1 not set · local reads 2 variables',
        '',
        '  local   reads .env',
        '  ├─ ✓ DATABASE_URL   .env, line 1',
        '  └─ ✗ DB_PASSWORD    not set: looked in the shell and .env',
        '',
        '  Next: set it in the shell or in a file the environment reads, then bfloo ping',
        ''
      ].join('\n')
    );
  });

  test('draws an init as the verdict, its rows and what git did, and the commands to run next, in a pipe', () => {
    expect(render(INIT, 0)).toBe(
      [
        'bfloo init · done · wrote bfloo/config.yaml',
        '',
        '  database      shop',
        '  environment   local, reads DATABASE_URL from .env',
        '  ✓ .env added to .gitignore',
        '',
        '  Next',
        '  1. bfloo env    where each variable comes from',
        '  2. bfloo ping   connect, read-only, and check it',
        ''
      ].join('\n')
    );
  });

  test('paints the ping on a terminal 140 columns wide in 16 colours: marks, bold names, a dim branch', () => {
    const lines = render(PING, 16, 140).split('\n');

    expect(lines[0]).toBe(
      '\x1b[1mbfloo ping\x1b[22m \x1b[1m\x1b[37m\x1b[41m 1 failed \x1b[49m\x1b[39m\x1b[22m 1 of 2 databases reached; 1 not set up here'
    );
    expect(lines[3]).toContain('\x1b[2m├─ \x1b[22m\x1b[32m✓\x1b[39m \x1b[1mmain\x1b[22m');
    expect(lines[4]).toContain('\x1b[31m✗\x1b[39m \x1b[1manalytics\x1b[22m');
  });
});

// The settings of a throwaway somebody gave by address, whose password a message never shows
const GIVEN_THROWAWAY: Settings = {
  host: '127.0.0.1',
  port: 55_440,
  database: 'replay',
  user: 'owner',
  password: 'hunter2',
  tls: { mode: 'disable', chosen: true },
  channelBinding: 'prefer',
  ignored: [],
  limits: { connect: 1, query: 1 }
};

// What PostgreSQL 18.1 says of itself, which bfloo, reading 16, refuses
const SERVER_18: ServerFacts = {
  versionNumber: 180_001,
  version: '18.1',
  role: 'postgres',
  database: 'replay',
  superuser: true,
  tls: null,
  encoding: 'UTF8'
};

// What a run ends with when its throwaway runs PostgreSQL 18 and the replay is expected on 16, as a
// text for the command given: a review by default, a gate because `production` runs 16; an
// expected major the throwaway runs is a bug of the spec
function versionRefusal(source: ThrowawaySource, command: 'review' | 'gate'): Outcome {
  const problem = throwawayVersionProblem(SERVER_18, GIVEN_THROWAWAY, source, {
    major: 16,
    because:
      command === 'gate'
        ? { found: 'database', environment: 'production', encoding: 'UTF8' }
        : { found: 'default' }
  });
  if (problem === undefined) throw new Error('the version should be refused');
  return refusal('no_database', [problem], 'text', command);
}

describe('the gallery of a run that could not be made', () => {
  test('draws a migrate command that made no tables as the design says in a pipe: the command, both commits, how it ended, the next step and the page', () => {
    const problem = noTablesProblem({
      command: 'true',
      base: { name: 'main', commit: '8db28d1aabbccddeeff00112233445566778899a' },
      head: { name: 'change', commit: '8d71a90aabbccddeeff00112233445566778899a' }
    });

    expect(render(refusal('replay_failed', [problem], 'text', 'review').stderr, 0)).toBe(
      [
        '✗ bfloo review could not be made: the migrate command made no tables',
        '',
        '  command   true',
        '  commits   main 8db28d1 and change 8d71a90',
        '  ended     exit code 0 at both',
        '',
        '  Next: check that the command runs your migrations on the database in DATABASE_URL.',
        `  See what a migrate command must do: ${MANUAL_FOLDER}migrate-command.md`,
        ''
      ].join('\n')
    );
  });

  test('draws a gate’s command that failed with what it had, after how it ended: the variables as the design says, never a value', () => {
    const problem = replayProblemOf(
      {
        found: 'command',
        step: 'migrate',
        at: 'base',
        ref: '8db28d1aabbccddeeff00112233445566778899a',
        command: 'npx drizzle-kit migrate',
        ended: { found: 'exit', code: 1 },
        output: 'error: connect ECONNREFUSED'
      },
      { base: 'v1.4.0', startWord: 'deployed', head: 'change' },
      { names: ['PATH', 'HOME', 'LANG', 'CI', 'DATABASE_URL'], notSet: [] }
    );

    expect(render(refusal('replay_failed', [problem], 'text', 'gate').stderr, 0)).toBe(
      [
        '✗ bfloo gate could not be made: the migrate command failed at the deployed commit',
        '',
        '  command       npx drizzle-kit migrate',
        '  commit        8db28d1 (v1.4.0)',
        '  ended         exit code 1',
        '  environment   PATH, HOME, LANG, CI and DATABASE_URL; pass more with --pass-env',
        '',
        '  The end of its output',
        '  │ error: connect ECONNREFUSED',
        '',
        '  Next: run the command in a clean checkout of v1.4.0 to see why.',
        ''
      ].join('\n')
    );
  });

  test('draws a gate’s command that made no tables with the variables asked for and not set', () => {
    const problem = noTablesProblem({
      command: 'true',
      base: { name: 'main', commit: '8db28d1aabbccddeeff00112233445566778899a' },
      head: { name: 'change', commit: '8d71a90aabbccddeeff00112233445566778899a' },
      given: { names: ['PATH', 'DATABASE_URL'], notSet: ['NPM_TOKEN', 'HTTPS_PROXY'] }
    });

    const text = render(refusal('replay_failed', [problem], 'text', 'gate').stderr, 0);

    expect(text).toContain(
      '  environment   PATH and DATABASE_URL; NPM_TOKEN and HTTPS_PROXY are not set; pass more with --pass-env\n'
    );
  });

  test('draws a review’s command that failed with no environment field', () => {
    const problem = replayProblemOf(
      {
        found: 'command',
        step: 'migrate',
        at: 'base',
        ref: '8db28d1aabbccddeeff00112233445566778899a',
        command: 'true',
        ended: { found: 'exit', code: 1 },
        output: 'nope'
      },
      { base: 'main', startWord: 'base', head: 'change' }
    );

    const text = render(refusal('replay_failed', [problem], 'text', 'review').stderr, 0);

    expect(text).not.toContain('environment');
    expect(text).not.toContain('--pass-env');
  });

  test('draws a throwaway on another PostgreSQL as the design says in a pipe, naming the image bfloo started it from', () => {
    expect(
      render(
        versionRefusal({ found: 'started', image: 'postgres:18', from: 'option' }, 'review').stderr,
        0
      )
    ).toBe(
      [
        '✗ bfloo review could not be made: the throwaway database is PostgreSQL 18, and bfloo replays on PostgreSQL 16 unless told otherwise',
        '',
        '  image   postgres:18',
        '',
        '  Next: say --engine-version 18 to replay on it, use a PostgreSQL 16 image with --engine-image, or leave the option out and bfloo starts one.',
        ''
      ].join('\n')
    );
  });

  test('draws it with the address when the throwaway was given, never its password', () => {
    const text = render(versionRefusal({ found: 'given' }, 'gate').stderr, 0);

    expect(text).toContain(
      'the throwaway database is PostgreSQL 18, and production runs PostgreSQL 16'
    );
    expect(text).toContain('  address   127.0.0.1:55440/replay');
    expect(text).toContain(
      '  Next: give a PostgreSQL 16 database in BFLOO_REPLAY_DATABASE_URL, or leave it unset so bfloo starts one.'
    );
    expect(text).not.toContain('hunter2');
  });

  test('paints the summary bold after a red mark, the command bold and whole, the labels dim, a link', () => {
    const problem = noTablesProblem({
      command: 'true',
      base: { name: 'main', commit: '8db28d1aabbccddeeff00112233445566778899a' },
      head: { name: 'change', commit: '8d71a90aabbccddeeff00112233445566778899a' }
    });

    const text = render(refusal('replay_failed', [problem], 'text', 'review').stderr, 16);

    expect(text).toContain('\x1b[2mcommand\x1b[22m');
    expect(text).toContain('\x1b[1mtrue\x1b[22m');
    expect(text).toContain(`\x1b[4m\x1b[34m${MANUAL_FOLDER}migrate-command.md\x1b[39m\x1b[24m`);
  });
});

describe('the gallery of a config with problems', () => {
  test('draws the problems as the design says in a pipe: numbered, with a fix, and the next step', () => {
    expect(
      render(renderProblems('bfloo/config.yaml', CONFIG_PROBLEMS, CONFIG_PROBLEM_DOCS), 0)
    ).toBe(
      [
        '✗ bfloo/config.yaml has 2 problems',
        '',
        '  1  bfloo/config.yaml:5:5  environments.local.env_file',
        "     Unknown key 'env_file': did you mean env_files?",
        '     Fix:',
        '     │ env_files:',
        '     │   - .env',
        '',
        '  2  bfloo/config.yaml:9:7  environments.local.connections.main.port',
        '     The port is a number, such as 5432: "5432" in quotes is text.',
        '',
        '  Next: put them right in bfloo/config.yaml.',
        `  See every config option: ${CONFIG_DOCS}`,
        ''
      ].join('\n')
    );
  });

  test('draws the problems of the accepted dangers the same way, with the words of its own reader', () => {
    expect(
      render(
        renderProblems(
          'bfloo/accepted-dangers.yaml',
          [
            {
              line: 3,
              column: 5,
              path: 'dangers[0].reason',
              message: say`Every danger says why it is safe, under ${asKey('reason')}.`,
              fix: ['reason: <why it is safe>']
            }
          ],
          ACCEPTED_DANGERS_PROBLEM_DOCS
        ),
        0
      )
    ).toBe(
      [
        '✗ bfloo/accepted-dangers.yaml has 1 problem',
        '',
        '  1  bfloo/accepted-dangers.yaml:3:5  dangers[0].reason',
        '     Every danger says why it is safe, under reason.',
        '     Fix:',
        '     │ reason: <why it is safe>',
        '',
        '  Next: put it right in bfloo/accepted-dangers.yaml.',
        `  See every option: ${ACCEPTED_DANGERS_DOCS}`,
        ''
      ].join('\n')
    );
  });

  test('paints it on a terminal 100 columns wide in 16 colours: a bold heading, paths, keys, a dim edge, a link', () => {
    const lines = render(
      renderProblems('bfloo/config.yaml', CONFIG_PROBLEMS, CONFIG_PROBLEM_DOCS),
      16,
      100,
      true
    ).split('\n');

    expect(lines[0]).toBe(
      '\x1b[31m✗\x1b[39m \x1b[36mbfloo/config.yaml\x1b[39m\x1b[1m has 2 problems\x1b[22m'
    );
    expect(lines[5]).toBe('     \x1b[2m│ \x1b[22menv_files:');
    expect(lines.at(-2)).toContain(`\x1b]8;;${CONFIG_DOCS}`);
  });
});

describe('the gallery', () => {
  test('reads as the design says in a pipe: the same layout, no colour, no wrapping, labels as dots', () => {
    expect(render(REVIEW, 0)).toBe(
      [
        'bfloo review · failed · 1 danger blocks this pull request',
        '',
        '  main 6d062a8 ──▶ drop-nickname 751f309',
        '  from where drop-nickname branched off main',
        '',
        '  2 changes   ✗ 1 danger   ⚠ 0 warnings   • 1 note',
        '',
        '  users',
        '  ├─ ✗ nickname          dropped: its data is lost  column-dropped',
        '  └─ • users_email_idx   index added: if it is not built CONCURRENTLY, writes to users wait until it is done  index-added',
        '',
        '  Next: fix the danger, or accept it: add this entry to bfloo/accepted-dangers.yaml.',
        `  What each finding means: ${FINDINGS}`,
        '',
        '  Replayed on PostgreSQL 16.11.',
        '  Checked: tables, columns, constraints, indexes and enum types.',
        '  Not checked: views, functions, triggers, rules, sequences, domains, composite types, range types, base types, casts and operators, collations and conversions, text search, languages and access methods, statistics objects, foreign data, publications and subscriptions, extensions, schemas, table options, column options, inheritance, comments and security labels, row security, owners, grants, default privileges, roles, cluster objects and rows.',
        "  Not compared: drizzle.__drizzle_migrations (Drizzle's own table)",
        ''
      ].join('\n')
    );
  });

  test('reads an accepted review as the design says in a pipe: a yellow pass, the remark, the row ending with its entry, no next step', () => {
    expect(render(ACCEPTED_REVIEW, 0)).toBe(
      [
        'bfloo review · passed · 1 danger accepted',
        '',
        '  main 6d062a8 ──▶ drop-nickname 751f309',
        '  from where drop-nickname branched off main',
        '',
        '  2 changes   ✗ 1 danger (1 accepted)   ⚠ 0 warnings   • 1 note',
        '',
        '  users',
        '  ├─ ✗ nickname          dropped: its data is lost (accepted, bfloo/accepted-dangers.yaml:5)  column-dropped',
        '  └─ • users_email_idx   index added: if it is not built CONCURRENTLY, writes to users wait until it is done  index-added',
        '',
        `  What each finding means: ${FINDINGS}`,
        ''
      ].join('\n')
    );
  });

  test('reads a review accepted by an earlier entry as the design says in a pipe: accepted earlier, and a note under the row', () => {
    expect(render(ACCEPTED_EARLIER_REVIEW, 0)).toBe(
      [
        'bfloo review · passed · 1 danger accepted earlier',
        '',
        '  main 6d062a8 ──▶ drop-nickname 751f309',
        '  from where drop-nickname branched off main',
        '',
        '  1 change   ✗ 1 danger (1 accepted)   ⚠ 0 warnings   • 0 notes',
        '',
        '  users',
        '  └─ ✗ nickname   dropped: its data is lost (accepted earlier, bfloo/accepted-dangers.yaml:5)  column-dropped',
        '                  the entry is older than this pull request: check that its reason still holds',
        '',
        `  What each finding means: ${FINDINGS}`,
        ''
      ].join('\n')
    );
  });

  test('reads a gate accepted by a final type as the design says in a pipe: the type the entry says it went from', () => {
    expect(render(GATE_FINAL_TYPE, 0)).toBe(
      [
        'bfloo gate · passed · 1 danger accepted',
        '',
        '  main 35e3b30 ──▶ main 751f309',
        '  from the commit deployed to the head',
        '',
        '  1 change   ✗ 1 danger (1 accepted)   ⚠ 0 warnings   • 0 notes',
        '',
        '  users',
        '  └─ ✗ age   type changed: values may not fit (accepted by its final type, bfloo/accepted-dangers.yaml:2; the entry says from bigint)  type-changed',
        '',
        `  What each finding means: ${FINDINGS}`,
        ''
      ].join('\n')
    );
  });

  test('reads a gate accepted earlier by a final type with the gate’s note under the row, in a pipe', () => {
    expect(render(GATE_FINAL_TYPE_EARLIER, 0)).toBe(
      [
        'bfloo gate · passed · 1 danger accepted earlier',
        '',
        '  main 35e3b30 ──▶ main 751f309',
        '  from the commit deployed to the head',
        '',
        '  1 change   ✗ 1 danger (1 accepted)   ⚠ 0 warnings   • 0 notes',
        '',
        '  users',
        '  └─ ✗ age   type changed: values may not fit (accepted earlier by its final type, bfloo/accepted-dangers.yaml:2; the entry says from bigint)  type-changed',
        '             the entry was already deployed: check that its reason still holds',
        '',
        `  What each finding means: ${FINDINGS}`,
        ''
      ].join('\n')
    );
  });

  test('reads a blocked gate’s name near miss as the design says in a pipe: what the commit deployed has, never a rename', () => {
    expect(render(GATE_NAME_NEAR_MISS, 0)).toBe(
      [
        'bfloo gate · failed · 1 danger blocks this deploy',
        '',
        '  main 35e3b30 ──▶ main 751f309',
        '  from the commit deployed to the head',
        '',
        '  1 change   ✗ 1 danger   ⚠ 0 warnings   • 0 notes',
        '',
        '  users',
        '  └─ ✗ nick   dropped: its data is lost  column-dropped',
        '              bfloo/accepted-dangers.yaml:2 accepts it as nickname; the commit deployed, main 35e3b30, has it as nick: accept it under that name for this deploy',
        '',
        `  What each finding means: ${FINDINGS}`,
        ''
      ].join('\n')
    );
  });

  test('reads a failed review with its entry to paste as the design says in a pipe: no bars, the file’s own indent, the hint above the next step', () => {
    expect(render(PASTE_REVIEW, 0)).toBe(
      [
        'bfloo review · failed · 1 danger blocks this pull request',
        '',
        '  main 6d062a8 ──▶ drop-nickname 751f309',
        '  from where drop-nickname branched off main',
        '',
        '  1 change   ✗ 1 danger   ⚠ 0 warnings   • 0 notes',
        '',
        '  users',
        '  └─ ✗ nickname   dropped: its data is lost  column-dropped',
        '                  bfloo/accepted-dangers.yaml:7 accepts this for the database analytics; this run named no database (--db)',
        '',
        '  • bfloo/accepted-dangers.yaml has changes that are not committed: the review reads the commit (drop-nickname 751f309)',
        '',
        '  Next: fix the danger, or accept it: create bfloo/accepted-dangers.yaml with these lines.',
        '',
        `  ${'─'.repeat(30)}`,
        'dangers:',
        '  - code: column-dropped',
        '    schema: public',
        '    table: users',
        '    column: nickname',
        '    reason: <why it is safe>',
        `  ${'─'.repeat(30)}`,
        '',
        `  How to accept a danger: ${ACCEPTED_DANGERS_DOCS}`,
        `  What each finding means: ${FINDINGS}`,
        ''
      ].join('\n')
    );
  });

  test('keeps the entry whole on a terminal 60 columns wide, wrapping what is around it', () => {
    const lines = render(PASTE_REVIEW, 0, 60).split('\n');

    expect(lines).toContain('  - code: column-dropped');
    expect(lines).toContain('    reason: <why it is safe>');
    expect(lines.some((line) => line.includes('│'))).toBe(false);
  });

  test('paints an accepted review in 16 colours: a yellow badge, the path of the entry in cyan', () => {
    const lines = render(ACCEPTED_REVIEW, 16, 120, true).split('\n');

    expect(lines[0]).toBe(
      '\x1b[1mbfloo review\x1b[22m \x1b[1m\x1b[30m\x1b[43m passed \x1b[49m\x1b[39m\x1b[22m 1 danger accepted'
    );
    expect(lines[8]).toContain('(accepted, \x1b[36mbfloo/accepted-dangers.yaml:5\x1b[39m)');
  });

  test('reads as the design says on a terminal 80 columns wide: the codes at the edge, the text wrapped under itself with the branch kept', () => {
    expect(render(REVIEW, 0, 80)).toBe(
      [
        'bfloo review · failed · 1 danger blocks this pull request',
        '',
        '  main 6d062a8 ──▶ drop-nickname 751f309',
        '  from where drop-nickname branched off main',
        '',
        '  2 changes   ✗ 1 danger   ⚠ 0 warnings   • 1 note',
        '',
        '  users',
        '  ├─ ✗ nickname          dropped: its data is lost                column-dropped',
        '  └─ • users_email_idx   index added: if it is not built CONCURRENTLY, writes to',
        '                         users wait until it is done                 index-added',
        '',
        '  Next: fix the danger, or accept it: add this entry to',
        '        bfloo/accepted-dangers.yaml.',
        '  What each finding means:',
        `  ${FINDINGS}`,
        '',
        '  Replayed on PostgreSQL 16.11.',
        '  Checked: tables, columns, constraints, indexes and enum types.',
        '  Not checked: views, functions, triggers, rules, sequences, domains, composite',
        '  types, range types, base types, casts and operators, collations and',
        '  conversions, text search, languages and access methods, statistics objects,',
        '  foreign data, publications and subscriptions, extensions, schemas, table',
        '  options, column options, inheritance, comments and security labels, row',
        '  security, owners, grants, default privileges, roles, cluster objects and rows.',
        "  Not compared: drizzle.__drizzle_migrations (Drizzle's own table)",
        ''
      ].join('\n')
    );
  });

  test('is painted in 16 colours: bold names, dim commits, codes and footer, red mark, badge, link', () => {
    expect(render(REVIEW, 16, 80, true)).toBe(
      [
        '\x1b[1mbfloo review\x1b[22m \x1b[1m\x1b[37m\x1b[41m failed \x1b[49m\x1b[39m\x1b[22m 1 danger blocks this pull request',
        '',
        '  \x1b[1mmain\x1b[22m \x1b[2m6d062a8\x1b[22m ──▶ \x1b[1mdrop-nickname\x1b[22m \x1b[2m751f309\x1b[22m',
        '  \x1b[2mfrom where drop-nickname branched off main\x1b[22m',
        '',
        '  2 changes   \x1b[31m✗\x1b[39m 1 danger   \x1b[2m⚠ 0 warnings\x1b[22m   \x1b[90m•\x1b[39m 1 note',
        '',
        '  \x1b[1musers\x1b[22m',
        '  \x1b[2m├─ \x1b[22m\x1b[31m✗\x1b[39m \x1b[1mnickname\x1b[22m          dropped: its data is lost                \x1b[2mcolumn-dropped\x1b[22m',
        '  \x1b[2m└─ \x1b[22m\x1b[90m•\x1b[39m \x1b[1musers_email_idx\x1b[22m   index added: if it is not built CONCURRENTLY, writes to',
        '                         users wait until it is done                 \x1b[2mindex-added\x1b[22m',
        '',
        '  Next: fix the danger, or accept it: add this entry to',
        '        bfloo/accepted-dangers.yaml.',
        '  What each finding means:',
        `  \x1b]8;;${FINDINGS}\x1b\\\x1b[4m\x1b[34m${FINDINGS}\x1b[39m\x1b[24m\x1b]8;;\x1b\\`,
        '',
        '  \x1b[2mReplayed on PostgreSQL 16.11.\x1b[22m',
        '  \x1b[2mChecked: tables, columns, constraints, indexes and enum types.\x1b[22m',
        '  \x1b[2mNot checked: views, functions, triggers, rules, sequences, domains, composite\x1b[22m',
        '  \x1b[2mtypes, range types, base types, casts and operators, collations and\x1b[22m',
        '  \x1b[2mconversions, text search, languages and access methods, statistics objects,\x1b[22m',
        '  \x1b[2mforeign data, publications and subscriptions, extensions, schemas, table\x1b[22m',
        '  \x1b[2moptions, column options, inheritance, comments and security labels, row\x1b[22m',
        '  \x1b[2msecurity, owners, grants, default privileges, roles, cluster objects and rows.\x1b[22m',
        "  \x1b[2mNot compared: \x1b[22m\x1b[36mdrizzle.__drizzle_migrations\x1b[39m\x1b[2m (Drizzle's own table)\x1b[22m",
        ''
      ].join('\n')
    );
  });
});
