// Development only: reads the text of PostgreSQL's two node headers, `primnodes.h` and
// `parsenodes.h`, into each node struct's fields as the text form writes them, and writes the
// fixtures file `src/lib/node-tree/header-fields.fixtures.ts` from them. Pure: no file is read
// here, so `src/test/header-structs.unit.spec.ts` holds it with small snippets. The script that
// reads the files and prints is `node-fields-from-headers.ts`, which says how a major is added

/** One field of a struct as a header declares it. */
export interface DeclaredField {
  /** The field's name. */
  name: string;
  /** The C type as written, its blanks tidied: `List *`, `int[3]`. */
  type: string;
  /** What `pg_node_attr(…)` marks the field with, such as `equal_ignore`. */
  attributes: readonly string[];
}

/** What the script knows of one major: where its headers are from, and the nodes in them. */
export interface MajorHeaders {
  /** The major, 15 or later. */
  major: number;
  /** The branch and the commit the headers were fetched at: `REL_16_STABLE c729…`. */
  source: string;
  /** The tag of every node (the struct's name in capitals) with the fields its text form writes. */
  nodes: ReadonlyMap<string, readonly DeclaredField[]>;
}

// The structs of `parsenodes.h` a stored expression holds: a partition bound and the values in a
// range bound. The rest of that header is statements, which no stored expression holds
const PARSE_NODES = ['PartitionBoundSpec', 'PartitionRangeDatum'];

// A struct with its body in braces: `typedef struct Name { … } Name;` or `struct Name { … };`. The
// bodies of the nodes hold no braces of their own
const STRUCT = /(?:typedef\s+)?struct\s+(\w+)\s*\{([^{}]*)\}\s*\w*\s*;/g;

// A node that is another's struct under a name of its own: `typedef OpExpr DistinctExpr;`
const ALIAS = /typedef\s+(\w+)\s+(\w+)\s*;/g;

// An attribute written on a field or a struct: `pg_node_attr(equal_ignore, …)`
const ATTRIBUTES = /pg_node_attr\(([^)]*)\)/g;

// A declaration's type and name, with an array's brackets after it: `List *args`, `int a[3]`
const DECLARATION = /^(.*?)(\w+)((?:\[[^\]]*\])*)$/;

// The line that says where a major's headers are from: `REL_16_STABLE`, a blank, a full commit id
const SOURCE_LINE = /^(REL_(\d+)_STABLE) [0-9a-f]{40}$/;

// A header's text without its comments and its preprocessor lines, which hold nothing a field is
function withoutComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/.*$/gm, ' ')
    .replace(/^\s*#.*$/gm, ' ');
}

// What a declaration's type reads as with its blanks tidied: `List       *` is `List *`
function tidyType(type: string, brackets: string): string {
  return `${type.replace(/\s+/g, ' ').replace(/\s*\*/g, ' *').trim()}${brackets}`;
}

// The field one declaration (the text up to a semicolon) declares, or undefined for no field
function declaredFieldOf(member: string): DeclaredField | undefined {
  // 1. The attributes it is marked with, each one of a comma-separated list
  const attributes = [...member.matchAll(ATTRIBUTES)].flatMap((match) =>
    (match[1] ?? '').split(',').map((attribute) => attribute.trim())
  );

  // 2. What is left of it is a type and a name
  const declaration = member.replace(ATTRIBUTES, ' ').replace(/\s+/g, ' ').trim();
  const parts = DECLARATION.exec(declaration);
  if (parts === null) {
    return undefined;
  }
  return {
    name: parts[2] ?? '',
    type: tidyType(parts[1] ?? '', parts[3] ?? ''),
    attributes
  };
}

// The fields a struct's body declares, in order. The struct's own attributes come before its first
// field, with no semicolon after them, so they are taken off first
function fieldsOf(body: string): DeclaredField[] {
  const members = body.replace(/^\s*pg_node_attr\([^)]*\)/, '');
  return members.split(';').flatMap((member) => {
    const field = declaredFieldOf(member);
    return field === undefined ? [] : [field];
  });
}

/**
 * Reads every struct of a header's text by its name, each with its fields in the order declared,
 * and every alias of one (`typedef OpExpr DistinctExpr;`) with the fields of what it names.
 *
 * Comments and preprocessor lines are left out. A struct is read by its braces, so one with braces
 * inside it (a union) is not found.
 *
 * @param text - The text of a header.
 * @returns The structs and their aliases by name.
 */
export function parseStructs(text: string): Map<string, DeclaredField[]> {
  // 1. The structs written out
  const clean = withoutComments(text);
  const structs = new Map<string, DeclaredField[]>();
  for (const match of clean.matchAll(STRUCT)) {
    structs.set(match[1] ?? '', fieldsOf(match[2] ?? ''));
  }

  // 2. An alias of a struct has its fields; one of anything else (`typedef int Index;`) none
  for (const match of clean.matchAll(ALIAS)) {
    const target = structs.get(match[1] ?? '');
    if (target !== undefined) {
      structs.set(match[2] ?? '', target);
    }
  }
  return structs;
}

