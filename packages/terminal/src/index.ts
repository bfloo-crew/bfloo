// The terminal, for every package that writes to one: what a stream can show (colour, how many
// colours, motion, links, how wide a line), the looks text is painted in, labels and links, text
// made safe to show and lines wrapped to the width, the spinner, a progress of snakes giving way
// to marks, and questions asked of a person sitting at it
// (docs/architecture.md, "@bfloo/terminal")

export {
  coloursOf,
  wantsColour,
  wantsLinks,
  wantsMotion,
  wantsQuestions,
  widthOf,
  type QuestionFacts,
  type StreamFacts,
  type WidthFacts
} from './capabilities.ts';
export { HANG, MARKS, RIGHT, SLOT_WIDTH, VERBATIM } from './constants.ts';
export { durationText } from './duration.ts';
export { continuation } from './layout.ts';
export { paint, paintWrapped } from './paint.ts';
export { printable, printableLine, withoutEscapes } from './printable.ts';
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
  Label,
  LayoutMark,
  Link,
  Look,
  LookedText,
  Looks,
  LookLine,
  LookSpan,
  Question,
  Reading,
  Tone
} from './types.ts';
export { displayWidth, padTo } from './width.ts';
