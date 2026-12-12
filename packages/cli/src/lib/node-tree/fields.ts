// What a stored tree's nodes are, per PostgreSQL major: every node an expression kept in a column
// default, a generated column, a check, an index's expressions or predicate, a partition bound or
// a partition key can hold, with each field's kind. A node that cannot be stored (an aggregate, a
// window function, a sublink, a parameter) is not in a table but in the list of nodes left out
// beside it, each with its reason, so a tree that holds one is refused. Every node struct the
// headers declare is in one or the other, never both: `header-fields.fixtures.ts` holds the two to
// the headers they were written from (`fields.unit.spec.ts`)

import type { Catalog, FieldKind, NodeFields, NodeSpec } from './types.ts';

// A parse location: where in the SQL text the node was written, which means nothing for equality
// (PostgreSQL's own `equal()` skips it) and differs between two databases with the same
// definition written another way
const LOCATION: FieldKind = 'ignored';

// How a cast was written, `CoercionForm`: an explicit cast, an implicit one or a function-call
// syntax. It decides how the expression prints, never what it does, and `equal()` skips it
const COERCION_FORM: FieldKind = 'ignored';

// A function id the planner derives from the operator beside it (`opfuncid`, `hashfuncid`,
// `negfuncid`): 0 until something looks it up, and `equal()` skips it when either side has none, so
// the same expression carries 0 or the id by when a tree was last handled
const DERIVED_FUNCTION: FieldKind = 'ignored';

// A variable's syntactic position (`varnosyn`, `varattnosyn`): the range-table entry and column
// it was written against, kept so a rewritten query can print its original names. `equal()` skips
// them, and the variable's `varno` and `varattno` say what it is
const SYNTAX_POSITION: FieldKind = 'ignored';

// A field compared as written: a number, a flag, a name or a letter that stands for a choice
const PLAIN: FieldKind = 'plain';

// A field that holds a node, a list of nodes or NULL
const CHILD: FieldKind = 'child';

// The arguments of a typed row: one for each attribute of the row's type as it was stored, the
// place of a dropped attribute too, so they are read with the type. Its column names stay a
// `child`: PostgreSQL stores them only for the anonymous `record`, whose arguments are all kept
const ROW_ARGUMENTS: FieldKind = 'row-arguments';

// The id of a type (`pg_type`), which most nodes hold
const TYPE: FieldKind = { id: 'type' };

// The id of a collation (`pg_collation`), which most nodes hold beside a type
const COLLATION: FieldKind = { id: 'collation' };

// The id of one operator, as `OpExpr.opno` and `ScalarArrayOpExpr.opno` hold it
const OPERATOR: FieldKind = { id: 'operator' };

// A list of ids of one catalog, as `RowCompareExpr` holds three of them
function idsOf(catalog: Catalog): FieldKind {
  return { ids: catalog };
}

// One node's spec: its fields' kinds in the order they are normalized, and the field that holds its
// result type when it has one
function node(fields: Readonly<Record<string, FieldKind>>, resultType?: string): NodeSpec {
  return {
    fields: new Map(Object.entries(fields)),
    ...(resultType === undefined ? {} : { resultType })
  };
}

// The fields of an operator expression, which `OpExpr`, `DistinctExpr` and `NullIfExpr` share (one
// struct in every header, `typedef OpExpr DistinctExpr;`)
const OPERATOR_EXPRESSION = {
  opno: OPERATOR,
  opfuncid: DERIVED_FUNCTION,
  opresulttype: TYPE,
  opretset: PLAIN,
  opcollid: COLLATION,
  inputcollid: COLLATION,
  args: CHILD,
  location: LOCATION
};

// The variable of PostgreSQL 15, which 16 and 18 add a field to: `varattno` is a column of the
// relation the tree belongs to, as a stored expression can name no other
const VARIABLE_15: Readonly<Record<string, FieldKind>> = {
  varno: PLAIN,
  varattno: 'column',
  vartype: TYPE,
  vartypmod: PLAIN,
  varcollid: COLLATION,
  varlevelsup: PLAIN,
  varnosyn: SYNTAX_POSITION,
  varattnosyn: SYNTAX_POSITION,
  location: LOCATION
};

