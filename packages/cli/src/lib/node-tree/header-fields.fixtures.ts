// Test only: the fields and C types that PostgreSQL declares for every node struct of
// `primnodes.h`, and the two partition nodes of `parsenodes.h`, read from each major's headers by
// `scripts/node-fields-from-headers.ts` (fields.unit.spec.ts). Generated from headers fetched by
// hand, which no check regenerates: run the script again when a major changes, never edit it
// by hand. The headers are from:
// - PostgreSQL 15: REL_15_STABLE b719d266bf295d7aa1aa8f1be13dc83c456ed483
// - PostgreSQL 16: REL_16_STABLE c729f5bd30e194db643bc757d8ed501fde9091fd
// - PostgreSQL 17: REL_17_STABLE 7b538b9f2c09b4da8785f3dbded9f6d8a141bde7
// - PostgreSQL 18: REL_18_STABLE e1329694c1696ad5dcec50471fd415eee00bf704

/** A field a node writes: its name and the C type its header declares for it. */
export type HeaderField = readonly [name: string, type: string];

/** The branch and commit each major's headers were fetched at, by major. */
export const HEADER_SOURCES: Readonly<Record<number, string>> = {
  15: 'REL_15_STABLE b719d266bf295d7aa1aa8f1be13dc83c456ed483',
  16: 'REL_16_STABLE c729f5bd30e194db643bc757d8ed501fde9091fd',
  17: 'REL_17_STABLE 7b538b9f2c09b4da8785f3dbded9f6d8a141bde7',
  18: 'REL_18_STABLE e1329694c1696ad5dcec50471fd415eee00bf704'
};

/**
 * The fields each node writes, by major and then by tag in capitals, in the order the header
 * declares them: `Oid` and `RegProcedure` fields are ids, `AttrNumber` ones attribute numbers.
 * Every node of `primnodes.h`, and the two partition nodes of `parsenodes.h`.
 */
