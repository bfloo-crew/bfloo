// `createPrompter`: a question shown, a line read in answer, asked again with what was wrong, a
// line typed ahead given a line of its own, and no answer when the input ends or the prompter
// closes; every kind shown the same way

import { describe, expect, mock, test } from 'bun:test';

import { createPrompter, type LineInput, type TypedLine } from './prompt.ts';
import { chooseQuestion } from './questions/choose.ts';
import { confirmQuestion } from './questions/confirm.ts';
import { textQuestion } from './questions/text.ts';
import type { Colours } from './types.ts';

// An input handing over the lines given, one each time a line is asked for, then ending; each
// typed once its question was shown, unless given as typed ahead
function typed(...lines: (string | TypedLine)[]) {
  const left = lines.map((line) =>
    typeof line === 'string' ? { text: line, early: false } : line
  );
  const close = mock(() => {});
  const input: LineInput = { next: () => Promise.resolve(left.shift()), close };
  return { input, close };
}

// An input where no line comes until it is closed, as when a person hasn't typed yet
function waiting() {
  let hand: ((line: undefined) => void) | undefined;
  const close = mock(() => {
    hand?.(undefined);
  });
  const input: LineInput = {
    next: () =>
      new Promise((resolve) => {
        hand = resolve;
      }),
    close
  };
  return { input, close };
}

// A prompter on an input, everything it shows kept as written, in as many colours as asked, its
// width read as given, or never wrapped
function prompter(input: LineInput, colours: Colours = 0, columns?: () => number | undefined) {
  let shown = '';
  const made = createPrompter(input, {
    write: (text) => (shown += text),
    colours,
    ...(columns === undefined ? {} : { columns })
  });
  return { prompter: made, shown: () => shown };
}

// A check refusing the answer `x`, so a question is asked again
const notX = (answer: string) => (answer === 'x' ? 'Not x.' : undefined);

// What a question gets once the prompter is closed
const CLOSED = { problem: 'No answer came: the questions were stopped.' };

// A name's question: `main` when Enter alone is pressed, lowercase letters only
const NAME = textQuestion({
  text: 'Database name',
  default: 'main',
  check: (answer) => (/^[a-z]+$/.test(answer) ? undefined : 'Lowercase letters only.')
});

// A choice between two addresses
const ADDRESS = chooseQuestion({
  text: 'Which address?',
  choices: [
    { label: ['DATABASE_URL, in .env'], value: 'database' },
    { label: ['POSTGRES_URL, in the shell'], value: 'postgres' }
  ]
});

// A question whose line above and row carry a variable and a path, each in its look
const LOOKED = chooseQuestion({
  text: 'Which?',
  above: [[{ text: 'DATABASE_URL', look: 'purple' }, ' is set twice']],
  choices: [{ label: [{ text: '.env', look: 'cyan' }], value: 'env' }]
});

