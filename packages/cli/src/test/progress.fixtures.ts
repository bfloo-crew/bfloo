// Test only: a progress that records what a command shows on it, in order, for the specs of a
// command that shows one (the specs of `ping`, `review` and `gate`)

import type { Progress, ProgressOptions } from '@bfloo/terminal';

/** A progress a command is given, and what it was asked to show. */
export interface RecordedProgress {
  /** What a command's Context gives it, as main.ts's own would. */
  start: (options?: ProgressOptions) => Progress;
  /**
   * Each call, in order, as words: `start`, with ` transient` and ` checklist` after it for the
   * options asked (`start transient checklist`), `line <text>` (and ` (bold)` when bold),
   * `task <label><text>`, `<ending> <label><text>`, `finish`, `stop`. `running`, a question, isn't
   * recorded.
   */
  events: string[];
}

/**
 * Makes a progress that shows nothing and records each call.
 *
 * @returns The progress's start, and its record.
 */
export function recordedProgress(): RecordedProgress {
  // The calls, as words, and each task's ending recorded with its label
  const events: string[] = [];
  const ending =
    (name: string, label: string) =>
    (text: string): void => {
      events.push(`${name} ${label}${text}`);
    };

  return {
    events,
    start: (options) => {
      // Recorded as started; done with once finished or stopped, which `running` reads, unrecorded
      events.push(
        [
          'start',
          ...(options?.transient === true ? ['transient'] : []),
          ...(options?.checklist === true ? ['checklist'] : [])
        ].join(' ')
      );
      let used = false;
      return {
        line: (text, style) => {
          events.push(`line ${text}${style === 'bold' ? ' (bold)' : ''}`);
        },
        task: (text, label = '') => {
          events.push(`task ${label}${text}`);
          return {
            update: ending('update', label),
            succeed: ending('succeed', label),
            warn: ending('warn', label),
            fail: ending('fail', label),
            skip: ending('skip', label)
          };
        },
        finish: async () => {
          events.push('finish');
          used = true;
        },
        stop: () => {
          events.push('stop');
          used = true;
        },
        running: () => !used,
        shows: () => true
      };
    }
  };
}
