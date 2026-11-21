// The spinner: lines of progress drawn on a terminal, each task a snake weaving through one cell,
// which finishes its pass and gives way to its mark when the task ends, or, where the stream
// can't show motion, each line written once; as a checklist, a task's time shows at the right edge
// (as `RIGHT` puts text), ticking while it runs, an ended task keeps its line, and an unfinished
// one is marked stopped

import { FRAME_MS, MARKS, MAX_WIDTH, RIGHT_GAP, SLOT_WIDTH } from './constants.ts';
import { durationText } from './duration.ts';
import { paint } from './paint.ts';
import { printableLine } from './printable.ts';
import { markSlot } from './slot.ts';
import { betweenPasses, snakeAt } from './snake.ts';
import type { Colours, Ending, Look } from './types.ts';

/**
 * Where a progress is drawn, and what that stream can show; `progressOn` builds one for a stream.
 */
export interface ProgressOutput {
  /** Writes text to the stream, as it is. */
  write: (text: string) => void;
  /** Whether the stream can show motion (`wantsMotion`): lines redrawn in place, snakes moving. */
  motion: boolean;
  /** How many colours the stream shows (`coloursOf`): `0` for none. */
  colours: Colours;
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
  /**
   * Whether it is kept as a checklist where the stream shows motion: each task that ends shows
   * how long it took, and a task that runs how long it has run, ticking each frame, dim at the
   * right edge (`2.1s`, `1m 03s`: the same place and format, so a line doesn't jump when its task
   * ends), a skipped task's mark dim, and
   * once a transient progress finishes, it leaves those tasks as lines in place of erasing
   * everything (a heading line, and a task stopped, still go). Where the stream shows no motion,
   * nothing changes. Left out: `false`, the task's line without a time.
   */
  checklist?: boolean;
  /** How it keeps time; left out: `setInterval`. A spec gives one it ticks itself. */
  schedule?: Scheduler;
  /** What time it is now, in milliseconds, for the times of a checklist; left out: `Date.now`. */
  now?: () => number;
}

/**
 * One task's line: its snake weaves through its cell while it runs; once it ends, the snake
 * finishes its pass and leaves, and the mark of how it ended (the `MARKS` table) takes its place,
 * the running text replaced by the text it ends with. A task ends once; once ended, or stopped,
 * `update` changes nothing.
 *
 * | Ends with | Mark     | When                              |
 * | --------- | -------- | --------------------------------- |
 * | `succeed` | ✓ green  | It worked                         |
 * | `warn`    | ⚠ yellow | It worked, with something to know |
 * | `fail`    | ✗ red    | It didn't work                    |
 * | `skip`    | – grey   | There was nothing to do           |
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
 * and tasks ({@link Task}), each with its snake. A command ends it one of two ways: `finish`,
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
   * @param label - Text before its snake, such as a database's name, which the caller pads so
   * the snakes line up; left out: none.
   * @returns The task, to update and end.
   * @throws {Error} When the progress has finished or stopped: start another.
   */
  task: (text: string, label?: string) => Task;
  /**
   * Waits until every task has ended and its snake has given way to its mark, then gives the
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
  /**
   * Whether it is still in use: made, and neither finished nor stopped, as a question can't share
   * the screen with it.
   *
   * @returns `true` until `finish` has finished or `stop` was called; `false` after.
   */
  running: () => boolean;
  /**
   * Whether it writes anything to its stream: a transient progress on a stream that can't show
   * motion (a pipe, a file, CI) writes nothing, so what follows it needs no blank line to stand
   * apart from it.
   *
   * @returns `true` when its lines are, or were, on the stream.
   */
  shows: () => boolean;
}

// How many frames apart the snakes of tasks shown together start, so they don't move in step
const TASK_OFFSET = 3;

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

