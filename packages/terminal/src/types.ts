// The types the spinner's files share

import type { MARKS } from './constants.ts';

/** How a task ended: one of the {@link MARKS} but `stopped`, which no task is ended with. */
export type Ending = Exclude<keyof typeof MARKS, 'stopped'>;
