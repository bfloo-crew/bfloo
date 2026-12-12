// The shapes of the node-tree area: a parsed tree, what each field of a node means, the table of
// them, what a normalized tree is made of and what the caller gives to resolve ids

/** A node written as `{TAG :field value …}`. */
export interface TreeNode {
  /** Always `'node'`. */
  kind: 'node';
  /** The node's tag as written, in capitals: `FUNCEXPR`. */
  tag: string;
  /** Its fields by name, without the colon, in the order they were written. */
  fields: ReadonlyMap<string, NodeValue>;
}

/** A list written as `( … )`: the values in it, in order. Empty for `()`. */
export interface TreeList {
  /** Always `'list'`. */
  kind: 'list';
  /** The list's values. */
  items: readonly NodeValue[];
}

/**
 * What a list of numbers holds, by the letter it is written with.
 *
 * | Option   | Written as | Holds                                  |
 * | -------- | ---------- | -------------------------------------- |
 * | `int`    | `(i …)`    | Integers, such as attribute numbers    |
 * | `oid`    | `(o …)`    | Object ids                             |
 * | `xid`    | `(x …)`    | Transaction ids                        |
 * | `bitmap` | `(b …)`    | The members of a set of small integers |
 */
export type NumbersType = 'int' | 'oid' | 'xid' | 'bitmap';

/** A list of numbers written as `(i …)`, `(o …)`, `(x …)` or `(b …)`. */
export interface TreeNumbers {
  /** Always `'numbers'`. */
  kind: 'numbers';
  /** What the numbers are. */
  type: NumbersType;
  /** The numbers, in order. Empty for `(i)`. */
  values: readonly number[];
}

/** The value `<>`: NULL or an empty list. */
export interface TreeNull {
  /** Always `'null'`. */
  kind: 'null';
}

/** A value of a type passed by its bytes, written as `length [ b b … ]`. */
export interface TreeDatum {
  /** Always `'datum'`. */
  kind: 'datum';
  /**
   * The length the text states. For a type passed by reference it is the number of bytes; for a
   * type passed by value it is the type's own length (4 for an integer) while `bytes` holds the
   * whole word the value sits in (8), so the two are not equal.
   */
  length: number;
  /**
   * The bytes, each from 0 to 255. A server writes a byte as a signed `char` or an unsigned one,
   * by its platform (an x86 server prints 255 as -1); the reader takes each modulo 256, so the
   * same value reads the same on both.
   */
  bytes: readonly number[];
}

/** A word or a string: a number, `true`, `false`, a name, or a string in quotes. */
export interface TreeToken {
  /** Always `'token'`. */
  kind: 'token';
  /** The text, without the quotes of a quoted one and with its backslashes taken out. */
  text: string;
  /** Whether it was written in double quotes, as the text of a string node is. */
  quoted: boolean;
}

/**
 * Any value a stored tree holds.
 *
 * | `kind`    | Interface           |
 * | --------- | ------------------- |
 * | `node`    | {@link TreeNode}    |
 * | `list`    | {@link TreeList}    |
 * | `numbers` | {@link TreeNumbers} |
 * | `null`    | {@link TreeNull}    |
 * | `datum`   | {@link TreeDatum}   |
 * | `token`   | {@link TreeToken}   |
 */
export type NodeValue = TreeNode | TreeList | TreeNumbers | TreeNull | TreeDatum | TreeToken;

/**
 * The catalogs whose ids a node holds, and so what `keys.id` is asked to name.
 *
 * | Option            | An id of       | Held by                                                  |
 * | ----------------- | -------------- | -------------------------------------------------------- |
 * | `type`            | `pg_type`      | most nodes: `Var.vartype`, `Const.consttype`             |
 * | `collation`       | `pg_collation` | most nodes: `Var.varcollid`, `CollateExpr.collOid`       |
 * | `function`        | `pg_proc`      | `FuncExpr.funcid`                                        |
 * | `operator`        | `pg_operator`  | `OpExpr.opno`, `ScalarArrayOpExpr.opno`, `RowCompareExpr.opnos` |
 * | `operator-family` | `pg_opfamily`  | `RowCompareExpr.opfamilies`                              |
 */
export type Catalog = 'type' | 'collation' | 'function' | 'operator' | 'operator-family';

