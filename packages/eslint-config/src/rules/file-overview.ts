// The rule that every file opens with its overview: a `//` comment saying what the file is for,
// then a blank line, so a reader knows what they opened before reading a line of code

import type { Rule } from 'eslint';

import { isDirective } from './syntax.ts';

// Where every message sends a person who wants to know why
const WHY = '(AGENTS.md, Conventions)';

// A `//` line that speaks to a tool, not a reader: a triple-slash reference, or a `@ts-` comment
const TOOL_LINE = /^\/\/(\/|\s*@ts-)/;

// Whether a line of the file opens an overview: a `//` comment with words in it, for a reader
function opensOverview(line: string): boolean {
  const value = line.slice(2);
  return (
    line.startsWith('//') &&
    value.trim() !== '' &&
    !TOOL_LINE.test(line) &&
    !isDirective({ type: 'Line', value })
  );
}

/**
 * The rule `bfloo/file-overview`: a file's first line (after a shebang, if there is one) is a `//`
 * comment for a reader, and a blank line follows the comment's last line.
 *
 * | Reported         | When                                                                    |
 * | ---------------- | ----------------------------------------------------------------------- |
 * | No overview      | The file opens with code, a doc comment, a directive, or nothing at all |
 * | No line after it | Code or a comment of another kind follows the overview at once          |
 *
 * A directive (`// eslint-disable…`), a triple-slash reference, a `// @ts-…` line and an empty `//`
 * are no overview. Its messages name AGENTS.md's conventions, where the comment standard is.
 */
export const fileOverview: Rule.RuleModule = {
  meta: {
    type: 'suggestion',
    docs: { description: 'Opens every file with a // overview and a blank line' },
    schema: [],
    messages: {
      missing: `A file opens with a // overview of what it is for, then a blank line ${WHY}.`,
      blankLine: `A blank line follows the overview, so it reads apart from the code ${WHY}.`
    }
  },

  create(context) {
    return {
      Program(node) {
        // 1. The overview's first line: the file's first, or its second after a shebang
        const lines = context.sourceCode.lines;
        const first = lines[0]?.startsWith('#!') ? 1 : 0;
        if (!opensOverview(lines[first] ?? '')) {
          context.report({ node, loc: { line: first + 1, column: 0 }, messageId: 'missing' });
          return;
        }

        // 2. Where the overview ends: the first line that isn't a `//` comment
        let after = first;
        while (lines[after]?.startsWith('//')) {
          after += 1;
        }

        // 3. A blank line there, unless the file ends with the overview
        if (after < lines.length && lines[after]?.trim() !== '') {
          context.report({ node, loc: { line: after + 1, column: 0 }, messageId: 'blankLine' });
        }
      }
    };
  }
};