// A task's line: its label and text, the frame its snake is on, when it started and, once it
// ended, how long it took, and how it ended (with what words, its mark showing), or that it was
// stopped
interface TaskRow {
  kind: 'task';
  label: string;
  text: string;
  at: number;
  startedAt: number;
  took?: number;
  ending?: Ending;
  final?: string;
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
 * On a stream that shows motion, every line is redrawn in place each frame (every 80 ms) while a
 * task runs or finishes its snake's pass, the cursor hidden, no line longer than the terminal is
 * wide; a progress with more lines than the terminal has rows writes them once each instead. Where the stream
 * can't show motion, each line is written once: a task's running text when it starts, then the
 * line it ended with, so a log reads like the finished screen; a transient progress writes
 * nothing there. Text is shown as `printableLine` makes it.
 *
 * As a checklist (`ProgressOptions.checklist`), a moving task shows its time at the right edge,
 * ticking each frame while it runs and fixed once it ended, and a transient progress, once
 * finished, leaves its ended tasks on screen.
 *
 * @param output - The stream, and what it can show.
 * @param options - Whether its lines go once it finishes, whether it is kept as a checklist, and
 * how it keeps time.
 * @returns The progress, empty.
 */
export function createProgress(output: ProgressOutput, options: ProgressOptions = {}): Progress {
  // 1. Its lines; whether it moves, and is done with; the lines on the screen, the cursor, the
  // frames' timer, and who waits on `finish`
  const rows: Row[] = [];
  const schedule = options.schedule ?? everyInterval;
  const now = options.now ?? Date.now;
  const checklist = options.checklist === true;
  let moving = output.motion;
  let used = false;
  let drawn = 0;
  let hidden = false;
  let cancel: (() => void) | undefined;
  let waiters: (() => void)[] = [];
  const silent = () => !moving && options.transient === true;

  // 2. Text in a look, in the stream's colours (`paint`); a mark padded to the slot by its
  // measured width, so even a mark a terminal draws wide can't push the text
  const painted = (look: Look, text: string) => paint(text, look, output.colours);
  const slot = (key: keyof typeof MARKS) =>
    painted(checklist && moving && key === 'skip' ? 'dim' : MARKS[key].colour, markSlot(key));

  // 3. The room a moving line leaves its text once its first columns are used; a still line, or
  // a terminal that gives no width, has no limit
  const roomAfter = (before: number) => {
    const columns = output.columns?.() ?? 0;
    return moving && columns > 0 ? columns - 1 - before : Infinity;
  };

  // 3b. A checklist's task: its words, then its time (how long it took once ended, how long it has
  // run until then) dim at the right edge (the width the terminal gives, at most `MAX_WIDTH`, less
  // the column a moving line never uses), two spaces between at least; the words cut to leave room
  // for it. Where the terminal gives no width, only the two spaces. A running task's time is
  // in the same place and format as the one it ends with, so its line doesn't jump
  const timed = (ms: number, before: number, words: string, look: Look | undefined) => {
    const took = durationText(ms);
    const columns = output.columns?.() ?? 0;
    const text = cut(printableLine(words), roomAfter(before + took.length + RIGHT_GAP));
    // The checklist's right edge is one column short of `RIGHT`'s: a moving line never uses the
    // terminal's last column
    const filled = before + Bun.stringWidth(text) + took.length;
    const gap = columns > 0 ? Math.min(columns - 1, MAX_WIDTH) - filled : 0;
    return `${look === undefined ? text : painted(look, text)}${' '.repeat(Math.max(gap, RIGHT_GAP))}${painted('dim', took)}`;
  };

  // 4. One row as it shows: a line's text, or a task's label, its slot (the snake, or the mark it
  // ended with) and its text
  const shown = (row: Row): string => {
    // 4a. A plain line, bold where asked
    if (row.kind === 'line') {
      const text = cut(printableLine(row.text), roomAfter(0));
      return row.bold ? painted('bold', text) : text;
    }

    // 4b. A task: its label, cut so its slot fits, a space kept after a cut one, and the room
    // left for its text
    const full = printableLine(row.label);
    const room = roomAfter(SLOT_WIDTH + 1);
    const label = Bun.stringWidth(full) <= room ? full : `${cut(full, room - 1)} `;
    const before = Bun.stringWidth(label) + SLOT_WIDTH + 1;

    // 4c. Stopped: grey, its running text cut before the suffix, which always shows
    if (row.stopped) {
      const text = cut(
        printableLine(row.text.replace(/…$/, '')),
        roomAfter(before + STOPPED_SUFFIX.length)
      );
      return `${label}${slot('stopped')} ${painted('gray', `${text}${STOPPED_SUFFIX}`)}`;
    }

    // 4d. Ended and settled: its mark and its words, a skipped task's grey
    if (row.done && row.ending !== undefined) {
      const look = row.ending === 'skip' ? 'gray' : undefined;
      if (checklist && moving) {
        return `${label}${slot(row.ending)} ${timed(row.took ?? 0, before, row.final ?? '', look)}`;
      }
      const text = cut(printableLine(row.final ?? ''), roomAfter(before));
      return `${label}${slot(row.ending)} ${look === undefined ? text : painted(look, text)}`;
    }

    // 4e. Running, or finishing its pass, as a checklist on a terminal: its snake, its running
    // text and its time, ticking each frame until the task ends, then the time it took
    if (checklist && moving) {
      const elapsed = row.took ?? now() - row.startedAt;
      return `${label}${painted('cyan', snakeAt(row.at))} ${timed(elapsed, before, row.text, undefined)}`;
    }

    // 4f. Running, or finishing its pass: its snake, and its running text
    const text = cut(printableLine(row.text), roomAfter(before));
    return `${label}${painted('cyan', snakeAt(row.at))} ${text}`;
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

  // 7. A task's line as it starts, where the stream shows no motion: no snake, its running text
  const startLine = (row: TaskRow) =>
    `${printableLine(row.label)}${' '.repeat(SLOT_WIDTH)} ${printableLine(row.text)}`;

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

  // 11. One frame: each snake moved on a step; an ending task's, once its pass has left the cell
  // blank for a frame, gives way to its mark
  const tick = () => {
    for (const row of rows) {
      // 11a. Only a task still moving: a line, a settled task or a stopped one stays as it is
      if (row.kind !== 'task' || row.done || row.stopped) {
        continue;
      }

      // 11b. An ending task whose cell has shown blank: its mark now; any other, a step on
      if (row.ending !== undefined && betweenPasses(row.at)) {
        row.done = true;
      } else {
        row.at += 1;
      }
    }

    // 11c. Drawn, and the frames stopped once nothing moves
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
    row.took = now() - row.startedAt;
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
      // 1. Its row, its snake starting a few frames apart from the tasks before it
      const at = rows.filter((row) => row.kind === 'task').length * TASK_OFFSET;
      const row: TaskRow = {
        kind: 'task',
        label,
        text,
        at,
        startedAt: now(),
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

      // 3. A transient progress's lines erased, a checklist's ended tasks left, and the cursor
      // given back
      if (moving && options.transient === true && drawn > 0) {
        const kept = checklist
          ? rows.filter((row) => row.kind === 'task' && row.done && row.ending !== undefined)
          : [];
        const lines = kept.map((row) => `${CODES.clearLine}${shown(row)}\n`).join('');
        output.write(`${CODES.up(drawn)}${lines}${CODES.eraseBelow}`);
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
    },

    running: () => !used,

    // Shown unless it is transient on a stream that can't show motion, which writes nothing; fixed
    // when it is made, as finishing stops the motion
    shows: () => output.motion || options.transient !== true
  };
}
