// What the rules read from a file's syntax the same way: a top-level statement, whether an import
// or export brings types alone, and whether a comment is an ESLint directive

import type { AST } from 'eslint';

/** One statement of a file's top level, as ESLint's syntax tree holds it. */
export type TopLevel = AST.Program['body'][number];

// A `//` comment ESLint reads as a directive: `eslint-disable…`, `eslint-enable…`, `eslint-env`
const LINE_DIRECTIVE = /^\s*eslint-(disable|enable|env)\b/;

// A `/* */` comment ESLint reads as a directive: those, and `eslint`, `global(s)` and `exported`
const BLOCK_DIRECTIVE = /^\s*(eslint-(disable|enable|env)\b|eslint\s|globals?\s|exported\s)/;

/**
 * Says whether a comment is an ESLint directive, which tells the linter something and a reader
 * nothing, as ESLint itself reads one: `// eslint-disable-next-line …`, `/* global x *\/`. A
 * comment that only begins with such a word (`// global state, set once`) is prose.
 *
 * @param comment - The comment, as ESLint's syntax tree holds it.
 * @returns `true` for a directive.
 */
export function isDirective(comment: { type: string; value: string }): boolean {
  return comment.type === 'Line'
    ? LINE_DIRECTIVE.test(comment.value)
    : comment.type === 'Block' && BLOCK_DIRECTIVE.test(comment.value);
}

// Whether a node of the tree, or one of its names, is marked as types alone
const markedType = (node: unknown): boolean =>
  typeof node === 'object' &&
  node !== null &&
  (('importKind' in node && node.importKind === 'type') ||
    ('exportKind' in node && node.exportKind === 'type'));

/**
 * Says whether an import or export brings types alone: `import type`, `export type`, or every name
 * in it marked `type` (`import { type A }`). One with no names (`import './a.ts'`) runs the module,
 * so it is no import of types.
 *
 * @param node - The import or export, as ESLint's syntax tree holds it.
 * @returns `true` when nothing it brings exists at runtime.
 */
export function isTypeOnly(node: object): boolean {
  // The whole statement marked `type`
  if (markedType(node)) {
    return true;
  }
  // Else each of its names, and at least one of them
  const names: unknown[] =
    'specifiers' in node && Array.isArray(node.specifiers) ? node.specifiers : [];
  return names.length > 0 && names.every(markedType);
}
