// The terminal's named settings: the looks text is shown in, the badges of labels and the looks of
// links; the marks a line is laid out by (`HANG`, `VERBATIM`, `RIGHT`), the gap before a right part
// and how wide a line may be; what the spinner and its checklist are drawn with, the marks they
// end with, how wide the spinner is and how fast it moves; and what a question is shown with

import type { LayoutMark, Look, Tone } from './types.ts';

/** The words that turn a variable off, as `FORCE_COLOR` and `CI` are read: `0` and `false`. */
export const NO_WORDS: readonly string[] = ['0', 'false'];

/** The `FORCE_COLOR` values that ask for 256 colours (`coloursOf`). */
export const FORCE_256: readonly string[] = ['2', '3'];

/**
 * The fewest spaces between a line's left part and its right part, in columns (`RIGHT`,
 * `wrapLine`, the spinner's checklist).
 */
export const RIGHT_GAP = 2;

/** The looks of a link's text wherever the stream has colour: underlined, in the accent colour. */
export const LINK_LOOKS: readonly Look[] = ['underline', 'blue'];

/**
 * The looks text is shown in, and how each is written: on a stream of 16 colours, as `node:util`'s
 * `styleText` names a colour or a style; on one of 256, `purple` as its shade of them instead, as
 * the 16's magenta is pink in many terminals' themes, while the 256's shades are the same in
 * every theme.
 *
 * | Look          | 16 colours               | 256 colours              |
 * | ------------- | ------------------------ | ------------------------ |
 * | `bold`        | `bold`                   | `bold`                   |
 * | `dim`         | `dim`                    | `dim`                    |
 * | `underline`   | `underline`              | `underline`              |
 * | `cyan`        | `cyan`                   | `cyan`                   |
 * | `blue`        | `blue`, the accent       | `blue`                   |
 * | `purple`      | `magenta`                | 135, `#af5fff`           |
 * | `green`       | `green`                  | `green`                  |
 * | `yellow`      | `yellow`                 | `yellow`                 |
 * | `red`         | `red`                    | `red`                    |
 * | `gray`        | `gray`                   | `gray`                   |
 * | `badgeRed`    | bold white on red        | bold white on red        |
 * | `badgeGreen`  | bold black on green      | bold black on green      |
 * | `badgeYellow` | bold black on yellow     | bold black on yellow     |
 *
 * The three badges are a {@link Label}'s: a foreground that reads on its background. A span has
 * one look or several (`Looks`); at no colour, none is painted.
 */
export const LOOKS = {
  bold: { basic: 'bold' },
  dim: { basic: 'dim' },
  underline: { basic: 'underline' },
  cyan: { basic: 'cyan' },
  blue: { basic: 'blue' },
  purple: { basic: 'magenta', shade: 135 },
  green: { basic: 'green' },
  yellow: { basic: 'yellow' },
  red: { basic: 'red' },
  gray: { basic: 'gray' },
  badgeRed: { basic: ['bold', 'white', 'bgRed'] },
  badgeGreen: { basic: ['bold', 'black', 'bgGreen'] },
  badgeYellow: { basic: ['bold', 'black', 'bgYellow'] }
} as const;

/** The badge look of each {@link Tone} a label has. */
export const BADGES = {
  red: 'badgeRed',
  green: 'badgeGreen',
  yellow: 'badgeYellow'
} as const satisfies Record<Tone, Look>;

/**
 * Where a line's continuation lines start when it is wrapped: the column this mark sits at, such
 * as right after a mark or a padded label (`LayoutMark`). Only a line's first one counts.
 */
export const HANG: LayoutMark = Object.freeze({ layout: 'hang' });

/** A line never wrapped, such as text to copy, wherever it sits in the line (`LayoutMark`). */
export const VERBATIM: LayoutMark = Object.freeze({ layout: 'verbatim' });

/**
 * The text after it goes to the line's right edge, as far as the line is wide; where it doesn't
 * fit, or the line has no width (a pipe), after the rest of the line, two spaces between
 * (`LayoutMark`). Only a line's first one counts.
 */
export const RIGHT: LayoutMark = Object.freeze({ layout: 'right' });

/**
 * The widest a line is wrapped to on a terminal, in columns, however wide the terminal is: longer
 * lines are hard to read (`widthOf`).
 */
export const MAX_WIDTH = 100;

/** The width a terminal that gives none, or 0, is taken to have, in columns (`widthOf`). */
export const FALLBACK_WIDTH = 80;

/**
 * How many columns the spinner takes, and every mark that ends one: a line's text starts at the
 * same column whether it runs or has ended, so nothing moves.
 */
export const SLOT_WIDTH = 1;

/** How many dots long the snake is, as it weaves through the braille cell's eight. */
export const SNAKE_LENGTH = 4;

/**
 * The mark each ending shows in the slot, and its colour, one of the {@link LOOKS}. A report that
 * lists what a spinner showed uses these too, so the two read the same.
 *
 * | Key       | Mark | Colour   | When                                     |
 * | --------- | ---- | -------- | ---------------------------------------- |
 * | `succeed` | ✓    | `green`  | It worked                                |
 * | `warn`    | ⚠    | `yellow` | It worked, with something to know        |
 * | `fail`    | ✗    | `red`    | It didn't work                           |
 * | `skip`    | –    | `gray`   | There was nothing to do; its text grey   |
 * | `stopped` | ■    | `gray`   | Stopped before it ended; its text grey   |
 */
export const MARKS = {
  succeed: { mark: '✓', colour: 'green' },
  warn: { mark: '⚠', colour: 'yellow' },
  fail: { mark: '✗', colour: 'red' },
  skip: { mark: '–', colour: 'gray' },
  stopped: { mark: '■', colour: 'gray' }
} as const;

/** How long one frame of the spinner shows, in milliseconds. */
export const FRAME_MS = 80;

/**
 * What a question is shown with, and their colours, of the {@link LOOKS}: the mark before
 * it, in the snake's colour; the line an answer is typed on, after a choice's rows; and a
 * hint, such as the answer Enter gives.
 *
 * | Key     | Shows | Colour |
 * | ------- | ----- | ------ |
 * | `ask`   | ?     | `cyan` |
 * | `reply` | ›     | `gray` |
 * | `hint`  | text  | `gray` |
 */
export const QUESTION_MARKS = {
  ask: { mark: '?', colour: 'cyan' },
  reply: { mark: '›', colour: 'gray' },
  hint: { colour: 'gray' }
} as const;

/**
 * How soon after a question is shown, in milliseconds, a line that arrives counts as typed before
 * it: the terminal echoed it above the question, whose line the answer then never ends. Far below
 * how fast a person reads a question and types an answer, far above how long a line already typed
 * takes to arrive.
 */
export const TYPED_AHEAD_MS = 25;
