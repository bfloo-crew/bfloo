// Links as a terminal makes them clickable (OSC 8): which URLs may go in the escape sequence, and
// the sequence itself

// An `http` or `https` URL with no character that could end or change the escape sequence: no
// control character (C0, DEL, C1), no space of any kind, no format character such as a bidi one
const LINKABLE = /^https?:\/\/[^\p{C}\s]+$/iu;

/**
 * Whether a URL may be put in an escape sequence: only `http` and `https`, and only without a
 * control character, whitespace or format character, which could end the sequence early and let
 * the rest act as terminal codes.
 *
 * @param href - The URL.
 * @returns `true` when it is safe to put in a hyperlink.
 */
export function isLinkable(href: string): boolean {
  return LINKABLE.test(href);
}

/**
 * Wraps text in an OSC 8 hyperlink to a URL, closed with the string terminator `ESC \`. The caller
 * has checked the URL ({@link isLinkable}) and made the text safe.
 *
 * @param text - The text shown, already painted.
 * @param href - The URL it leads to.
 * @returns The text between the opening and the closing sequence.
 */
export function hyperlink(text: string, href: string): string {
  return `\x1b]8;;${href}\x1b\\${text}\x1b]8;;\x1b\\`;
}