// The XML expression of PostgreSQL 15, which 16 adds `indent` to
const XML_EXPRESSION_15: Readonly<Record<string, FieldKind>> = {
  op: PLAIN,
  name: PLAIN,
  named_args: CHILD,
  arg_names: CHILD,
  args: CHILD,
  xmloption: PLAIN,
  type: TYPE,
  typmod: PLAIN,
  location: LOCATION
};

// The row comparison's fields that every major has, beside its comparison type: `rctype` up to 17,
// which 18 renames `cmptype`
const ROW_COMPARISON_OTHERS: Readonly<Record<string, FieldKind>> = {
  opnos: idsOf('operator'),
  opfamilies: idsOf('operator-family'),
  inputcollids: idsOf('collation'),
  largs: CHILD,
  rargs: CHILD
};

// The nodes of PostgreSQL 15, from `REL_15_STABLE` at commit b719d266bf295d7aa1aa8f1be13dc83c456ed483
// (fetched 2026-12-10): the nodes of its `primnodes.h` that a stored expression can hold, and
// `PartitionBoundSpec` and `PartitionRangeDatum` of its `parsenodes.h`. The tables of the later
// majors are built on this one
const NODES_15: Readonly<Record<string, NodeSpec>> = {
  VAR: node(VARIABLE_15, 'vartype'),
  CONST: node(
    {
      consttype: TYPE,
      consttypmod: PLAIN,
      constcollid: COLLATION,
      constlen: PLAIN,
      constvalue: 'datum',
      constisnull: PLAIN,
      constbyval: PLAIN,
      location: LOCATION
    },
    'consttype'
  ),
  FUNCEXPR: node(
    {
      funcid: { id: 'function' },
      funcresulttype: TYPE,
      funcretset: PLAIN,
      funcvariadic: PLAIN,
      funcformat: COERCION_FORM,
      funccollid: COLLATION,
      inputcollid: COLLATION,
      args: CHILD,
      location: LOCATION
    },
    'funcresulttype'
  ),
  NAMEDARGEXPR: node({ arg: CHILD, name: PLAIN, argnumber: PLAIN, location: LOCATION }),
  OPEXPR: node(OPERATOR_EXPRESSION, 'opresulttype'),
  DISTINCTEXPR: node(OPERATOR_EXPRESSION, 'opresulttype'),
  NULLIFEXPR: node(OPERATOR_EXPRESSION, 'opresulttype'),
  SCALARARRAYOPEXPR: node({
    opno: OPERATOR,
    opfuncid: DERIVED_FUNCTION,
    hashfuncid: DERIVED_FUNCTION,
    negfuncid: DERIVED_FUNCTION,
    useOr: PLAIN,
    inputcollid: COLLATION,
    args: CHILD,
    location: LOCATION
  }),
  BOOLEXPR: node({ boolop: PLAIN, args: CHILD, location: LOCATION }),
  RELABELTYPE: node(
    {
      arg: CHILD,
      resulttype: TYPE,
      resulttypmod: PLAIN,
      resultcollid: COLLATION,
      relabelformat: COERCION_FORM,
      location: LOCATION
    },
    'resulttype'
  ),
  COERCEVIAIO: node(
    {
      arg: CHILD,
      resulttype: TYPE,
      resultcollid: COLLATION,
      coerceformat: COERCION_FORM,
      location: LOCATION
    },
    'resulttype'
  ),
  ARRAYCOERCEEXPR: node(
    {
      arg: CHILD,
      elemexpr: CHILD,
      resulttype: TYPE,
      resulttypmod: PLAIN,
      resultcollid: COLLATION,
      coerceformat: COERCION_FORM,
      location: LOCATION
    },
    'resulttype'
  ),
  CONVERTROWTYPEEXPR: node(
    { arg: CHILD, resulttype: TYPE, convertformat: COERCION_FORM, location: LOCATION },
    'resulttype'
  ),
  COLLATEEXPR: node({ arg: CHILD, collOid: COLLATION, location: LOCATION }),
  CASEEXPR: node(
    {
      casetype: TYPE,
      casecollid: COLLATION,
      arg: CHILD,
      args: CHILD,
      defresult: CHILD,
      location: LOCATION
    },
    'casetype'
  ),
  CASEWHEN: node({ expr: CHILD, result: CHILD, location: LOCATION }),
  CASETESTEXPR: node({ typeId: TYPE, typeMod: PLAIN, collation: COLLATION }, 'typeId'),
  ARRAYEXPR: node(
    {
      array_typeid: TYPE,
      array_collid: COLLATION,
      element_typeid: TYPE,
      elements: CHILD,
      multidims: PLAIN,
      location: LOCATION
    },
    'array_typeid'
  ),
  ROWEXPR: node(
    {
      args: ROW_ARGUMENTS,
      row_typeid: TYPE,
      row_format: COERCION_FORM,
      colnames: CHILD,
      location: LOCATION
    },
    'row_typeid'
  ),
  ROWCOMPAREEXPR: node({ rctype: PLAIN, ...ROW_COMPARISON_OTHERS }),
  COALESCEEXPR: node(
    { coalescetype: TYPE, coalescecollid: COLLATION, args: CHILD, location: LOCATION },
    'coalescetype'
  ),
  MINMAXEXPR: node(
    {
      minmaxtype: TYPE,
      minmaxcollid: COLLATION,
      inputcollid: COLLATION,
      op: PLAIN,
      args: CHILD,
      location: LOCATION
    },
    'minmaxtype'
  ),
  SQLVALUEFUNCTION: node({ op: PLAIN, type: TYPE, typmod: PLAIN, location: LOCATION }, 'type'),
  XMLEXPR: node(XML_EXPRESSION_15, 'type'),
  NULLTEST: node({ arg: CHILD, nulltesttype: PLAIN, argisrow: PLAIN, location: LOCATION }),
  BOOLEANTEST: node({ arg: CHILD, booltesttype: PLAIN, location: LOCATION }),
  COERCETODOMAIN: node(
    {
      arg: CHILD,
      resulttype: TYPE,
      resulttypmod: PLAIN,
      resultcollid: COLLATION,
      coercionformat: COERCION_FORM,
      location: LOCATION
    },
    'resulttype'
  ),
  COERCETODOMAINVALUE: node(
    { typeId: TYPE, typeMod: PLAIN, collation: COLLATION, location: LOCATION },
    'typeId'
  ),
  FIELDSELECT: node(
    {
      arg: CHILD,
      fieldnum: 'field-number',
      resulttype: TYPE,
      resulttypmod: PLAIN,
      resultcollid: COLLATION
    },
    'resulttype'
  ),
  SUBSCRIPTINGREF: node(
    {
      refcontainertype: TYPE,
      refelemtype: TYPE,
      refrestype: TYPE,
      reftypmod: PLAIN,
      refcollid: COLLATION,
      refupperindexpr: CHILD,
      reflowerindexpr: CHILD,
      refexpr: CHILD,
      refassgnexpr: CHILD
    },
    'refrestype'
  ),
  PARTITIONBOUNDSPEC: node({
    strategy: PLAIN,
    is_default: PLAIN,
    modulus: PLAIN,
    remainder: PLAIN,
    listdatums: CHILD,
    lowerdatums: CHILD,
    upperdatums: CHILD,
    location: LOCATION
  }),
  PARTITIONRANGEDATUM: node({ kind: PLAIN, value: CHILD, location: LOCATION })
};