/**
 * What a field of a node means, which decides how it is compared.
 *
 * | Kind                 | The field is                                         | Normalized as             |
 * | -------------------- | ---------------------------------------------------- | ------------------------- |
 * | `plain`              | A number, a word or a flag, compared as written      | The text, or a list's values |
 * | `ignored`            | Nothing for equality: a location, a cast's spelling, a derived id | Left out |
 * | `child`              | A node, a list or NULL, read by its own tag's table  | The node, the items, `null` |
 * | `column`             | An attribute number of the tree's relation           | What `keys.column` says   |
 * | `datum`              | The bytes of a constant, read with its node's types  | What `keys.datum` says    |
 * | `field-number`       | An attribute number of the type of its node's `arg`  | What `keys.fieldNumber` says |
 * | `row-arguments`      | The arguments of a row, read with its `row_typeid`   | The places `keys.rowArguments` keeps |
 * | {@link IdKind}       | The id of one object of that catalog                 | What `keys.id` says       |
 * | {@link IdsKind}      | A list of ids of objects of that catalog             | The list of what `keys.id` says |
 */
export type FieldKind =
  | 'plain'
  | 'ignored'
  | 'child'
  | 'column'
  | 'datum'
  | 'field-number'
  | 'row-arguments'
  | IdKind
  | IdsKind;

/** A field that holds the id of one object: `{ id: 'type' }`. */
export interface IdKind {
  /** The catalog the id is from. */
  id: Catalog;
}

/** A field that holds a list of ids, written `(o …)`: `{ ids: 'operator' }`. */
export interface IdsKind {
  /** The catalog every id in the list is from. */
  ids: Catalog;
}

/** What one tag of a table knows about its node. */
export interface NodeSpec {
  /** Every field the node's text form writes, by its name, in the order it is normalized. */
  fields: ReadonlyMap<string, FieldKind>;
  /**
   * The name of the field that holds the type of the node's result, where it has one. The kind
   * `field-number` needs it: it reads the composite type of its node's argument from the
   * argument's own field. The kind `row-arguments` reads the row's own type from the node's own
   * field (a row names `row_typeid`), and a NULL written for an attribute of a row is typed by the
   * field of the outermost node that holds it.
   */
  resultType?: string;
}

/** The nodes one PostgreSQL major can store, by their tag in capitals (`FUNCEXPR`). */
export type NodeFields = ReadonlyMap<string, NodeSpec>;

/**
 * A normalized tree: plain data, with no id or number that means something only in one database,
 * which two databases can compare by value. A node is `{ tag, fields }`. A place of a typed row's
 * arguments that holds NULL is `{ nullOf }`, `nullOf` being what `keys.id` says of the type of the
 * attribute: the same record whether the row writes the NULL or was stored before the attribute
 * existed, and no node, as a node has a `tag`.
 */
export type Normalized =
  string | number | boolean | null | readonly Normalized[] | NormalizedRecord;

/** An object of a normalized tree: its keys by name, each a normalized value. */
export type NormalizedRecord = { readonly [key: string]: Normalized };

/** What a key answers when it named the thing. */
export interface KeyNormalized {
  /** What the id, the column or the constant means outside the database. */
  normalized: Normalized;
}

/** What a key answers when it could not: the walk stops with it. */
export interface KeyProblem {
  /** A sentence saying why, which the walk puts after the node and field it was asked for. */
  problem: string;
  /** Why the key refuses on purpose; absent means a gap in what the key reads, never a refusal. */
  refused?: KeyRefusal;
}

/**
 * Why a key refuses a value on purpose: it holds ids that mean nothing outside their database. The
 * walk carries it out beside the sentence, so a caller tells the refusal from a gap in what the
 * key reads without reading words.
 */
export interface KeyRefusal {
  /** The name of the type that holds the ids (`oid`): the one inside an array or a composite. */
  type: string;
  /** What its numbers are, in the words that follow "holds" (`object ids`). */
  holds: string;
  /** Whether what a value of it stands for can be written by its name instead of a number. */
  byName: boolean;
  /**
   * The identity of the type of the whole value, which differs from `type` for an array, a domain, a
   * range or a composite made of it; set by the key that knows it, absent where it does not.
   */
  valueType?: Normalized;
}

/** What a key answers: the normalized value, or why it could not make one. */
export type KeyResult = KeyNormalized | KeyProblem;

/**
 * What `keys.rowArguments` answers: which places of a typed row's arguments mean something, or why
 * the key could not say.
 *
 * A row of a named type holds one argument for each attribute of the type as it was when the row
 * was stored, the dropped attributes' places included: PostgreSQL puts a NULL constant in a place
 * whose attribute is dropped and skips that place when it prints or runs the row, whatever the
 * place holds.
 *
 * | Form             | Means                                                                   |
 * | ---------------- | ----------------------------------------------------------------------- |
 * | `{ all: true }`  | Every argument is kept as written, and none is added                    |
 * | `{ keep, live }` | Only the places of live attributes are kept, the lacking ones filled    |
 * | `{ problem }`    | The key could not say, and the walk stops with the sentence             |
 *
 * A row stored before an attribute was added holds fewer arguments than the type has attributes,
 * and PostgreSQL prints and runs each missing live place as a NULL: the walk fills the places up to
 * the number of live attributes with `{ nullOf }` of the attribute's type, and reads an argument
 * that is a NULL written for the place as that same record, so the two rows read alike.
 */
