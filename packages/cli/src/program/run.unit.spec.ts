// `run` with every kind of call: the command found, its options parsed strictly, the help and the
// version answered, each wrong call refused with exit code 2, as text or as JSON, and no questions
// given with `--json`

import { describe, expect, mock, test } from 'bun:test';

import { COMMANDS } from '../commands/registry.ts';
import { MANUAL_FOLDER } from '../manual/constants.ts';
import { render } from '../output/terminal.ts';
import type { Outcome } from '../output/types.ts';
import { BFLOO_HELP, exitCodesLine } from './help.fixtures.ts';
import { JSON_OPTION } from './options.ts';
import { run } from './run.ts';
import type { Command, OptionValues } from './types.ts';

// A folder no test reads: only a bare `bfloo` looks in its folder, and the integration specs cover
// that
const CONTEXT = { cwd: '/nowhere', shell: {} };

// A run's outcome as a person reads it, with colour off
async function bfloo(args: readonly string[], commands: ReadonlyMap<string, Command> = COMMANDS) {
  const outcome = await run(args, commands, CONTEXT);
  return {
    exitCode: outcome.exitCode,
    stdout: render(outcome.stdout, 0),
    stderr: render(outcome.stderr, 0)
  };
}

// A command that reports the options it was given, so a test sees what reached it
const runCheck = mock(async (values: OptionValues): Promise<Outcome> => ({
  exitCode: 1,
  stdout: [[JSON.stringify(values)]],
  stderr: [['production is unreachable']]
}));

// A command with a value and a switch, whose run is `runCheck`
const CHECK: Command = {
  summary: 'check that every database can be reached',
  examples: ['bfloo check --env production'],
  exitCodes: [
    [0, 'reached'],
    [1, 'one failed']
  ],
  options: {
    env: { type: 'string', value: 'name', description: 'Only this environment' },
    quiet: { type: 'boolean', short: 'q', description: 'Print only what failed' }
  },
  run: runCheck
};

// The commands of a run that has only `check`
const WITH_CHECK = new Map([['check', CHECK]]);

// The commands of a run that has only `check`, taking `--json` as well
const WITH_JSON_CHECK = new Map<string, Command>([
  ['check', { ...CHECK, options: { ...CHECK.options, json: JSON_OPTION } }]
]);

// A command that says whether its context lets it ask, taking `--json` as a command that gives
// JSON does
const ASKING: Command = {
  summary: 'say whether questions can be asked',
  examples: ['bfloo asking'],
  exitCodes: [[0, 'said']],
  options: { json: JSON_OPTION },
  run: async (_, { ask }) => ({
    exitCode: 0,
    stdout: [[ask === undefined ? 'asks nothing' : 'asks']],
    stderr: []
  })
};

// Questions a context offers, which no spec answers
const NEVER_ASKED = () => Promise.reject(new Error('No question is answered in this spec.'));

// `check`'s own help: its examples and exit codes as declared above, and its page
const CHECK_HELP = [
  'bfloo check: check that every database can be reached',
  '',
  'Usage',
  '  bfloo check [options]',
  '',
  'Options',
  '      --env <name>   Only this environment',
  '  -q, --quiet        Print only what failed',
  '  -h, --help         Show this help',
  '',
  'Examples',
  '  bfloo check --env production',
  '',
  exitCodesLine('0 reached', '1 one failed'),
  `Manual       ${MANUAL_FOLDER}check.md`,
  ''
].join('\n');

