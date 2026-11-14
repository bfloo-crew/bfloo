// What a team wrote (a name, a type, a default), shown in a Markdown code span that nothing inside
// it can break out of

// The characters made visible: controls (a newline among them), line and paragraph separators and
// the invisible formatting ones (a right-to-left override), none of which a comment should carry
// as they are
const UNSAFE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

// The escapes people read most easily, for the three whitespace controls
const NAMED = new Map([
  ['\n', '\\n'],
  ['\r', '\\r'],
  ['\t', '\\t']
]);

// A character that is unsafe, written out: its short escape, else its code point in hex
function visible(char: string): string {
  const code = char.codePointAt(0) ?? 0;
  return NAMED.get(char) ?? `\\u{${code.toString(16)}}`;
}

// The length of the longest run of backticks in the text, 0 for none
function longestBackticks(text: string): number {
  const runs = text.match(/`+/g) ?? [];
  return runs.reduce((longest, run) => Math.max(longest, run.length), 0);
}

/**
 * Shows text as an inline code span. Line breaks, other control characters and invisible
 * formatting ones are written out as escapes (`\n`, `\u{202e}`), so the text stays on one line and
 * shows what it holds. The span's fence is one backtick longer than the longest run inside, with a
 * space either side where a backtick or a space would touch it, so no backtick ends the span early.
 * Inside a span, Markdown, HTML, `@mentions` and `#123` links are all literal on GitHub.
 *
 * @param text - What a person wrote.
 * @returns The span, ready to put in a sentence; empty text is shown as `""`.
 */
export function inlineCode(text: string): string {
  // 1. The text on one visible line
  const shown = text.replace(UNSAFE, visible);
  if (shown === '') return '`""`';

  // 2. The fence, longer than any run of backticks inside
  const fence = '`'.repeat(longestBackticks(shown) + 1);

  // 3. A space where the text starts or ends with a backtick, or with a space (a span trims one
  // space from each side when both have one)
  const edge = shown.startsWith('`') || shown.endsWith('`');
  const spaced = shown.startsWith(' ') && shown.endsWith(' ');
  const pad = edge || spaced ? ' ' : '';
  return `${fence}${pad}${shown}${pad}${fence}`;
}