export const HEADER_FIELDS: Readonly<Record<number, Readonly<Record<string, HeaderField[]>>>> = {
  15: {
    ALIAS: [
      ['aliasname', 'char *'],
      ['colnames', 'List *']
    ],
    RANGEVAR: [
      ['catalogname', 'char *'],
      ['schemaname', 'char *'],
      ['relname', 'char *'],
      ['inh', 'bool'],
      ['relpersistence', 'char'],
      ['alias', 'Alias *'],
      ['location', 'int']
    ],
    TABLEFUNC: [
      ['ns_uris', 'List *'],
      ['ns_names', 'List *'],
      ['docexpr', 'Node *'],
      ['rowexpr', 'Node *'],
      ['colnames', 'List *'],
      ['coltypes', 'List *'],
      ['coltypmods', 'List *'],
      ['colcollations', 'List *'],
      ['colexprs', 'List *'],
      ['coldefexprs', 'List *'],
      ['notnulls', 'Bitmapset *'],
      ['ordinalitycol', 'int'],
      ['location', 'int']
    ],
    INTOCLAUSE: [
      ['rel', 'RangeVar *'],
      ['colNames', 'List *'],
      ['accessMethod', 'char *'],
      ['options', 'List *'],
      ['onCommit', 'OnCommitAction'],
      ['tableSpaceName', 'char *'],
      ['viewQuery', 'Node *'],
      ['skipData', 'bool']
    ],
    EXPR: [],
    VAR: [
      ['varno', 'int'],
      ['varattno', 'AttrNumber'],
      ['vartype', 'Oid'],
      ['vartypmod', 'int32'],
      ['varcollid', 'Oid'],
      ['varlevelsup', 'Index'],
      ['varnosyn', 'Index'],
      ['varattnosyn', 'AttrNumber'],
      ['location', 'int']
    ],
    CONST: [
      ['consttype', 'Oid'],
      ['consttypmod', 'int32'],
      ['constcollid', 'Oid'],
      ['constlen', 'int'],
      ['constvalue', 'Datum'],
      ['constisnull', 'bool'],
      ['constbyval', 'bool'],
      ['location', 'int']
    ],
    PARAM: [
      ['paramkind', 'ParamKind'],
      ['paramid', 'int'],
      ['paramtype', 'Oid'],
      ['paramtypmod', 'int32'],
      ['paramcollid', 'Oid'],
      ['location', 'int']
    ],
    AGGREF: [
      ['aggfnoid', 'Oid'],
      ['aggtype', 'Oid'],
      ['aggcollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['aggtranstype', 'Oid'],
      ['aggargtypes', 'List *'],
      ['aggdirectargs', 'List *'],
      ['args', 'List *'],
      ['aggorder', 'List *'],
      ['aggdistinct', 'List *'],
      ['aggfilter', 'Expr *'],
      ['aggstar', 'bool'],
      ['aggvariadic', 'bool'],
      ['aggkind', 'char'],
      ['agglevelsup', 'Index'],
      ['aggsplit', 'AggSplit'],
      ['aggno', 'int'],
      ['aggtransno', 'int'],
      ['location', 'int']
    ],
    GROUPINGFUNC: [
      ['args', 'List *'],
      ['refs', 'List *'],
      ['cols', 'List *'],
      ['agglevelsup', 'Index'],
      ['location', 'int']
    ],
    WINDOWFUNC: [
      ['winfnoid', 'Oid'],
      ['wintype', 'Oid'],
      ['wincollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['args', 'List *'],
      ['aggfilter', 'Expr *'],
      ['winref', 'Index'],
      ['winstar', 'bool'],
      ['winagg', 'bool'],
      ['location', 'int']
    ],
    SUBSCRIPTINGREF: [
      ['refcontainertype', 'Oid'],
      ['refelemtype', 'Oid'],
      ['refrestype', 'Oid'],
      ['reftypmod', 'int32'],
      ['refcollid', 'Oid'],
      ['refupperindexpr', 'List *'],
      ['reflowerindexpr', 'List *'],
      ['refexpr', 'Expr *'],
      ['refassgnexpr', 'Expr *']
    ],
    FUNCEXPR: [
      ['funcid', 'Oid'],
      ['funcresulttype', 'Oid'],
      ['funcretset', 'bool'],
      ['funcvariadic', 'bool'],
      ['funcformat', 'CoercionForm'],
      ['funccollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['args', 'List *'],
      ['location', 'int']
    ],
    NAMEDARGEXPR: [
      ['arg', 'Expr *'],
      ['name', 'char *'],
      ['argnumber', 'int'],
      ['location', 'int']
    ],
    OPEXPR: [
      ['opno', 'Oid'],
      ['opfuncid', 'Oid'],
      ['opresulttype', 'Oid'],
      ['opretset', 'bool'],
      ['opcollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['args', 'List *'],
      ['location', 'int']
    ],
    SCALARARRAYOPEXPR: [
      ['opno', 'Oid'],
      ['opfuncid', 'Oid'],
      ['hashfuncid', 'Oid'],
      ['negfuncid', 'Oid'],
      ['useOr', 'bool'],
      ['inputcollid', 'Oid'],
      ['args', 'List *'],
      ['location', 'int']
    ],
    BOOLEXPR: [
      ['boolop', 'BoolExprType'],
      ['args', 'List *'],
      ['location', 'int']
    ],
    SUBLINK: [
      ['subLinkType', 'SubLinkType'],
      ['subLinkId', 'int'],
      ['testexpr', 'Node *'],
      ['operName', 'List *'],
      ['subselect', 'Node *'],
      ['location', 'int']
    ],
    SUBPLAN: [
      ['subLinkType', 'SubLinkType'],
      ['testexpr', 'Node *'],
      ['paramIds', 'List *'],
      ['plan_id', 'int'],
      ['plan_name', 'char *'],
      ['firstColType', 'Oid'],
      ['firstColTypmod', 'int32'],
      ['firstColCollation', 'Oid'],
      ['useHashTable', 'bool'],
      ['unknownEqFalse', 'bool'],
      ['parallel_safe', 'bool'],
      ['setParam', 'List *'],
      ['parParam', 'List *'],
      ['args', 'List *'],
      ['startup_cost', 'Cost'],
      ['per_call_cost', 'Cost']
    ],
    ALTERNATIVESUBPLAN: [['subplans', 'List *']],
    FIELDSELECT: [
      ['arg', 'Expr *'],
      ['fieldnum', 'AttrNumber'],
      ['resulttype', 'Oid'],
      ['resulttypmod', 'int32'],
      ['resultcollid', 'Oid']
    ],
    FIELDSTORE: [
      ['arg', 'Expr *'],
      ['newvals', 'List *'],
      ['fieldnums', 'List *'],
      ['resulttype', 'Oid']
    ],
    RELABELTYPE: [
      ['arg', 'Expr *'],
      ['resulttype', 'Oid'],
      ['resulttypmod', 'int32'],
      ['resultcollid', 'Oid'],
      ['relabelformat', 'CoercionForm'],
      ['location', 'int']
    ],
    COERCEVIAIO: [
      ['arg', 'Expr *'],
      ['resulttype', 'Oid'],
      ['resultcollid', 'Oid'],
      ['coerceformat', 'CoercionForm'],
      ['location', 'int']
    ],
    ARRAYCOERCEEXPR: [
      ['arg', 'Expr *'],
      ['elemexpr', 'Expr *'],
      ['resulttype', 'Oid'],
      ['resulttypmod', 'int32'],
      ['resultcollid', 'Oid'],
      ['coerceformat', 'CoercionForm'],
      ['location', 'int']
    ],
    CONVERTROWTYPEEXPR: [
      ['arg', 'Expr *'],
      ['resulttype', 'Oid'],
      ['convertformat', 'CoercionForm'],
      ['location', 'int']
    ],
    COLLATEEXPR: [
      ['arg', 'Expr *'],
      ['collOid', 'Oid'],
      ['location', 'int']
    ],
    CASEEXPR: [
      ['casetype', 'Oid'],
      ['casecollid', 'Oid'],
      ['arg', 'Expr *'],
      ['args', 'List *'],
      ['defresult', 'Expr *'],
      ['location', 'int']
    ],
    CASEWHEN: [
      ['expr', 'Expr *'],
      ['result', 'Expr *'],
      ['location', 'int']
    ],
    CASETESTEXPR: [
      ['typeId', 'Oid'],
      ['typeMod', 'int32'],
      ['collation', 'Oid']
    ],
    ARRAYEXPR: [
      ['array_typeid', 'Oid'],
      ['array_collid', 'Oid'],
      ['element_typeid', 'Oid'],
      ['elements', 'List *'],
      ['multidims', 'bool'],
      ['location', 'int']
    ],
    ROWEXPR: [
      ['args', 'List *'],
      ['row_typeid', 'Oid'],
      ['row_format', 'CoercionForm'],
      ['colnames', 'List *'],
      ['location', 'int']
    ],
    ROWCOMPAREEXPR: [
      ['rctype', 'RowCompareType'],
      ['opnos', 'List *'],
      ['opfamilies', 'List *'],
      ['inputcollids', 'List *'],
      ['largs', 'List *'],
      ['rargs', 'List *']
    ],
    COALESCEEXPR: [
      ['coalescetype', 'Oid'],
      ['coalescecollid', 'Oid'],
      ['args', 'List *'],
      ['location', 'int']
    ],
    MINMAXEXPR: [
      ['minmaxtype', 'Oid'],
      ['minmaxcollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['op', 'MinMaxOp'],
      ['args', 'List *'],
      ['location', 'int']
    ],
    SQLVALUEFUNCTION: [
      ['op', 'SQLValueFunctionOp'],
      ['type', 'Oid'],
      ['typmod', 'int32'],
      ['location', 'int']
    ],
    XMLEXPR: [
      ['op', 'XmlExprOp'],
      ['name', 'char *'],
      ['named_args', 'List *'],
      ['arg_names', 'List *'],
      ['args', 'List *'],
      ['xmloption', 'XmlOptionType'],
      ['type', 'Oid'],
      ['typmod', 'int32'],
      ['location', 'int']
    ],
    NULLTEST: [
      ['arg', 'Expr *'],
      ['nulltesttype', 'NullTestType'],
      ['argisrow', 'bool'],
      ['location', 'int']
    ],
    BOOLEANTEST: [
      ['arg', 'Expr *'],
      ['booltesttype', 'BoolTestType'],
      ['location', 'int']
    ],
    COERCETODOMAIN: [
      ['arg', 'Expr *'],
      ['resulttype', 'Oid'],
      ['resulttypmod', 'int32'],
      ['resultcollid', 'Oid'],
      ['coercionformat', 'CoercionForm'],
      ['location', 'int']
    ],
    COERCETODOMAINVALUE: [
      ['typeId', 'Oid'],
      ['typeMod', 'int32'],
      ['collation', 'Oid'],
      ['location', 'int']
    ],
    SETTODEFAULT: [
      ['typeId', 'Oid'],
      ['typeMod', 'int32'],
      ['collation', 'Oid'],
      ['location', 'int']
    ],
    CURRENTOFEXPR: [
      ['cvarno', 'Index'],
      ['cursor_name', 'char *'],
      ['cursor_param', 'int']
    ],
    NEXTVALUEEXPR: [
      ['seqid', 'Oid'],
      ['typeId', 'Oid']
    ],
    INFERENCEELEM: [
      ['expr', 'Node *'],
      ['infercollid', 'Oid'],
      ['inferopclass', 'Oid']
    ],
    TARGETENTRY: [
      ['expr', 'Expr *'],
      ['resno', 'AttrNumber'],
      ['resname', 'char *'],
      ['ressortgroupref', 'Index'],
      ['resorigtbl', 'Oid'],
      ['resorigcol', 'AttrNumber'],
      ['resjunk', 'bool']
    ],
    RANGETBLREF: [['rtindex', 'int']],
    JOINEXPR: [
      ['jointype', 'JoinType'],
      ['isNatural', 'bool'],
      ['larg', 'Node *'],
      ['rarg', 'Node *'],
      ['usingClause', 'List *'],
      ['join_using_alias', 'Alias *'],
      ['quals', 'Node *'],
      ['alias', 'Alias *'],
      ['rtindex', 'int']
    ],
    FROMEXPR: [
      ['fromlist', 'List *'],
      ['quals', 'Node *']
    ],
    ONCONFLICTEXPR: [
      ['action', 'OnConflictAction'],
      ['arbiterElems', 'List *'],
      ['arbiterWhere', 'Node *'],
      ['constraint', 'Oid'],
      ['onConflictSet', 'List *'],
      ['onConflictWhere', 'Node *'],
      ['exclRelIndex', 'int'],
      ['exclRelTlist', 'List *']
    ],
    DISTINCTEXPR: [
      ['opno', 'Oid'],
      ['opfuncid', 'Oid'],
      ['opresulttype', 'Oid'],
      ['opretset', 'bool'],
      ['opcollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['args', 'List *'],
      ['location', 'int']
    ],
    NULLIFEXPR: [
      ['opno', 'Oid'],
      ['opfuncid', 'Oid'],
      ['opresulttype', 'Oid'],
      ['opretset', 'bool'],
      ['opcollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['args', 'List *'],
      ['location', 'int']
    ],
    PARTITIONBOUNDSPEC: [
      ['strategy', 'char'],
      ['is_default', 'bool'],
      ['modulus', 'int'],
      ['remainder', 'int'],
      ['listdatums', 'List *'],
      ['lowerdatums', 'List *'],
      ['upperdatums', 'List *'],
      ['location', 'int']
    ],
    PARTITIONRANGEDATUM: [
      ['kind', 'PartitionRangeDatumKind'],
      ['value', 'Node *'],
      ['location', 'int']
    ]
  },
  16: {
    ALIAS: [
      ['aliasname', 'char *'],
      ['colnames', 'List *']
    ],
    RANGEVAR: [
      ['catalogname', 'char *'],
      ['schemaname', 'char *'],
      ['relname', 'char *'],
      ['inh', 'bool'],
      ['relpersistence', 'char'],
      ['alias', 'Alias *'],
      ['location', 'int']
    ],
    TABLEFUNC: [
      ['ns_uris', 'List *'],
      ['ns_names', 'List *'],
      ['docexpr', 'Node *'],
      ['rowexpr', 'Node *'],
      ['colnames', 'List *'],
      ['coltypes', 'List *'],
      ['coltypmods', 'List *'],
      ['colcollations', 'List *'],
      ['colexprs', 'List *'],
      ['coldefexprs', 'List *'],
      ['notnulls', 'Bitmapset *'],
      ['ordinalitycol', 'int'],
      ['location', 'int']
    ],
    INTOCLAUSE: [
      ['rel', 'RangeVar *'],
      ['colNames', 'List *'],
      ['accessMethod', 'char *'],
      ['options', 'List *'],
      ['onCommit', 'OnCommitAction'],
      ['tableSpaceName', 'char *'],
      ['viewQuery', 'Node *'],
      ['skipData', 'bool']
    ],
    EXPR: [],
    VAR: [
      ['varno', 'int'],
      ['varattno', 'AttrNumber'],
      ['vartype', 'Oid'],
      ['vartypmod', 'int32'],
      ['varcollid', 'Oid'],
      ['varnullingrels', 'Bitmapset *'],
      ['varlevelsup', 'Index'],
      ['varnosyn', 'Index'],
      ['varattnosyn', 'AttrNumber'],
      ['location', 'int']
    ],
    CONST: [
      ['consttype', 'Oid'],
      ['consttypmod', 'int32'],
      ['constcollid', 'Oid'],
      ['constlen', 'int'],
      ['constvalue', 'Datum'],
      ['constisnull', 'bool'],
      ['constbyval', 'bool'],
      ['location', 'int']
    ],
    PARAM: [
      ['paramkind', 'ParamKind'],
      ['paramid', 'int'],
      ['paramtype', 'Oid'],
      ['paramtypmod', 'int32'],
      ['paramcollid', 'Oid'],
      ['location', 'int']
    ],
    AGGREF: [
      ['aggfnoid', 'Oid'],
      ['aggtype', 'Oid'],
      ['aggcollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['aggtranstype', 'Oid'],
      ['aggargtypes', 'List *'],
      ['aggdirectargs', 'List *'],
      ['args', 'List *'],
      ['aggorder', 'List *'],
      ['aggdistinct', 'List *'],
      ['aggfilter', 'Expr *'],
      ['aggstar', 'bool'],
      ['aggvariadic', 'bool'],
      ['aggkind', 'char'],
      ['aggpresorted', 'bool'],
      ['agglevelsup', 'Index'],
      ['aggsplit', 'AggSplit'],
      ['aggno', 'int'],
      ['aggtransno', 'int'],
      ['location', 'int']
    ],
    GROUPINGFUNC: [
      ['args', 'List *'],
      ['refs', 'List *'],
      ['cols', 'List *'],
      ['agglevelsup', 'Index'],
      ['location', 'int']
    ],
    WINDOWFUNC: [
      ['winfnoid', 'Oid'],
      ['wintype', 'Oid'],
      ['wincollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['args', 'List *'],
      ['aggfilter', 'Expr *'],
      ['winref', 'Index'],
      ['winstar', 'bool'],
      ['winagg', 'bool'],
      ['location', 'int']
    ],
    SUBSCRIPTINGREF: [
      ['refcontainertype', 'Oid'],
      ['refelemtype', 'Oid'],
      ['refrestype', 'Oid'],
      ['reftypmod', 'int32'],
      ['refcollid', 'Oid'],
      ['refupperindexpr', 'List *'],
      ['reflowerindexpr', 'List *'],
      ['refexpr', 'Expr *'],
      ['refassgnexpr', 'Expr *']
    ],
    FUNCEXPR: [
      ['funcid', 'Oid'],
      ['funcresulttype', 'Oid'],
      ['funcretset', 'bool'],
      ['funcvariadic', 'bool'],
      ['funcformat', 'CoercionForm'],
      ['funccollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['args', 'List *'],
      ['location', 'int']
    ],
    NAMEDARGEXPR: [
      ['arg', 'Expr *'],
      ['name', 'char *'],
      ['argnumber', 'int'],
      ['location', 'int']
    ],
    OPEXPR: [
      ['opno', 'Oid'],
      ['opfuncid', 'Oid'],
      ['opresulttype', 'Oid'],
      ['opretset', 'bool'],
      ['opcollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['args', 'List *'],
      ['location', 'int']
    ],
    SCALARARRAYOPEXPR: [
      ['opno', 'Oid'],
      ['opfuncid', 'Oid'],
      ['hashfuncid', 'Oid'],
      ['negfuncid', 'Oid'],
      ['useOr', 'bool'],
      ['inputcollid', 'Oid'],
      ['args', 'List *'],
      ['location', 'int']
    ],
    BOOLEXPR: [
      ['boolop', 'BoolExprType'],
      ['args', 'List *'],
      ['location', 'int']
    ],
    SUBLINK: [
      ['subLinkType', 'SubLinkType'],
      ['subLinkId', 'int'],
      ['testexpr', 'Node *'],
      ['operName', 'List *'],
      ['subselect', 'Node *'],
      ['location', 'int']
    ],
    SUBPLAN: [
      ['subLinkType', 'SubLinkType'],
      ['testexpr', 'Node *'],
      ['paramIds', 'List *'],
      ['plan_id', 'int'],
      ['plan_name', 'char *'],
      ['firstColType', 'Oid'],
      ['firstColTypmod', 'int32'],
      ['firstColCollation', 'Oid'],
      ['useHashTable', 'bool'],
      ['unknownEqFalse', 'bool'],
      ['parallel_safe', 'bool'],
      ['setParam', 'List *'],
      ['parParam', 'List *'],
      ['args', 'List *'],
      ['startup_cost', 'Cost'],
      ['per_call_cost', 'Cost']
    ],
    ALTERNATIVESUBPLAN: [['subplans', 'List *']],
    FIELDSELECT: [
      ['arg', 'Expr *'],
      ['fieldnum', 'AttrNumber'],
      ['resulttype', 'Oid'],
      ['resulttypmod', 'int32'],
      ['resultcollid', 'Oid']
    ],
    FIELDSTORE: [
      ['arg', 'Expr *'],
      ['newvals', 'List *'],
      ['fieldnums', 'List *'],
      ['resulttype', 'Oid']
    ],
    RELABELTYPE: [
      ['arg', 'Expr *'],
      ['resulttype', 'Oid'],
      ['resulttypmod', 'int32'],
      ['resultcollid', 'Oid'],
      ['relabelformat', 'CoercionForm'],
      ['location', 'int']
    ],
    COERCEVIAIO: [
      ['arg', 'Expr *'],
      ['resulttype', 'Oid'],
      ['resultcollid', 'Oid'],
      ['coerceformat', 'CoercionForm'],
      ['location', 'int']
    ],
    ARRAYCOERCEEXPR: [
      ['arg', 'Expr *'],
      ['elemexpr', 'Expr *'],
      ['resulttype', 'Oid'],
      ['resulttypmod', 'int32'],
      ['resultcollid', 'Oid'],
      ['coerceformat', 'CoercionForm'],
      ['location', 'int']
    ],
    CONVERTROWTYPEEXPR: [
      ['arg', 'Expr *'],
      ['resulttype', 'Oid'],
      ['convertformat', 'CoercionForm'],
      ['location', 'int']
    ],
    COLLATEEXPR: [
      ['arg', 'Expr *'],
      ['collOid', 'Oid'],
      ['location', 'int']
    ],
    CASEEXPR: [
      ['casetype', 'Oid'],
      ['casecollid', 'Oid'],
      ['arg', 'Expr *'],
      ['args', 'List *'],
      ['defresult', 'Expr *'],
      ['location', 'int']
    ],
    CASEWHEN: [
      ['expr', 'Expr *'],
      ['result', 'Expr *'],
      ['location', 'int']
    ],
    CASETESTEXPR: [
      ['typeId', 'Oid'],
      ['typeMod', 'int32'],
      ['collation', 'Oid']
    ],
    ARRAYEXPR: [
      ['array_typeid', 'Oid'],
      ['array_collid', 'Oid'],
      ['element_typeid', 'Oid'],
      ['elements', 'List *'],
      ['multidims', 'bool'],
      ['location', 'int']
    ],
    ROWEXPR: [
      ['args', 'List *'],
      ['row_typeid', 'Oid'],
      ['row_format', 'CoercionForm'],
      ['colnames', 'List *'],
      ['location', 'int']
    ],
    ROWCOMPAREEXPR: [
      ['rctype', 'RowCompareType'],
      ['opnos', 'List *'],
      ['opfamilies', 'List *'],
      ['inputcollids', 'List *'],
      ['largs', 'List *'],
      ['rargs', 'List *']
    ],
    COALESCEEXPR: [
      ['coalescetype', 'Oid'],
      ['coalescecollid', 'Oid'],
      ['args', 'List *'],
      ['location', 'int']
    ],
    MINMAXEXPR: [
      ['minmaxtype', 'Oid'],
      ['minmaxcollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['op', 'MinMaxOp'],
      ['args', 'List *'],
      ['location', 'int']
    ],
    SQLVALUEFUNCTION: [
      ['op', 'SQLValueFunctionOp'],
      ['type', 'Oid'],
      ['typmod', 'int32'],
      ['location', 'int']
    ],
    XMLEXPR: [
      ['op', 'XmlExprOp'],
      ['name', 'char *'],
      ['named_args', 'List *'],
      ['arg_names', 'List *'],
      ['args', 'List *'],
      ['xmloption', 'XmlOptionType'],
      ['indent', 'bool'],
      ['type', 'Oid'],
      ['typmod', 'int32'],
      ['location', 'int']
    ],
    JSONFORMAT: [
      ['format_type', 'JsonFormatType'],
      ['encoding', 'JsonEncoding'],
      ['location', 'int']
    ],
    JSONRETURNING: [
      ['format', 'JsonFormat *'],
      ['typid', 'Oid'],
      ['typmod', 'int32']
    ],
    JSONVALUEEXPR: [
      ['raw_expr', 'Expr *'],
      ['formatted_expr', 'Expr *'],
      ['format', 'JsonFormat *']
    ],
    JSONCONSTRUCTOREXPR: [
      ['type', 'JsonConstructorType'],
      ['args', 'List *'],
      ['func', 'Expr *'],
      ['coercion', 'Expr *'],
      ['returning', 'JsonReturning *'],
      ['absent_on_null', 'bool'],
      ['unique', 'bool'],
      ['location', 'int']
    ],
    JSONISPREDICATE: [
      ['expr', 'Node *'],
      ['format', 'JsonFormat *'],
      ['item_type', 'JsonValueType'],
      ['unique_keys', 'bool'],
      ['location', 'int']
    ],
    NULLTEST: [
      ['arg', 'Expr *'],
      ['nulltesttype', 'NullTestType'],
      ['argisrow', 'bool'],
      ['location', 'int']
    ],
    BOOLEANTEST: [
      ['arg', 'Expr *'],
      ['booltesttype', 'BoolTestType'],
      ['location', 'int']
    ],
    COERCETODOMAIN: [
      ['arg', 'Expr *'],
      ['resulttype', 'Oid'],
      ['resulttypmod', 'int32'],
      ['resultcollid', 'Oid'],
      ['coercionformat', 'CoercionForm'],
      ['location', 'int']
    ],
    COERCETODOMAINVALUE: [
      ['typeId', 'Oid'],
      ['typeMod', 'int32'],
      ['collation', 'Oid'],
      ['location', 'int']
    ],
    SETTODEFAULT: [
      ['typeId', 'Oid'],
      ['typeMod', 'int32'],
      ['collation', 'Oid'],
      ['location', 'int']
    ],
    CURRENTOFEXPR: [
      ['cvarno', 'Index'],
      ['cursor_name', 'char *'],
      ['cursor_param', 'int']
    ],
    NEXTVALUEEXPR: [
      ['seqid', 'Oid'],
      ['typeId', 'Oid']
    ],
    INFERENCEELEM: [
      ['expr', 'Node *'],
      ['infercollid', 'Oid'],
      ['inferopclass', 'Oid']
    ],
    TARGETENTRY: [
      ['expr', 'Expr *'],
      ['resno', 'AttrNumber'],
      ['resname', 'char *'],
      ['ressortgroupref', 'Index'],
      ['resorigtbl', 'Oid'],
      ['resorigcol', 'AttrNumber'],
      ['resjunk', 'bool']
    ],
    RANGETBLREF: [['rtindex', 'int']],
    JOINEXPR: [
      ['jointype', 'JoinType'],
      ['isNatural', 'bool'],
      ['larg', 'Node *'],
      ['rarg', 'Node *'],
      ['usingClause', 'List *'],
      ['join_using_alias', 'Alias *'],
      ['quals', 'Node *'],
      ['alias', 'Alias *'],
      ['rtindex', 'int']
    ],
    FROMEXPR: [
      ['fromlist', 'List *'],
      ['quals', 'Node *']
    ],
    ONCONFLICTEXPR: [
      ['action', 'OnConflictAction'],
      ['arbiterElems', 'List *'],
      ['arbiterWhere', 'Node *'],
      ['constraint', 'Oid'],
      ['onConflictSet', 'List *'],
      ['onConflictWhere', 'Node *'],
      ['exclRelIndex', 'int'],
      ['exclRelTlist', 'List *']
    ],
    DISTINCTEXPR: [
      ['opno', 'Oid'],
      ['opfuncid', 'Oid'],
      ['opresulttype', 'Oid'],
      ['opretset', 'bool'],
      ['opcollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['args', 'List *'],
      ['location', 'int']
    ],
    NULLIFEXPR: [
      ['opno', 'Oid'],
      ['opfuncid', 'Oid'],
      ['opresulttype', 'Oid'],
      ['opretset', 'bool'],
      ['opcollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['args', 'List *'],
      ['location', 'int']
    ],
    PARTITIONBOUNDSPEC: [
      ['strategy', 'char'],
      ['is_default', 'bool'],
      ['modulus', 'int'],
      ['remainder', 'int'],
      ['listdatums', 'List *'],
      ['lowerdatums', 'List *'],
      ['upperdatums', 'List *'],
      ['location', 'int']
    ],
    PARTITIONRANGEDATUM: [
      ['kind', 'PartitionRangeDatumKind'],
      ['value', 'Node *'],
      ['location', 'int']
    ]
  },
  17: {
    ALIAS: [
      ['aliasname', 'char *'],
      ['colnames', 'List *']
    ],
    RANGEVAR: [
      ['catalogname', 'char *'],
      ['schemaname', 'char *'],
      ['relname', 'char *'],
      ['inh', 'bool'],
      ['relpersistence', 'char'],
      ['alias', 'Alias *'],
      ['location', 'ParseLoc']
    ],
    TABLEFUNC: [
      ['functype', 'TableFuncType'],
      ['ns_uris', 'List *'],
      ['ns_names', 'List *'],
      ['docexpr', 'Node *'],
      ['rowexpr', 'Node *'],
      ['colnames', 'List *'],
      ['coltypes', 'List *'],
      ['coltypmods', 'List *'],
      ['colcollations', 'List *'],
      ['colexprs', 'List *'],
      ['coldefexprs', 'List *'],
      ['colvalexprs', 'List *'],
      ['passingvalexprs', 'List *'],
      ['notnulls', 'Bitmapset *'],
      ['plan', 'Node *'],
      ['ordinalitycol', 'int'],
      ['location', 'ParseLoc']
    ],
    INTOCLAUSE: [
      ['rel', 'RangeVar *'],
      ['colNames', 'List *'],
      ['accessMethod', 'char *'],
      ['options', 'List *'],
      ['onCommit', 'OnCommitAction'],
      ['tableSpaceName', 'char *'],
      ['viewQuery', 'Node *'],
      ['skipData', 'bool']
    ],
    EXPR: [],
    VAR: [
      ['varno', 'int'],
      ['varattno', 'AttrNumber'],
      ['vartype', 'Oid'],
      ['vartypmod', 'int32'],
      ['varcollid', 'Oid'],
      ['varnullingrels', 'Bitmapset *'],
      ['varlevelsup', 'Index'],
      ['varnosyn', 'Index'],
      ['varattnosyn', 'AttrNumber'],
      ['location', 'ParseLoc']
    ],
    CONST: [
      ['consttype', 'Oid'],
      ['consttypmod', 'int32'],
      ['constcollid', 'Oid'],
      ['constlen', 'int'],
      ['constvalue', 'Datum'],
      ['constisnull', 'bool'],
      ['constbyval', 'bool'],
      ['location', 'ParseLoc']
    ],
    PARAM: [
      ['paramkind', 'ParamKind'],
      ['paramid', 'int'],
      ['paramtype', 'Oid'],
      ['paramtypmod', 'int32'],
      ['paramcollid', 'Oid'],
      ['location', 'ParseLoc']
    ],
    AGGREF: [
      ['aggfnoid', 'Oid'],
      ['aggtype', 'Oid'],
      ['aggcollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['aggtranstype', 'Oid'],
      ['aggargtypes', 'List *'],
      ['aggdirectargs', 'List *'],
      ['args', 'List *'],
      ['aggorder', 'List *'],
      ['aggdistinct', 'List *'],
      ['aggfilter', 'Expr *'],
      ['aggstar', 'bool'],
      ['aggvariadic', 'bool'],
      ['aggkind', 'char'],
      ['aggpresorted', 'bool'],
      ['agglevelsup', 'Index'],
      ['aggsplit', 'AggSplit'],
      ['aggno', 'int'],
      ['aggtransno', 'int'],
      ['location', 'ParseLoc']
    ],
    GROUPINGFUNC: [
      ['args', 'List *'],
      ['refs', 'List *'],
      ['cols', 'List *'],
      ['agglevelsup', 'Index'],
      ['location', 'ParseLoc']
    ],
    WINDOWFUNC: [
      ['winfnoid', 'Oid'],
      ['wintype', 'Oid'],
      ['wincollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['args', 'List *'],
      ['aggfilter', 'Expr *'],
      ['runCondition', 'List *'],
      ['winref', 'Index'],
      ['winstar', 'bool'],
      ['winagg', 'bool'],
      ['location', 'ParseLoc']
    ],
    WINDOWFUNCRUNCONDITION: [
      ['opno', 'Oid'],
      ['inputcollid', 'Oid'],
      ['wfunc_left', 'bool'],
      ['arg', 'Expr *']
    ],
    MERGESUPPORTFUNC: [
      ['msftype', 'Oid'],
      ['msfcollid', 'Oid'],
      ['location', 'ParseLoc']
    ],
    SUBSCRIPTINGREF: [
      ['refcontainertype', 'Oid'],
      ['refelemtype', 'Oid'],
      ['refrestype', 'Oid'],
      ['reftypmod', 'int32'],
      ['refcollid', 'Oid'],
      ['refupperindexpr', 'List *'],
      ['reflowerindexpr', 'List *'],
      ['refexpr', 'Expr *'],
      ['refassgnexpr', 'Expr *']
    ],
    FUNCEXPR: [
      ['funcid', 'Oid'],
      ['funcresulttype', 'Oid'],
      ['funcretset', 'bool'],
      ['funcvariadic', 'bool'],
      ['funcformat', 'CoercionForm'],
      ['funccollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['args', 'List *'],
      ['location', 'ParseLoc']
    ],
    NAMEDARGEXPR: [
      ['arg', 'Expr *'],
      ['name', 'char *'],
      ['argnumber', 'int'],
      ['location', 'ParseLoc']
    ],
    OPEXPR: [
      ['opno', 'Oid'],
      ['opfuncid', 'Oid'],
      ['opresulttype', 'Oid'],
      ['opretset', 'bool'],
      ['opcollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['args', 'List *'],
      ['location', 'ParseLoc']
    ],
    SCALARARRAYOPEXPR: [
      ['opno', 'Oid'],
      ['opfuncid', 'Oid'],
      ['hashfuncid', 'Oid'],
      ['negfuncid', 'Oid'],
      ['useOr', 'bool'],
      ['inputcollid', 'Oid'],
      ['args', 'List *'],
      ['location', 'ParseLoc']
    ],
    BOOLEXPR: [
      ['boolop', 'BoolExprType'],
      ['args', 'List *'],
      ['location', 'ParseLoc']
    ],
    SUBLINK: [
      ['subLinkType', 'SubLinkType'],
      ['subLinkId', 'int'],
      ['testexpr', 'Node *'],
      ['operName', 'List *'],
      ['subselect', 'Node *'],
      ['location', 'ParseLoc']
    ],
    SUBPLAN: [
      ['subLinkType', 'SubLinkType'],
      ['testexpr', 'Node *'],
      ['paramIds', 'List *'],
      ['plan_id', 'int'],
      ['plan_name', 'char *'],
      ['firstColType', 'Oid'],
      ['firstColTypmod', 'int32'],
      ['firstColCollation', 'Oid'],
      ['useHashTable', 'bool'],
      ['unknownEqFalse', 'bool'],
      ['parallel_safe', 'bool'],
      ['setParam', 'List *'],
      ['parParam', 'List *'],
      ['args', 'List *'],
      ['startup_cost', 'Cost'],
      ['per_call_cost', 'Cost']
    ],
    ALTERNATIVESUBPLAN: [['subplans', 'List *']],
    FIELDSELECT: [
      ['arg', 'Expr *'],
      ['fieldnum', 'AttrNumber'],
      ['resulttype', 'Oid'],
      ['resulttypmod', 'int32'],
      ['resultcollid', 'Oid']
    ],
    FIELDSTORE: [
      ['arg', 'Expr *'],
      ['newvals', 'List *'],
      ['fieldnums', 'List *'],
      ['resulttype', 'Oid']
    ],
    RELABELTYPE: [
      ['arg', 'Expr *'],
      ['resulttype', 'Oid'],
      ['resulttypmod', 'int32'],
      ['resultcollid', 'Oid'],
      ['relabelformat', 'CoercionForm'],
      ['location', 'ParseLoc']
    ],
    COERCEVIAIO: [
      ['arg', 'Expr *'],
      ['resulttype', 'Oid'],
      ['resultcollid', 'Oid'],
      ['coerceformat', 'CoercionForm'],
      ['location', 'ParseLoc']
    ],
    ARRAYCOERCEEXPR: [
      ['arg', 'Expr *'],
      ['elemexpr', 'Expr *'],
      ['resulttype', 'Oid'],
      ['resulttypmod', 'int32'],
      ['resultcollid', 'Oid'],
      ['coerceformat', 'CoercionForm'],
      ['location', 'ParseLoc']
    ],
    CONVERTROWTYPEEXPR: [
      ['arg', 'Expr *'],
      ['resulttype', 'Oid'],
      ['convertformat', 'CoercionForm'],
      ['location', 'ParseLoc']
    ],
    COLLATEEXPR: [
      ['arg', 'Expr *'],
      ['collOid', 'Oid'],
      ['location', 'ParseLoc']
    ],
    CASEEXPR: [
      ['casetype', 'Oid'],
      ['casecollid', 'Oid'],
      ['arg', 'Expr *'],
      ['args', 'List *'],
      ['defresult', 'Expr *'],
      ['location', 'ParseLoc']
    ],
    CASEWHEN: [
      ['expr', 'Expr *'],
      ['result', 'Expr *'],
      ['location', 'ParseLoc']
    ],
    CASETESTEXPR: [
      ['typeId', 'Oid'],
      ['typeMod', 'int32'],
      ['collation', 'Oid']
    ],
    ARRAYEXPR: [
      ['array_typeid', 'Oid'],
      ['array_collid', 'Oid'],
      ['element_typeid', 'Oid'],
      ['elements', 'List *'],
      ['multidims', 'bool'],
      ['location', 'ParseLoc']
    ],
    ROWEXPR: [
      ['args', 'List *'],
      ['row_typeid', 'Oid'],
      ['row_format', 'CoercionForm'],
      ['colnames', 'List *'],
      ['location', 'ParseLoc']
    ],
    ROWCOMPAREEXPR: [
      ['rctype', 'RowCompareType'],
      ['opnos', 'List *'],
      ['opfamilies', 'List *'],
      ['inputcollids', 'List *'],
      ['largs', 'List *'],
      ['rargs', 'List *']
    ],
    COALESCEEXPR: [
      ['coalescetype', 'Oid'],
      ['coalescecollid', 'Oid'],
      ['args', 'List *'],
      ['location', 'ParseLoc']
    ],
    MINMAXEXPR: [
      ['minmaxtype', 'Oid'],
      ['minmaxcollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['op', 'MinMaxOp'],
      ['args', 'List *'],
      ['location', 'ParseLoc']
    ],
    SQLVALUEFUNCTION: [
      ['op', 'SQLValueFunctionOp'],
      ['type', 'Oid'],
      ['typmod', 'int32'],
      ['location', 'ParseLoc']
    ],
    XMLEXPR: [
      ['op', 'XmlExprOp'],
      ['name', 'char *'],
      ['named_args', 'List *'],
      ['arg_names', 'List *'],
      ['args', 'List *'],
      ['xmloption', 'XmlOptionType'],
      ['indent', 'bool'],
      ['type', 'Oid'],
      ['typmod', 'int32'],
      ['location', 'ParseLoc']
    ],
    JSONFORMAT: [
      ['format_type', 'JsonFormatType'],
      ['encoding', 'JsonEncoding'],
      ['location', 'ParseLoc']
    ],
    JSONRETURNING: [
      ['format', 'JsonFormat *'],
      ['typid', 'Oid'],
      ['typmod', 'int32']
    ],
    JSONVALUEEXPR: [
      ['raw_expr', 'Expr *'],
      ['formatted_expr', 'Expr *'],
      ['format', 'JsonFormat *']
    ],
    JSONCONSTRUCTOREXPR: [
      ['type', 'JsonConstructorType'],
      ['args', 'List *'],
      ['func', 'Expr *'],
      ['coercion', 'Expr *'],
      ['returning', 'JsonReturning *'],
      ['absent_on_null', 'bool'],
      ['unique', 'bool'],
      ['location', 'ParseLoc']
    ],
    JSONISPREDICATE: [
      ['expr', 'Node *'],
      ['format', 'JsonFormat *'],
      ['item_type', 'JsonValueType'],
      ['unique_keys', 'bool'],
      ['location', 'ParseLoc']
    ],
    JSONBEHAVIOR: [
      ['btype', 'JsonBehaviorType'],
      ['expr', 'Node *'],
      ['coerce', 'bool'],
      ['location', 'ParseLoc']
    ],
    JSONEXPR: [
      ['op', 'JsonExprOp'],
      ['column_name', 'char *'],
      ['formatted_expr', 'Node *'],
      ['format', 'JsonFormat *'],
      ['path_spec', 'Node *'],
      ['returning', 'JsonReturning *'],
      ['passing_names', 'List *'],
      ['passing_values', 'List *'],
      ['on_empty', 'JsonBehavior *'],
      ['on_error', 'JsonBehavior *'],
      ['use_io_coercion', 'bool'],
      ['use_json_coercion', 'bool'],
      ['wrapper', 'JsonWrapper'],
      ['omit_quotes', 'bool'],
      ['collation', 'Oid'],
      ['location', 'ParseLoc']
    ],
    JSONTABLEPATH: [
      ['value', 'Const *'],
      ['name', 'char *']
    ],
    JSONTABLEPLAN: [],
    NULLTEST: [
      ['arg', 'Expr *'],
      ['nulltesttype', 'NullTestType'],
      ['argisrow', 'bool'],
      ['location', 'ParseLoc']
    ],
    BOOLEANTEST: [
      ['arg', 'Expr *'],
      ['booltesttype', 'BoolTestType'],
      ['location', 'ParseLoc']
    ],
    MERGEACTION: [
      ['matchKind', 'MergeMatchKind'],
      ['commandType', 'CmdType'],
      ['override', 'OverridingKind'],
      ['qual', 'Node *'],
      ['targetList', 'List *'],
      ['updateColnos', 'List *']
    ],
    COERCETODOMAIN: [
      ['arg', 'Expr *'],
      ['resulttype', 'Oid'],
      ['resulttypmod', 'int32'],
      ['resultcollid', 'Oid'],
      ['coercionformat', 'CoercionForm'],
      ['location', 'ParseLoc']
    ],
    COERCETODOMAINVALUE: [
      ['typeId', 'Oid'],
      ['typeMod', 'int32'],
      ['collation', 'Oid'],
      ['location', 'ParseLoc']
    ],
    SETTODEFAULT: [
      ['typeId', 'Oid'],
      ['typeMod', 'int32'],
      ['collation', 'Oid'],
      ['location', 'ParseLoc']
    ],
    CURRENTOFEXPR: [
      ['cvarno', 'Index'],
      ['cursor_name', 'char *'],
      ['cursor_param', 'int']
    ],
    NEXTVALUEEXPR: [
      ['seqid', 'Oid'],
      ['typeId', 'Oid']
    ],
    INFERENCEELEM: [
      ['expr', 'Node *'],
      ['infercollid', 'Oid'],
      ['inferopclass', 'Oid']
    ],
    TARGETENTRY: [
      ['expr', 'Expr *'],
      ['resno', 'AttrNumber'],
      ['resname', 'char *'],
      ['ressortgroupref', 'Index'],
      ['resorigtbl', 'Oid'],
      ['resorigcol', 'AttrNumber'],
      ['resjunk', 'bool']
    ],
    RANGETBLREF: [['rtindex', 'int']],
    JOINEXPR: [
      ['jointype', 'JoinType'],
      ['isNatural', 'bool'],
      ['larg', 'Node *'],
      ['rarg', 'Node *'],
      ['usingClause', 'List *'],
      ['join_using_alias', 'Alias *'],
      ['quals', 'Node *'],
      ['alias', 'Alias *'],
      ['rtindex', 'int']
    ],
    FROMEXPR: [
      ['fromlist', 'List *'],
      ['quals', 'Node *']
    ],
    ONCONFLICTEXPR: [
      ['action', 'OnConflictAction'],
      ['arbiterElems', 'List *'],
      ['arbiterWhere', 'Node *'],
      ['constraint', 'Oid'],
      ['onConflictSet', 'List *'],
      ['onConflictWhere', 'Node *'],
      ['exclRelIndex', 'int'],
      ['exclRelTlist', 'List *']
    ],
    DISTINCTEXPR: [
      ['opno', 'Oid'],
      ['opfuncid', 'Oid'],
      ['opresulttype', 'Oid'],
      ['opretset', 'bool'],
      ['opcollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['args', 'List *'],
      ['location', 'ParseLoc']
    ],
    NULLIFEXPR: [
      ['opno', 'Oid'],
      ['opfuncid', 'Oid'],
      ['opresulttype', 'Oid'],
      ['opretset', 'bool'],
      ['opcollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['args', 'List *'],
      ['location', 'ParseLoc']
    ],
    PARTITIONBOUNDSPEC: [
      ['strategy', 'char'],
      ['is_default', 'bool'],
      ['modulus', 'int'],
      ['remainder', 'int'],
      ['listdatums', 'List *'],
      ['lowerdatums', 'List *'],
      ['upperdatums', 'List *'],
      ['location', 'ParseLoc']
    ],
    PARTITIONRANGEDATUM: [
      ['kind', 'PartitionRangeDatumKind'],
      ['value', 'Node *'],
      ['location', 'ParseLoc']
    ]
  },
  18: {
    ALIAS: [
      ['aliasname', 'char *'],
      ['colnames', 'List *']
    ],
    RANGEVAR: [
      ['catalogname', 'char *'],
      ['schemaname', 'char *'],
      ['relname', 'char *'],
      ['inh', 'bool'],
      ['relpersistence', 'char'],
      ['alias', 'Alias *'],
      ['location', 'ParseLoc']
    ],
    TABLEFUNC: [
      ['functype', 'TableFuncType'],
      ['ns_uris', 'List *'],
      ['ns_names', 'List *'],
      ['docexpr', 'Node *'],
      ['rowexpr', 'Node *'],
      ['colnames', 'List *'],
      ['coltypes', 'List *'],
      ['coltypmods', 'List *'],
      ['colcollations', 'List *'],
      ['colexprs', 'List *'],
      ['coldefexprs', 'List *'],
      ['colvalexprs', 'List *'],
      ['passingvalexprs', 'List *'],
      ['notnulls', 'Bitmapset *'],
      ['plan', 'Node *'],
      ['ordinalitycol', 'int'],
      ['location', 'ParseLoc']
    ],
    INTOCLAUSE: [
      ['rel', 'RangeVar *'],
      ['colNames', 'List *'],
      ['accessMethod', 'char *'],
      ['options', 'List *'],
      ['onCommit', 'OnCommitAction'],
      ['tableSpaceName', 'char *'],
      ['viewQuery', 'struct Query *'],
      ['skipData', 'bool']
    ],
    EXPR: [],
    VAR: [
      ['varno', 'int'],
      ['varattno', 'AttrNumber'],
      ['vartype', 'Oid'],
      ['vartypmod', 'int32'],
      ['varcollid', 'Oid'],
      ['varnullingrels', 'Bitmapset *'],
      ['varlevelsup', 'Index'],
      ['varreturningtype', 'VarReturningType'],
      ['varnosyn', 'Index'],
      ['varattnosyn', 'AttrNumber'],
      ['location', 'ParseLoc']
    ],
    CONST: [
      ['consttype', 'Oid'],
      ['consttypmod', 'int32'],
      ['constcollid', 'Oid'],
      ['constlen', 'int'],
      ['constvalue', 'Datum'],
      ['constisnull', 'bool'],
      ['constbyval', 'bool'],
      ['location', 'ParseLoc']
    ],
    PARAM: [
      ['paramkind', 'ParamKind'],
      ['paramid', 'int'],
      ['paramtype', 'Oid'],
      ['paramtypmod', 'int32'],
      ['paramcollid', 'Oid'],
      ['location', 'ParseLoc']
    ],
    AGGREF: [
      ['aggfnoid', 'Oid'],
      ['aggtype', 'Oid'],
      ['aggcollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['aggtranstype', 'Oid'],
      ['aggargtypes', 'List *'],
      ['aggdirectargs', 'List *'],
      ['args', 'List *'],
      ['aggorder', 'List *'],
      ['aggdistinct', 'List *'],
      ['aggfilter', 'Expr *'],
      ['aggstar', 'bool'],
      ['aggvariadic', 'bool'],
      ['aggkind', 'char'],
      ['aggpresorted', 'bool'],
      ['agglevelsup', 'Index'],
      ['aggsplit', 'AggSplit'],
      ['aggno', 'int'],
      ['aggtransno', 'int'],
      ['location', 'ParseLoc']
    ],
    GROUPINGFUNC: [
      ['args', 'List *'],
      ['refs', 'List *'],
      ['cols', 'List *'],
      ['agglevelsup', 'Index'],
      ['location', 'ParseLoc']
    ],
    WINDOWFUNC: [
      ['winfnoid', 'Oid'],
      ['wintype', 'Oid'],
      ['wincollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['args', 'List *'],
      ['aggfilter', 'Expr *'],
      ['runCondition', 'List *'],
      ['winref', 'Index'],
      ['winstar', 'bool'],
      ['winagg', 'bool'],
      ['location', 'ParseLoc']
    ],
    WINDOWFUNCRUNCONDITION: [
      ['opno', 'Oid'],
      ['inputcollid', 'Oid'],
      ['wfunc_left', 'bool'],
      ['arg', 'Expr *']
    ],
    MERGESUPPORTFUNC: [
      ['msftype', 'Oid'],
      ['msfcollid', 'Oid'],
      ['location', 'ParseLoc']
    ],
    SUBSCRIPTINGREF: [
      ['refcontainertype', 'Oid'],
      ['refelemtype', 'Oid'],
      ['refrestype', 'Oid'],
      ['reftypmod', 'int32'],
      ['refcollid', 'Oid'],
      ['refupperindexpr', 'List *'],
      ['reflowerindexpr', 'List *'],
      ['refexpr', 'Expr *'],
      ['refassgnexpr', 'Expr *']
    ],
    FUNCEXPR: [
      ['funcid', 'Oid'],
      ['funcresulttype', 'Oid'],
      ['funcretset', 'bool'],
      ['funcvariadic', 'bool'],
      ['funcformat', 'CoercionForm'],
      ['funccollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['args', 'List *'],
      ['location', 'ParseLoc']
    ],
    NAMEDARGEXPR: [
      ['arg', 'Expr *'],
      ['name', 'char *'],
      ['argnumber', 'int'],
      ['location', 'ParseLoc']
    ],
    OPEXPR: [
      ['opno', 'Oid'],
      ['opfuncid', 'Oid'],
      ['opresulttype', 'Oid'],
      ['opretset', 'bool'],
      ['opcollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['args', 'List *'],
      ['location', 'ParseLoc']
    ],
    SCALARARRAYOPEXPR: [
      ['opno', 'Oid'],
      ['opfuncid', 'Oid'],
      ['hashfuncid', 'Oid'],
      ['negfuncid', 'Oid'],
      ['useOr', 'bool'],
      ['inputcollid', 'Oid'],
      ['args', 'List *'],
      ['location', 'ParseLoc']
    ],
    BOOLEXPR: [
      ['boolop', 'BoolExprType'],
      ['args', 'List *'],
      ['location', 'ParseLoc']
    ],
    SUBLINK: [
      ['subLinkType', 'SubLinkType'],
      ['subLinkId', 'int'],
      ['testexpr', 'Node *'],
      ['operName', 'List *'],
      ['subselect', 'Node *'],
      ['location', 'ParseLoc']
    ],
    SUBPLAN: [
      ['subLinkType', 'SubLinkType'],
      ['testexpr', 'Node *'],
      ['paramIds', 'List *'],
      ['plan_id', 'int'],
      ['plan_name', 'char *'],
      ['firstColType', 'Oid'],
      ['firstColTypmod', 'int32'],
      ['firstColCollation', 'Oid'],
      ['useHashTable', 'bool'],
      ['unknownEqFalse', 'bool'],
      ['parallel_safe', 'bool'],
      ['setParam', 'List *'],
      ['parParam', 'List *'],
      ['args', 'List *'],
      ['startup_cost', 'Cost'],
      ['per_call_cost', 'Cost']
    ],
    ALTERNATIVESUBPLAN: [['subplans', 'List *']],
    FIELDSELECT: [
      ['arg', 'Expr *'],
      ['fieldnum', 'AttrNumber'],
      ['resulttype', 'Oid'],
      ['resulttypmod', 'int32'],
      ['resultcollid', 'Oid']
    ],
    FIELDSTORE: [
      ['arg', 'Expr *'],
      ['newvals', 'List *'],
      ['fieldnums', 'List *'],
      ['resulttype', 'Oid']
    ],
    RELABELTYPE: [
      ['arg', 'Expr *'],
      ['resulttype', 'Oid'],
      ['resulttypmod', 'int32'],
      ['resultcollid', 'Oid'],
      ['relabelformat', 'CoercionForm'],
      ['location', 'ParseLoc']
    ],
    COERCEVIAIO: [
      ['arg', 'Expr *'],
      ['resulttype', 'Oid'],
      ['resultcollid', 'Oid'],
      ['coerceformat', 'CoercionForm'],
      ['location', 'ParseLoc']
    ],
    ARRAYCOERCEEXPR: [
      ['arg', 'Expr *'],
      ['elemexpr', 'Expr *'],
      ['resulttype', 'Oid'],
      ['resulttypmod', 'int32'],
      ['resultcollid', 'Oid'],
      ['coerceformat', 'CoercionForm'],
      ['location', 'ParseLoc']
    ],
    CONVERTROWTYPEEXPR: [
      ['arg', 'Expr *'],
      ['resulttype', 'Oid'],
      ['convertformat', 'CoercionForm'],
      ['location', 'ParseLoc']
    ],
    COLLATEEXPR: [
      ['arg', 'Expr *'],
      ['collOid', 'Oid'],
      ['location', 'ParseLoc']
    ],
    CASEEXPR: [
      ['casetype', 'Oid'],
      ['casecollid', 'Oid'],
      ['arg', 'Expr *'],
      ['args', 'List *'],
      ['defresult', 'Expr *'],
      ['location', 'ParseLoc']
    ],
    CASEWHEN: [
      ['expr', 'Expr *'],
      ['result', 'Expr *'],
      ['location', 'ParseLoc']
    ],
    CASETESTEXPR: [
      ['typeId', 'Oid'],
      ['typeMod', 'int32'],
      ['collation', 'Oid']
    ],
    ARRAYEXPR: [
      ['array_typeid', 'Oid'],
      ['array_collid', 'Oid'],
      ['element_typeid', 'Oid'],
      ['elements', 'List *'],
      ['multidims', 'bool'],
      ['list_start', 'ParseLoc'],
      ['list_end', 'ParseLoc'],
      ['location', 'ParseLoc']
    ],
    ROWEXPR: [
      ['args', 'List *'],
      ['row_typeid', 'Oid'],
      ['row_format', 'CoercionForm'],
      ['colnames', 'List *'],
      ['location', 'ParseLoc']
    ],
    ROWCOMPAREEXPR: [
      ['cmptype', 'CompareType'],
      ['opnos', 'List *'],
      ['opfamilies', 'List *'],
      ['inputcollids', 'List *'],
      ['largs', 'List *'],
      ['rargs', 'List *']
    ],
    COALESCEEXPR: [
      ['coalescetype', 'Oid'],
      ['coalescecollid', 'Oid'],
      ['args', 'List *'],
      ['location', 'ParseLoc']
    ],
    MINMAXEXPR: [
      ['minmaxtype', 'Oid'],
      ['minmaxcollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['op', 'MinMaxOp'],
      ['args', 'List *'],
      ['location', 'ParseLoc']
    ],
    SQLVALUEFUNCTION: [
      ['op', 'SQLValueFunctionOp'],
      ['type', 'Oid'],
      ['typmod', 'int32'],
      ['location', 'ParseLoc']
    ],
    XMLEXPR: [
      ['op', 'XmlExprOp'],
      ['name', 'char *'],
      ['named_args', 'List *'],
      ['arg_names', 'List *'],
      ['args', 'List *'],
      ['xmloption', 'XmlOptionType'],
      ['indent', 'bool'],
      ['type', 'Oid'],
      ['typmod', 'int32'],
      ['location', 'ParseLoc']
    ],
    JSONFORMAT: [
      ['format_type', 'JsonFormatType'],
      ['encoding', 'JsonEncoding'],
      ['location', 'ParseLoc']
    ],
    JSONRETURNING: [
      ['format', 'JsonFormat *'],
      ['typid', 'Oid'],
      ['typmod', 'int32']
    ],
    JSONVALUEEXPR: [
      ['raw_expr', 'Expr *'],
      ['formatted_expr', 'Expr *'],
      ['format', 'JsonFormat *']
    ],
    JSONCONSTRUCTOREXPR: [
      ['type', 'JsonConstructorType'],
      ['args', 'List *'],
      ['func', 'Expr *'],
      ['coercion', 'Expr *'],
      ['returning', 'JsonReturning *'],
      ['absent_on_null', 'bool'],
      ['unique', 'bool'],
      ['location', 'ParseLoc']
    ],
    JSONISPREDICATE: [
      ['expr', 'Node *'],
      ['format', 'JsonFormat *'],
      ['item_type', 'JsonValueType'],
      ['unique_keys', 'bool'],
      ['location', 'ParseLoc']
    ],
    JSONBEHAVIOR: [
      ['btype', 'JsonBehaviorType'],
      ['expr', 'Node *'],
      ['coerce', 'bool'],
      ['location', 'ParseLoc']
    ],
    JSONEXPR: [
      ['op', 'JsonExprOp'],
      ['column_name', 'char *'],
      ['formatted_expr', 'Node *'],
      ['format', 'JsonFormat *'],
      ['path_spec', 'Node *'],
      ['returning', 'JsonReturning *'],
      ['passing_names', 'List *'],
      ['passing_values', 'List *'],
      ['on_empty', 'JsonBehavior *'],
      ['on_error', 'JsonBehavior *'],
      ['use_io_coercion', 'bool'],
      ['use_json_coercion', 'bool'],
      ['wrapper', 'JsonWrapper'],
      ['omit_quotes', 'bool'],
      ['collation', 'Oid'],
      ['location', 'ParseLoc']
    ],
    JSONTABLEPATH: [
      ['value', 'Const *'],
      ['name', 'char *']
    ],
    JSONTABLEPLAN: [],
    NULLTEST: [
      ['arg', 'Expr *'],
      ['nulltesttype', 'NullTestType'],
      ['argisrow', 'bool'],
      ['location', 'ParseLoc']
    ],
    BOOLEANTEST: [
      ['arg', 'Expr *'],
      ['booltesttype', 'BoolTestType'],
      ['location', 'ParseLoc']
    ],
    MERGEACTION: [
      ['matchKind', 'MergeMatchKind'],
      ['commandType', 'CmdType'],
      ['override', 'OverridingKind'],
      ['qual', 'Node *'],
      ['targetList', 'List *'],
      ['updateColnos', 'List *']
    ],
    COERCETODOMAIN: [
      ['arg', 'Expr *'],
      ['resulttype', 'Oid'],
      ['resulttypmod', 'int32'],
      ['resultcollid', 'Oid'],
      ['coercionformat', 'CoercionForm'],
      ['location', 'ParseLoc']
    ],
    COERCETODOMAINVALUE: [
      ['typeId', 'Oid'],
      ['typeMod', 'int32'],
      ['collation', 'Oid'],
      ['location', 'ParseLoc']
    ],
    SETTODEFAULT: [
      ['typeId', 'Oid'],
      ['typeMod', 'int32'],
      ['collation', 'Oid'],
      ['location', 'ParseLoc']
    ],
    CURRENTOFEXPR: [
      ['cvarno', 'Index'],
      ['cursor_name', 'char *'],
      ['cursor_param', 'int']
    ],
    NEXTVALUEEXPR: [
      ['seqid', 'Oid'],
      ['typeId', 'Oid']
    ],
    INFERENCEELEM: [
      ['expr', 'Node *'],
      ['infercollid', 'Oid'],
      ['inferopclass', 'Oid']
    ],
    RETURNINGEXPR: [
      ['retlevelsup', 'int'],
      ['retold', 'bool'],
      ['retexpr', 'Expr *']
    ],
    TARGETENTRY: [
      ['expr', 'Expr *'],
      ['resno', 'AttrNumber'],
      ['resname', 'char *'],
      ['ressortgroupref', 'Index'],
      ['resorigtbl', 'Oid'],
      ['resorigcol', 'AttrNumber'],
      ['resjunk', 'bool']
    ],
    RANGETBLREF: [['rtindex', 'int']],
    JOINEXPR: [
      ['jointype', 'JoinType'],
      ['isNatural', 'bool'],
      ['larg', 'Node *'],
      ['rarg', 'Node *'],
      ['usingClause', 'List *'],
      ['join_using_alias', 'Alias *'],
      ['quals', 'Node *'],
      ['alias', 'Alias *'],
      ['rtindex', 'int']
    ],
    FROMEXPR: [
      ['fromlist', 'List *'],
      ['quals', 'Node *']
    ],
    ONCONFLICTEXPR: [
      ['action', 'OnConflictAction'],
      ['arbiterElems', 'List *'],
      ['arbiterWhere', 'Node *'],
      ['constraint', 'Oid'],
      ['onConflictSet', 'List *'],
      ['onConflictWhere', 'Node *'],
      ['exclRelIndex', 'int'],
      ['exclRelTlist', 'List *']
    ],
    DISTINCTEXPR: [
      ['opno', 'Oid'],
      ['opfuncid', 'Oid'],
      ['opresulttype', 'Oid'],
      ['opretset', 'bool'],
      ['opcollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['args', 'List *'],
      ['location', 'ParseLoc']
    ],
    NULLIFEXPR: [
      ['opno', 'Oid'],
      ['opfuncid', 'Oid'],
      ['opresulttype', 'Oid'],
      ['opretset', 'bool'],
      ['opcollid', 'Oid'],
      ['inputcollid', 'Oid'],
      ['args', 'List *'],
      ['location', 'ParseLoc']
    ],
    PARTITIONBOUNDSPEC: [
      ['strategy', 'char'],
      ['is_default', 'bool'],
      ['modulus', 'int'],
      ['remainder', 'int'],
      ['listdatums', 'List *'],
      ['lowerdatums', 'List *'],
      ['upperdatums', 'List *'],
      ['location', 'ParseLoc']
    ],
    PARTITIONRANGEDATUM: [
      ['kind', 'PartitionRangeDatumKind'],
      ['value', 'Node *'],
      ['location', 'ParseLoc']
    ]
  }
};
