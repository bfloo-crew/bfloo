// `parse`: a call's arguments read against a command's options, the edge of each way they are read
// (a lone dash, an inline value, the terminator, a short letter, a negative number) and each way
// they are wrong, said in bfloo's words

import { describe, expect, test } from 'bun:test';

import { plain } from '@bfloo/words';

import { parse } from './parse.ts';
import type { CommandOptions } from './types.ts';

// A command with a value that has a letter, a switch that has one, and a value with none
const OPTIONS: CommandOptions = {
  env: { type: 'string', short: 'e', value: 'name', description: 'The environment' },
  json: { type: 'boolean', short: 'j', description: 'Print it as JSON' },
  'time-limit': { type: 'string', value: 'minutes', description: 'Minutes each command may run' }
};

// What a call is refused with, as text: the summary and the next step; `undefined` when it read
function refusedWith(args: string[], command = 'env'): string[] | undefined {
  const parsed = parse(args, OPTIONS, command);
  return 'problem' in parsed ? [plain(parsed.problem.summary), plain(parsed.next)] : undefined;
}

describe('parse', () => {
  test('reads a lone dash as a value, the usual name for the standard input', () => {
    expect(parse(['--env', '-'], OPTIONS, 'env')).toEqual({ values: { env: '-' } });
  });

  test('reads what follows = as the value, even when it looks like an option', () => {
    expect(parse(['--env=-q'], OPTIONS, 'env')).toEqual({ values: { env: '-q' } });
  });

  test('reads a switch and a value by their letters', () => {
    expect(parse(['-j', '-e', 'prod'], OPTIONS, 'env')).toEqual({
      values: { json: true, env: 'prod' }
    });
  });

  test('takes every argument after -- as an argument no option takes', () => {
    expect(refusedWith(['--json', '--', '--env'])).toEqual([
      "bfloo env takes no argument '--env'",
      'bfloo env --help lists every option.'
    ]);
  });

  test("names the long option when a letter's value is left out", () => {
    expect(refusedWith(['-e'])?.[0]).toBe('--env needs a value: --env <name>');
  });

  test('says a switch takes no value when it is given one with its long name', () => {
    expect(refusedWith(['--json=1'])?.[0]).toBe('--json takes no value');
  });

  test('says a value is needed when an option, or a short one, stands in for it', () => {
    expect([refusedWith(['--env', '--json'])?.[0], refusedWith(['--env', '-j'])?.[0]]).toEqual([
      '--env needs a value: --env <name>',
      '--env needs a value: --env <name>'
    ]);
  });

  // No option starts with a digit, so a dash and a digit is a negative number, the option's own
  // range check to refuse (as of 2026-12-23)
  test.each([['-5'], ['-1'], ['-0.5'], ['-5x']])(
    'takes %s as the value of an option, for its range check to judge',
    (value) => {
      expect(parse(['--time-limit', value], OPTIONS, 'env')).toEqual({
        values: { 'time-limit': value }
      });
    }
  );

  test('still takes a dash with no digit after it as an option, not a value', () => {
    expect(refusedWith(['--env', '-x'])?.[0]).toBe('--env needs a value: --env <name>');
  });

  test('says a value given twice is one too many', () => {
    expect(refusedWith(['--env', 'a', '--env', 'b'])?.[0]).toBe(
      '--env is given twice: it takes one value'
    );
  });

  test('says an option it has not, and the nearest it has', () => {
    expect(refusedWith(['--evn'])?.[0]).toBe('bfloo env has no option --evn. Did you mean --env?');
  });

  describe('a name the command declares as misnamed', () => {
    // A name no spelling would find, said to be what the command calls `--time-limit`
    const MISNAMED = { timeout: 'time-limit', x: 'env' };

    // What a call is refused with when the command declares the names above
    function refusedAs(args: string[]): string[] | undefined {
      const parsed = parse(args, OPTIONS, 'env', MISNAMED);
      return 'problem' in parsed ? [plain(parsed.problem.summary), plain(parsed.next)] : undefined;
    }

    test('says the option the command calls it, as it would the nearest', () => {
      expect(refusedAs(['--timeout', '5'])).toEqual([
        'bfloo env has no option --timeout. Did you mean --time-limit?',
        'bfloo env --help lists every option.'
      ]);
    });

    test('says it for the name with a value joined by =, and in the call’s order', () => {
      expect(refusedAs(['--json', '--timeout=5', '--nope'])?.[0]).toBe(
        'bfloo env has no option --timeout. Did you mean --time-limit?'
      );
    });

    test('keeps refusing the name, never reading it as the option', () => {
      expect('values' in parse(['--timeout', '5'], OPTIONS, 'env', MISNAMED)).toBe(false);
      expect(parse(['--time-limit', '5'], OPTIONS, 'env', MISNAMED)).toEqual({
        values: { 'time-limit': '5' }
      });
    });

    test('says the nearest option when the name is not one it declares', () => {
      expect(refusedAs(['--evn'])?.[0]).toBe('bfloo env has no option --evn. Did you mean --env?');
    });

    test('says only the long name, as a letter has no option to be mistaken for', () => {
      expect(refusedAs(['-x'])?.[0]).toBe('bfloo env has no option -x');
      expect(refusedAs(['-e'])?.[0]).toBe('--env needs a value: --env <name>');
    });

    test('leaves a name that is an option of the command alone', () => {
      expect(parse(['--env', 'a'], OPTIONS, 'env', { env: 'time-limit' })).toEqual({
        values: { env: 'a' }
      });
    });
  });
});
