// How wide text is on a terminal, in columns, as it draws it: a wide character counts two, a
// combining one none, so text padded here lines up whatever script it is in

/**
 * Gives the columns text takes on a terminal.
 *
 * @param text - The text, one line.
 * @returns Its width, in columns.
 */
export function displayWidth(text: string): number {
  return Bun.stringWidth(text);
}

/**
 * Pads text with spaces to a number of columns, as a terminal draws it.
 *
 * @param text - The text, one line.
 * @param columns - The width to pad it to; text already as wide or wider is left as it is.
 * @returns The text and its padding.
 */
export function padTo(text: string, columns: number): string {
  return `${text}${' '.repeat(Math.max(0, columns - displayWidth(text)))}`;
}
