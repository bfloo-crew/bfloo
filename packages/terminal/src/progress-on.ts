// A progress on a stream as it is, in one line: what the stream can show read from the stream
// itself and the process's environment

import { coloursOf, wantsMotion } from './capabilities.ts';
import { createProgress, type Progress, type ProgressOptions } from './progress.ts';

/** A stream a progress is drawn on, as `process.stderr` is one. */
export interface ProgressStream {
  /** Writes text to it. */
  write: (text: string) => unknown;
  /** Whether it is a terminal; left out or false: a pipe or a file. */
  isTTY?: boolean;
  /** Its width in columns, when it is a terminal. */
  columns?: number;
  /** Its height in rows, when it is a terminal. */
  rows?: number;
}

/**
 * Starts a progress on a stream, as it can show it: motion and how many colours decided from the
 * stream and the environment (`wantsMotion`, `coloursOf`), its width and height read each frame.
 *
 * @param stream - The stream, such as `process.stderr`.
 * @param env - The process's environment, for the colour switches (`NO_COLOR`, `FORCE_COLOR`,
 * `CLICOLOR_FORCE`), `CI`, `TERM` and the terminal's other variables.
 * @param options - Whether its lines go once it finishes, whether it is kept as a checklist, and
 * how it keeps time.
 * @returns The progress, empty.
 */
export function progressOn(
  stream: ProgressStream,
  env: Readonly<Record<string, string | undefined>>,
  options: ProgressOptions = {}
): Progress {
  // What the stream can show, then the progress drawn on it
  const facts = { isTTY: stream.isTTY === true, env };
  return createProgress(
    {
      write: (text) => {
        stream.write(text);
      },
      motion: wantsMotion(facts),
      colours: coloursOf(facts),
      columns: () => stream.columns,
      rows: () => stream.rows
    },
    options
  );
}
