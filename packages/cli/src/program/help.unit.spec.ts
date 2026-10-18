import { describe, expect, test } from 'bun:test';

import { render } from '../output/terminal.ts';
import { commandHelp, help } from './help.ts';
import type { Command } from './types.ts';

const done = async () => ({ exitCode: 0 as const, stdout: [], stderr: [] });

const CHECK: Command = {
  summary: 'Check that every database can be reached',
  options: {
    env: { type: 'string', value: 'name', description: 'Only this environment' },
    db: { type: 'string', description: 'Only this database' },
    quiet: { type: 'boolean', short: 'q', description: 'Print only what failed' }
  },
  run: done
};

const INIT: Command = { summary: 'Start a project in this folder', options: {}, run: done };

describe('help', () => {
  test('lists each command with its summary, in order', () => {
    const text = render(
      help(
        new Map([
          ['init', INIT],
          ['check', CHECK]
        ])
      ),
      false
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

  test('shows its headings in bold', () => {
    const text = render(help(new Map([['init', INIT]])), true);

    expect(text).toBe(
      [
        '\x1b[1mUsage:\x1b[22m bfloo <command> [options]',
        '',
        '\x1b[1mCommands:\x1b[22m',
        '  init  Start a project in this folder',
        '',
        '\x1b[1mOptions:\x1b[22m',
        '  -h, --help     Show this help',
        "      --version  Show bfloo's version",
        '',
        "Run 'bfloo <command> --help' for a command's options.",
        ''
      ].join('\n')
    );
  });
});

describe('commandHelp', () => {
  test('lists how to call the command, its summary and every option, --help last', () => {
    const text = render(commandHelp('check', CHECK), false);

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

  test('lists --help alone for a command with no options of its own', () => {
    const text = render(commandHelp('init', INIT), false);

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
});
