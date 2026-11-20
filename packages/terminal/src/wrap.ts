// A line wrapped to a terminal's width: broken at spaces only, its continuation lines starting at
// its hang, a word never cut, a whole span never broken, a verbatim line left whole, and the text
// after a right mark at the right edge. Pure layout: making text safe and painting it are
// `paintWrapped`'s

import { RIGHT_GAP } from './constants.ts';
import { labelShown } from './label.ts';
import { isContinuation, isLabel, isLink, isLooked, isMark } from './spans.ts';
import type { Colours, Label, LookLine, Looks, LookSpan } from './types.ts';
import { displayWidth } from './width.ts';

// A run of text, in looks or plain (`look` left out): what a line is laid out from. A `label` is
// a label's piece, `text` what it shows, never split; an `href` a link's, `text` its visible text
interface Piece {
  text: string;
  look?: Looks | undefined;
  whole?: boolean | undefined;
  label?: Label | undefined;
  href?: string | undefined;
}

// A word, its pieces between two spaces whatever their looks, or a run of spaces (`gap`), with
// its width in columns: a line breaks only at a gap, which it then drops
interface Token {
  kind: 'word' | 'gap';
  pieces: Piece[];
  width: number;
}

/**
 * Wraps a line to a width, in columns, as a terminal draws it (`displayWidth`):
 *
 * - it breaks only at spaces, which a break drops; a word, its looks however many, is never cut,
 *   and one wider than the room left goes on a line of its own, past the edge;
 * - a span marked `whole`, such as a command, is a word however many spaces it holds, so it moves
 *   to the next line whole; one wider than the line breaks at its spaces as any text does. A label
 *   is always whole;
 * - its continuation lines start at its hang: the column its first `HANG` sits at, or else the
 *   column its text starts at, after its leading spaces; what comes before the hang stays on the
 *   first line. A hang as wide as the width, or wider, gives way to none, so no continuation line
 *   starts past the edge;
 * - a `continuation` mark gives its continuation lines a prefix, shown dim, then spaces up to the
 *   hang, so a tree's branch carries on; the prefix gives way with the hang, and a prefix wider
 *   than the hang is left out;
 * - spaces after its last word stay, as a question's line ends with the space an answer is typed
 *   after, and that word goes on a line where they fit too;
 * - a line holding `VERBATIM`, such as text to copy, and any line where the width has no limit
 *   (`Infinity`), stay whole;
 * - the text after `RIGHT` ends at the width, on the line's last line, with spaces before it; where
 *   it doesn't fit there with two spaces between, or the width has no limit, it follows the rest
 *   of the line after two spaces and is wrapped with it, so it is never lost.
 *
 * Layout marks take no columns and are taken out. The spans' text is measured as given, so it is
 * made safe first, as `paintWrapped` makes it.
 *
 * @param line - The line.
 * @param width - The columns a line may take (`widthOf`); `Infinity`: no limit.
 * @param colours - How many colours the stream shows (`coloursOf`), which decides how wide a label
 * is (a badge or dots); left out: 16.
 * @returns The lines, at least one, without layout marks.
 */
export function wrapLine(line: LookLine, width: number, colours: Colours = 16): LookLine[] {
  // 1. A right part: the rest wrapped, the part at the last line's end where it fits
  const right = line.findIndex((span) => isMark(span, 'right'));
  if (right >= 0) {
    return alignRight(line.slice(0, right), line.slice(right + 1), width, colours);
  }

  // 2. Without its marks; whole when verbatim, or with no limit
  const spans = line.filter((span) => !isMark(span));
  if (line.some((span) => isMark(span, 'verbatim')) || !Number.isFinite(width)) {
    return [spans];
  }

  // 3. What comes before the hang, which stays on the first line, and the text after it; the
  // hang's column; and what continuation lines start with, none where it leaves no room
  const at = line.findIndex((span) => isMark(span, 'hang'));
  const [prefix, rest] =
    at >= 0
      ? [piecesOf(line.slice(0, at), colours), piecesOf(line.slice(at + 1), colours)]
      : leadingSpaces(piecesOf(spans, colours));
  const measured = prefix.reduce((sum, piece) => sum + displayWidth(piece.text), 0);
  const marked = line.find(isContinuation);
  const given = marked === undefined ? '' : marked.prefix;
  const indent = measured < width ? measured : 0;
  const branch = displayWidth(given) <= indent ? given : '';
  const lead = (): Piece[] => [
    { text: branch, look: 'dim' },
    { text: ' '.repeat(indent - displayWidth(branch)) }
  ];

  // 4. The words and the gaps between them; the spaces after the last word, which stay
  const tokens = tokensOf(rest, width);
  const trailing = tokens.at(-1)?.kind === 'gap' ? tokens.pop() : undefined;
  const lastWord = tokens.length - 1;

  // 5. Each word in turn, the gap before it remembered until a word follows
  const lines: Piece[][] = [];
  let current: Piece[] = [...prefix];
  let column = measured;
  let started = false;
  let gap: Token | undefined;
  for (const [index, token] of tokens.entries()) {
    if (token.kind === 'gap') {
      gap = token;
      continue;
    }

    // 5a. A word that doesn't fit after the gap, the last one with the spaces after it too, goes
    // first on a new line at the hang, the gap dropped; a line's first word goes on it whatever
    // its width
    const before = gap?.width ?? 0;
    const after = index === lastWord ? (trailing?.width ?? 0) : 0;
    if (started && column + before + token.width + after > width) {
      lines.push(current);
      current = lead();
      column = indent;
    } else if (gap !== undefined) {
      current.push(...gap.pieces);
      column += before;
    }

    // 5b. The word placed
    current.push(...token.pieces);
    column += token.width;
    started = true;
    gap = undefined;
  }

  // 6. The spaces after the last word kept; each line's pieces joined back into spans
  current.push(...(trailing?.pieces ?? []));
  lines.push(current);
  return lines.map(spansOf);
}

