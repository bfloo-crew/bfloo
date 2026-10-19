// The rule that holds a package's area table: each file of `src/` belongs to one area, and each
// area imports only the areas and the modules its row lists, through their doors

import type { Rule } from 'eslint';
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';

import { isTypeOnly } from './syntax.ts';

/** What {@link areaImports} is told: the package's areas and what each may import. */
export interface AreaOptions {
  /** The package's `src/` folder, as an absolute path: every area is a path inside it. */
  root: string;
  /**
   * Each area, by its path from `root` (a folder such as `program`, or a file such as `main.ts`),
   * with the areas it may import. An area always imports its own files.
   */
  areas: Record<string, string[]>;
  /** Areas whose folders never import each other, such as `commands`: each command is its own. */
  separate?: string[];
  /**
   * Each module a runtime import may name (`node:fs`, `pg`), with the areas that may; a module
   * left out may be imported by none. `import type` is free of this table.
   */
  modules: Record<string, string[]>;
}

// Where every message sends a person who wants to know why
const WHY = '(docs/architecture.md)';

// A path inside `root`, written with `/` whatever the system, so it compares with the table's keys:
// `''` for `root` itself, undefined for a path outside it
function insideRoot(root: string, path: string): string | undefined {
  // Outside when the way there climbs out of `root`, or is another drive altogether
  const inside = relative(root, path);
  const outside = inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside);
  return outside ? undefined : inside.split(sep).join('/');
}

// The area a path inside `root` belongs to: the most specific key that is the path itself or one
// of its folders, as `commands/shared` would hold `commands/shared/targets.ts` beside `commands`
function areaOf(areas: readonly string[], path: string): string | undefined {
  return areas
    .filter((area) => path === area || path.startsWith(`${area}/`))
    .sort((a, b) => b.length - a.length)[0];
}

// The folder of an area's that a path sits in, such as `env` for `commands/env/command.ts`;
// undefined for a file at the area's own level
function subfolderOf(area: string, path: string): string | undefined {
  const parts = path.slice(area.length + 1).split('/');
  return parts.length > 1 ? parts[0] : undefined;
}

// The module an import names, without its subpath: `node:fs` for `node:fs/promises`, `@a/b` for
// `@a/b/c`, `yaml` for `yaml/x`
function moduleOf(source: string): string {
  const parts = source.split('/');
  return source.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? source);
}

// The file a path names, read as Bun reads one written without its extension: a folder area, or
// `root` itself, by its `index.ts`, and any other path as a `.ts` file
function fileOf(path: string, areas: readonly string[]): string {
  // 1. Written with its extension: the file itself
  if (extname(path) !== '') {
    return path;
  }

  // 2. `root` itself: its door
  if (path === '') {
    return 'index.ts';
  }

  // 3. A folder area by its door; anything else as a `.ts` file
  return areas.includes(path) ? `${path}/index.ts` : `${path}.ts`;
}

