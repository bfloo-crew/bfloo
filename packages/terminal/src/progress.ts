// The spinner: lines of progress drawn on a terminal, each task a tide that settles into its mark
// when it ends, or, where the stream can't show motion, each line written once

import { styleText } from 'node:util';

import { FRAME_MS, HOLD_FRAMES, MARKS, SLOT_WIDTH } from './constants.ts';
import { printable } from './printable.ts';
import { markSlot } from './slot.ts';
import { cellsOf, FULL_LEVEL, settleToward, waveAt } from './tide.ts';
import type { Ending } from './types.ts';

/**
 * Where a progress is drawn, and what that stream can show; `progressOn` builds one for a stream.
 */
export interface ProgressOutput {
  /** Writes text to the stream, as it is. */
  write: (text: string) => void;
  /** Whether the stream can show motion (`wantsMotion`): lines redrawn in place, tides moving. */
  motion: boolean;
  /** Whether the stream is in colour (`wantsColour`). */
  colour: boolean;
  /**
   * The terminal's width now, in columns, read each frame, so no moving line wraps (a stopped
   * line's `(stopped)` aside, the last thing drawn); left out, or giving none or 0, as some
   * terminals do: lines are never cut.
   */
  columns?: () => number | undefined;
  /**
   * The terminal's height now, in rows, read as each line is added: a progress with more lines
   * than fit writes each once instead, as a redraw can't reach lines scrolled off the top; left
   * out, or 0: no limit.
   */
  rows?: () => number | undefined;
}

/**
 * How a progress keeps time: calls `tick` every `ms` milliseconds until the function it returns
 * is called. `setInterval` unless {@link ProgressOptions} give one, as a spec does to tick it.
 */
export type Scheduler = (ms: number, tick: () => void) => () => void;

/** How a progress is shown. */
export interface ProgressOptions {
  /**
   * Whether its lines go once it finishes, for output that shows the same right after, as `bfloo
   * check`'s report does: erased on a terminal, never written where the stream can't show motion.
   * Left out: `false`, the lines stay.
   */
  transient?: boolean;
  /** How it keeps time; left out: `setInterval`. A spec gives one it ticks itself. */
  schedule?: Scheduler;
}

/**
 * One task's line: its tide moves while it runs, then settles into the mark of how it ended (the
 * `MARKS` table), the running text replaced by the text it ends with. A task ends once; once
 * ended, or stopped, `update` changes nothing.
 *
 * | Ends with | The tide        | Mark     |
 * | --------- | --------------- | -------- |
 * | `succeed` | Rises to full   | ✓ green  |
 * | `warn`    | Settles halfway | ⚠ yellow |
 * | `fail`    | Drains to empty | ✗ red    |
 * | `skip`    | Drains, fast    | – grey   |
 */
export interface Task {
  /**
   * Changes the running text, as a step of the task begins.
   *
   * @param text - The text, one line.
   */
  update: (text: string) => void;
  /**
   * Ends the task as done.
   *
   * @param text - What it came to, one line, in place of the running text.
   * @throws {Error} When the task has ended already; after `stop`, nothing happens.
   */
  succeed: (text: string) => void;
  /**
   * Ends the task as done, with something to know.
   *
   * @param text - What it came to, one line, in place of the running text.
   * @throws {Error} When the task has ended already; after `stop`, nothing happens.
   */
  warn: (text: string) => void;
  /**
   * Ends the task as failed.
   *
   * @param text - Why, one line, in place of the running text.
   * @throws {Error} When the task has ended already; after `stop`, nothing happens.
   */
  fail: (text: string) => void;
  /**
   * Ends the task with nothing done.
   *
   * @param text - Why there was nothing to do, one line, in place of the running text.
   * @throws {Error} When the task has ended already; after `stop`, nothing happens.
   */
  skip: (text: string) => void;
}

/**
 * Lines of progress, drawn together in the order they are added: plain lines, such as a heading,
 * and tasks ({@link Task}), each with its tide. A command ends it one of two ways: `finish`,
 * awaited once its work is done, which waits for every task to settle; or `stop`, at once, when
 * the work is abandoned.
 */
