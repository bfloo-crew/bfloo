// The closed dropdown of the pull request comment (as of 2026-11-30): a `<details>` with its summary
// and a blank line after it, so what is inside renders as Markdown, and the escape of text that
// stands in its summary

/**
 * Makes text safe to sit in HTML: the three characters a tag is made of are written as entities.
 *
 * @param text - The text.
 * @returns The text, safe in an HTML element.
 */
export function htmlText(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/**
 * Wraps lines in a closed dropdown: `<details>`, its `<summary>`, a blank line (so a list or a
 * code block inside renders as Markdown), the lines, `</details>` and a blank line.
 *
 * @param summary - The summary's HTML, already safe (`htmlText` for what a person or a server
 * wrote).
 * @param lines - The lines inside, ending with a blank line when they end a block.
 * @returns The lines of the dropdown, ending with a blank line.
 */
export function foldLines(summary: string, lines: readonly string[]): string[] {
  return ['<details>', `<summary>${summary}</summary>`, '', ...lines, '</details>', ''];
}
