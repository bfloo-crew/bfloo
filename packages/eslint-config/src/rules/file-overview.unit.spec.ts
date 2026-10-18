// The rule `bfloo/file-overview`, as the comment config turns it on: the openings it accepts, and
// the line it points at for each it refuses

import { describe, expect, test } from 'bun:test';

import { baseConfig } from '../base.ts';
import { commentConfig } from '../comments.ts';
import { problemsOf } from '../test/lint.ts';

// What the rule alone says of a file's text
function overviewProblems(code: string) {
  return problemsOf('bfloo/file-overview', code, 'packages/x/src/a.ts', [
    ...baseConfig,
    commentConfig
  ]);
}

describe('bfloo/file-overview', () => {
  test.each([
    { case: 'a one-line overview', code: '// What the file is for\n\nexport {};\n' },
    {
      case: 'an overview of several lines',
      code: '// What the file is for,\n// and why\n\nexport {};\n'
    },
    {
      case: 'an overview after a shebang',
      code: '#!/usr/bin/env bun\n// The script\n\nexport {};\n'
    },
    {
      case: 'an overview starting with a word ESLint also uses',
      code: "// global flags the run sets, and eslint's own words\n\nexport {};\n"
    },
    { case: 'a file that is its overview alone', code: '// Test only: what uses it\n' }
  ])('accepts $case', ({ code }) => {
    expect(overviewProblems(code)).toEqual([]);
  });

  test.each([
    { case: 'code first', code: 'export {};\n', line: 1 },
    { case: 'a doc comment first', code: '/** A doc */\nexport {};\n', line: 1 },
    { case: 'a block comment first', code: '/* A note */\nexport {};\n', line: 1 },
    {
      case: 'a directive first',
      code: '// eslint-disable-next-line no-console -- a reason\nconsole.log(1);\n',
      line: 1
    },
    {
      case: 'a triple-slash reference first',
      code: '/// <reference types="bun" />\n\nexport {};\n',
      line: 1
    },
    { case: 'a @ts- comment first', code: '// @ts-check\n\nexport {};\n', line: 1 },
    { case: 'an empty // first', code: '//\n\nexport {};\n', line: 1 },
    { case: 'an empty file', code: '', line: 1 },
    { case: 'code after a shebang', code: '#!/usr/bin/env bun\nexport {};\n', line: 2 }
  ])('refuses $case, with no overview', ({ code, line }) => {
    expect(overviewProblems(code)).toEqual([
      {
        line,
        message:
          'A file opens with a // overview of what it is for, then a blank line (AGENTS.md, Conventions).'
      }
    ]);
  });

  test('refuses code right after the overview, with no blank line', () => {
    expect(overviewProblems('// The file\nexport {};\n')).toEqual([
      {
        line: 2,
        message:
          'A blank line follows the overview, so it reads apart from the code (AGENTS.md, Conventions).'
      }
    ]);
  });
});
