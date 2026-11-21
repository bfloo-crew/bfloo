// The rule that holds the names under a package's `src/`: kebab-case folders and files, no name
// that says nothing of what it holds, and `lib` and `utils` only where they mean what they mean

import type { Rule } from 'eslint';
import { relative, resolve, sep } from 'node:path';

// Where every message sends a person who wants to know why
const WHY = '(AGENTS.md, Conventions)';

// A folder's or a file's name: lowercase words of letters and digits, the first starting with a
// letter, joined by single `-`
const KEBAB_CASE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

// The names that say nothing of what a folder or a file holds
const BANNED = new Set(['helpers', 'misc', 'common', 'shared', 'core']);

// What a file's name ends with beyond its stem: the four kinds of spec, a fixtures file, a
// declaration file and the extensions ESLint lints, longest first so `.unit.spec.ts` is taken whole
const SUFFIXES = [
  '.integration.spec.ts',
  '.docker.spec.ts',
  '.binary.spec.ts',
  '.unit.spec.ts',
  '.fixtures.ts',
  '.d.ts',
  '.ts',
  '.mts',
  '.cts',
  '.tsx',
  '.js',
  '.mjs',
  '.cjs',
  '.jsx'
].sort((a, b) => b.length - a.length);

// A spec named any other way (`a.spec.ts`, `a_spec.ts`, `a.e2e.spec.ts`, `a.unit.test.ts`)
const OTHER_SPEC = /[._](spec|test)\./;

// A file's stem: its name without the suffix it ends with. A spec named another way has none: the
// spec-name rule of `specConfig` reports its name, which then gets one problem, not two
function stemOf(name: string): string | undefined {
  const suffix = SUFFIXES.find((ending) => name.endsWith(ending));
  const stem = suffix === undefined ? name : name.slice(0, -suffix.length);
  return OTHER_SPEC.test(`${stem}.`) ? undefined : stem;
}

/**
 * The rule `bfloo/file-names`: every folder under a package's `src/`, and every file's stem (its
 * name before `.unit.spec.ts`, `.integration.spec.ts`, `.docker.spec.ts`, `.binary.spec.ts`,
 * `.fixtures.ts`, `.d.ts` or its extension), is kebab-case.
 *
 * | Reported          | When                                                                |
 * | ----------------- | ------------------------------------------------------------------- |
 * | Not kebab-case    | Capitals, `_`, a leading digit or `-`, or a doubled or trailing `-` |
 * | Says nothing      | `helpers`, `misc`, `common`, `shared` or `core`                     |
 * | `lib` elsewhere   | `lib` as anything but the folder `src/lib`                          |
 * | `utils` elsewhere | `utils` as anything but the folder `src/lib/utils`                  |
 *
 * A spec named another way (`a.spec.ts`) keeps its stem unchecked: the spec-name rule of
 * `specConfig` says what its name should be. Each message names AGENTS.md's conventions.
 */
export const fileNames: Rule.RuleModule = {
  meta: {
    type: 'suggestion',
    docs: { description: "Holds the names of src/'s folders and files" },
    schema: [],
    messages: {
      kebab: `{{name}} isn't kebab-case: lowercase letters and digits, starting with a letter, words joined by \`-\` ${WHY}.`,
      banned: `{{name}} says nothing of what it holds: name it for its one topic ${WHY}.`,
      lib: `Only src/lib is named lib: the code that knows nothing of the product ${WHY}.`,
      utils: `Only src/lib/utils is named utils: the small helpers ${WHY}.`
    }
  },

  create(context) {
    return {
      Program(node) {
        // 1. The names from the first `src` folder down, read from ESLint's cwd, as the specs give
        // relative paths; a file outside any `src/` has none to check
        const parts = relative(context.cwd, resolve(context.cwd, context.filename)).split(sep);
        const src = parts.indexOf('src');
        if (src === -1) {
          return;
        }
        const folders = parts.slice(src + 1, -1);
        const file = parts.at(-1) ?? '';

        // 2. Each folder, by its depth under `src/`, then the file's stem
        const names = [
          ...folders.map((name, depth) => ({ name, depth, folder: true })),
          { name: stemOf(file), depth: folders.length, folder: false }
        ];

        // 3. The first problem each name has, of its case, its meaning and its place
        for (const { name, depth, folder } of names) {
          if (name === undefined) {
            continue;
          }
          // `lib` is the folder right under `src/`, and `utils` the folder right under `src/lib`
          const isLib = folder && depth === 0;
          const isUtils = folder && depth === 1 && folders[0] === 'lib';
          if (!KEBAB_CASE.test(name)) {
            context.report({ node, messageId: 'kebab', data: { name } });
          } else if (BANNED.has(name)) {
            context.report({ node, messageId: 'banned', data: { name } });
          } else if (name === 'lib' && !isLib) {
            context.report({ node, messageId: 'lib' });
          } else if (name === 'utils' && !isUtils) {
            context.report({ node, messageId: 'utils' });
          }
        }
      }
    };
  }
};