// A line with a right part: the left wrapped, and the right part at the end of its last line,
// padded to the width; where it doesn't fit there, or the width has no limit, the two as one line
// with two spaces between, wrapped together
function alignRight(left: LookLine, right: LookLine, width: number, colours: Colours): LookLine[] {
  // 1. The right part's text, and the two joined with two spaces
  const text = right.filter((span) => !isMark(span));
  const joined = [...left, ' '.repeat(RIGHT_GAP), ...text];
  if (!Number.isFinite(width)) {
    return wrapLine(joined, width, colours);
  }

  // 2. The left wrapped alone; its last line's width and the right part's
  const lines = wrapLine(left, width, colours);
  const last = lines.pop() ?? [];
  const used = spansWidth(last, colours);
  const room = width - used - spansWidth(text, colours);

  // 3. Padded where there are the gap's spaces to spare; otherwise all of it wrapped as one line
  return room >= RIGHT_GAP
    ? [...lines, [...last, ' '.repeat(room), ...text]]
    : wrapLine(joined, width, colours);
}

// The width of spans in columns, as they are drawn
function spansWidth(spans: LookLine, colours: Colours): number {
  return spans.reduce((sum, span) => sum + displayWidth(shownText(span, colours)), 0);
}

// The text a span draws, none for a mark
function shownText(span: LookSpan, colours: Colours): string {
  if (typeof span === 'string') {
    return span;
  }
  if (isLooked(span)) {
    return span.text;
  }
  if (isLabel(span)) {
    const shown = labelShown(span, colours);
    return typeof shown === 'string' ? shown : shown.text;
  }
  return isLink(span) ? span.link : '';
}

// A line's text as pieces, its marks left out
function piecesOf(line: LookLine, colours: Colours): Piece[] {
  const pieces: Piece[] = [];
  for (const span of line) {
    if (typeof span === 'string') {
      pieces.push({ text: span });
    } else if (isLooked(span)) {
      pieces.push({ text: span.text, look: span.look, whole: span.whole });
    } else if (isLabel(span)) {
      pieces.push({ text: shownText(span, colours), label: span });
    } else if (isLink(span)) {
      pieces.push({ text: span.link, href: span.href });
    }
  }
  return pieces;
}

// A line's pieces split after its leading spaces: those, and the rest
function leadingSpaces(pieces: readonly Piece[]): [Piece[], Piece[]] {
  // The first piece with more than spaces, split after its spaces; none: all of it spaces
  const index = pieces.findIndex((piece) => /[^ ]/.test(piece.text));
  const piece = pieces[index];
  if (piece === undefined) {
    return [[...pieces], []];
  }
  const spaces = piece.label === undefined ? (/^ */.exec(piece.text)?.[0] ?? '') : '';
  return [
    [...pieces.slice(0, index), { ...piece, text: spaces }],
    [{ ...piece, text: piece.text.slice(spaces.length) }, ...pieces.slice(index + 1)]
  ];
}

// Pieces as words and the runs of spaces between them, a word's pieces kept together across looks.
// A label, and a whole piece that fits the width, is one word whatever spaces it holds, joined to
// the word it touches
function tokensOf(pieces: readonly Piece[], width: number): Token[] {
  const tokens: Token[] = [];
  for (const piece of pieces) {
    // Each part a word's or a gap's, joined to the token before it when of the same kind
    const unbroken =
      piece.label !== undefined || (piece.whole === true && displayWidth(piece.text) <= width);
    const parts = unbroken ? [piece.text] : piece.text.split(/( +)/);
    for (const text of parts) {
      if (text === '') {
        continue;
      }
      const kind = !unbroken && text.startsWith(' ') ? 'gap' : 'word';
      const part = { ...piece, text };
      const last = tokens.at(-1);
      if (last?.kind === kind) {
        last.pieces.push(part);
        last.width += displayWidth(text);
      } else {
        tokens.push({ kind, pieces: [part], width: displayWidth(text) });
      }
    }
  }
  return tokens;
}

// Whether two pieces are shown in the same looks, as an array of looks or one
function sameLooks(a: Looks | undefined, b: Looks | undefined): boolean {
  if (typeof a === 'string' || typeof b === 'string' || a === undefined || b === undefined) {
    return a === b;
  }
  return a.length === b.length && a.every((look, index) => look === b[index]);
}

// A line's pieces as spans: those side by side in the same looks joined, empty ones left out, so
// a word's look is written once around it as before it was split; a label as it was, a link as
// its text and URL
function spansOf(pieces: readonly Piece[]): LookSpan[] {
  const joined: Piece[] = [];
  for (const piece of pieces) {
    // Empty, nothing; a label stays alone; in the looks of the one before, joined to it;
    // otherwise after it
    const last = joined.at(-1);
    if (piece.text === '') {
      continue;
    }
    if (
      piece.label === undefined &&
      last !== undefined &&
      last.label === undefined &&
      last.href === piece.href &&
      sameLooks(last.look, piece.look)
    ) {
      joined[joined.length - 1] = { ...last, text: `${last.text}${piece.text}` };
    } else {
      joined.push(piece);
    }
  }
  return joined.map(({ text, look, label, href }): LookSpan => {
    if (label !== undefined) {
      return label;
    }
    if (href !== undefined) {
      return { link: text, href };
    }
    return look === undefined ? text : { text, look };
  });
}