describe('createPrompter', () => {
  test('shows a question with its hint, the answer typed after it, and gives the answer', async () => {
    const { prompter: asking, shown } = prompter(typed('shop').input);

    expect(await asking.ask(NAME)).toEqual({ answer: 'shop' });
    expect(shown()).toBe('? Database name (main) ');
  });

  test('asks again with what was wrong, until a line answers', async () => {
    const { prompter: asking, shown } = prompter(typed('Shop', '', 'x1').input);

    expect(await asking.ask(NAME)).toEqual({ answer: 'main' });
    expect(shown()).toBe(
      '? Database name (main) ✗ Lowercase letters only.\n? Database name (main) '
    );
  });

  test('shows a choice: its rows below the question, the answer typed after ›', async () => {
    const { prompter: asking, shown } = prompter(typed('3', '2').input);

    expect(await asking.ask(ADDRESS)).toEqual({ answer: 'postgres' });
    expect(shown().split('\n')).toEqual([
      '? Which address? (1)',
      '  1  DATABASE_URL, in .env',
      '  2  POSTGRES_URL, in the shell',
      '› ✗ Type a number from 1 to 2, or press Enter for 1.',
      '› '
    ]);
  });

  test('shows the lines above a question once, safely, and not again when it asks again', async () => {
    const question = textQuestion({
      text: 'Database name',
      default: 'main',
      above: [
        ['bfloo init will write bfloo/config.yaml'],
        ['  from ', { text: '.env\u001b[2J', look: 'cyan' }]
      ],
      check: notX
    });
    const { prompter: asking, shown } = prompter(typed('x', 'shop').input);

    await asking.ask(question);

    expect(shown().split('\n')).toEqual([
      'bfloo init will write bfloo/config.yaml',
      '  from .env\\u001b[2J',
      '? Database name (main) ✗ Not x.',
      '? Database name (main) '
    ]);
  });

  test("ends the question's line for a line typed before it was shown", async () => {
    const { prompter: asking, shown } = prompter(typed({ text: 'shop', early: true }).input);

    expect(await asking.ask(NAME)).toEqual({ answer: 'shop' });
    expect(shown()).toBe('? Database name (main) \n');
  });

  test('sets aside lines typed before a question that takes only a fresh answer', async () => {
    const question = confirmQuestion({ text: 'Write it?', default: true, fresh: true });
    const { prompter: asking, shown } = prompter(
      typed({ text: '', early: true }, { text: 'y', early: true }, 'n').input
    );

    expect(await asking.ask(question)).toEqual({ answer: false });
    expect(shown()).toBe('? Write it? (Y/n) ');
  });

  test('gives a problem when the input ends before an answer, and ends the line', async () => {
    const { prompter: asking, shown } = prompter(typed('Shop').input);

    expect(await asking.ask(NAME)).toEqual({ problem: 'No answer came: the input ended.' });
    expect(shown()).toBe(
      '? Database name (main) ✗ Lowercase letters only.\n? Database name (main) \n'
    );
  });

  test('ends a waiting question when closed: its line ended, the input let go', async () => {
    const input = waiting();
    const { prompter: asking, shown } = prompter(input.input);

    const answer = asking.ask(NAME);
    asking.close();

    expect(await answer).toEqual(CLOSED);
    expect(shown()).toBe('? Database name (main) \n');
    expect(input.close).toHaveBeenCalledTimes(1);
  });

  test('lets the input go once however often it is closed, and asks nothing after', async () => {
    const input = typed('shop');
    const { prompter: asking, shown } = prompter(input.input);

    asking.close();
    asking.close();
    const answer = await asking.ask(NAME);

    expect(answer).toEqual(CLOSED);
    expect(shown()).toBe('');
    expect(input.close).toHaveBeenCalledTimes(1);
  });

  test('refuses a second question while the first waits, as a bug', async () => {
    const { prompter: asking } = prompter(waiting().input);

    void asking.ask(NAME);
    const second = asking.ask(NAME);
    asking.close();

    await expect(second).rejects.toThrow(
      new Error('Questions are asked one at a time: the last one has no answer yet.')
    );
  });

  test('shows text a file wrote safely: a control as its code, a tab as a space', async () => {
    const question = textQuestion({ text: 'Name\tfrom \u001b[2J.env', default: 'a\u0007' });
    const { prompter: asking, shown } = prompter(typed('x').input);

    await asking.ask(question);

    expect(shown()).toBe('? Name from \\u001b[2J.env (a\\u0007) ');
  });

  test('colours the mark, the hint, the › and what was wrong where the stream is in colour', async () => {
    const { prompter: asking, shown } = prompter(typed('9', '1').input, 16);

    await asking.ask(ADDRESS);

    expect(shown().split('\n')).toEqual([
      '\u001b[36m?\u001b[39m Which address? \u001b[90m(1)\u001b[39m',
      '  1  DATABASE_URL, in .env',
      '  2  POSTGRES_URL, in the shell',
      '\u001b[90m›\u001b[39m \u001b[31m✗\u001b[39m Type a number from 1 to 2, or press Enter for 1.',
      '\u001b[90m›\u001b[39m '
    ]);
  });

  test('wraps to the fallback width where the terminal gives none', async () => {
    const { prompter: asking, shown } = prompter(typed('shop').input, 0, () => undefined);

    await asking.ask(textQuestion({ text: `${'word '.repeat(17)}end` }));

    expect(shown().split('\n')).toEqual([`? ${'word '.repeat(14)}word`, '  word word end ']);
  });

  test('never wraps where the output gives no width', async () => {
    const { prompter: asking, shown } = prompter(typed('shop').input);

    await asking.ask(textQuestion({ text: `${'word '.repeat(30)}end` }));

    expect(shown()).toBe(`? ${'word '.repeat(30)}end `);
  });

  test("wraps every line to the terminal's width, each under its text", async () => {
    const { prompter: asking, shown } = prompter(typed('9', '1').input, 0, () => 24);
    const question = chooseQuestion({
      text: 'Which of the addresses found?',
      above: [['Two addresses were found in the files here.']],
      choices: [
        { label: ['DATABASE_URL, in .env and .env.local'], value: 'database' },
        { label: ['POSTGRES_URL'], value: 'postgres' }
      ]
    });

    await asking.ask(question);

    expect(shown().split('\n')).toEqual([
      'Two addresses were found',
      'in the files here.',
      '? Which of the addresses',
      '  found? (1)',
      '  1  DATABASE_URL, in',
      '     .env and .env.local',
      '  2  POSTGRES_URL',
      // The terminal ends the typed line itself, so `✗` starts a line of its own on the screen
      '› ✗ Type a number from 1',
      '  to 2, or press Enter',
      '  for 1.',
      '› '
    ]);
  });

  test('shows a hint in its own look between grey parentheses, made safe', async () => {
    const { prompter: asking, shown } = prompter(typed('').input, 16);

    await asking.ask(textQuestion({ text: 'Which?', default: 'A\u0007', defaultLook: 'purple' }));

    expect(shown()).toBe(
      '\u001b[36m?\u001b[39m Which? \u001b[90m(\u001b[39m\u001b[35mA\\u0007\u001b[39m\u001b[90m)\u001b[39m '
    );
  });

  test.each([
    { colours: 0, purple: 'DATABASE_URL', cyan: '.env' },
    { colours: 16, purple: '\u001b[35mDATABASE_URL\u001b[39m', cyan: '\u001b[36m.env\u001b[39m' },
    {
      colours: 256,
      purple: '\u001b[38;5;135mDATABASE_URL\u001b[39m',
      cyan: '\u001b[36m.env\u001b[39m'
    }
  ] as const)(
    'shows the spans of lines above and rows in their looks, in $colours colours',
    async ({ colours, purple, cyan }) => {
      const { prompter: asking, shown } = prompter(typed('1').input, colours);

      await asking.ask(LOOKED);

      expect(shown().split('\n').slice(0, 3)).toEqual([
        `${purple} is set twice`,
        expect.stringContaining('Which?'),
        `  1  ${cyan}`
      ]);
    }
  );
});
