// A line of Markdown source wrapped at a width, only where wrapping changes nothing on the page: at
// a space outside a code span, never before a word that would start a block

// What would start a block if a line began with it: a bullet or a quote or a heading or a table
// row, a numbered item, a tag, a code fence, or a thematic break's rules
const STARTS_BLOCK = /^([-+*>#|<=_]|\d+[.)]|`{3,}|~{3,})/;

// Whether the character at a position is escaped: an odd number of backslashes right before it
// (`\`` is, `\\`` is not: the first backslash escapes the second)
function escapedAt(text: string, at: number): boolean {
  let slashes = 0;
  while (text[at - 1 - slashes] === '\\') slashes += 1;
  return slashes % 2 === 1;
}

// The positions of the spaces a line may be broken at: outside a code span (a span's own text is
// kept whole, as a break inside one reads as a space), between two words (never beside another
// space), and before a word that does not start a block
function breakPoints(text: string): number[] {
  const points: number[] = [];

  // A list item's own marker (`- `, `1. `) is no place to break: the text after it stays with it
  const lead = /^(?:[-+*]|\d+[.)]) /.exec(text)?.[0].length ?? 0;

  // `fence` is the length of the backtick run that opened the code span we are in, 0 outside one;
  // a run of the same length closes it, and an opened span that is never closed keeps the rest of
  // the line whole
  let fence = 0;
  let at = 0;
  while (at < text.length) {
    // A backtick outside a code span after an odd number of backslashes is one the text escaped
    // (`markdownText` writes a literal backtick as `\``): plain text, not a span's edge. Inside a
    // span a backslash escapes nothing
    if (text[at] === '`' && fence === 0 && escapedAt(text, at)) {
      at += 1;
      continue;
    }
    if (text[at] === '`') {
      let end = at;
      while (text[end] === '`') end += 1;
      const run = end - at;
      if (fence === 0) fence = run;
      else if (run === fence) fence = 0;
      at = end;
      continue;
    }
    if (text[at] === ' ' && at >= lead && fence === 0 && text[at - 1] !== ' ') {
      const next = text.slice(at + 1).split(' ', 1)[0] ?? '';
      if (next !== '' && !STARTS_BLOCK.test(next)) points.push(at);
    }
    at += 1;
  }
  return points;
}

/**
 * Wraps one line of Markdown source to a width, breaking only at a space outside a code span and
 * never before a word that would start a block (`- `, `1.`, `#`, a code fence), so GitHub draws
 * the wrapped lines as the one line they were. A line with no such space is left long. The first
 * line is as long as `width`, each next one as long with its `continuation` counted.
 *
 * @param text - The line, with no line break in it.
 * @param width - The most characters a line holds, where a break is possible.
 * @param continuation - What each next line starts with: the two spaces under a list item's text.
 * @returns The lines: the text alone when it fits.
 */
export function wrappedMarkdown(text: string, width: number, continuation: string): string[] {
  // 1. The places it may be broken at
  const points = breakPoints(text);
  const lines: string[] = [];

  // 2. Each line is cut at the last place that keeps it within the width, else at the first place
  // after it (a long word stays whole); the rest goes on after the continuation
  let start = 0;
  let prefix = '';
  while (prefix.length + text.length - start > width) {
    const room = start + width - prefix.length;
    const fits = points.filter((point) => point > start && point <= room);
    const cut = fits.at(-1) ?? points.find((point) => point > Math.max(room, start));
    if (cut === undefined) break;
    lines.push(`${prefix}${text.slice(start, cut)}`);
    start = cut + 1;
    prefix = continuation;
  }

  // 3. What is left, the last line
  lines.push(`${prefix}${text.slice(start)}`);
  return lines;
}
