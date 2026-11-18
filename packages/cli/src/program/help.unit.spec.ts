// The help of `bfloo` and of one command, laid out from the commands and options as declared

import { describe, expect, test } from 'bun:test';

import { HANG } from '@bfloo/terminal';
import { asPath, say } from '@bfloo/words';

import { render } from '../output/terminal.ts';
import { commandHelp, help } from './help.ts';
import type { Command } from './types.ts';

// A run that does nothing, for commands whose run no test calls
const done = async () => ({ exitCode: 0 as const, stdout: [], stderr: [] });

// A command with an option of each kind: a value with its own name, a value without, and a
// switch with a letter
const CHECK: Command = {
  summary: 'Check that every database can be reached',
  options: {
    env: { type: 'string', value: 'name', description: 'Only this environment' },
    db: { type: 'string', description: 'Only this database' },
    quiet: { type: 'boolean', short: 'q', description: 'Print only what failed' }
  },
  run: done
};

// A command with no options of its own
const INIT: Command = { summary: 'Start a project in this folder', options: {}, run: done };

// A command whose option's description names a path, in words
const SETUP: Command = {
  summary: 'Start a project in this folder',
  options: {
    'no-gitignore': { type: 'boolean', description: say`Leave ${asPath('.gitignore')} alone` }
  },
  run: done
};

describe('help', () => {
  test('lists each command with its summary, in order', () => {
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
        'Usage: bfloo <command> [options]',
        '',
        'Commands:',
        '  init   Start a project in this folder',
        '  check  Check that every database can be reached',
        '',
        'Options:',
        '  -h, --help     Show this help',
        "      --version  Show bfloo's version",
        '',
        "Run 'bfloo <command> --help' for a command's options.",
        ''
      ].join('\n')
    );
  });

  test('styles its headings as such, and each command as a command, its placeholders plain', () => {
    expect(help(new Map([['init', INIT]]))).toEqual([
      [
        { text: 'Usage:', style: 'heading' },
        ' ',
        { text: 'bfloo', style: 'command' },
        ' <command> [options]'
      ],
      [],
      [{ text: 'Commands:', style: 'heading' }],
      ['  ', { text: 'init', style: 'command' }, '  ', HANG, 'Start a project in this folder'],
      [],
      [{ text: 'Options:', style: 'heading' }],
      ['  -h, --help     ', HANG, 'Show this help'],
      ['      --version  ', HANG, "Show bfloo's version"],
      [],
      ["Run '", { text: 'bfloo', style: 'command' }, " <command> --help' for a command's options."]
    ]);
  });
});

describe('commandHelp', () => {
  test('lists how to call the command, its summary and every option, --help last', () => {
    const text = render(commandHelp('check', CHECK), 0);

    expect(text).toBe(
      [
        'Usage: bfloo check [options]',
        '',
        'Check that every database can be reached',
        '',
        'Options:',
        '      --env <name>  Only this environment',
        '      --db <value>  Only this database',
        '  -q, --quiet       Print only what failed',
        '  -h, --help        Show this help',
        ''
      ].join('\n')
    );
  });

  test('marks a required option with (required) after its description, and no other', () => {
    const text = render(
      commandHelp('deploy', {
        summary: 'Deploy',
        options: {
          env: { type: 'string', value: 'name', description: 'The environment', required: true },
          dry: { type: 'boolean', description: 'Only say what would happen' }
        },
        run: done
      }),
      0
    );

    expect(text).toContain('      --env <name>  The environment (required)\n');
    expect(text).toContain('      --dry         Only say what would happen\n');
  });

  test('lists --help alone for a command with no options of its own', () => {
    const text = render(commandHelp('init', INIT), 0);

    expect(text).toBe(
      [
        'Usage: bfloo init [options]',
        '',
        'Start a project in this folder',
        '',
        'Options:',
        '  -h, --help  Show this help',
        ''
      ].join('\n')
    );
  });

  test('styles the command alone in the call, and keeps the marks of a description in words', () => {
    const lines = commandHelp('init', SETUP);

    expect([lines[0], lines[5]]).toEqual([
      [
        { text: 'Usage:', style: 'heading' },
        ' ',
        { text: 'bfloo init', style: 'command' },
        ' [options]'
      ],
      ['      --no-gitignore  ', HANG, 'Leave ', { text: '.gitignore', style: 'path' }, ' alone']
    ]);
  });
});
