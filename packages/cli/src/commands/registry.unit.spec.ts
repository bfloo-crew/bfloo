// The commands' help read whole, as the registry holds them: which options each marks as required,
// listed under Required and spelled out in its usage, and that the mark matches what each command
// refuses a call without; what `--head` is in each command's words; that every option's
// description ends the same way; and, for each command, its voice, its examples (held to its
// options), its exit codes and its page of the manual

import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { plain } from '@bfloo/words';

import { MANUAL_FOLDER } from '../manual/folder.ts';
import { render } from '../output/terminal.ts';
import { exitCodesLine } from '../program/help.fixtures.ts';
import { commandHelp } from '../program/help.ts';
import { commandOptions } from '../program/options.ts';
import { parse } from '../program/parse.ts';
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

// The words of a call as a shell reads them: split at spaces, a double-quoted run one word
function wordsOf(call: string): string[] {
  return [...call.matchAll(/"([^"]*)"|(\S+)/g)].map((match) => match[1] ?? match[2] ?? '');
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

// Every name a command declares for an option it refuses (`Command.misnamed`), as a row of the
// command's name, the name given and the option it is called (as of 2026-11-23)
const MISNAMED: [string, string, string][] = [...COMMANDS].flatMap(([name, command]) =>
  Object.entries(command.misnamed ?? {}).map(([mistaken, meant]): [string, string, string] => [
    name,
    mistaken,
    meant
  ])
);

// Every example of every command, as a row of the call and the command's name
const EXAMPLES: [string, string][] = [...COMMANDS].flatMap(([name, command]) =>
  command.examples.map((example): [string, string] => [example, name])
);

describe('the help of every command', () => {
  test.each([
    ['init', []],
    ['env', []],
    ['ping', []],
    ['review', ['base', 'migrate']],
    ['gate', ['env', 'deployed', 'migrate']],
    ['licenses', []]
  ])('declares the required options of %s: %p', (name, required) => {
    expect(requiredIn(name)).toEqual(required);
  });

  test.each([
    ['review', ['--base', '--migrate']],
    ['gate', ['--env', '--deployed', '--migrate']]
  ])('lists each required option of %s under Required, and no other there', (name, listed) => {
    const lines = helpOf(name);
    const start = lines.indexOf('Required') + 1;
    const rows = lines.slice(start, lines.indexOf('', start));

    expect(start).toBeGreaterThan(0);
    expect(rows.map((line) => line.trim().split(' ')[0])).toEqual(listed);
  });

  test.each([
    ['init', 'bfloo init [options]'],
    ['env', 'bfloo env [options]'],
    ['ping', 'bfloo ping [options]'],
    ['review', 'bfloo review --base <ref> --migrate <command> [options]'],
    ['gate', 'bfloo gate --env <name> --deployed <ref> --migrate <command> [options]'],
    ['licenses', 'bfloo licenses [options]']
  ])('spells out the required options of %s in its usage', (name, usage) => {
    const lines = helpOf(name);

    expect(lines[lines.indexOf('Usage') + 1]).toBe(`  ${usage}`);
  });

  test.each(MISNAMED)(
    'declares only names it does not take, for options it takes: --%2$s of %1$s is --%3$s',
    (name, mistaken, meant) => {
      const { options } = commandNamed(name);

      expect([Object.hasOwn(options, mistaken), Object.hasOwn(options, meant)]).toEqual([
        false,
        true
      ]);
    }
  );

  test.each([...COMMANDS.keys()])(
    'has a Required part in the help of %s only if it needs an option',
    (name) => {
      const needs = requiredIn(name).length > 0;

      expect(helpOf(name).includes('Required')).toBe(needs);
    }
  );

  test.each([...COMMANDS.keys()])(
    'says %s in one voice: lowercase, an imperative, no full stop',
    (name) => {
      const { summary } = commandNamed(name);

      expect(summary).toMatch(/^[a-z]/);
      expect(summary).not.toEndWith('.');
      expect(helpOf(name)[0]).toBe(`bfloo ${name}: ${summary}`);
    }
  );

  test.each([...COMMANDS.keys()])('gives two or three examples of %s', (name) => {
    const count = commandNamed(name).examples.length;

    expect(count).toBeGreaterThanOrEqual(2);
    expect(count).toBeLessThanOrEqual(3);
  });

  test.each(EXAMPLES)(
    'reads the example %s as a call to %s that parses against its options',
    (example, name) => {
      const [bfloo, called, ...args] = wordsOf(example);

      expect([bfloo, called]).toEqual(['bfloo', name]);
      expect(parse(args, commandOptions(commandNamed(name)), name)).toHaveProperty('values');
    }
  );

  test.each(EXAMPLES)('gives every required option in the example %s of %s', (example, name) => {
    const options = wordsOf(example).filter((word) => word.startsWith('--'));

    expect(options).toEqual(
      expect.arrayContaining(requiredIn(name).map((option) => `--${option}`))
    );
  });

  // What each command says its exit codes mean, written out here, not read from the command: a
  // change to a code or its words is a change to this table too (the crash's 3 is in none)
  test.each([
    ['init', ['0 written', '1 refused or failed', '2 a wrong call']],
    ['env', ['0 shown', '1 a variable not set or no sound project', '2 a wrong call']],
    ['ping', ['0 all reached', '1 one failed, none checked or no sound project', '2 a wrong call']],
    ['review', ['0 passed', '1 a danger nothing accepts', '2 a wrong call', '4 could not be made']],
    ['gate', ['0 passed', '1 blocked', '2 a wrong call', '4 could not be made']],
    ['licenses', ['0 shown', '1 run from source, without the texts', '2 a wrong call']]
  ])('says the exit codes of %s, on one line, the crash left out', (name, pairs) => {
    const line = helpOf(name).find((text) => text.startsWith('Exit codes'));

    expect(commandNamed(name).exitCodes.map(([code, meaning]) => `${code} ${meaning}`)).toEqual(
      pairs
    );
    expect(commandNamed(name).exitCodes.map(([code]) => code)).not.toContain(3);
    expect(line).toBe(exitCodesLine(...pairs));
  });

  test.each([...COMMANDS.keys()])(
    'links the whole page of %s in the manual, which exists',
    (name) => {
      const page = `${MANUAL_FOLDER}${name}.md`;

      expect(helpOf(name)).toContain(`Manual       ${page}`);
      expect(existsSync(join(import.meta.dirname, `../../../../manual/cli/${name}.md`))).toBe(true);
    }
  );

  test('names the default image by the major the replay needs, and the time limit without its range', () => {
    const lines = helpOf('review').map((line) => line.trim());

    expect(lines).toContain(
      "--engine-image <image>     The throwaway PostgreSQL's image; the config's image, else the pinned postgres image of the major the replay needs, when left out"
    );
    expect(lines).toContain(
      '--time-limit <minutes>     Minutes each command may run; 10 when left out'
    );
    expect(helpOf('review').join('\n')).not.toContain('sha256');
  });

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
