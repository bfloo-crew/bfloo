// The rule that keeps the role files to their roles: an `index.ts` is a door or a registry, a
// `types.ts` holds types and a `constants.ts` holds constants, so a reader knows what each holds
// before opening it

import type { Rule } from 'eslint';
import { basename } from 'node:path';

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
 * | File           | Holds                                                                   |
 * | -------------- | ----------------------------------------------------------------------- |
 * | `index.ts`     | A door (named re-exports) or a registry (imports, one exported `const`) |
 * | `types.ts`     | Type aliases and interfaces, and `import type`                          |
 * | `constants.ts` | `const` declarations, and imports                                       |
 *
 * A door names each thing it re-exports from another file (`export { a } from './a.ts'`):
 * `export *` and `export * as` are refused. A registry declares one table, and a second is refused.
 * Each message names `docs/architecture.md`, where the roles are explained.
 */
export const roleFiles: Rule.RuleModule = {
  meta: {
    type: 'suggestion',
    docs: { description: 'Holds index.ts, types.ts and constants.ts to their roles' },
    schema: [],
    messages: {
      door: `An index.ts holds named re-exports only, or imports and one exported const ${WHY}.`,
      everything: `A door names each thing it re-exports: \`export *\` hides its surface ${WHY}.`,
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

        // An index.ts
        if (name === 'index.ts') {
          // 1. `export *` and `export * as`, refused whatever else the file holds
          for (const { node } of statements.filter(({ type }) => type === 'ExportAllDeclaration')) {
            context.report({ node, messageId: 'everything' });
          }
          const rest = statements.filter(({ type }) => type !== 'ExportAllDeclaration');

          // 2. A door, as soon as it re-exports anything: then everything else in it is stray
          if (rest.some(({ reExport }) => reExport)) {
            for (const { node } of rest.filter(({ reExport }) => !reExport)) {
              context.report({ node, messageId: 'door' });
            }
            return;
          }

          // 3. A registry: imports, and exported `const` tables, of which the first is its table;
          // anything else is stray
          const tables = rest.filter(
            ({ type, declares, isConst }) =>
              type === 'ExportNamedDeclaration' && declares !== undefined && isConst
          );
          for (const { node } of tables.slice(1)) {
            context.report({ node, messageId: 'secondTable' });
          }
          for (const { node } of rest.filter(
            (statement) => statement.type !== 'ImportDeclaration' && !tables.includes(statement)
          )) {
            context.report({ node, messageId: 'door' });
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