// The nodes of PostgreSQL 16, from `REL_16_STABLE` at commit c729f5bd30e194db643bc757d8ed501fde9091fd
// (fetched 2026-12-10), its `primnodes.h` and `parsenodes.h`. Beside 15: a variable's `varnullingrels` (the outer joins that may null it, empty
// in a stored expression), an XML expression's `indent`, and the SQL/JSON constructors and `IS JSON`
const NODES_16: Readonly<Record<string, NodeSpec>> = {
  ...NODES_15,
  VAR: node({ ...VARIABLE_15, varnullingrels: PLAIN }, 'vartype'),
  XMLEXPR: node({ ...XML_EXPRESSION_15, indent: PLAIN }, 'type'),
  JSONFORMAT: node({ format_type: PLAIN, encoding: PLAIN, location: LOCATION }),
  JSONRETURNING: node({ format: CHILD, typid: TYPE, typmod: PLAIN }),
  JSONVALUEEXPR: node({ raw_expr: CHILD, formatted_expr: CHILD, format: CHILD }),
  JSONCONSTRUCTOREXPR: node({
    type: PLAIN,
    args: CHILD,
    func: CHILD,
    coercion: CHILD,
    returning: CHILD,
    absent_on_null: PLAIN,
    unique: PLAIN,
    location: LOCATION
  }),
  JSONISPREDICATE: node({
    expr: CHILD,
    format: CHILD,
    item_type: PLAIN,
    unique_keys: PLAIN,
    location: LOCATION
  })
};

