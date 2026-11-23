// The help of `bfloo` and of one command, laid out from the commands and options as declared: its
// first line, Usage, Required and Options, Examples, Exit codes and Manual, piped and on a
// terminal

import { describe, expect, test } from 'bun:test';

import { HANG, VERBATIM } from '@bfloo/terminal';
import { asPath, say } from '@bfloo/words';

import { COMMANDS } from '../commands/registry.ts';
import { MANUAL_FOLDER } from '../manual/constants.ts';
import { urlLink } from '../output/links.ts';
import { asDim } from '../output/spans.ts';
import { render } from '../output/terminal.ts';
import { exitCodesLine } from './help.fixtures.ts';
import { commandHelp, help } from './help.ts';
import type { Command } from './types.ts';

// A run that does nothing, for commands whose run no test calls
const done = async () => ({ exitCode: 0 as const, stdout: [], stderr: [] });

// A command with an option of each kind: a value with its own name, a value without, and a
// switch with a letter
const CHECK: Command = {
  summary: 'check that every database can be reached',
  examples: ['bfloo check --env production'],
  exitCodes: [
    [0, 'reached'],
    [1, 'one failed']
  ],
  options: {
    env: { type: 'string', value: 'name', description: 'Only this environment' },
    db: { type: 'string', description: 'Only this database' },
    quiet: { type: 'boolean', short: 'q', description: 'Print only what failed' }
  },
  run: done
};

// A command with no options of its own
const INIT: Command = {
  summary: 'start a project in this folder',
  examples: ['bfloo init'],
  exitCodes: [[0, 'done']],
  options: {},
  run: done
};

// A command with two options a call must give, one with a letter, examples and exit codes
const DEPLOY: Command = {
  summary: 'block a deploy that drifted',
  examples: ['bfloo deploy --env production --base v1', 'bfloo deploy --env staging --base main'],
  exitCodes: [
    [0, 'passed'],
    [1, 'blocked'],
    [2, 'a wrong call']
  ],
  options: {
    env: { type: 'string', value: 'name', description: 'The target', required: true },
    base: { type: 'string', value: 'ref', description: 'The deployed commit', required: true },
    dry: { type: 'boolean', short: 'd', description: 'Only say what would happen' }
  },
  run: done
};

// A command whose option's description names a path, in words
const SETUP: Command = {
  summary: 'start a project in this folder',
  examples: ['bfloo init'],
  exitCodes: [[0, 'done']],
  options: {
    'no-gitignore': { type: 'boolean', description: say`Leave ${asPath('.gitignore')} alone` }
  },
  run: done
};

// A command of the registry; a name that is none is a bug in the test
function registered(name: string): Command {
  const command = COMMANDS.get(name);
  if (command === undefined) throw new Error(`No command ${name}.`);
  return command;
}

// The lines of the Exit codes row of `bfloo`'s help at a width, wrapped lines included, up to the
// Manual row
function exitCodesLines(width: number): string[] {
  const lines = render(help(new Map([['init', INIT]])), 0, width).split('\n');
  const start = lines.findIndex((line) => line.startsWith('Exit codes'));
  const end = lines.findIndex((line) => line.startsWith('Manual'));
  return lines.slice(start, end);
}

describe('help', () => {
  test('says what bfloo is, then its usage, each command, its options, examples, exit codes and manual', () => {
    const text = render(
      help(
        new Map([
          ['init', INIT],
          ['check', CHECK]
        ])
      ),
      0
    );

    expect(text).toBe(
      [
        "bfloo: review a pull request's database migrations, and gate a deploy",
        '',
        'Usage',
        '  bfloo <command> [options]',
        '',
        'Commands',
        '  init    Start a project in this folder',
        '  check   Check that every database can be reached',
        '',
        'Options',
        '  -h, --help      Show this help',
        "      --version   Show bfloo's version",
        '',
        'Examples',
        '  bfloo review --base main --migrate "npx drizzle-kit migrate"',
        '  bfloo init',
        '',
        exitCodesLine(
          '0 done',
          '1 a problem or a no',
          '2 a wrong call',
          '4 a review or gate could not be made'
        ),
        `Manual       ${MANUAL_FOLDER}README.md`,
        ''
      ].join('\n')
    );
  });

  test('wraps a long summary under its own column on a terminal, and never when piped', () => {
    const commands = new Map([
      [
        'init',
        { ...INIT, summary: 'start a project in this folder, from what its files already say' }
      ]
    ]);

    const wrapped = render(help(commands), 0, 40).split('\n');
    const piped = render(help(commands), 0).split('\n');

    expect(wrapped).toContain('  init   Start a project in this folder,');
    expect(wrapped).toContain('         from what its files already say');
    expect(piped).toContain(
      '  init   Start a project in this folder, from what its files already say'
    );
  });

  test.each([40, 80])(
    'breaks the exit codes only between one code and the next, carrying on under the first, at %d columns',
    (width) => {
      const shown = exitCodesLines(width);
      const pairs = ['0 done', '1 a problem or a no', '2 a wrong call'].map((pair) =>
        shown.some((line) => line.includes(pair))
      );

      expect(shown.length).toBeGreaterThan(1);
      expect(shown.slice(1).map((line) => /^ {13}\S/.test(line))).not.toContain(false);
      expect(pairs).toEqual([true, true, true]);
    }
  );

  test('prints the exit codes with ordinary spaces only when piped, so grep finds a pair', () => {
    const piped = render(help(new Map([['init', INIT]])), 0);

    expect(piped).not.toContain(' ');
    expect(piped).toContain('1 a problem or a no');
    expect(piped).toContain('1 a problem or a no   2 a wrong call');
  });

  test('styles its headings as such, each call as a command, and the manual as a link', () => {
    const lines = help(new Map([['init', INIT]]));

    expect(lines[0]).toEqual([
      { text: 'bfloo', style: 'command' },
      ": review a pull request's database migrations, and gate a deploy"
    ]);
    expect(lines[2]).toEqual([{ text: 'Usage', style: 'heading' }]);
    expect(lines[3]).toEqual([
      '  ',
      { text: 'bfloo <command>', style: 'command' },
      ' [options]',
      VERBATIM
    ]);
    expect(lines.at(-1)).toEqual([
      asDim('Manual'),
      '       ',
      HANG,
      urlLink(`${MANUAL_FOLDER}README.md`)
    ]);
  });
});

