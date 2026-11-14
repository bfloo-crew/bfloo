// `run` with every kind of call: the command found, its options parsed strictly, the help and the
// version answered, each wrong call refused with exit code 2, and no questions given with `--json`

import { describe, expect, mock, test } from 'bun:test';

import { COMMANDS } from '../commands/registry.ts';
import { render } from '../output/terminal.ts';
import type { Outcome } from '../output/types.ts';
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
  summary: 'Check that every database can be reached',
  options: {
    env: { type: 'string', value: 'name', description: 'Only this environment' },
    quiet: { type: 'boolean', short: 'q', description: 'Print only what failed' }
  },
  run: runCheck
};

// The commands of a run that has only `check`
const WITH_CHECK = new Map([['check', CHECK]]);

// A command that says whether its context lets it ask, taking `--json` as a command that gives
// JSON does
const ASKING: Command = {
  summary: 'Say whether questions can be asked',
  options: { json: JSON_OPTION },
  run: async (_, { ask }) => ({
    exitCode: 0,
    stdout: [[ask === undefined ? 'asks nothing' : 'asks']],
    stderr: []
  })
};

// Questions a context offers, which no spec answers
const NEVER_ASKED = () => Promise.reject(new Error('No question is answered in this spec.'));

// What `bfloo --help` prints
const BFLOO_HELP = [
  'Usage: bfloo <command> [options]',
  '',
  'Commands:',
  '  init    Start a project: its config, from the database address it already sets',
  "  env     Show where the config's variables come from, never their values",
  '  ping    Check that each database the config lists can be reached, safely',
  "  review  Replays a pull request's migrations and reviews what they do",
  '  gate    Blocks a deploy to a database that has drifted, or a dangerous change',
  '',
  'Options:',
  '  -h, --help     Show this help',
  "      --version  Show bfloo's version",
  '',
  "Run 'bfloo <command> --help' for a command's options.",
  ''
].join('\n');

// `check`'s own help
const CHECK_HELP = [
  'Usage: bfloo check [options]',
  '',
  'Check that every database can be reached',
  '',
  'Options:',
  '      --env <name>  Only this environment',
  '  -q, --quiet       Print only what failed',
  '  -h, --help        Show this help',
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
      stderr: "Unknown option '--verbose'.\nRun 'bfloo --help' to see how to call it.\n"
    });
  });

  test('refuses a command after its own options, and runs nothing', async () => {
    const outcome = await bfloo(['--version', 'check'], WITH_CHECK);

    expect(outcome).toEqual({
      exitCode: 2,
      stdout: '',
      stderr:
        "Unexpected argument 'check'. This command does not take positional arguments.\n" +
        "Run 'bfloo --help' to see how to call it.\n"
    });
    expect(runCheck).toHaveBeenCalledTimes(0);
  });

  test.each([
    { name: 'chekc' },
    // Names every plain object inherits, which a lookup in an object would find
    { name: 'constructor' },
    { name: '__proto__' },
    { name: 'toString' }
  ])('refuses $name as an unknown command', async ({ name }) => {
    const outcome = await bfloo([name], WITH_CHECK);

    expect(outcome).toEqual({
      exitCode: 2,
      stdout: '',
      stderr: `Unknown command '${name}'.\nRun 'bfloo --help' to see the commands.\n`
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
        problem: "Unknown option '--db'."
      },
      {
        call: 'an option it does not take, before --help',
        args: ['check', '--db', 'main', '--help'],
        problem: "Unknown option '--db'."
      },
      {
        call: 'an option it does not take, after --help',
        args: ['check', '--help', '--db', 'main'],
        problem: "Unknown option '--db'."
      },
      {
        call: "bfloo's own option",
        args: ['check', '--version'],
        problem: "Unknown option '--version'."
      },
      {
        call: 'an option with its value left out',
        args: ['check', '--env'],
        problem: "Option '--env <value>' argument missing."
      },
      {
        call: 'a value that starts with a dash',
        args: ['check', '--env', '-q'],
        problem:
          "Option '--env' argument is ambiguous.\n" +
          "Did you forget to specify the option argument for '--env'?\n" +
          "To specify an option argument starting with a dash use '--env=-XYZ'."
      },
      {
        call: 'a value given twice',
        args: ['check', '--env', 'production', '--env', 'staging'],
        problem: "Option '--env' is given twice: it takes one value."
      },
      {
        call: 'a value given twice, once with =',
        args: ['check', '--env=production', '--env', 'staging'],
        problem: "Option '--env' is given twice: it takes one value."
      },
      {
        call: 'an argument no option takes',
        args: ['check', 'production'],
        problem:
          "Unexpected argument 'production'. This command does not take positional arguments."
      }
    ])('refuses $call, and runs nothing', async ({ args, problem }) => {
      const outcome = await bfloo(args, WITH_CHECK);

      expect(outcome).toEqual({
        exitCode: 2,
        stdout: '',
        stderr: `${problem}\nRun 'bfloo check --help' to see its options.\n`
      });
      expect(runCheck).toHaveBeenCalledTimes(0);
    });

    // A line holds no line break (`Line`), so the problem's sentences come as lines of their own
    test('gives each line of a problem a line of its own', async () => {
      const outcome = await run(['check', '--env', '-q'], WITH_CHECK, CONTEXT);

      expect(outcome.stderr).toEqual([
        ["Option '--env' argument is ambiguous."],
        ["Did you forget to specify the option argument for '--env'?"],
        ["To specify an option argument starting with a dash use '--env=-XYZ'."],
        ["Run '", { text: 'bfloo check --help', style: 'command' }, "' to see its options."]
      ]);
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
