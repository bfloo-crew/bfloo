// `promptOn`: lines read from a stream only once a question is asked and only while one waits,
// the lines that came together kept for the questions after, a line typed ahead told apart, the
// input ended when the stream ends or fails, the questions shown in colour as the stream wants,
// and the stream let go on close

import { describe, expect, test } from 'bun:test';
import { PassThrough } from 'node:stream';

import { TYPED_AHEAD_MS } from './constants.ts';
import { promptOn } from './prompt-on.ts';
import { textQuestion } from './questions/text.ts';

// A terminal of the spec's own for the questions, keeping what is shown on it
function terminal(isTTY = true) {
  let shown = '';
  return { stream: { write: (text: string) => (shown += text), isTTY }, shown: () => shown };
}

// A clock the spec moves itself, which a line's arrival is timed on: moved on past the time a
// line typed ahead takes, as a person takes to read the question and answer
function clock() {
  let time = 0;
  return {
    now: () => time,
    answerLater: () => {
      time += TYPED_AHEAD_MS * 2;
    }
  };
}

// A question with a default, for Enter alone
const NAME = textQuestion({ text: 'Database name', default: 'main' });

describe('promptOn', () => {
  test('reads nothing from the input until a question is asked', () => {
    const input = new PassThrough();
    promptOn(input, terminal().stream, {});

    expect(input.listenerCount('data')).toBe(0);
  });

  test('reads a line typed once the question shows, the line left to the terminal', async () => {
    const input = new PassThrough();
    const shown = terminal();
    const time = clock();
    const prompter = promptOn(input, shown.stream, {}, time.now);

    const answer = prompter.ask(NAME);
    time.answerLater();
    input.write('shop\n');
    const read = await answer;
    prompter.close();

    expect({ read, shown: shown.shown() }).toEqual({
      read: { answer: 'shop' },
      shown: '\u001b[36m?\u001b[39m Database name \u001b[90m(main)\u001b[39m '
    });
  });

  test('keeps the lines that came together for the questions after, each typed ahead', async () => {
    const input = new PassThrough();
    const shown = terminal(false);
    const prompter = promptOn(input, shown.stream, {}, clock().now);

    const first = prompter.ask(NAME);
    input.write('shop\r\n\norders\n');
    const answers = [await first, await prompter.ask(NAME), await prompter.ask(NAME)];
    prompter.close();

    expect({ answers, shown: shown.shown() }).toEqual({
      answers: [{ answer: 'shop' }, { answer: 'main' }, { answer: 'orders' }],
      shown: '? Database name (main) \n'.repeat(3)
    });
  });

  test('stops reading once a line is answered, until the next question', async () => {
    const input = new PassThrough();
    const prompter = promptOn(input, terminal().stream, {});

    const answer = prompter.ask(NAME);
    input.write('shop\n');
    await answer;
    const paused = input.isPaused();
    prompter.close();

    expect(paused).toBe(true);
  });

  test('gives a problem once the input ends', async () => {
    const input = new PassThrough();
    const prompter = promptOn(input, terminal().stream, {});

    const answer = prompter.ask(NAME);
    input.end();

    expect(await answer).toEqual({ problem: 'No answer came: the input ended.' });
  });

  test('gives a problem once the input fails to be read', async () => {
    const input = new PassThrough();
    const prompter = promptOn(input, terminal().stream, {});

    const answer = prompter.ask(NAME);
    input.destroy(new Error('EIO: i/o error, read'));

    expect(await answer).toEqual({ problem: 'No answer came: the input ended.' });
  });

  test('lets the input go when closed, a waiting question ended', async () => {
    const input = new PassThrough();
    const prompter = promptOn(input, terminal().stream, {});

    const answer = prompter.ask(NAME);
    prompter.close();

    expect(await answer).toEqual({ problem: 'No answer came: the questions were stopped.' });
    expect(input.listenerCount('data')).toBe(0);
  });

  test.each([
    { case: 'a terminal with NO_COLOR set', isTTY: true, env: { NO_COLOR: '1' } },
    { case: 'a pipe', isTTY: false, env: {} }
  ])('shows the question plainly on $case', async ({ isTTY, env }) => {
    const input = new PassThrough();
    const shown = terminal(isTTY);
    const time = clock();
    const prompter = promptOn(input, shown.stream, env, time.now);

    const answer = prompter.ask(NAME);
    time.answerLater();
    input.write('\n');
    await answer;
    prompter.close();

    expect(shown.shown()).toBe('? Database name (main) ');
  });
});