describe('commandHelp', () => {
  test('lists what the command is, how to call it, its options (--help last), and its manual page', () => {
    const text = render(commandHelp('check', CHECK), 0);

    expect(text).toBe(
      [
        'bfloo check: check that every database can be reached',
        '',
        'Usage',
        '  bfloo check [options]',
        '',
        'Options',
        '      --env <name>   Only this environment',
        '      --db <value>   Only this database',
        '  -q, --quiet        Print only what failed',
        '  -h, --help         Show this help',
        '',
        'Examples',
        '  bfloo check --env production',
        '',
        exitCodesLine('0 reached', '1 one failed'),
        `Manual       ${MANUAL_FOLDER}check.md`,
        ''
      ].join('\n')
    );
  });

  test('spells out the required options in the usage and lists them apart, with no mark after them', () => {
    const text = render(commandHelp('deploy', DEPLOY), 0);

    expect(text).toBe(
      [
        'bfloo deploy: block a deploy that drifted',
        '',
        'Usage',
        '  bfloo deploy --env <name> --base <ref> [options]',
        '',
        'Required',
        '  --env <name>   The target',
        '  --base <ref>   The deployed commit',
        '',
        'Options',
        '  -d, --dry    Only say what would happen',
        '  -h, --help   Show this help',
        '',
        'Examples',
        '  bfloo deploy --env production --base v1',
        '  bfloo deploy --env staging --base main',
        '',
        exitCodesLine('0 passed', '1 blocked', '2 a wrong call'),
        `Manual       ${MANUAL_FOLDER}deploy.md`,
        ''
      ].join('\n')
    );
  });

  test('has no Required part for a command that needs no option', () => {
    const text = render(commandHelp('init', INIT), 0);

    expect(text).not.toContain('Required');
    expect(text).toContain('Options\n  -h, --help   Show this help\n');
  });

  test('wraps a description under its own column on a terminal, and leaves it whole when piped', () => {
    const command: Command = {
      ...INIT,
      options: {
        dir: {
          type: 'string',
          value: 'folder',
          description: 'Start the project in this folder, whatever it holds'
        }
      }
    };

    const wrapped = render(commandHelp('init', command), 0, 50).split('\n');
    const piped = render(commandHelp('init', command), 0).split('\n');

    expect(wrapped).toContain('      --dir <folder>   Start the project in this');
    expect(wrapped).toContain('                       folder, whatever it holds');
    expect(piped).toContain(
      '      --dir <folder>   Start the project in this folder, whatever it holds'
    );
  });

  test('never breaks an example or the usage across lines on a terminal, even one longer than the width', () => {
    const lines = render(commandHelp('deploy', DEPLOY), 0, 40).split('\n');

    expect(lines).toContain('  bfloo deploy --env <name> --base <ref> [options]');
    expect(lines).toContain('  bfloo deploy --env production --base v1');
    expect(lines).toContain('  bfloo deploy --env staging --base main');
  });

  test.each(['gate', 'review'])(
    'keeps each example and the usage of %s on one line at 80 columns',
    (name) => {
      const examples = registered(name).examples.map((example) => `  ${example}`);

      const lines = render(commandHelp(name, registered(name)), 0, 80).split('\n');

      expect(lines).toEqual(expect.arrayContaining(examples));
      expect(lines.filter((line) => line.startsWith(`  bfloo ${name} --`))).toHaveLength(
        examples.length + 1
      );
    }
  );

  test('styles the labels of the closing lines dim, the options and calls bold, in 16 colours', () => {
    const lines = render(commandHelp('deploy', DEPLOY), 16).split('\n');

    expect(lines[0]).toStartWith('\x1b[1mbfloo deploy\x1b[22m: ');
    expect(lines).toContain('  \x1b[1m--env <name>\x1b[22m   The target');
    expect(lines).toContain('  \x1b[1mbfloo deploy --env production --base v1\x1b[22m');
    expect(lines.find((line) => line.includes('Exit codes'))).toStartWith(
      `\x1b[2mExit codes\x1b[22m   0 passed`
    );
    expect(lines.find((line) => line.includes('Manual'))).toStartWith(
      '\x1b[2mManual\x1b[22m       '
    );
  });

  test('prints the manual page whole, as a link where the terminal shows links', () => {
    const page = `${MANUAL_FOLDER}deploy.md`;

    const linked = render(commandHelp('deploy', DEPLOY), 16, 40, true);

    expect(linked).toContain(page);
    expect(linked).toContain('\x1b]8;;');
    expect(render(commandHelp('deploy', DEPLOY), 16, 40)).toContain(page);
  });

  test('keeps the marks of a description in words', () => {
    const lines = commandHelp('init', SETUP);

    expect(
      lines.find((line) =>
        line.some(
          (span) => typeof span === 'object' && 'text' in span && span.text === '.gitignore'
        )
      )
    ).toEqual([
      '      ',
      { text: '--no-gitignore', style: 'command' },
      '   ',
      HANG,
      'Leave ',
      { text: '.gitignore', style: 'path' },
      ' alone'
    ]);
  });
});