// The table, checked as it loads: a mistake in it would otherwise switch the checking off with no
// word said, as a key with a trailing `/` matches no file
function readTable(table: AreaOptions | undefined): AreaOptions {
  // 1. Its being there at all: ESLint checks options against `meta.schema` only when some are given
  if (table === undefined || !isAbsolute(table.root)) {
    throw new Error(
      'bfloo/area-imports needs its table: an absolute `root`, the `areas` and the `modules` (areas() builds it).'
    );
  }

  // 2. Each name it uses: its keys, and every area its rows, its modules and `separate` mention
  const areas = Object.keys(table.areas);
  const mentioned = [
    ...Object.values(table.areas).flat(),
    ...Object.values(table.modules).flat(),
    ...(table.separate ?? [])
  ];

  // 3. A key that isn't a plain path from `root`, or an area mentioned but not listed, refused
  const badKey = areas.find((area) => area.endsWith('/') || area.startsWith('.') || area === '');
  const unlisted = mentioned.find((area) => !areas.includes(area));
  if (badKey !== undefined || unlisted !== undefined) {
    throw new Error(
      `bfloo/area-imports: ${
        badKey === undefined
          ? `'${unlisted}' is mentioned in the table but isn't one of its areas`
          : `the area '${badKey}' is no plain path from root`
      }.`
    );
  }
  return table;
}

/**
 * The rule `bfloo/area-imports`: every file of a package's `src/` belongs to an area of the table
 * it is given ({@link AreaOptions}), and every import, `export … from`, `import x = require(…)`,
 * literal `import()` and `import('…')` type keeps to that table.
 *
 * | Reported                  | When                                                      |
 * | ------------------------- | --------------------------------------------------------- |
 * | A file in no area         | Its path matches no area of the table                     |
 * | An area not on the row    | It imports an area its row doesn't list                   |
 * | Past a door               | It reaches into a folder area, not through its `index.ts` |
 * | Its own door              | It imports its own area's `index.ts`                      |
 * | Separate folders          | Two folders of a `separate` area import each other        |
 * | A module not in the table | A runtime import names a module the table leaves out      |
 * | A module not on the row   | A runtime import names a module its row doesn't list      |
 * | Out of `src/`             | A relative or absolute import leaves `root`               |
 *
 * A new area or a new module is a decision, made in the table. Types keep to the areas and the
 * doors, and are free of the modules. An `import()` of a path worked out at runtime is beyond it.
 * Each message names `docs/architecture.md`, where the table is explained.
 *
 * @throws {Error} As the rule loads, when its table is missing, its `root` isn't absolute, a key
 * isn't a plain path from `root`, or a row names an area the table doesn't list.
 */
export const areaImports: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: { description: 'Holds each file of src/ to its area, and its imports to the table' },
    schema: [
      {
        type: 'object',
        properties: {
          root: { type: 'string' },
          areas: {
            type: 'object',
            additionalProperties: { type: 'array', items: { type: 'string' } }
          },
          separate: { type: 'array', items: { type: 'string' } },
          modules: {
            type: 'object',
            additionalProperties: { type: 'array', items: { type: 'string' } }
          }
        },
        required: ['root', 'areas', 'modules'],
        additionalProperties: false
      }
    ],
    messages: {
      noArea: `{{file}} belongs to no area: add one to the table, as a new area is a decision ${WHY}.`,
      notOnRow: `{{importer}} may not import {{target}}: its row in the table doesn't list it ${WHY}.`,
      pastDoor: `Import {{target}} through its door, {{door}} ${WHY}.`,
      ownDoor: `A file of {{area}} imports its neighbours directly, never its own door ${WHY}.`,
      separate: `{{importer}} and {{target}} are separate: they share code through an area, never each other ${WHY}.`,
      unlistedModule: `{{module}} isn't in the table of modules: a new module is a decision ${WHY}.`,
      moduleNotOnRow: `{{area}} may not import {{module}} at runtime; \`import type\` may ${WHY}.`,
      outOfRoot: `{{source}} leaves src/ ${WHY}.`
    }
  },

  create(context) {
    // The table, whose shape ESLint has checked against `meta.schema` when it was given, as maps,
    // so a name such as `constructor` is never read from an object's prototype
    const table = readTable(context.options[0]);
    const areas = Object.keys(table.areas);
    const rows = new Map(Object.entries(table.areas));
    const modules = new Map(Object.entries(table.modules));
    const separate = new Set(table.separate ?? []);

    // 1. The file's place: a file outside `root` is no business of this rule, one inside belongs to
    // an area or is reported once. Relative names (as the specs give) are read from ESLint's cwd
    const filename = resolve(context.cwd, context.filename);
    const file = insideRoot(table.root, filename);
    if (file === undefined || file === '') {
      return {};
    }
    const area = areaOf(areas, file);
    if (area === undefined) {
      return {
        Program(node) {
          context.report({ node, messageId: 'noArea', data: { file } });
        }
      };
    }

    // 2. One import, by what it names and whether it brings types alone
    const check = (node: Rule.Node, source: string, types: boolean) => {
      // 2a. A module: free when only its types are imported, else in the table and on this row
      if (!source.startsWith('.') && !source.startsWith('/')) {
        const moduleName = moduleOf(source);
        const allowed = modules.get(moduleName);
        if (types) {
          return;
        }
        if (allowed === undefined) {
          context.report({ node, messageId: 'unlistedModule', data: { module: moduleName } });
        } else if (!allowed.includes(area)) {
          context.report({ node, messageId: 'moduleNotOnRow', data: { area, module: moduleName } });
        }
        return;
      }

      // 2b. A path: inside `root`, read as the file it names; a file in no area is reported where
      // it is, not here
      const inside = insideRoot(table.root, resolve(dirname(filename), source));
      if (inside === undefined) {
        context.report({ node, messageId: 'outOfRoot', data: { source } });
        return;
      }
      const target = fileOf(inside, areas);
      const targetArea = areaOf(areas, target);
      if (targetArea === undefined) {
        return;
      }

      // 2c. Within the area: never its own door, and never across the folders of a separate area
      if (targetArea === area) {
        if (target === `${area}/index.ts`) {
          context.report({ node, messageId: 'ownDoor', data: { area } });
          return;
        }
        const from = subfolderOf(area, file);
        const to = subfolderOf(area, target);
        if (separate.has(area) && from !== undefined && to !== undefined && from !== to) {
          context.report({
            node,
            messageId: 'separate',
            data: { importer: `${area}/${from}`, target: `${area}/${to}` }
          });
        }
        return;
      }

      // 2d. Another area: on this area's row, and reached through its door when it is a folder
      if (!(rows.get(area) ?? []).includes(targetArea)) {
        context.report({
          node,
          messageId: 'notOnRow',
          data: { importer: area, target: targetArea }
        });
        return;
      }
      const door = `${targetArea}/index.ts`;
      if (target !== targetArea && target !== door) {
        context.report({ node, messageId: 'pastDoor', data: { target: targetArea, door } });
      }
    };

    // 3. Every form that names another file or module, each with whether it brings types alone
    return {
      ImportDeclaration(node) {
        check(node, String(node.source.value), isTypeOnly(node));
      },
      ExportNamedDeclaration(node) {
        if (node.source) {
          check(node, String(node.source.value), isTypeOnly(node));
        }
      },
      ExportAllDeclaration(node) {
        check(node, String(node.source.value), isTypeOnly(node));
      },
      // `import('…')` written plainly or as a template with nothing worked out in it
      ImportExpression(node) {
        const { source } = node;
        if (source.type === 'Literal' && typeof source.value === 'string') {
          check(node, source.value, false);
        } else if (source.type === 'TemplateLiteral' && source.expressions.length === 0) {
          check(node, source.quasis[0]?.value.cooked ?? '', false);
        }
      },
      // TypeScript's own forms: `import x = require('…')`, and a type written `import('…').X`
      TSImportEqualsDeclaration(node: Rule.Node) {
        const reference = 'moduleReference' in node ? node.moduleReference : undefined;
        const expression =
          typeof reference === 'object' && reference !== null && 'expression' in reference
            ? reference.expression
            : undefined;
        if (typeof expression === 'object' && expression !== null && 'value' in expression) {
          check(node, String(expression.value), isTypeOnly(node));
        }
      },
      TSImportType(node: Rule.Node) {
        // Its `source`, the string itself; typescript-eslint's older `argument` warns when read
        // (as of 8.71.1)
        const source = 'source' in node ? node.source : undefined;
        if (typeof source === 'object' && source !== null && 'value' in source) {
          check(node, String(source.value), true);
        }
      }
    };
  }
};
