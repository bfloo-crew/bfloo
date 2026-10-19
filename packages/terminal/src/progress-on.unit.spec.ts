// `progressOn`: what a stream can show read from the stream itself and the environment, in one line

import { describe, expect, test } from 'bun:test';

import { progressOn } from './progress-on.ts';

// A stream of the spec's own, a terminal or not, keeping what is written to it
function stream(isTTY: boolean) {
  const written: string[] = [];
  return { written, write: (text: string) => written.push(text), isTTY, columns: 80, rows: 24 };
}

describe('progressOn', () => {
  test('draws on a terminal: the cursor hidden, the tide in colour', () => {
    const terminal = stream(true);
    const progress = progressOn(terminal, { TERM: 'xterm-256color' });

    progress.task('Pulling…');
    progress.stop();

    expect(terminal.written[0]).toBe('\x1b[?25l\r\x1b[2K\x1b[36m⣤⡀⠀\x1b[39m Pulling…\n');
  });

  test('writes each line once, plain, on a pipe', () => {
    const pipe = stream(false);
    const progress = progressOn(pipe, {});

    progress.task('Pulling…').succeed('Pulled.');

    expect(pipe.written).toEqual(['    Pulling…\n', '✓   Pulled.\n']);
  });

  test('moves without colour where NO_COLOR is set', () => {
    const terminal = stream(true);
    const progress = progressOn(terminal, { NO_COLOR: '1' });

    progress.task('Pulling…');
    progress.stop();

    expect(terminal.written[0]).toBe('\x1b[?25l\r\x1b[2K⣤⡀⠀ Pulling…\n');
  });
});
