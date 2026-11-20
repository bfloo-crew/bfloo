// Which kind a span of a line is: text in looks, a label, a link or a layout mark, for the files
// that lay out and paint a line

import type { Label, LayoutMark, Link, LookedText, LookSpan } from './types.ts';

// The layout mark that carries what continuation lines start with
type ContinueMark = Extract<LayoutMark, { layout: 'continue' }>;

/**
 * Whether a span is text in looks.
 *
 * @param span - The span.
 * @returns `true` for a {@link LookedText}.
 */
export function isLooked(span: LookSpan): span is LookedText {
  return typeof span !== 'string' && 'text' in span;
}

/**
 * Whether a span is a label.
 *
 * @param span - The span.
 * @returns `true` for a {@link Label}.
 */
export function isLabel(span: LookSpan): span is Label {
  return typeof span !== 'string' && 'label' in span;
}

/**
 * Whether a span is a link.
 *
 * @param span - The span.
 * @returns `true` for a {@link Link}.
 */
export function isLink(span: LookSpan): span is Link {
  return typeof span !== 'string' && 'link' in span;
}

/**
 * Whether a span is a layout mark, one of the kind given when one is.
 *
 * @param span - The span.
 * @param layout - The kind to match; left out: any mark.
 * @returns `true` for a {@link LayoutMark}.
 */
export function isMark(span: LookSpan, layout?: LayoutMark['layout']): span is LayoutMark {
  return (
    typeof span !== 'string' && 'layout' in span && (layout === undefined || span.layout === layout)
  );
}

/**
 * Whether a span is a `continue` layout mark, the one that carries a prefix.
 *
 * @param span - The span.
 * @returns `true` for the {@link LayoutMark} `continuation` makes.
 */
export function isContinuation(span: LookSpan): span is ContinueMark {
  return isMark(span, 'continue') && 'prefix' in span;
}
