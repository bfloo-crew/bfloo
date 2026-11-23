// Writing a value as YAML text, for a file a person reads and edits: short mappings on one line,
// and a comment above any key its writer chooses. What the value holds is its writer's business;
// this area knows only YAML

import { Document, isMap, isScalar, isSeq } from 'yaml';

/** The comments a YAML text is written with, each a line at a time, without the `#`. */
export interface YamlComments {
  /** The comment at the top of the text, followed by a blank line. Left out: none. */
  header?: readonly string[];
  /**
   * The comment above a key, if any. A commented key that isn't its mapping's first has a blank
   * line before its comment, so each part of the text stands apart.
   *
   * @param path - The keys from the top of the text, and the indexes of list items, as `readYaml`
   * places them.
   * @returns The comment's lines; `undefined` or none for no comment.
   */
  above?: (path: readonly PropertyKey[]) => readonly string[] | undefined;
}

/**
 * Writes a value as YAML text, to be read back by `readYaml` as the same value.
 *
 * **Layout:** a mapping below the top whose values are all scalars and whose keys carry no comment
 * is written on one line, `main: { port: 5432 }`, and an empty one as `main: {}`; other mappings,
 * and every list, a line per entry. A string that would read back as something else (`'true'`,
 * `'5432'`, `'a: b'`) is quoted, and none is folded over lines. A value given twice is written out
 * twice, never as a YAML alias, which `readYaml` refuses.
 *
 * **Limits:** `readYaml` refuses a value nested deeper than `MAX_DEPTH`, which this writes all the
 * same. Anything besides plain data is changed on the way: an `undefined` dropped, a `Date`
 * written as text.
 *
 * @param value - Plain data: mappings, lists, strings, numbers, booleans and `null`, never a
 * value that holds itself.
 * @param comments - Its comments ({@link YamlComments}). Left out: none.
 * @returns The text, ending with a line break.
 */
export function writeYaml(value: unknown, comments: YamlComments = {}): string {
  // 1. The value as YAML's nodes, the header above them. A value given twice stays two copies:
  // the library would write the second as an alias of the first
  const document = new Document(value, { aliasDuplicateObjects: false });
  if (comments.header !== undefined && comments.header.length > 0) {
    document.commentBefore = commentText(comments.header);
  }

  // 2. Each key's comment, and the layout of each mapping
  shape(document.contents, [], comments.above);

  // 3. The text, no line folded, as a path or a name split over two lines is hard to read
  return document.toString({ lineWidth: 0 });
}

/**
 * Writes one string as a YAML value on one line, to be read back by `readYaml` as the same string:
 * plain when it reads back as itself, quoted when it would read back as something else (`'true'`,
 * `'5432'`, `'a: b'`, `''`), and double-quoted with escapes when it holds a line break, which a
 * value to paste after `key: ` must never spread over lines (as of 2026-11-23). The one place a
 * value written by hand into a line is quoted, so every such text quotes alike.
 *
 * @param text - The string, whatever it holds.
 * @returns The text to write after a key's colon, with no line break at its end or inside.
 */
export function yamlScalar(text: string): string {
  // 1. The string as YAML's node, its text with no line folded
  const document = new Document(text);
  let out = document.toString({ lineWidth: 0 }).trimEnd();

  // 2. A text that came out over several lines (a line break inside, or `---` and `...`, which
  // the library writes as a block) is double-quoted, which is always one line
  if (out.includes('\n') && isScalar(document.contents)) {
    document.contents.type = 'QUOTE_DOUBLE';
    out = document.toString({ lineWidth: 0 }).trimEnd();
  }
  return out;
}

// Places the comment above each key under a node, and lays out each mapping: on one line when it
// is short and uncommented, a line per entry otherwise
function shape(node: unknown, path: readonly PropertyKey[], above: YamlComments['above']): void {
  // 1. A list: each item, by its index
  if (isSeq(node)) {
    node.items.forEach((item, index) => {
      shape(item, [...path, index], above);
    });
    return;
  }
  if (!isMap(node)) {
    return;
  }

  // 2. A mapping: each key by its name, as a plain value's keys always are
  let commented = false;
  node.items.forEach((pair, index) => {
    const key = isScalar(pair.key) ? pair.key : undefined;
    const name = key?.value;
    if (key === undefined || (typeof name !== 'string' && typeof name !== 'number')) {
      return;
    }

    // Its comment, with a blank line before it unless the key comes first, then what it holds
    const lines = above?.([...path, name]) ?? [];
    if (lines.length > 0) {
      key.commentBefore = commentText(lines);
      key.spaceBefore = index > 0;
      commented = true;
    }
    shape(pair.value, [...path, name], above);
  });

  // 3. On one line when every value is a scalar (none, for an empty mapping, written `{}`) and no
  // key is commented, as `{ env: NAME }`; never the text's top, which a person reads a key at
  // a time
  node.flow = path.length > 0 && !commented && node.items.every(({ value }) => isScalar(value));
}

// A comment's lines as YAML's nodes take them: each line after its `#` and a space
function commentText(lines: readonly string[]): string {
  return lines.map((line) => ` ${line}`).join('\n');
}
