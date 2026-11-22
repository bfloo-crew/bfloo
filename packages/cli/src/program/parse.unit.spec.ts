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
      'bfloo env takes no argument --env',
      'bfloo env --help lists every option.'
    ]);
  });

  test("names the long option when a letter's value is left out", () => {
    expect(refusedWith(['-e'])?.[0]).toBe('--env needs a value: --env <name>');
  });

  test('says a switch takes no value when it is given one with its long name', () => {
    expect(refusedWith(['--json=1'])?.[0]).toBe('--json takes no value');
  });

  test('says a value is needed when an option, or a negative number, stands in for it', () => {
    expect([
      refusedWith(['--time-limit', '-5'])?.[0],
      refusedWith(['--env', '--json'])?.[0]
    ]).toEqual([
      '--time-limit needs a value: --time-limit <minutes>',
      '--env needs a value: --env <name>'
    ]);
  });

  test('says a value given twice is one too many', () => {
    expect(refusedWith(['--env', 'a', '--env', 'b'])?.[0]).toBe(
      '--env is given twice: it takes one value'
    );
  });

  test('says an option it has not, and the nearest it has', () => {
    expect(refusedWith(['--evn'])?.[0]).toBe('bfloo env has no option --evn. Did you mean --env?');
  });
});
