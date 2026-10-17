// Packages
import { rules as commentRules } from '@eslint-community/eslint-plugin-eslint-comments';
import js from '@eslint/js';
import type { Linter } from 'eslint';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import ts from 'typescript-eslint';

// Project
// Explicit extension: this is resolved by Node, which does not guess extensions the way a
// bundler does.
import { docCommentConfig } from './doc-comments.ts';
import { SPEC_FILES, testOnlyBoundary } from './test-only.ts';

const ONLY_MESSAGE = 'A .only left in a spec skips the rest of its file.';

// A `.only` left in a spec runs that test alone and skips the rest of its file without a word;
// bun test refuses one only when `CI` is set (Bun 1.4.3, as of 2026-10-16). Matched on any object,
// since Bun focuses chained forms too (`test.each(rows).only`, `describe.concurrent.only`) and an
// import can be renamed. Specs are outside the configs in test-only.ts that also set
// `no-restricted-syntax` (testOnlyBoundary and testToolingConfig), so none replaces another's
// options
const specConfig: Linter.Config = {
  files: SPEC_FILES,
  rules: {
    'no-restricted-syntax': [
      'error',
      { selector: 'MemberExpression[computed=false][property.name="only"]', message: ONLY_MESSAGE },
      { selector: 'MemberExpression[computed=true][property.value="only"]', message: ONLY_MESSAGE },
      { selector: 'ObjectPattern > Property[key.name="only"]', message: ONLY_MESSAGE }
    ]
  }
};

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
    plugins: {
      '@eslint-community/eslint-comments': { rules: commentRules }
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
  specConfig
];

/**
 * The flat config every package shares: the recommended JavaScript and TypeScript rules, this
 * repository's own (no type assertions, no non-null `!`, a reason on every disable comment, no
 * `.only` left in a spec), the doc-comment guide ({@link docCommentConfig}), and test-only imports
 * kept out of each package's own code ({@link testOnlyBoundary}).
 */
export const baseConfig: Linter.Config[] = [...sharedConfig, testOnlyBoundary];