export interface Progress {
  /**
   * Adds a line of plain text, such as a heading over the tasks below it.
   *
   * @param text - The text, one line.
   * @param style - `bold` to show it in bold where the stream is in colour; left out: plain.
   * @throws {Error} When the progress has finished or stopped: start another.
   */
  line: (text: string, style?: 'bold') => void;
  /**
   * Starts a task on a line of its own.
   *
   * @param text - What it is doing, one line, such as `Pulling PostgreSQL 16…`.
   * @param label - Text before its tide, such as a database's name, which the caller pads so the
   * tides line up; left out: none.
   * @returns The task, to update and end.
   * @throws {Error} When the progress has finished or stopped: start another.
   */
  task: (text: string, label?: string) => Task;
  /**
   * Waits until every task has ended and its tide has settled into its mark, then gives the
   * terminal's cursor back; a transient progress erases its lines. A task never ended keeps it
   * waiting, the process with it: end every task, or `stop` instead. A second call does nothing.
   *
   * @returns Once the progress is finished.
   */
  finish: () => Promise<void>;
  /**
   * Stops at once, as when the person presses Ctrl+C or bfloo crashes: a task already ended shows
   * its mark, each still running shows a grey ■ and its text with `(stopped)`, the cursor comes
   * back, and the lines stay, a transient progress's too. Safe to call more than once.
   */
  stop: () => void;
}

// How each ending's tide settles: the level it settles at, and how many levels a frame
const SETTLING: Record<Ending, { level: number; step: number }> = {
  succeed: { level: FULL_LEVEL, step: 1 },
  warn: { level: Math.round(FULL_LEVEL / 2), step: 1 },
  fail: { level: 0, step: 1 },
  skip: { level: 0, step: 3 }
};

// What a stopped task's text ends with
const STOPPED_SUFFIX = ' (stopped)';

// The terminal's own codes: the cursor up some lines, a line cleared from its start, everything
// below the cursor erased, and the cursor hidden and shown
const CODES = {
  up: (lines: number) => `\x1b[${lines}A`,
  clearLine: '\r\x1b[2K',
  eraseBelow: '\x1b[J',
  hideCursor: '\x1b[?25l',
  showCursor: '\x1b[?25h'
};

// A task's line: its label and text, where its wave starts, its tide's levels now, and how it
// ended (with what words, held how many frames, its mark showing), or that it was stopped
interface TaskRow {
  kind: 'task';
  label: string;
  text: string;
  phase: number;
  levels: number[];
  ending?: Ending;
  final?: string;
  held: number;
  done: boolean;
  stopped: boolean;
}

// One line of a progress: plain text, or a task
type Row = { kind: 'line'; text: string; bold: boolean } | TaskRow;

// The scheduler a terminal uses: the runtime's own interval
const everyInterval: Scheduler = (ms, tick) => {
  const id = setInterval(tick, ms);
  return () => clearInterval(id);
};

// Text as a line shows it: every control written as its code, and a tab as a space, as a terminal
// draws a tab up to eight columns wide, which no measure can know
const clean = (text: string) => printable(text).replaceAll('\t', ' ');

// Text cut to fit a number of columns, an ellipsis ending what was cut
function cut(text: string, room: number): string {
  // 1. It fits, or nothing does
  if (Bun.stringWidth(text) <= room) {
    return text;
  }
  if (room < 1) {
    return '';
  }

  // 2. As many characters as leave room for the ellipsis
  let kept = '';
  for (const character of text) {
    if (Bun.stringWidth(`${kept}${character}…`) > room) {
      break;
    }
    kept += character;
  }
  return `${kept}…`;
}

/**
 * Makes a progress drawn on a stream ({@link Progress}); `progressOn` makes one for a stream as
 * it is, in one line.
 *
 * On a stream that shows motion, every line is redrawn in place each frame (every 90 ms) while a
 * task runs or settles, the cursor hidden, no line longer than the terminal is wide; a progress
 * with more lines than the terminal has rows writes them once each instead. Where the stream
 * can't show motion, each line is written once: a task's running text when it starts, then the
 * line it ended with, so a log reads like the finished screen; a transient progress writes
 * nothing there. Text is shown as `printable` makes it, a tab as a space.
 *
 * @param output - The stream, and what it can show.
 * @param options - Whether its lines go once it finishes, and how it keeps time.
 * @returns The progress, empty.
 */
