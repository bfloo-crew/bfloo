// Text in a look, as a stream shows it in its colours: the one painter of the looks, for the
// spinner's lines; and a line made safe, wrapped to the stream's width and painted, for a
// question's lines and a command's output in the CLI

import { styleText } from 'node:util';

import { LINK_LOOKS, LOOKS } from './constants.ts';
import { labelShown } from './label.ts';
import { hyperlink, isLinkable } from './link.ts';
import { printable, printableLine } from './printable.ts';
import { isContinuation, isLabel, isLink, isLooked } from './spans.ts';
import type { Colours, Look, LookLine, Looks, LookSpan } from './types.ts';
import { wrapLine } from './wrap.ts';

// Text in one look, as a stream of so many colours shows it, with codes around it
function paintOne(text: string, look: Look, colours: Colours): string {
  // 1. The look's shade where the stream has 256 colours and the look has one, ended with the
  // default colour's code, as the basic colours end
  const shown = LOOKS[look];
  if (colours === 256 && 'shade' in shown) {
    return `\x1b[38;5;${shown.shade}m${text}\x1b[39m`;
  }

  // 2. Otherwise its basic colour or style, or its several. The stream was judged by coloursOf
  // already: styleText's own check would read process.stdout, whichever stream the text is for
  const { basic } = shown;
  return styleText(typeof basic === 'string' ? basic : [...basic], text, { validateStream: false });
}

/**
 * Paints text in a look, or several, as a stream of so many colours shows it ({@link LOOKS}):
 * plain with none, the look's basic colour or style with 16, and its shade where it has one with
 * 256; empty text stays empty, with no codes around it. Looks given together are painted the first
 * outermost, so `['bold', 'red']` is one bold and red text. The text is written as given: making it
 * safe is the caller's, as {@link paintLine} does.
 *
 * @param text - The text.
 * @param look - The look, or looks.
 * @param colours - How many colours the stream shows (`coloursOf`).
 * @returns The text, wrapped in the looks' escape codes where the stream is in colour.
 */
export function paint(text: string, look: Looks, colours: Colours): string {
  // 1. Plain where the stream has no colour, and no codes around no text
  if (colours === 0 || text === '') {
    return text;
  }

  // 2. Each look in turn, the last one innermost
  const each = typeof look === 'string' ? [look] : look;
  return each.reduceRight((inner, one) => paintOne(inner, one, colours), text);
}

// A span as written: its text made safe and painted, a label as its badge or its dots, a link as
// in the link's look wherever the stream has colour, and wrapped in a hyperlink only where the
// stream shows links and its URL is one that may go in the sequence
function paintSpan(
  span: LookSpan,
  colours: Colours,
  safe: (text: string) => string,
  links: boolean
): string {
  // 1. Plain text, and text in looks
  if (typeof span === 'string') {
    return safe(span);
  }
  if (isLooked(span)) {
    return paint(safe(span.text), span.look, colours);
  }

  // 2. A label, its word made safe before its spaces or dots are added
  if (isLabel(span)) {
    const shown = labelShown({ ...span, label: safe(span.label) }, colours);
    return typeof shown === 'string' ? shown : paint(shown.text, shown.look, colours);
  }

  // 3. A link: its text in the link's look wherever there is colour, so it looks like a link even
  // where it can't be clicked, and made clickable only where the stream shows links and the URL
  // may go in the sequence; plain with no colour
  if (isLink(span)) {
    const text = paint(safe(span.link), LINK_LOOKS, colours);
    return links && colours !== 0 && isLinkable(span.href) ? hyperlink(text, span.href) : text;
  }

  // 4. A layout mark writes nothing
  return '';
}

/**
 * Paints a line of spans ({@link LookLine}), each span's text made safe first, so text a person or
 * a file wrote can't recolour or rewrite the terminal. Layout marks write nothing: a line is
 * wrapped by them first, where it is (`paintWrapped`).
 *
 * A label is painted as a badge in colour and between dots without. A link is painted in
 * {@link LINK_LOOKS} (underline, the accent blue) whenever the stream has colour, so it looks like
 * a link even where it can't be clicked (a pipe or CI with colour forced); it is wrapped in a
 * hyperlink only when `links` says the stream shows them and its URL is safe to put in the
 * sequence (`http` or `https`, no control character or space); with no colour it is its text,
 * plain (as of 2026-11-22).
 *
 * @param line - The line.
 * @param colours - How many colours the stream shows (`coloursOf`).
 * @param safe - How each span's text is made safe; left out: `printable`. A line whose columns
 * are counted takes `printableLine`.
 * @param links - Whether the stream shows links (`wantsLinks`); left out: no.
 * @returns The line as written, without a line break.
 */
export function paintLine(
  line: LookLine,
  colours: Colours,
  safe: (text: string) => string = printable,
  links = false
): string {
  return line.map((span) => paintSpan(span, colours, safe, links)).join('');
}

/**
 * Lays out a line for a stream: each span's text made safe, the line wrapped to the width
 * (`wrapLine`: at spaces, its continuation lines at its `HANG`, a `VERBATIM` line whole, the text
 * after `RIGHT` at the right edge), and each line painted in the stream's colours
 * ({@link paintLine}).
 *
 * @param line - The line.
 * @param colours - How many colours the stream shows (`coloursOf`).
 * @param width - The columns a line may take (`widthOf`); `Infinity`: no limit.
 * @param safe - How each span's text is made safe; left out: `printableLine`, a tab a space, where
 * the line is measured, and `printable` where it isn't.
 * @param links - Whether the stream shows links (`wantsLinks`); left out: no.
 * @returns Each line as written, without line breaks.
 */
export function paintWrapped(
  line: LookLine,
  colours: Colours,
  width: number,
  safe: (text: string) => string = Number.isFinite(width) ? printableLine : printable,
  links = false
): string[] {
  // 1. Safe first, so what is measured is what is drawn
  const made = line.map((span): LookSpan => {
    if (typeof span === 'string') {
      return safe(span);
    }
    if (isLooked(span)) {
      return { ...span, text: safe(span.text) };
    }
    if (isLabel(span)) {
      return { ...span, label: safe(span.label) };
    }
    if (isLink(span)) {
      return { ...span, link: safe(span.link) };
    }
    return isContinuation(span) ? { ...span, prefix: safe(span.prefix) } : span;
  });

  // 2. Wrapped, then each line painted as it is, its text already safe
  return wrapLine(made, width, colours).map((wrapped) =>
    paintLine(wrapped, colours, (text) => text, links)
  );
}
