// Text made safe for a terminal: every character the terminal would act on instead of show,
// written as its code, so nothing printed can recolour or rewrite it

// A character by its code point, so none of those below sits unseen in this file's text
const char = (code: number) => String.fromCharCode(code);

// Characters a terminal acts on rather than shows: the C0 and C1 controls but the tab (escape
// codes, a carriage return that overwrites the line, a line break inside a line), DEL, and the
// bidirectional controls that make text read in another order than it is written (the Arabic
// letter mark, the left-to-right and right-to-left marks, the embeddings, overrides and isolates)
const CONTROLS = new RegExp(
  `[${char(0x00)}-${char(0x08)}${char(0x0a)}-${char(0x1f)}${char(0x7f)}-${char(0x9f)}` +
    `${char(0x061c)}${char(0x200e)}${char(0x200f)}${char(0x202a)}-${char(0x202e)}` +
    `${char(0x2066)}-${char(0x2069)}]`,
  'g'
);

/**
 * Makes text safe to show in a terminal. Text can carry what a person or a file wrote, such as a
 * key's name, so a character the terminal would act on instead of show (an escape code, a
 * carriage return, a bidirectional control) is written as its code, `\u001b`. A tab, and text in
 * any script, stay as they are.
 *
 * @param text - The text, one line of it.
 * @returns The text, every control written as its code.
 */
export function printable(text: string): string {
  return text.replace(
    CONTROLS,
    (control) => `\\u${control.charCodeAt(0).toString(16).padStart(4, '0')}`
  );
}

/**
 * Makes text safe to show on a line whose columns are counted, as the spinner's and a question's
 * are: as {@link printable} makes it, and a tab as a space, as a terminal draws a tab up to eight
 * columns wide, which no measure can know.
 *
 * @param text - The text, one line of it.
 * @returns The text, every control written as its code, every tab a space.
 */
export function printableLine(text: string): string {
  return printable(text).replaceAll('\t', ' ');
}