export function createProgress(output: ProgressOutput, options: ProgressOptions = {}): Progress {
  // 1. Its lines; whether it moves, and is done with; the frame, the lines on the screen, the
  // cursor, the frames' timer, and who waits on `finish`
  const rows: Row[] = [];
  const schedule = options.schedule ?? everyInterval;
  let moving = output.motion;
  let used = false;
  let frame = 0;
  let drawn = 0;
  let hidden = false;
  let cancel: (() => void) | undefined;
  let waiters: (() => void)[] = [];
  const silent = () => !moving && options.transient === true;

  // 2. Text in a colour where the stream is in colour; a mark padded to the slot by its measured
  // width, so even a mark a terminal draws wide can't push the text
  const paint = (colour: Parameters<typeof styleText>[0], text: string) =>
    output.colour ? styleText(colour, text, { validateStream: false }) : text;
  const slot = (key: keyof typeof MARKS) => paint(MARKS[key].colour, markSlot(key));

  // 3. The room a moving line leaves its text once its first columns are used; a still line, or
  // a terminal that gives no width, has no limit
  const roomAfter = (before: number) => {
    const columns = output.columns?.() ?? 0;
    return moving && columns > 0 ? columns - 1 - before : Infinity;
  };

  // 4. One row as it shows: a line's text, or a task's label, its slot (the tide, or the mark it
  // ended with) and its text
  const shown = (row: Row): string => {
    // 4a. A plain line, bold where asked
    if (row.kind === 'line') {
      const text = cut(clean(row.text), roomAfter(0));
      return row.bold ? paint('bold', text) : text;
    }

    // 4b. A task: its label, cut so its slot fits, a space kept after a cut one, and the room
    // left for its text
    const full = clean(row.label);
    const room = roomAfter(SLOT_WIDTH + 1);
    const label = Bun.stringWidth(full) <= room ? full : `${cut(full, room - 1)} `;
    const before = Bun.stringWidth(label) + SLOT_WIDTH + 1;

    // 4c. Stopped: grey, its running text cut before the suffix, which always shows
    if (row.stopped) {
      const text = cut(
        clean(row.text.replace(/…$/, '')),
        roomAfter(before + STOPPED_SUFFIX.length)
      );
      return `${label}${slot('stopped')} ${paint('gray', `${text}${STOPPED_SUFFIX}`)}`;
    }

    // 4d. Ended and settled: its mark and its words, a skipped task's grey
    if (row.done && row.ending !== undefined) {
      const text = cut(clean(row.final ?? ''), roomAfter(before));
      return `${label}${slot(row.ending)} ${row.ending === 'skip' ? paint('gray', text) : text}`;
    }

    // 4e. Running or settling: its tide, and its running text
    const text = cut(clean(row.text), roomAfter(before));
    return `${label}${paint('cyan', cellsOf(row.levels))} ${text}`;
  };

  // 5. Every row redrawn over the ones on the screen, the cursor hidden first
  const draw = () => {
    let text = hidden ? '' : CODES.hideCursor;
    hidden = true;
    text += drawn > 0 ? CODES.up(drawn) : '';
    for (const row of rows) {
      text += `${CODES.clearLine}${shown(row)}\n`;
    }
    drawn = rows.length;
    output.write(text);
  };

  // 6. A line written once, where the stream can't show motion, unless the progress is transient
  const writeOnce = (text: string) => {
    if (!silent()) {
      output.write(`${text}\n`);
    }
  };

  // 7. A task's line as it starts, where the stream shows no motion: no tide, its running text
  const startLine = (row: TaskRow) =>
    `${clean(row.label)}${' '.repeat(SLOT_WIDTH)} ${clean(row.text)}`;

  // 8. The cursor given back, if it was hidden
  const showCursor = () => {
    if (hidden) {
      output.write(CODES.showCursor);
      hidden = false;
    }
  };

  // 9. Whether a task still runs or settles, and the frames stopped and the waiters of `finish`
  // let go once none does
  const busy = () => rows.some((row) => row.kind === 'task' && !row.done && !row.stopped);
  const release = () => {
    if (!busy()) {
      cancel?.();
      cancel = undefined;
      const released = waiters;
      waiters = [];
      for (const waiter of released) {
        waiter();
      }
    }
  };

  // 10. Motion given up, for a progress with more lines than the terminal has rows: its lines
  // erased, then each written once, as where the stream can't show motion
  const stand = () => {
    // 10a. The frames stopped, the lines erased, the cursor back
    cancel?.();
    cancel = undefined;
    if (drawn > 0) {
      output.write(`${CODES.up(drawn)}${CODES.eraseBelow}`);
      drawn = 0;
    }
    showCursor();
    moving = false;

    // 10b. Each line as it stands: a task that ended, settled with its words; one that runs, its
    // running text
    for (const row of rows) {
      if (row.kind === 'task') {
        row.done ||= row.ending !== undefined;
      }
      writeOnce(row.kind === 'task' && !row.done ? startLine(row) : shown(row));
    }
    release();
  };

  // 11. One frame: each running tide moved on, each ending one a step nearer its level, and held
  // there a few frames before its mark takes its place
  const tick = () => {
    frame += 1;
    for (const row of rows) {
      // 11a. Only a task still moving: a line, a settled task or a stopped one stays as it is
      if (row.kind !== 'task' || row.done || row.stopped) {
        continue;
      }

      // 11b. A running tide, rolled on
      if (row.ending === undefined) {
        row.levels = waveAt(frame, row.phase);
        continue;
      }

      // 11c. An ending one, a step nearer its level, counting the frames it has held there
      const settling = SETTLING[row.ending];
      const next = settleToward(row.levels, settling.level, settling.step);
      row.held = next.every((level, column) => level === row.levels[column]) ? row.held + 1 : 0;
      row.levels = next;
      row.done = row.held >= HOLD_FRAMES;
    }

    // 11d. Drawn, and the frames stopped once nothing moves
    draw();
    release();
  };

  // 12. A row added, once the progress is still in use, motion given up when it wouldn't fit. The
  // terminal's height is read here, as rows are added: a terminal made shorter mid-run is beyond it
  const add = (row: Row) => {
    // A finished or stopped progress takes no more
    if (used) {
      throw new Error('This progress has finished or stopped: start another for more lines.');
    }

    // A row that wouldn't fit under the top of the screen, which a redraw can't reach
    const height = output.rows?.() ?? 0;
    if (moving && height > 0 && rows.length + 1 > height - 1) {
      stand();
    }
    rows.push(row);
  };

  // 13. A task ended: settling on a terminal, its line written once elsewhere; after `stop`,
  // nothing, as the progress has stopped
  const end = (row: TaskRow, ending: Ending, text: string) => {
    // 13a. Stopped already: too late to show; ended already: a bug in the caller
    if (row.stopped) {
      return;
    }
    if (row.ending !== undefined) {
      throw new Error(`A task ends once: "${row.text}" has ended already.`);
    }

    // 13b. How it ended, settled at once where the stream shows no motion
    row.ending = ending;
    row.final = text;
    if (!moving) {
      row.done = true;
      writeOnce(shown(row));
      release();
    }
  };

  return {
    line(text, style) {
      // Shown with the rest on a terminal, written once elsewhere
      const row: Row = { kind: 'line', text, bold: style === 'bold' };
      add(row);
      if (moving) {
        draw();
      } else {
        writeOnce(shown(row));
      }
    },

    task(text, label = '') {
      // 1. Its row, its wave starting apart from the tasks before it
      const phase = rows.filter((row) => row.kind === 'task').length * 1.3;
      const row: TaskRow = {
        kind: 'task',
        label,
        text,
        phase,
        levels: waveAt(frame, phase),
        held: 0,
        done: false,
        stopped: false
      };
      add(row);

      // 2. Drawn, and the frames started, on a terminal; its running text written once elsewhere
      if (moving) {
        draw();
        cancel ??= schedule(FRAME_MS, tick);
      } else {
        writeOnce(startLine(row));
      }

      // 3. The task, to update while it runs, and to end
      return {
        update: (next) => {
          if (row.ending === undefined && !row.stopped) {
            row.text = next;
          }
        },
        succeed: (final) => end(row, 'succeed', final),
        warn: (final) => end(row, 'warn', final),
        fail: (final) => end(row, 'fail', final),
        skip: (final) => end(row, 'skip', final)
      };
    },

    async finish() {
      // 1. Done with already, or every task ended and settled
      if (used) {
        return;
      }
      if (busy()) {
        await new Promise<void>((resolve) => waiters.push(resolve));
      }

      // 2. Stopped, or finished by another call, while it waited: the lines stay as they are
      if (used) {
        return;
      }
      used = true;

      // 3. A transient progress's lines erased, and the cursor given back
      if (moving && options.transient === true && drawn > 0) {
        output.write(`${CODES.up(drawn)}${CODES.eraseBelow}`);
        drawn = 0;
      }
      showCursor();
    },

    stop() {
      // 1. Done with, its frames stopped
      used = true;
      cancel?.();
      cancel = undefined;

      // 2. Each task not yet settled: one that ended, settled with its mark; one still running,
      // stopped
      const unsettled = rows.filter(
        (row): row is TaskRow => row.kind === 'task' && !row.done && !row.stopped
      );
      for (const row of unsettled) {
        row.done = row.ending !== undefined;
        row.stopped = row.ending === undefined;
      }

      // 3. Those lines shown: redrawn on a terminal, written once elsewhere
      if (moving && unsettled.length > 0) {
        draw();
      } else if (!moving) {
        unsettled.forEach((row) => writeOnce(shown(row)));
      }

      // 4. The cursor given back, and anyone waiting on `finish` let go
      showCursor();
      release();
    }
  };
}
