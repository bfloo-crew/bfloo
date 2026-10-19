// The terminal, for every package that writes to one: what a stream can show (colour, motion),
// text made safe to show, and the spinner, a progress of snakes giving way to marks
// (docs/architecture.md, "@bfloo/terminal")

export { wantsColour, wantsMotion, type StreamFacts } from './capabilities.ts';
export { MARKS, SLOT_WIDTH } from './constants.ts';
export { printable } from './printable.ts';
export { progressOn, type ProgressStream } from './progress-on.ts';
export { markSlot } from './slot.ts';
export {
  createProgress,
  type Progress,
  type ProgressOptions,
  type ProgressOutput,
  type Scheduler,
  type Task
} from './progress.ts';
export type { Ending } from './types.ts';
export { displayWidth, padTo } from './width.ts';
