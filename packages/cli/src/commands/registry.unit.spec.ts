// The commands' help read whole, as the registry holds them: which options each marks as required,
// and that the mark matches what each command refuses a call without; what `--head` is in each
// command's words; and that every option's description ends the same way

import { describe, expect, test } from 'bun:test';

import { plain } from '@bfloo/words';

import { render } from '../output/terminal.ts';
import { commandHelp } from '../program/help.ts';
import type { Command } from '../program/types.ts';
import type { CallProblem } from '../program/wrong-call.ts';
import { optionsOf as gateOptionsOf } from './gate/options.ts';
import { COMMANDS } from './registry.ts';
import { optionsOf as reviewOptionsOf } from './review/options.ts';

// A command of the registry; a name that is none is a bug in the test
function commandNamed(name: string): Command {
  const command = COMMANDS.get(name);
  if (command === undefined) throw new Error(`No command ${name}.`);
  return command;
}

// The options a command declares as required, by name, in the order listed
function requiredIn(name: string): string[] {
  return Object.entries(commandNamed(name).options)
    .filter(([, option]) => option.required === true)
    .map(([option]) => option);
}

// The options a check of a call with none given says are needed, by name, from what `--json`
// says of them: `--base is needed: ...`
function neededIn(checked: { problems: readonly CallProblem[] } | object): string[] {
  const problems = 'problems' in checked ? checked.problems : [];
  return problems
    .flatMap(({ messages = [] }: CallProblem) => messages)
    .map((message) => /^--([a-z-]+) is needed:/.exec(message)?.[1])
    .filter((option): option is string => option !== undefined);
}

// A command's help as a person reads it, a line each
function helpOf(name: string): string[] {
  return render(commandHelp(name, commandNamed(name)), 0).split('\n');
}

// The options, of every command, whose description ends with a full stop or holds a second
// sentence: `bfloo gate --accept-danger`, say
function oddlyEnded(): string[] {
  return [...COMMANDS].flatMap(([name, command]) =>
    Object.entries(command.options)
      .map(([option, { description }]): [string, string] => [
        `bfloo ${name} --${option}`,
        typeof description === 'string' ? description : plain(description)
      ])
      .filter(([, text]) => text.endsWith('.') || /\. [A-Z]/.test(text))
      .map(([label]) => label)
  );
}

describe('the help of every command', () => {
  test.each([
    ['init', []],
    ['env', []],
    ['ping', []],
    ['review', ['base', 'migrate']],
    ['gate', ['env', 'base', 'migrate']]
  ])('declares the required options of %s: %p', (name, required) => {
    expect(requiredIn(name)).toEqual(required);
  });

  test.each([
    ['review', ['--base', '--migrate']],
    ['gate', ['--env', '--base', '--migrate']]
  ])(
    'writes (required) at the end of each required option of %s, and of no other',
    (name, marked) => {
      const lines = helpOf(name).filter((line) => line.endsWith(' (required)'));

      expect(lines.map((line) => line.trim().split(' ')[0])).toEqual(marked);
    }
  );

  test.each([
    ['review', "The pull request's head; HEAD when left out"],
    ['gate', 'The commit to deploy; HEAD when left out']
  ])('says what --head is in the words of %s', (name, words) => {
    const line = helpOf(name).find((text) => text.trim().startsWith('--head <ref>'));

    expect(line?.trim().replace(/^--head <ref>\s+/, '')).toBe(words);
  });

  test.each([
    ['review', reviewOptionsOf({}, '/work/repo')],
    ['gate', gateOptionsOf({})]
  ])('marks as required exactly the options %s refuses a call without', (name, checked) => {
    expect(neededIn(checked).toSorted()).toEqual(requiredIn(name).toSorted());
  });

  test('ends every option description without a full stop, as one sentence', () => {
    expect(oddlyEnded()).toEqual([]);
  });
});
