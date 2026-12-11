// How scripts/node-fields-from-headers.ts reads PostgreSQL's node headers, with small snippets of
// them: a struct and its alias, a field marked `read_write_ignore`, an array field, a struct
// attribute, comments, and the `Expr xpr` header of an expression node. The spec lives in src/
// because lint refuses a spec anywhere else (docs/testing/README.md, "Where the files live")

import { describe, expect, test } from 'bun:test';

import {
  fixturesSource,
  parseStructs,
  readNodes,
  readSource,
  writtenFields
} from '../../scripts/header-structs.ts';

// A branch and a commit as a folder's `COMMIT` file holds them
const COMMIT = 'REL_16_STABLE c729f5bd30e194db643bc757d8ed501fde9091fd';

// A header's text with every shape the reader meets
const PRIMNODES = `
/* A comment about the struct, with a { brace } and a ; semicolon */
typedef struct OpExpr
{
	Expr		xpr;
	Oid			opno;
	/* the function, which the planner fills in */
	Oid			opfuncid pg_node_attr(equal_ignore_if_zero, query_jumble_ignore);
	List	   *args;	// the arguments
	ParseLoc	location;
} OpExpr;

typedef OpExpr DistinctExpr;

typedef int Index;

typedef struct Alias
{
	pg_node_attr(no_copy_equal)

	NodeTag		type;
	char	   *aliasname;
	int			lengths[3];
	Oid			skipped pg_node_attr(read_write_ignore);
} Alias;

#ifdef SOMETHING
typedef struct Param
{
	Expr		xpr;
	int			paramid;
} Param;
#endif
`;

// The second header, with the two partition nodes and a statement no stored expression holds
const PARSENODES = `
typedef struct PartitionBoundSpec
{
	NodeTag		type;
	char		strategy;
	List	   *listdatums;
} PartitionBoundSpec;

typedef struct PartitionRangeDatum
{
	NodeTag		type;
	int			kind;
	Node	   *value;
} PartitionRangeDatum;

typedef struct SelectStmt
{
	NodeTag		type;
	List	   *targetList;
} SelectStmt;
`;

describe('parseStructs', () => {
  test('reads a struct with its fields in the order written, comments left out', () => {
    const fields = parseStructs(PRIMNODES).get('OpExpr');

    expect(fields?.map((field) => [field.name, field.type])).toEqual([
      ['xpr', 'Expr'],
      ['opno', 'Oid'],
      ['opfuncid', 'Oid'],
      ['args', 'List *'],
      ['location', 'ParseLoc']
    ]);
  });

  test('gives an alias the fields of the struct it names', () => {
    const structs = parseStructs(PRIMNODES);

    expect(structs.get('DistinctExpr')).toEqual(structs.get('OpExpr'));
  });

  test('gives an alias of anything but a struct no fields', () => {
    expect(parseStructs(PRIMNODES).has('Index')).toBe(false);
  });

  test('reads a field’s attributes', () => {
    const fields = parseStructs(PRIMNODES).get('OpExpr');

    expect(fields?.[2]?.attributes).toEqual(['equal_ignore_if_zero', 'query_jumble_ignore']);
  });

  test('keeps an array’s brackets in the field’s type', () => {
    const fields = parseStructs(PRIMNODES).get('Alias');

    expect(fields?.find((field) => field.name === 'lengths')?.type).toBe('int[3]');
  });

  test('takes a struct’s own attribute for no field', () => {
    const fields = parseStructs(PRIMNODES).get('Alias');

    expect(fields?.map((field) => field.name)).toEqual(['type', 'aliasname', 'lengths', 'skipped']);
  });

  test('reads a struct inside a preprocessor block, whose own lines are no field', () => {
    expect(
      parseStructs(PRIMNODES)
        .get('Param')
        ?.map((field) => field.name)
    ).toEqual(['xpr', 'paramid']);
  });
});

describe('writtenFields', () => {
  test('leaves out the header of a node and a field marked read_write_ignore', () => {
    const structs = parseStructs(PRIMNODES);

    expect(writtenFields(structs.get('Alias') ?? []).map((field) => field.name)).toEqual([
      'aliasname',
      'lengths'
    ]);
    expect(writtenFields(structs.get('OpExpr') ?? []).map((field) => field.name)).toEqual([
      'opno',
      'opfuncid',
      'args',
      'location'
    ]);
  });
});

// The tags readNodes finds in the two snippets, or its problem as a one-item list
function tagsRead(): string[] {
  const read = readNodes(PRIMNODES, PARSENODES);
  return 'nodes' in read ? [...read.nodes.keys()] : [read.problem];
}

describe('readNodes', () => {
  test('reads every struct that begins as a node does, aliases included, in capitals', () => {
    expect(tagsRead()).toEqual([
      'OPEXPR',
      'ALIAS',
      'PARAM',
      'DISTINCTEXPR',
      'PARTITIONBOUNDSPEC',
      'PARTITIONRANGEDATUM'
    ]);
  });

  test('leaves a statement of the second header out', () => {
    expect(tagsRead()).not.toContain('SELECTSTMT');
  });

  test('is a problem when the second header lacks a partition node', () => {
    expect(readNodes(PRIMNODES, 'typedef struct Other { NodeTag type; } Other;')).toEqual({
      problem: 'parsenodes.h declares no struct PartitionBoundSpec'
    });
  });
});

describe('readSource', () => {
  test('reads a branch and a full commit, and keeps the line', () => {
    expect(readSource(`${COMMIT}\n`, 16)).toEqual({ source: COMMIT });
  });

  test.each([
    { what: 'a short commit', text: 'REL_16_STABLE c729f5b', major: 16 },
    { what: 'no commit', text: 'REL_16_STABLE', major: 16 },
    { what: 'a branch of another major', text: COMMIT, major: 17 }
  ])('is a problem for $what', ({ text, major }) => {
    expect(readSource(text, major)).toEqual({ problem: expect.any(String) });
  });
});

describe('fixturesSource', () => {
  const nodes = new Map([['OPEXPR', [{ name: 'opno', type: 'Oid', attributes: [] }]]]);
  const source = fixturesSource([{ major: 16, source: COMMIT, nodes }]);

  test('says in its overview which commit each major’s headers are from', () => {
    expect(source).toContain(`// - PostgreSQL 16: ${COMMIT}`);
  });

  test('writes each node’s fields as name and type pairs', () => {
    expect(source).toContain('OPEXPR: [["opno","Oid"]]');
  });

  test('opens with the line that marks a file used by specs only', () => {
    expect(source.startsWith('// Test only:')).toBe(true);
  });
});
