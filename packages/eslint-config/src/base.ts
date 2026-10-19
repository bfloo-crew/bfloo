// The flat config every package's lint starts from: the recommended rules, this repository's own,
// and each guide lint holds, as one list

import { rules as commentRules } from '@eslint-community/eslint-plugin-eslint-comments';
import js from '@eslint/js';
import type { Linter } from 'eslint';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import ts from 'typescript-eslint';

// Explicit extension: this is resolved by Node, which does not guess extensions the way a
// bundler does.
import { commentConfig } from './comments.ts';
import { docCommentConfig } from './doc-comments.ts';
import { exitCodeBoundary } from './entry-points.ts';
import { importOrder } from './imports.ts';
import { bflooPlugin } from './rules/registry.ts';
import { specConfig } from './specs.ts';
import { testOnlyBoundary } from './test-only.ts';

// `prettier` comes after the presets so it can switch off the rules Prettier already decides
const sharedConfig: Linter.Config[] = [
  {
    ignores: ['**/node_modules/**', '**/dist/**', '**/coverage/**', '**/*.bak']
  },
  js.configs.recommended,
  ...ts.configs.recommended,
  prettier,
  {
    // A disable comment that silences nothing fails (the commit hook's `--fix` removes it), so none
    // outlives what it excused
    linterOptions: {
      reportUnusedDisableDirectives: 'error'
    },
    languageOptions: {
      globals: { ...globals.node }
    },
    // This repository's own rules, registered here once for every config that turns one on
    plugins: {
      '@eslint-community/eslint-comments': { rules: commentRules },
      bfloo: bflooPlugin
    },
    rules: {
      // Each disable comment says why it is there, after `--`
      '@eslint-community/eslint-comments/require-description': [
        'error',
        { ignore: ['eslint-enable'] }
      ],
      // No type assertions: narrow `unknown` at runtime instead (AGENTS.md). `as const` and
      // `satisfies` assert nothing, and stay
      '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
      '@typescript-eslint/no-non-null-assertion': 'error',
      // `@ts-expect-error` silences the type check as an assertion does
      '@typescript-eslint/ban-ts-comment': ['error', { 'ts-expect-error': true }],
      // TypeScript resolves globals and imports itself, so ESLint's copy only produces noise
      'no-undef': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_'
        }
      ]
    }
  },
  docCommentConfig,
  importOrder,
  exitCodeBoundary,
  // The names of folders and files under every package's src/, specs and test tooling included,
  // and its role files (index.ts, registry.ts, types.ts, constants.ts) kept to their roles
  { files: ['**/src/**'], rules: { 'bfloo/file-names': 'error', 'bfloo/role-files': 'error' } },
  ...specConfig
];

/**
 * The flat config every package shares: the recommended JavaScript and TypeScript rules, this
 * repository's own (no type assertions, no non-null `!`, a reason on every disable comment), the
 * doc-comment guide ({@link docCommentConfig}), the order of imports ({@link importOrder}), the
 * testing guides for specs ({@link specConfig}), the exit code set only by an entry point
 * ({@link exitCodeBoundary}), and test-only imports kept out of each package's own code
 * ({@link testOnlyBoundary}). It registers the `bfloo` plugin ({@link bflooPlugin}) and turns on
 * `bfloo/file-names`, `bfloo/role-files` and the comment standard's two rules
 * ({@link commentConfig}); a package turns on `bfloo/area-imports` with its own table (`areas`).
 */
export const baseConfig: Linter.Config[] = [...sharedConfig, testOnlyBoundary, commentConfig];

/**
 * {@link baseConfig} without the comment standard's rules: for the specs that lint a snippet whole,
 * which carries no overview or declaration comments unless its test is about them.
 */
export const codeConfig: Linter.Config[] = [...sharedConfig, testOnlyBoundary];
