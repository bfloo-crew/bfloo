// The rule that keeps the role files to their roles: an `index.ts` is only a package's entry, a
// `registry.ts` declares one table, a `types.ts` holds types and a `constants.ts` holds constants,
// so a reader knows what each holds before opening it, and no barrel gathers an area's files

import type { Rule } from 'eslint';
import { basename, relative, resolve, sep } from 'node:path';

import { isTypeOnly, type TopLevel } from './syntax.ts';

// Where every message sends a person who wants to know why
const WHY = '(docs/architecture.md)';

// One top-level statement, read for what the roles ask: the node, for a report; its ESTree type, a
// TypeScript one included (`TSTypeAliasDeclaration`); what an export declares, if it declares
// something; whether it is a re-export from another file; and whether it declares a `const`
type Statement = {
  node: TopLevel;
  type: string;
  declares?: string;
  reExport: boolean;
  isConst: boolean;
};

// A top-level node as a `Statement`, its types read as plain strings, so TypeScript's own node
// types compare with ESTree's
function statementOf(node: TopLevel): Statement {
  // What it is, and what it declares when it is an export with a declaration
  const type: string = node.type;
  const declaration =
    'declaration' in node && typeof node.declaration === 'object' && node.declaration !== null
      ? node.declaration
      : undefined;
  const declares =
    declaration !== undefined && 'type' in declaration && typeof declaration.type === 'string'
      ? declaration.type
      : undefined;

  // Whether it exports from another file (an import names one too, and is no re-export), and
  // whether what it declares is a `const`
  const reExport =
    type === 'ExportNamedDeclaration' &&
    'source' in node &&
    node.source !== null &&
    node.source !== undefined;
  const declared = declaration ?? node;
  const isConst = 'kind' in declared && declared.kind === 'const';
  return { node, type, ...(declares === undefined ? {} : { declares }), reExport, isConst };
}

// The kinds a `types.ts` declares
const TYPE_DECLARATIONS = new Set(['TSTypeAliasDeclaration', 'TSInterfaceDeclaration']);

/**
 * The rule `bfloo/role-files`: the files named for a role hold that role alone.
 *
 * | File           | Holds                                                               |
 * | -------------- | ------------------------------------------------------------------- |
 * | `index.ts`     | Only directly in `src/`: the package's entry, named re-exports only |
 * | `registry.ts`  | Imports, and exactly one exported `const`: the table it declares    |
 * | `types.ts`     | Type aliases and interfaces, and `import type`                      |
 * | `constants.ts` | `const` declarations, and imports                                   |
 *
 * An `index.ts` anywhere else, a folder below `src/` that is itself named `src` included, is a
 * barrel, refused: an import names the file that declares what it needs. A package's entry names
 * each thing it re-exports (`export { a } from './a.ts'`): `export *`, `export type *` and
 * `export * as` are refused. A registry declares one table: none, or a second, is refused.
 * Each message names `docs/architecture.md`, where the roles are explained.
 */
export const roleFiles: Rule.RuleModule = {
  meta: {
    type: 'suggestion',
    docs: { description: 'Holds index.ts, registry.ts, types.ts and constants.ts to their roles' },
    schema: [],
    messages: {
      barrel: `No barrels: import from the file that declares what you need; an index.ts is only a package's entry, directly in src/ ${WHY}.`,
      entry: `A package's entry holds named re-exports only ${WHY}.`,
      everything: `An entry names each thing it re-exports: \`export *\` hides its surface ${WHY}.`,
      registry: `A registry.ts holds imports and one exported const ${WHY}.`,
      noTable: `A registry.ts declares its table: one exported const ${WHY}.`,
      secondTable: `A registry declares one table: this one goes in a file of its own ${WHY}.`,
      types: `A types.ts holds types alone: move this beside the code that uses it ${WHY}.`,
      typesImport: `A types.ts imports types alone: write \`import type\` ${WHY}.`,
      constants: `A constants.ts holds const values alone: move this beside the code that uses it ${WHY}.`
    }
  },

  create(context) {
    const name = basename(context.filename);
    return {
      Program(program) {
        const statements = program.body.map((node) => statementOf(node));

        // An index.ts: a barrel anywhere but directly in the first `src` folder of its path, where
        // it is the package's entry; the path is read from ESLint's cwd, as the specs give
        // relative paths (as `file-names` reads it)
        if (name === 'index.ts') {
          // 1. Anywhere else, the file itself is refused
          const parts = relative(context.cwd, resolve(context.cwd, context.filename)).split(sep);
          if (parts.indexOf('src') !== parts.length - 2) {
            context.report({ node: program, messageId: 'barrel' });
            return;
          }

          // 2. `export *`, `export type *` and `export * as`, refused whatever else the entry holds
          for (const { node } of statements.filter(({ type }) => type === 'ExportAllDeclaration')) {
            context.report({ node, messageId: 'everything' });
          }

          // 3. Named re-exports only: anything else in it is stray
          for (const { node } of statements.filter(
            ({ type, reExport }) => type !== 'ExportAllDeclaration' && !reExport
          )) {
            context.report({ node, messageId: 'entry' });
          }
        }

        // A registry.ts: imports, and its table, one exported `const`
        if (name === 'registry.ts') {
          // 1. Its tables: none is refused on the file, and past the first, each in its place
          const tables = statements.filter(
            ({ type, declares, isConst }) =>
              type === 'ExportNamedDeclaration' && declares !== undefined && isConst
          );
          if (tables.length === 0) {
            context.report({ node: program, messageId: 'noTable' });
          }
          for (const { node } of tables.slice(1)) {
            context.report({ node, messageId: 'secondTable' });
          }

          // 2. Anything else but imports is stray
          for (const { node } of statements.filter(
            (statement) => statement.type !== 'ImportDeclaration' && !tables.includes(statement)
          )) {
            context.report({ node, messageId: 'registry' });
          }
        }

        // A types.ts: type declarations, exported or not, and imports of types alone
        if (name === 'types.ts') {
          for (const { node, type, declares } of statements) {
            if (type === 'ImportDeclaration' && !isTypeOnly(node)) {
              context.report({ node, messageId: 'typesImport' });
            } else if (type !== 'ImportDeclaration' && !TYPE_DECLARATIONS.has(declares ?? type)) {
              context.report({ node, messageId: 'types' });
            }
          }
        }

        // A constants.ts: const declarations, exported or not, and imports
        if (name === 'constants.ts') {
          const stray = statements.filter(
            ({ type, declares, isConst }) =>
              type !== 'ImportDeclaration' &&
              !((declares ?? type) === 'VariableDeclaration' && isConst)
          );
          for (const { node } of stray) {
            context.report({ node, messageId: 'constants' });
          }
        }
      }
    };
  }
};
