// Text made safe for a terminal: the escape sequences a tool wrote taken out, and every character
// the terminal would act on instead of show written as its code, so nothing printed can recolour
// or rewrite it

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

// The terminal escape sequences a tool writes, in the order they are taken out: a string sequence
// (ESC ] operating-system command, and ESC P, X, ^, _) up to its BEL or `ESC \` terminator, such as
// a window title or a link; a CSI sequence (ESC [, any parameter bytes, any intermediate bytes,
// one final byte), such as a colour or a cursor move; an escape sequence of intermediate bytes and
// one final byte (`ESC ( B`); and the two-byte escape sequences that are defined: `ESC` and one
// of `7 8 = >` (cursor save and restore, keypad modes), `D E H M N O Z` (line and tab controls,
// single shifts, the terminal id), `\` (a stray string terminator), `c` (the reset) and `n o | } ~`
// (character set shifts). Any other byte after an `ESC` is text, so a lone `ESC` before text
// takes none of it, and an unfinished CSI or OSC is not taken for a sequence
const ESCAPES = [
  new RegExp(
    `${char(0x1b)}[\\]PX^_][^${char(0x07)}${char(0x1b)}]*(?:${char(0x07)}|${char(0x1b)}\\\\)`,
    'g'
  ),
  new RegExp(`${char(0x1b)}\\[[0-?]*[ -/]*[@-~]`, 'g'),
  new RegExp(`${char(0x1b)}[ -/]+[0-~]`, 'g'),
  new RegExp(`${char(0x1b)}[78=>DEHMNOZ\\\\cno|}~]`, 'g')
];

/**
 * Takes the terminal's escape sequences out of text a tool wrote, so its colours and cursor moves
 * leave the words they were around: a CSI sequence (`ESC [` to its final byte: colours and cursor
 * moves alike), a string sequence (`ESC ]` to its `BEL` or `ESC \`: a window title or a link), an
 * escape sequence of intermediate bytes and a final one (`ESC ( B`) and the defined two-byte
 * ones (`ESC` and one of `7 8 = > D E H M N O Z \ c n o | } ~`, as `ESC c`). An escape that starts
 * none of them, a lone `ESC` before text or an unfinished sequence, is left with the text after
 * it, and so is every other control: {@link printable} writes them as their code, so nothing left
 * can act on the terminal. It strips again until nothing changes, so taking one sequence out
 * never leaves the pieces around it joined into a new one (as of 2026-11-22).
 *
 * @param text - What a tool printed, one line of it or several.
 * @returns The text without its escape sequences.
 */
export function withoutEscapes(text: string): string {
  // 1. One pass of every pattern, again until a pass takes nothing out. The text only shrinks, so
  // this ends
  let rest = text;
  for (;;) {
    const next = ESCAPES.reduce((kept, escapes) => kept.replace(escapes, ''), rest);
    if (next === rest) return rest;
    rest = next;
  }
}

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
