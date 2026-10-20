// Test only: a terminal screen and a clock for the progress specs (progress.unit.spec.ts): the
// screen applies the codes a progress writes (cursor up, a line cleared, everything below erased,
// the cursor hidden or shown, colours dropped) so a spec reads what a person would see; the clock
// ticks only when the spec says

import type { Scheduler } from '../progress.ts';

// The escape character, by its code point, as a pattern can't hold it written plainly
const ESCAPE = String.fromCharCode(0x1b);

// What a screen splits written text into: escape codes, line breaks and carriage returns, kept
const PIECES = new RegExp(`(${ESCAPE}\\[[?\\d;]*[A-Za-z]|\\n|\\r)`);

/** A screen a progress writes to, as a spec reads it. */
export interface Screen {
  /** Applies what was written, as a terminal would. */
  write: (text: string) => void;
  /** Every line on the screen now, top to bottom, the empty last line left out. */
  lines: () => string[];
  /** Whether the cursor is hidden now. */
  cursorHidden: () => boolean;
}

/**
 * Makes an empty screen, the cursor at its top left and shown.
 *
 * @returns The screen.
 */
export function screen(): Screen {
  // 1. Its lines, the row the cursor is on, and whether the cursor is hidden
  const rows: string[] = [''];
  let row = 0;
  let hidden = false;

  // 2. Each code, as a terminal acts on it; any other escape code, a colour, dropped
  const act = (code: string) => {
    const moved = /^\[(\d+)A$/.exec(code);
    if (moved !== null) {
      row = Math.max(0, row - Number(moved[1]));
    } else if (code === '[2K') {
      rows[row] = '';
    } else if (code === '[J') {
      rows.length = row + 1;
      rows[row] = '';
    } else if (code === '[?25l' || code === '[?25h') {
      hidden = code === '[?25l';
    }
  };

  return {
    write(text) {
      // Each escape code acted on, a line break taking the cursor down, anything else written
      const parts = text.split(PIECES);
      for (const part of parts) {
        if (part.startsWith(ESCAPE)) {
          act(part.slice(1));
        } else if (part === '\n') {
          row += 1;
          rows[row] ??= '';
        } else if (part !== '\r') {
          rows[row] = `${rows[row] ?? ''}${part}`;
        }
      }
    },
    lines: () => (rows.at(-1) === '' ? rows.slice(0, -1) : [...rows]),
    cursorHidden: () => hidden
  };
}

/** A clock a spec ticks itself, as a progress's {@link Scheduler}. */
export interface Clock {
  /** What the progress is given to keep time with. */
  schedule: Scheduler;
  /** Moves the clock on by frames, each frame's tick run. */
  tick: (frames?: number) => void;
  /** Whether the progress has its frames running now. */
  running: () => boolean;
}

/**
 * Makes a clock that stands still until the spec ticks it.
 *
 * @returns The clock.
 */
export function clock(): Clock {
  // The one tick a progress keeps, while its frames run
  let tick: (() => void) | undefined;
  return {
    schedule: (_ms, frame) => {
      tick = frame;
      return () => {
        tick = undefined;
      };
    },
    tick: (frames = 1) => {
      for (let done = 0; done < frames; done += 1) {
        tick?.();
      }
    },
    running: () => tick !== undefined
  };
}
