// A line wrapped to a terminal's width: broken at spaces only, its continuation lines starting at
// its hang, a word never cut, and a verbatim line left whole. Pure layout: making text safe and
// painting it are `paintWrapped`'s

import type { LayoutMark, Look, LookedText, LookLine, LookSpan } from './types.ts';
import { displayWidth } from './width.ts';

// A run of text, in a look or plain (`look` left out): what a line is laid out from
interface Piece {
  text: string;
  look?: Look;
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
 * - its continuation lines start at its hang: the column its first `HANG` sits at, or else the
 *   column its text starts at, after its leading spaces; what comes before the hang stays on the
 *   first line. A hang as wide as the width, or wider, gives way to none, so no continuation line
 *   starts past the edge;
 * - spaces after its last word stay, as a question's line ends with the space an answer is typed
 *   after, and that word goes on a line where they fit too;
 * - a line holding `VERBATIM`, such as text to copy, and any line where the width has no limit
 *   (`Infinity`), stay whole.
 *
 * Layout marks take no columns and are taken out. The spans' text is measured as given, so it is
 * made safe first, as `paintWrapped` makes it.
 *
 * @param line - The line.
 * @param width - The columns a line may take (`widthOf`); `Infinity`: no limit.
 * @returns The lines, at least one, without layout marks.
 */
export function wrapLine(line: LookLine, width: number): LookLine[] {
  // 1. Without its marks; whole when verbatim, or with no limit
  const spans = line.filter(isText);
  if (line.some((span) => isMark(span, 'verbatim')) || !Number.isFinite(width)) {
    return [spans];
  }

  // 2. What comes before the hang, which stays on the first line, and the text after it; the
  // hang's column, or none where it leaves no room
  const at = line.findIndex((span) => isMark(span, 'hang'));
  const [prefix, rest] =
    at >= 0
      ? [piecesOf(line.slice(0, at)), piecesOf(line.slice(at + 1))]
      : leadingSpaces(piecesOf(spans));
  const measured = prefix.reduce((sum, piece) => sum + displayWidth(piece.text), 0);
  const hang = measured < width ? measured : 0;

  // 3. The words and the gaps between them; the spaces after the last word, which stay
  const tokens = tokensOf(rest);
  const trailing = tokens.at(-1)?.kind === 'gap' ? tokens.pop() : undefined;
  const lastWord = tokens.length - 1;

  // 4. Each word in turn, the gap before it remembered until a word follows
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

    // 4a. A word that doesn't fit after the gap, the last one with the spaces after it too, goes
    // first on a new line at the hang, the gap dropped; a line's first word goes on it whatever
    // its width
    const before = gap?.width ?? 0;
    const after = index === lastWord ? (trailing?.width ?? 0) : 0;
    if (started && column + before + token.width + after > width) {
      lines.push(current);
      current = [{ text: ' '.repeat(hang) }];
      column = hang;
    } else if (gap !== undefined) {
      current.push(...gap.pieces);
      column += before;
    }

    // 4b. The word placed
    current.push(...token.pieces);
    column += token.width;
    started = true;
    gap = undefined;
  }

  // 5. The spaces after the last word kept; each line's pieces joined back into spans
  current.push(...(trailing?.pieces ?? []));
  lines.push(current);
  return lines.map(spansOf);
}

// Whether a span is text, plain or in a look, not a layout mark
function isText(span: LookSpan): span is string | LookedText {
  return typeof span === 'string' || 'text' in span;
}

// Whether a span is the layout mark given
function isMark(span: LookSpan, layout: LayoutMark['layout']): boolean {
  return typeof span !== 'string' && 'layout' in span && span.layout === layout;
}

// A line's text as pieces, its marks left out
function piecesOf(line: LookLine): Piece[] {
  return line.filter(isText).map((span) => (typeof span === 'string' ? { text: span } : span));
}

// A line's pieces split after its leading spaces: those, and the rest
function leadingSpaces(pieces: readonly Piece[]): [Piece[], Piece[]] {
  // The first piece with more than spaces, split after its spaces; none: all of it spaces
  const index = pieces.findIndex((piece) => /[^ ]/.test(piece.text));
  const piece = pieces[index];
  if (piece === undefined) {
    return [[...pieces], []];
  }
  const spaces = /^ */.exec(piece.text)?.[0] ?? '';
  return [
    [...pieces.slice(0, index), { ...piece, text: spaces }],
    [{ ...piece, text: piece.text.slice(spaces.length) }, ...pieces.slice(index + 1)]
  ];
}

// Pieces as words and the runs of spaces between them, a word's pieces kept together across looks
function tokensOf(pieces: readonly Piece[]): Token[] {
  const tokens: Token[] = [];
  for (const piece of pieces) {
    for (const text of piece.text.split(/( +)/)) {
      // Each part a word's or a gap's, joined to the token before it when of the same kind
      if (text === '') {
        continue;
      }
      const kind = text.startsWith(' ') ? 'gap' : 'word';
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

// A line's pieces as spans: those side by side in the same look joined, empty ones left out, so
// a word's look is written once around it as before it was split
function spansOf(pieces: readonly Piece[]): LookSpan[] {
  const joined: Piece[] = [];
  for (const piece of pieces) {
    // Empty, nothing; in the look of the one before, joined to it; otherwise after it
    const last = joined.at(-1);
    if (piece.text === '') {
      continue;
    }
    if (last !== undefined && last.look === piece.look) {
      joined[joined.length - 1] = { ...last, text: `${last.text}${piece.text}` };
    } else {
      joined.push(piece);
    }
  }
  return joined.map(({ text, look }) => (look === undefined ? text : { text, look }));
}
