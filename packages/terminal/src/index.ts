// The terminal, for every package that writes to one: what a stream can show (colour, how many
// colours, motion), the looks text is painted in, text made safe to show, the spinner, a progress
// of snakes giving way to marks, and questions asked of a person sitting at it
// (docs/architecture.md, "@bfloo/terminal")

export {
  coloursOf,
  wantsColour,
  wantsMotion,
  wantsQuestions,
  type QuestionFacts,
  type StreamFacts
} from './capabilities.ts';
export { MARKS, SLOT_WIDTH } from './constants.ts';
export { paint, paintLine } from './paint.ts';
export { printable, printableLine } from './printable.ts';
export { progressOn, type ProgressStream } from './progress-on.ts';
export { promptOn, type PromptStream } from './prompt-on.ts';
export {
  createPrompter,
  type LineInput,
  type PromptOutput,
  type Prompter,
  type TypedLine
} from './prompt.ts';
export { chooseQuestion, type Choice, type ChooseOptions } from './questions/choose.ts';
export { confirmQuestion, type ConfirmOptions } from './questions/confirm.ts';
export { textQuestion, type TextOptions } from './questions/text.ts';
export { markSlot } from './slot.ts';
export {
  createProgress,
  type Progress,
  type ProgressOptions,
  type ProgressOutput,
  type Scheduler,
  type Task
} from './progress.ts';
export type {
  Answer,
  Colours,
  Ending,
  Look,
  LookedText,
  LookLine,
  LookSpan,
  Question,
  Reading
} from './types.ts';
export { displayWidth, padTo } from './width.ts';