describe('run', () => {
  test.each([
    { call: '--help', args: ['--help'] },
    { call: '-h', args: ['-h'] },
    { call: '--help and --version', args: ['--version', '--help'] },
    { call: 'a lone --', args: ['--'] }
  ])('prints the help for $call', async ({ args }) => {
    const outcome = await bfloo(args);

    expect(outcome).toEqual({ exitCode: 0, stdout: BFLOO_HELP, stderr: '' });
  });

  test('prints the version for --version', async () => {
    const outcome = await bfloo(['--version']);

    expect(outcome).toEqual({ exitCode: 0, stdout: '0.0.0-dev\n', stderr: '' });
  });

  test("refuses an option that isn't bfloo's own", async () => {
    const outcome = await bfloo(['--verbose']);

    expect(outcome).toEqual({
      exitCode: 2,
      stdout: '',
      stderr: '✗ bfloo has no option --verbose\n\n  Next: bfloo --help lists every option.\n'
    });
  });

  test("says which of bfloo's own options an unknown one was likely meant to be", async () => {
    const outcome = await bfloo(['--versoin']);

    expect(outcome).toEqual({
      exitCode: 2,
      stdout: '',
      stderr:
        '✗ bfloo has no option --versoin. Did you mean --version?\n\n' +
        '  Next: bfloo --help lists every option.\n'
    });
  });

  test('refuses a command after its own options, and runs nothing', async () => {
    const outcome = await bfloo(['--version', 'check'], WITH_CHECK);

    expect(outcome).toEqual({
      exitCode: 2,
      stdout: '',
      stderr: "✗ bfloo takes no argument 'check'\n\n  Next: bfloo --help lists every option.\n"
    });
    expect(runCheck).toHaveBeenCalledTimes(0);
  });

  test('says which command an unknown one was likely meant to be', async () => {
    const outcome = await bfloo(['chekc'], WITH_CHECK);

    expect(outcome).toEqual({
      exitCode: 2,
      stdout: '',
      stderr:
        '✗ bfloo has no command chekc. Did you mean check?\n\n' +
        '  Next: bfloo --help lists every command.\n'
    });
  });

  test.each([
    // Names every plain object inherits, which a lookup in an object would find
    { name: 'constructor' },
    { name: '__proto__' },
    { name: 'toString' },
    { name: 'frobnicate' }
  ])('refuses $name as an unknown command, with none to suggest', async ({ name }) => {
    const outcome = await bfloo([name], WITH_CHECK);

    expect(outcome).toEqual({
      exitCode: 2,
      stdout: '',
      stderr: `✗ bfloo has no command ${name}\n\n  Next: bfloo --help lists every command.\n`
    });
  });

  describe('a wrong call with --json', () => {
    test.each([
      {
        call: 'an option the command does not take',
        args: ['check', '--db', 'main', '--json'],
        message: 'bfloo check has no option --db.'
      },
      {
        call: 'an option it does not take, with the nearest it does',
        args: ['check', '--json', '--quite'],
        message: 'bfloo check has no option --quite. Did you mean --quiet?'
      },
      {
        call: 'an option with its value left out',
        args: ['check', '--json', '--env'],
        message: '--env needs a value: --env <name>.'
      },
      {
        call: '--json where a value should be',
        args: ['check', '--env', '--json'],
        message: '--env needs a value: --env <name>.'
      },
      {
        call: 'a value given twice',
        args: ['check', '--env', 'production', '--env', 'staging', '--json'],
        message: '--env is given twice: it takes one value.'
      },
      {
        call: 'a value given to a switch',
        args: ['check', '--quiet=1', '--json'],
        message: '--quiet takes no value.'
      },
      {
        call: 'an argument no option takes',
        args: ['check', 'production', '--json'],
        message: "bfloo check takes no argument 'production'."
      },
      {
        call: "an option that isn't bfloo's own",
        args: ['--verbose', '--json'],
        message: 'bfloo has no option --verbose.'
      },
      {
        call: '--json with no command',
        args: ['--json'],
        message: 'bfloo has no option --json.'
      }
    ])('is an invalid_option problem on stdout for $call', async ({ args, message }) => {
      const outcome = await bfloo(args, WITH_JSON_CHECK);

      expect(outcome).toEqual({
        exitCode: 2,
        stdout: `${JSON.stringify({ problems: [{ kind: 'invalid_option', message }] })}\n`,
        stderr: ''
      });
      expect(runCheck).toHaveBeenCalledTimes(0);
    });

    test.each([
      { name: 'chekc', message: 'bfloo has no command chekc. Did you mean check?' },
      { name: 'frobnicate', message: 'bfloo has no command frobnicate.' }
    ])('is an unknown_command problem on stdout for $name', async ({ name, message }) => {
      const outcome = await bfloo([name, '--json'], WITH_JSON_CHECK);

      expect(outcome).toEqual({
        exitCode: 2,
        stdout: `${JSON.stringify({ problems: [{ kind: 'unknown_command', message }] })}\n`,
        stderr: ''
      });
    });

    // Nothing in these calls asks for JSON, so a person reads the error
    test.each([
      {
        call: 'misspelt',
        args: ['check', '--jsn'],
        problem: 'bfloo check has no option --jsn. Did you mean --json?'
      },
      {
        call: 'given a value',
        args: ['check', '--json=1'],
        problem: '--json takes no value'
      }
    ])('stays text on stderr for a --json $call', async ({ args, problem }) => {
      const outcome = await bfloo(args, WITH_JSON_CHECK);

      expect(outcome).toEqual({
        exitCode: 2,
        stdout: '',
        stderr: `✗ ${problem}\n\n  Next: bfloo check --help lists every option.\n`
      });
    });
  });

  describe('with a command', () => {
    test('runs it with its options, and ends as it ends', async () => {
      const outcome = await bfloo(['check', '--env', 'production', '-q'], WITH_CHECK);

      expect(outcome).toEqual({
        exitCode: 1,
        stdout: '{"env":"production","quiet":true}\n',
        stderr: 'production is unreachable\n'
      });
    });

    test.each([
      { call: 'for text', args: ['ask'], given: 'asks' },
      { call: 'with --json', args: ['ask', '--json'], given: 'asks nothing' }
    ])('gives it questions to ask $call: $given', async ({ args, given }) => {
      const outcome = await run(args, new Map([['ask', ASKING]]), { ...CONTEXT, ask: NEVER_ASKED });

      expect(render(outcome.stdout, 0)).toBe(`${given}\n`);
    });

    test('gives it the folder bfloo runs in', async () => {
      const where: Command = {
        ...CHECK,
        run: async (_, { cwd }) => ({ exitCode: 0, stdout: [[cwd]], stderr: [] })
      };

      const outcome = await bfloo(['check'], new Map([['check', where]]));

      expect(outcome).toEqual({ exitCode: 0, stdout: '/nowhere\n', stderr: '' });
    });

    test.each([
      { call: 'none', args: ['check'], given: '{}' },
      {
        call: 'a value written with =',
        args: ['check', '--env=production'],
        given: '{"env":"production"}'
      },
      { call: 'a switch given twice', args: ['check', '-q', '--quiet'], given: '{"quiet":true}' }
    ])('runs it with $call', async ({ args, given }) => {
      const outcome = await bfloo(args, WITH_CHECK);

      expect(outcome).toEqual({
        exitCode: 1,
        stdout: `${given}\n`,
        stderr: 'production is unreachable\n'
      });
    });

    test.each([
      { call: '--help', args: ['check', '--help'] },
      { call: '-h', args: ['check', '-h'] },
      { call: '--help among its options', args: ['check', '--env', 'production', '--help'] }
    ])('prints its help for $call, and runs nothing', async ({ args }) => {
      const outcome = await bfloo(args, WITH_CHECK);

      expect(outcome).toEqual({ exitCode: 0, stdout: CHECK_HELP, stderr: '' });
      expect(runCheck).toHaveBeenCalledTimes(0);
    });

    test.each([
      {
        call: 'an option it does not take',
        args: ['check', '--db', 'main'],
        problem: 'bfloo check has no option --db'
      },
      {
        call: 'an option it does not take, before --help',
        args: ['check', '--db', 'main', '--help'],
        problem: 'bfloo check has no option --db'
      },
      {
        call: 'an option it does not take, after --help',
        args: ['check', '--help', '--db', 'main'],
        problem: 'bfloo check has no option --db'
      },
      {
        call: 'an option it does not take, with the nearest it does',
        args: ['check', '--quite'],
        problem: 'bfloo check has no option --quite. Did you mean --quiet?'
      },
      {
        call: 'a short option it does not take',
        args: ['check', '-x'],
        problem: 'bfloo check has no option -x'
      },
      {
        call: "bfloo's own option",
        args: ['check', '--version'],
        problem: 'bfloo check has no option --version'
      },
      {
        call: 'an option with its value left out',
        args: ['check', '--env'],
        problem: '--env needs a value: --env <name>'
      },
      {
        call: 'a value that starts with a dash',
        args: ['check', '--env', '-q'],
        problem: '--env needs a value: --env <name>'
      },
      {
        call: 'a value given twice',
        args: ['check', '--env', 'production', '--env', 'staging'],
        problem: '--env is given twice: it takes one value'
      },
      {
        call: 'a value given twice, once with =',
        args: ['check', '--env=production', '--env', 'staging'],
        problem: '--env is given twice: it takes one value'
      },
      {
        call: 'a value given to a switch',
        args: ['check', '--quiet=1'],
        problem: '--quiet takes no value'
      },
      {
        call: 'an argument no option takes',
        args: ['check', 'production'],
        problem: "bfloo check takes no argument 'production'"
      }
    ])('refuses $call, and runs nothing', async ({ args, problem }) => {
      const outcome = await bfloo(args, WITH_CHECK);

      expect(outcome).toEqual({
        exitCode: 2,
        stdout: '',
        stderr: `✗ ${problem}\n\n  Next: bfloo check --help lists every option.\n`
      });
      expect(runCheck).toHaveBeenCalledTimes(0);
    });

    // A name is marked by what it is, never put in quotes, and the next step's command is bold
    test('marks the command, the option and the next step, and quotes nothing', async () => {
      const outcome = await run(['check', '--db', 'main'], WITH_CHECK, CONTEXT);

      expect(outcome.stderr[0]).toContainEqual({ text: 'bfloo check', style: 'command' });
      expect(outcome.stderr[0]).toContainEqual({ text: '--db', style: 'command' });
      expect(outcome.stderr.at(-1)).toContainEqual({
        text: 'bfloo check --help',
        style: 'command'
      });
      expect(render(outcome.stderr, 0)).not.toContain("'");
    });

    // A mistake in the command table is a bug to fix, never a wrong call to blame on the person
    test('passes on the error of an option the table gives wrongly', async () => {
      const broken: Command = {
        ...CHECK,
        options: { env: { type: 'string', short: 'en', description: 'Only this environment' } }
      };

      const running = run(['check'], new Map([['check', broken]]), CONTEXT);

      await expect(running).rejects.toThrow(TypeError);
      await expect(running).rejects.toThrow(
        new TypeError('options.env.short must be a single character')
      );
    });

    test('passes on what the command throws', async () => {
      const broken: Command = {
        ...CHECK,
        run: async () => {
          throw new TypeError('a bug in the command');
        }
      };

      const running = run(['check'], new Map([['check', broken]]), CONTEXT);

      await expect(running).rejects.toThrow(TypeError);
      await expect(running).rejects.toThrow(new TypeError('a bug in the command'));
    });
  });
});