// The nodes of PostgreSQL 17, from `REL_17_STABLE` at commit 7b538b9f2c09b4da8785f3dbded9f6d8a141bde7
// (fetched 2026-12-10), its `primnodes.h` and `parsenodes.h`. Beside 16: the SQL/JSON query functions, `JsonExpr` and its `JsonBehavior`
const NODES_17: Readonly<Record<string, NodeSpec>> = {
  ...NODES_16,
  JSONEXPR: node({
    op: PLAIN,
    column_name: PLAIN,
    formatted_expr: CHILD,
    format: CHILD,
    path_spec: CHILD,
    returning: CHILD,
    passing_names: CHILD,
    passing_values: CHILD,
    on_empty: CHILD,
    on_error: CHILD,
    use_io_coercion: PLAIN,
    use_json_coercion: PLAIN,
    wrapper: PLAIN,
    omit_quotes: PLAIN,
    collation: COLLATION,
    location: LOCATION
  }),
  JSONBEHAVIOR: node({ btype: PLAIN, expr: CHILD, coerce: PLAIN, location: LOCATION })
};

// The nodes of PostgreSQL 18, from `REL_18_STABLE` at commit e1329694c1696ad5dcec50471fd415eee00bf704
// (fetched 2026-12-10), its `primnodes.h` and `parsenodes.h`. Beside 17: a variable's `varreturningtype` (whether it reads the old or the new
// row of a RETURNING list: 0 in a stored expression), an array expression's `list_start` and
// `list_end` (the places of its brackets in the SQL text) and the row comparison's `rctype`, renamed
// `cmptype`
const NODES_18: Readonly<Record<string, NodeSpec>> = {
  ...NODES_17,
  VAR: node({ ...VARIABLE_15, varnullingrels: PLAIN, varreturningtype: PLAIN }, 'vartype'),
  ARRAYEXPR: node(
    {
      array_typeid: TYPE,
      array_collid: COLLATION,
      element_typeid: TYPE,
      elements: CHILD,
      multidims: PLAIN,
      list_start: LOCATION,
      list_end: LOCATION,
      location: LOCATION
    },
    'array_typeid'
  ),
  ROWCOMPAREEXPR: node({ cmptype: PLAIN, ...ROW_COMPARISON_OTHERS })
};