export type RowArgumentsResult =
  | {
      /** Always `true`: every argument is kept as written. */
      all: true;
    }
  | {
      /**
       * One entry for each argument, in order: `true` for a place whose attribute is live, `false`
       * for a dropped one, which is left out.
       */
      keep: readonly boolean[];
      /** The id of the type of each live attribute the type has now, in order. */
      live: readonly number[];
    }
  | KeyProblem;

/**
 * What a constant's datum is read with: the fields of its node, and its bytes.
 *
 * **What `bytes` is.** The bytes are in the server's own byte order, and what they hold depends on
 * the type:
 *
 * - **A type passed by value** (`byValue`): `bytes` is the whole machine word the value sits in
 *   (8 bytes), and only the first `length` of them are the value, which of the word's bytes that
 *   is depends on the server's byte order.
 * - **A type of variable length** (`length` is -1, or -2 for a C string): `bytes` starts with the
 *   value's header, which is 1 byte for a short value and 4 for any other, so two equal values may
 *   carry either.
 * - **Ids inside the bytes.** Several types hold the ids of other objects in their bytes: the
 *   `reg*` types, an enum's value, an array's element type, a composite's type and a range's
 *   subtype. The key must read them by `type` and name each one, or two databases whose ids differ
 *   would read as different (or, worse, two different objects with the same id as the same).
 */
export interface DatumPart {
  /** The id of the constant's type (`consttype`). */
  type: number;
  /** The type's modifier (`consttypmod`), -1 for none. */
  typeModifier: number;
  /** The length of the type in bytes (`constlen`), -1 for a variable one, -2 for a C string. */
  length: number;
  /** Whether the type is passed by value (`constbyval`). */
  byValue: boolean;
  /** Whether the constant is NULL (`constisnull`): then `bytes` is empty. */
  isNull: boolean;
  /** The datum's bytes, each from 0 to 255, in the server's own byte order. */
  bytes: readonly number[];
}

/**
 * What the caller gives to say what an id or a number means outside one database. Each key
 * answers with a normalized value or a problem, and a problem stops the walk.
 */
export interface NormalizeKeys {
  /**
   * Names the object an id stands for.
   *
   * @param catalog - The catalog the field's kind says the id is from.
   * @param oid - The id as written, 0 included: it stands for nothing, and the key says how.
   */
  id: (catalog: Catalog, oid: number) => KeyResult;
  /**
   * Names a column of the relation the tree belongs to: for a default, a generated column or a
   * check, a column of its table; for an index's expressions or predicate, a column of the indexed
   * table.
   *
   * @param attnum - The attribute number as written: 0 for a whole row, below 0 for a system column.
   */
  column: (attnum: number) => KeyResult;
  /**
   * Reads a constant's bytes, and names every id inside them. The contract of `bytes` is
   * {@link DatumPart}'s: the whole word for a type passed by value, a header on a value of
   * variable length, the server's byte order, and ids inside the bytes of several types.
   *
   * @param datum - The constant's type and the bytes, with what it says of them.
   */
  datum: (datum: DatumPart) => KeyResult;
  /**
   * Names an attribute of a composite type.
   *
   * The composite type can be the anonymous `record` (id 2249), which names no attributes: a key
   * that compares across databases must refuse it, as the same number then names nothing.
   *
   * @param compositeType - The id of the type the attribute belongs to.
   * @param number - The attribute number as written.
   */
  fieldNumber: (compositeType: number, number: number) => KeyResult;
  /**
   * Says which places of a typed row's arguments to keep.
   *
   * A key that compares across databases drops the places of dropped attributes, since two
   * databases with the same type need not have dropped the same ones: production may have dropped
   * an attribute that the replay never made (as of 2026-12-11). The anonymous `record` (id 2249)
   * names no attributes and keeps every argument. A key that compares within one database keeps
   * every argument too.
   *
   * @param rowType - The id of the row's type (`row_typeid`).
   * @param count - The number of arguments the row holds. A type with fewer attributes than that
   * is a problem.
   */
  rowArguments: (rowType: number, count: number) => RowArgumentsResult;
}
