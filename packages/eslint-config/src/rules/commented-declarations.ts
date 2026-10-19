// The rule that every declaration at a file's top level says what it is for: a comment directly
// above it. An exported one is left to the doc-comment rules, which ask for more

import type { AST, Rule, SourceCode } from 'eslint';

import { isDirective, type TopLevel } from './syntax.ts';

// Where every message sends a person who wants to know why
const WHY = '(AGENTS.md, Conventions)';

// The statements that declare something a reader looks up by name, an overloaded function's
// signatures (`TSDeclareFunction`) among them
const DECLARATIONS = new Set([
  'FunctionDeclaration',
  'TSDeclareFunction',
  'ClassDeclaration',
  'VariableDeclaration',
  'TSTypeAliasDeclaration',
  'TSInterfaceDeclaration',
  'TSEnumDeclaration',
  'TSModuleDeclaration'
]);

// The name a declaration is known by, for the message: its identifier, or its first variable's
function nameOf(node: TopLevel): string {
  // A function, a class, a type, an interface, an enum or a namespace
  if ('id' in node && node.id !== null && typeof node.id === 'object' && 'name' in node.id) {
    return String(node.id.name);
  }
  // A variable, unless it is destructured: then it has no one name
  if ('declarations' in node) {
    const [first] = node.declarations;
    if (first !== undefined && first.id.type === 'Identifier') {
      return first.id.name;
    }
  }
  return 'it';
}

// Whether a comment is a trailing one, after code on its own line (`foo(); // note`), which belongs
// to that code and explains nothing below it
function isTrailing(sourceCode: SourceCode, comment: AST.Program['comments'][number]): boolean {
  const before = sourceCode.getTokenBefore(comment);
  return before !== null && before.loc.end.line === comment.loc?.start.line;
}

/**
 * The rule `bfloo/commented-declarations`: every declaration at a file's top level that isn't
 * exported (a function, an overloaded function's first signature, a class, a variable, a type, an
 * interface, an enum, a namespace) has a comment ending on the line right above it, saying what it
 * is for.
 *
 * ESLint directives between that comment and the declaration are passed over, a directive alone is
 * no comment, and neither is a comment trailing code on the line above. Its message names
 * AGENTS.md's conventions, where the comment standard is.
 */
export const commentedDeclarations: Rule.RuleModule = {
  meta: {
    type: 'suggestion',
    docs: { description: 'Asks every declaration not exported for a comment above it' },
    schema: [],
    messages: {
      missing: `Every declaration has a comment right above it: say what {{name}} is for ${WHY}.`
    }
  },

  create(context) {
    const { sourceCode } = context;
    return {
      Program(program) {
        for (const [index, node] of program.body.entries()) {
          // 1. Code that declares nothing (a call, a loop) has nothing to name, and an export is
          // the doc-comment rules' to judge; the type is read as a string, as TypeScript's node
          // types aren't ESTree's
          const type: string = node.type;
          if (!DECLARATIONS.has(type)) {
            continue;
          }

          // 2. An overloaded function is explained once, above its first signature
          const previous = program.body[index - 1];
          const previousType: string | undefined = previous?.type;
          if (
            previous !== undefined &&
            previousType === 'TSDeclareFunction' &&
            nameOf(previous) === nameOf(node)
          ) {
            continue;
          }

          // 3. The comments above it, its directives set apart from those that could explain it:
          // neither a trailing comment nor a shebang does
          const comments = sourceCode.getCommentsBefore(node);
          const directives = comments.filter((comment) => isDirective(comment));
          const explaining = comments.filter(
            (comment) =>
              (comment.type === 'Line' || comment.type === 'Block') &&
              !isDirective(comment) &&
              !isTrailing(sourceCode, comment)
          );

          // 4. The line a comment must end on: the one right above, past every directive that ends
          // on it, however many lines the directive takes
          let line = (node.loc?.start.line ?? 1) - 1;
          let directive = directives.find((comment) => comment.loc?.end.line === line);
          while (directive?.loc) {
            line = directive.loc.start.line - 1;
            directive = directives.find((comment) => comment.loc?.end.line === line);
          }

          // 5. A comment that explains ends there, or the declaration goes unexplained
          if (!explaining.some((comment) => comment.loc?.end.line === line)) {
            context.report({ node, messageId: 'missing', data: { name: nameOf(node) } });
          }
        }
      }
    };
  }
};
