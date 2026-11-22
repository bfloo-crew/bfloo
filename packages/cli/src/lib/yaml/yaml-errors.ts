// What a YAML problem says: the `yaml` package's error codes said in our own words, as a short
// sentence that tells what to do, where the package's own English would leave a person asking

import { asKey, say, type Words } from '@bfloo/words';

import { withFullStop } from '../utils/english.ts';

// One way a package error reads: its code, the pattern its message matches (any message, when
// none is given), and the words it is said in, from what the pattern captured
interface YamlRule {
  code: string;
  message?: RegExp;
  words: (captured: readonly string[]) => Words;
}

// Every code said in our words, in the order they are tried: the codes that share one by what
// their messages tell (a flow map or list and a line indented wrongly are both a `BAD_INDENT`)
// come before the one that says it for the rest. A code or a message not here keeps the package's
// own, and a rule's message is the package's (version 2.9.1, as of 2026-11-21), so a changed
// message falls back to the package's words, never to none
const RULES: readonly YamlRule[] = [
  {
    code: 'BAD_INDENT',
    message: /^Flow map/,
    words: () => [
      'A { map must end with a } and stay indented under its key: close it, or indent this line.'
    ]
  },
  {
    code: 'BAD_INDENT',
    message: /^Flow sequence/,
    words: () => [
      'A [ list must end with a ] and stay indented under its key: close it, or indent this line.'
    ]
  },
  {
    code: 'BAD_INDENT',
    message: /mapping items/,
    words: () => [
      'This line starts at another column than the keys above it: the keys of one map start at the same column.'
    ]
  },
  {
    code: 'MISSING_CHAR',
    message: /^Missing closing (["'])quote/,
    words: ([quote = '"']) => [`A ${quote} is never closed: end the text with a ${quote}.`]
  },
  {
    code: 'MISSING_CHAR',
    message: /^Implicit map keys need to be followed by map values/,
    words: () => ['A line in a map is a key, a colon and its value: this one has no colon.']
  },
  {
    code: 'MISSING_CHAR',
    message: /^Comments must be separated/,
    words: () => ['A # starts a comment only after a space: put a space before it.']
  },
  {
    code: 'MISSING_CHAR',
    message: /^Block collection cannot start on same line/,
    words: () => ['Start the lines under --- on the line after it.']
  },
  {
    code: 'UNEXPECTED_TOKEN',
    message: /^Unexpected , in flow (sequence|map)/,
    words: ([kind = 'sequence']) => [
      `A comma here has no item before it: remove it, or write the item in the ${kind === 'map' ? 'map' : 'list'}.`
    ]
  },
  {
    code: 'UNEXPECTED_TOKEN',
    message: /^Unexpected flow-map-end token/,
    words: () => ['A } closes no map: remove it, or open the map with { first.']
  },
  {
    code: 'UNEXPECTED_TOKEN',
    message: /^Unexpected flow-seq-end token/,
    words: () => ['A ] closes no list: remove it, or open the list with [ first.']
  },
  {
    code: 'UNEXPECTED_TOKEN',
    message: /^Unexpected map-value-ind token/,
    words: () => ['A colon here has no key before it: write the key first.']
  },
  {
    code: 'UNEXPECTED_TOKEN',
    message: /^Unexpected scalar token in YAML stream/,
    words: () => [
      'This text is not part of any key, value or list item: it sits where none can go.'
    ]
  },
  {
    code: 'BLOCK_AS_IMPLICIT_KEY',
    message: /^A block sequence/,
    words: () => ["A list can't be a key: write the key as text."]
  },
  {
    code: 'MULTILINE_IMPLICIT_KEY',
    words: () => ['A key is written on one line, with its colon: put the whole key on one line.']
  },
  {
    code: 'BLOCK_IN_FLOW',
    words: () => [
      'A comma may be missing here: the items inside { } or [ ] are separated by commas.'
    ]
  },
  {
    code: 'TAB_AS_INDENT',
    words: () => ['A tab indents this line: YAML indents with spaces.']
  },
  {
    code: 'BAD_DQ_ESCAPE',
    message: /^Invalid escape sequence (.*)$/,
    words: ([written = '']) => [
      `${written} is not an escape in double quotes: write \\\\ for a backslash, or use single quotes.`
    ]
  },
  {
    code: 'BAD_SCALAR_START',
    message: /reserved character (.*)$/,
    words: ([character = '']) => [`A value can't start with ${character}: write it in quotes.`]
  },
  {
    code: 'KEY_OVER_1024_CHARS',
    words: () => ['A key is at most 1024 characters long, as far as its colon.']
  }
];

/**
 * Says a key written twice in one map.
 *
 * @param key - The key, as written; left out when it couldn't be found.
 * @returns The sentence, the key marked.
 */
export function repeatedKeyWords(key?: string): Words {
  return key === undefined
    ? ['A key appears twice in this map: keep one.']
    : say`The key ${asKey(key)} appears twice in this map: keep one.`;
}

/**
 * Says one of the `yaml` package's errors in our words: the first rule that matches its code and
 * its message, or the package's own message, ended as a sentence, for a code with no rule.
 *
 * @param code - The error's code (`YAMLError.code`).
 * @param message - The package's message, its first line.
 * @returns What it says, as words.
 */
export function yamlWords(code: string, message: string): Words {
  // 1. The first rule for this code whose pattern matches, if the rule has one
  for (const rule of RULES) {
    const matched = rule.message === undefined ? [] : rule.message.exec(message);
    if (rule.code === code && matched !== null) {
      return rule.words(matched.slice(1));
    }
  }

  // 2. A key written twice is said by the reader, which knows the key; any other code keeps the
  // package's words
  return code === 'DUPLICATE_KEY' ? repeatedKeyWords() : [withFullStop(message)];
}