/**
 * Keeps the fields the text form of a node writes: not the node's own header (`NodeTag type`,
 * `Expr xpr`), and not a field marked `read_write_ignore` (PostgreSQL 16 on).
 *
 * @param fields - The fields a struct declares.
 * @returns The fields it writes.
 */
export function writtenFields(fields: readonly DeclaredField[]): DeclaredField[] {
  return fields.filter(
    (field) =>
      !(field.type === 'NodeTag' && field.name === 'type') &&
      !(field.type === 'Expr' && field.name === 'xpr') &&
      !field.attributes.includes('read_write_ignore')
  );
}

// Whether a struct is a node: it begins with the header every node has
function isNode(fields: readonly DeclaredField[]): boolean {
  const first = fields[0];
  return first !== undefined && (first.type === 'NodeTag' || first.type === 'Expr');
}

/**
 * Reads the line that says where a major's headers are from.
 *
 * @param text - The text of the folder's `COMMIT` file: `REL_16_STABLE`, a blank, the commit id.
 * @param major - The major the folder is for, which the branch's name must be for too.
 * @returns The line, or why it is not one.
 */
export function readSource(text: string, major: number): { source: string } | { problem: string } {
  const line = text.trim();
  const parts = SOURCE_LINE.exec(line);
  if (parts === null) {
    return {
      problem: `'${line}' is not a branch and a 40-character commit, as REL_16_STABLE c729…`
    };
  }
  if (Number(parts[2]) !== major) {
    return { problem: `'${parts[1] ?? ''}' is the branch of another major than ${major}` };
  }
  return { source: line };
}

/**
 * Reads the nodes a stored expression can be made of from one major's two headers: every struct of
 * `primnodes.h` that begins as a node does (`NodeTag type` or `Expr xpr`), aliases included, and
 * `PartitionBoundSpec` and `PartitionRangeDatum` of `parsenodes.h`.
 *
 * @param primnodes - The text of `primnodes.h`.
 * @param parsenodes - The text of `parsenodes.h`.
 * @returns The nodes by tag, each with the fields its text form writes; or the partition struct
 * the second header lacks.
 */
export function readNodes(
  primnodes: string,
  parsenodes: string
): { nodes: Map<string, DeclaredField[]> } | { problem: string } {
  // 1. Every node of `primnodes.h`
  const nodes = new Map<string, DeclaredField[]>();
  for (const [name, fields] of parseStructs(primnodes)) {
    if (isNode(fields)) {
      nodes.set(name.toUpperCase(), writtenFields(fields));
    }
  }

  // 2. The two nodes of `parsenodes.h` a stored expression holds
  const parsed = parseStructs(parsenodes);
  for (const name of PARSE_NODES) {
    const fields = parsed.get(name);
    if (fields === undefined) {
      return { problem: `parsenodes.h declares no struct ${name}` };
    }
    nodes.set(name.toUpperCase(), writtenFields(fields));
  }
  return { nodes };
}

// The overview of the fixtures file, with where each major's headers are from
function overviewLines(majors: readonly MajorHeaders[]): string[] {
  return [
    '// Test only: the fields and C types that PostgreSQL declares for every node struct of',
    "// `primnodes.h`, and the two partition nodes of `parsenodes.h`, read from each major's headers by",
    '// `scripts/node-fields-from-headers.ts` (fields.unit.spec.ts). Generated from headers fetched by',
    '// hand, which no check regenerates: run the script again when a major changes, never edit it',
    '// by hand. The headers are from:',
    ...majors.map(({ major, source }) => `// - PostgreSQL ${major}: ${source}`),
    ''
  ];
}

// The lines of one major's table: each node's fields as `[name, type]` pairs
function majorLines({ major, nodes }: MajorHeaders): string[] {
  const lines = [`  ${major}: {`];
  for (const [tag, fields] of nodes) {
    const written = fields.map((field) => [field.name, field.type]);
    lines.push(`    ${tag}: ${JSON.stringify(written)},`);
  }
  lines.push('  },');
  return lines;
}

/**
 * Writes the source of `header-fields.fixtures.ts`, before Prettier formats it.
 *
 * @param majors - Each major's headers, in the order the table lists them.
 * @returns The file's text.
 */
export function fixturesSource(majors: readonly MajorHeaders[]): string {
  return [
    ...overviewLines(majors),
    '/** A field a node writes: its name and the C type its header declares for it. */',
    'export type HeaderField = readonly [name: string, type: string];',
    '',
    "/** The branch and commit each major's headers were fetched at, by major. */",
    'export const HEADER_SOURCES: Readonly<Record<number, string>> = {',
    ...majors.map(({ major, source }) => `  ${major}: ${JSON.stringify(source)},`),
    '};',
    '',
    '/**',
    ' * The fields each node writes, by major and then by tag in capitals, in the order the header',
    ' * declares them: `Oid` and `RegProcedure` fields are ids, `AttrNumber` ones attribute numbers.',
    ' * Every node of `primnodes.h`, and the two partition nodes of `parsenodes.h`.',
    ' */',
    'export const HEADER_FIELDS: Readonly<Record<number, Readonly<Record<string, HeaderField[]>>>> = {',
    ...majors.flatMap(majorLines),
    '};',
    ''
  ].join('\n');
}