// The nodes every major's headers declare that no stored expression holds, each with why. A node
// that is not an expression at all (a table name, a join) is here too, as the headers declare it
const LEFT_OUT_15: Readonly<Record<string, string>> = {
  ALIAS: 'a name a query gives a table; no expression',
  RANGEVAR: 'a table named in a query; no expression',
  TABLEFUNC: 'a table function (XMLTABLE) in a FROM list, which no stored expression has',
  INTOCLAUSE: 'the target of SELECT INTO, a statement',
  EXPR: 'the header every expression begins with; never written alone',
  PARAM:
    'a parameter bound when a statement runs; a default, a check and an index expression refuse one',
  AGGREF: 'an aggregate, refused where a stored expression is made',
  GROUPINGFUNC: 'a GROUPING() call, which only an aggregate query holds',
  WINDOWFUNC: 'a window function, refused where a stored expression is made',
  SUBLINK: 'a subquery, refused in a default, a check, an index expression and a bound',
  SUBPLAN: 'a planned subquery: the planner makes it, a stored tree never holds it',
  ALTERNATIVESUBPLAN: 'a planned subquery: the planner makes it, a stored tree never holds it',
  FIELDSTORE:
    'only sets a field of a row in an assignment; no stored expression is one (no real tree held it)',
  NEXTVALUEEXPR: 'made when an identity column is filled, never written into a stored default',
  SETTODEFAULT: 'the DEFAULT keyword of an INSERT or UPDATE, replaced before anything is stored',
  CURRENTOFEXPR: 'WHERE CURRENT OF, a statement',
  INFERENCEELEM: 'an element of an ON CONFLICT target, a statement',
  TARGETENTRY: 'a column of a query; no expression of its own',
  RANGETBLREF: 'a table in a query; no expression',
  JOINEXPR: 'a join in a query; no expression',
  FROMEXPR: 'the FROM and WHERE of a query; no expression',
  ONCONFLICTEXPR: 'the ON CONFLICT of a query; no expression'
};

// What 17 adds to the nodes left out: the planner's and the statements' own
const LEFT_OUT_17: Readonly<Record<string, string>> = {
  ...LEFT_OUT_15,
  WINDOWFUNCRUNCONDITION: "a window function's run condition, which the planner makes",
  MERGESUPPORTFUNC: 'merge_action(), which only a MERGE with RETURNING holds',
  JSONTABLEPATH: 'a path of JSON_TABLE, a table function in a FROM list',
  JSONTABLEPLAN: 'a plan of JSON_TABLE, a table function in a FROM list',
  MERGEACTION: 'an action of a MERGE statement'
};

// What 18 adds to the nodes left out
const LEFT_OUT_18: Readonly<Record<string, string>> = {
  ...LEFT_OUT_17,
  RETURNINGEXPR: 'old or new in a RETURNING list, a statement'
};

// Each major's table, as the map `nodeFieldsOf` hands out
const TABLES: ReadonlyMap<number, NodeFields> = new Map([
  [15, new Map(Object.entries(NODES_15))],
  [16, new Map(Object.entries(NODES_16))],
  [17, new Map(Object.entries(NODES_17))],
  [18, new Map(Object.entries(NODES_18))]
]);

// Each major's nodes left out, with their reasons. 16 has the same as 15: its additions are all
// nodes a stored expression can hold
const LEFT_OUT: ReadonlyMap<number, ReadonlyMap<string, string>> = new Map([
  [15, new Map(Object.entries(LEFT_OUT_15))],
  [16, new Map(Object.entries(LEFT_OUT_15))],
  [17, new Map(Object.entries(LEFT_OUT_17))],
  [18, new Map(Object.entries(LEFT_OUT_18))]
]);

/**
 * The PostgreSQL majors `nodeFieldsOf` has a table for (as of 2026-12-10): 15, 16, 17 and 18. The
 * single list of them: the tables decide it.
 *
 * A later major is added by writing its table in `fields.ts`, from its headers
 * (`scripts/node-fields-from-headers.ts` says how).
 */
export const NODE_TREE_MAJORS: readonly number[] = [...TABLES.keys()];

/**
 * The nodes one major's headers declare that no stored expression holds, so its table lacks them.
 *
 * @param major - The server's major version: 15, 16, 17 or 18.
 * @returns Each node's tag with the reason it is left out, or `undefined` for another major.
 */
export function leftOutOf(major: number): ReadonlyMap<string, string> | undefined {
  return LEFT_OUT.get(major);
}

/**
 * Gives the nodes a stored expression can hold on one PostgreSQL major, with each field's kind.
 *
 * A tag or a field not in the table is one the walk refuses, never guessing. Each table, with
 * the nodes left out (`leftOutOf`), is held to what that major's headers declare
 * (`fields.unit.spec.ts`), and to what real servers store (`coverage.integration.spec.ts`).
 *
 * @param major - The server's major version: 15, 16, 17 or 18.
 * @returns The table of that major, or `undefined` for another one.
 */
export function nodeFieldsOf(major: number): NodeFields | undefined {
  return TABLES.get(major);
}
