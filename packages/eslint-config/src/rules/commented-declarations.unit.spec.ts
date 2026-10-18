// The rule `bfloo/commented-declarations`, as the comment config turns it on: which declarations
// count as explained, and what it says of each that isn't

import { describe, expect, test } from 'bun:test';

import { baseConfig } from '../base.ts';
import { commentConfig } from '../comments.ts';
import { problemsOf } from '../test/lint.ts';

// What the rule alone says of a file's text, an overview of two lines put first
function declarationProblems(code: string) {
  return problemsOf(
    'bfloo/commented-declarations',
    `// The file\n\n${code}`,
    'packages/x/src/a.ts',
    [...baseConfig, commentConfig]
  );
}

describe('bfloo/commented-declarations', () => {
  test.each([
    { case: 'a // comment right above', code: '// What A is for\nconst A = 1;\n' },
    { case: 'a doc comment right above', code: '/** What f does */\nfunction f() {}\n' },
    {
      case: 'a comment above a directive above it',
      code: '// What A is for\n// eslint-disable-next-line prefer-const -- a reason\nlet A = 1;\n'
    },
    {
      case: 'a comment above a directive of two lines',
      code: '// What A is for\n/* eslint-disable prefer-const --\n   a reason */\nlet A = 1;\n'
    },
    {
      case: 'a comment above a block directive above it',
      code: '// What A is for\n/* eslint-disable-next-line prefer-const -- a reason */\nlet A = 1;\n'
    },
    {
      case: 'a comment starting with a word ESLint also uses',
      code: '// global flag the run sets\nlet A = 1;\n'
    },
    {
      case: "an overloaded function's signatures, explained above the first",
      code: '// What f does\nfunction f(a: string): string;\nfunction f(a: number): number;\nfunction f(a: unknown) {\n  return a;\n}\n'
    },
    { case: "an exported declaration, the doc rules' to judge", code: 'export const A = 1;\n' },
    { case: "a default export, the doc rules' to judge", code: 'export default [];\n' },
    { case: 'code that declares nothing', code: 'console.log(1);\n' }
  ])('accepts $case', ({ code }) => {
    expect(declarationProblems(code)).toEqual([]);
  });

  test.each([
    { case: 'a variable with no comment', code: 'const A = 1;\n', line: 3, name: 'A' },
    { case: 'a function with no comment', code: 'function f() {}\n', line: 3, name: 'f' },
    { case: 'a class with no comment', code: 'class C {}\n', line: 3, name: 'C' },
    { case: 'a type with no comment', code: 'type T = 1;\n', line: 3, name: 'T' },
    { case: 'an interface with no comment', code: 'interface I {}\n', line: 3, name: 'I' },
    { case: 'an enum with no comment', code: 'enum E {\n  A\n}\n', line: 3, name: 'E' },
    { case: 'a namespace with no comment', code: 'namespace N {}\n', line: 3, name: 'N' },
    {
      case: 'a destructured variable with no comment',
      code: 'const { a } = { a: 1 };\n',
      line: 3,
      name: 'it'
    },
    {
      case: 'a declaration a blank line below its comment',
      code: '// A\n\nconst A = 1;\n',
      line: 5,
      name: 'A'
    },
    {
      case: 'a declaration below a trailing comment',
      code: 'console.log(1); // a note\nconst A = 1;\n',
      line: 4,
      name: 'A'
    },
    {
      case: 'a declaration below a directive alone',
      code: '// eslint-disable-next-line prefer-const -- a reason\nlet A = 1;\n',
      line: 4,
      name: 'A'
    },
    {
      case: 'a declaration below a block directive alone',
      code: '/* eslint-disable-next-line prefer-const -- a reason */\nlet A = 1;\n',
      line: 4,
      name: 'A'
    },
    {
      case: "an overloaded function's signatures with no comment",
      code: 'function f(a: string): string;\nfunction f(a: unknown) {\n  return a;\n}\n',
      line: 3,
      name: 'f'
    }
  ])('refuses $case', ({ code, line, name }) => {
    expect(declarationProblems(code)).toEqual([
      {
        line,
        message: `Every declaration has a comment right above it: say what ${name} is for (AGENTS.md, Conventions).`
      }
    ]);
  });
});
