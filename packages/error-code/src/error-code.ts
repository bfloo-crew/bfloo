// An error's code, read once for every kind of error that carries one (the system's, TLS's, a
// database's), the system's codes for a file put into a few words, and the conditions of the
// SQLSTATEs an expression evaluated on a row ends with (as of 2026-12-11)

/**
 * Reads the code an error carries, such as `ENOENT`, `CERT_HAS_EXPIRED` or `28P01`: from anything
 * thrown, as the libraries throw errors and objects alike.
 *
 * @param error - What was thrown.
 * @returns Its code, or `undefined` when it carries no code as text.
 */
export function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
    ? error.code
    : undefined;
}

// The system's codes for a file that can't be looked at, read or written, in a person's words
const REASONS = new Map([
  ['EACCES', 'permission denied'],
  ['EPERM', 'permission denied'],
  ['ELOOP', 'a symbolic link points back at itself'],
  ['EISDIR', 'it is a folder'],
  ['ENOTDIR', 'part of the path is a file, not a folder'],
  ['ENOSPC', 'the disk is full'],
  ['EROFS', 'the disk is read-only'],
  ['EEXIST', 'something is there already'],
  ['ENOENT', 'nothing is at that path'],
  ['EBADF', 'no such stream is open']
]);

/**
 * Says in a few words why the system refused to look at, read or write a file.
 *
 * | Code      | Reason                                      |
 * | --------- | ------------------------------------------- |
 * | `EACCES`  | `permission denied`                         |
 * | `EPERM`   | `permission denied`                         |
 * | `ELOOP`   | `a symbolic link points back at itself`     |
 * | `EISDIR`  | `it is a folder`                            |
 * | `ENOTDIR` | `part of the path is a file, not a folder`  |
 * | `ENOSPC`  | `the disk is full`                          |
 * | `EROFS`   | `the disk is read-only`                     |
 * | `EEXIST`  | `something is there already`                |
 * | `ENOENT`  | `nothing is at that path`                   |
 * | `EBADF`   | `no such stream is open`                    |
 *
 * @param code - The system's error code, such as `EACCES`.
 * @returns The reason in words, or the code itself for one without words here.
 */
export function reason(code: string): string {
  return REASONS.get(code) ?? code;
}

// The SQLSTATEs a statement that evaluates an expression on a row ends with, each with the name
// PostgreSQL gives its condition, as words (as of 2026-12-11): data exceptions (class 22), what a
// function raises itself, and the names an expression can fail to resolve at run time
const SQLSTATE_CONDITIONS = new Map([
  ['22001', 'string data right truncation'],
  ['22002', 'null value, no indicator parameter'],
  ['22003', 'numeric value out of range'],
  ['22004', 'null value not allowed'],
  ['22005', 'error in assignment'],
  ['22007', 'invalid datetime format'],
  ['22008', 'datetime field overflow'],
  ['2200B', 'escape character conflict'],
  ['2200F', 'zero length character string'],
  ['22012', 'division by zero'],
  ['22015', 'interval field overflow'],
  ['22018', 'invalid character value for cast'],
  ['22019', 'invalid escape character'],
  ['2201B', 'invalid regular expression'],
  ['2201E', 'invalid argument for logarithm'],
  ['2201F', 'invalid argument for power function'],
  ['2201G', 'invalid argument for width bucket function'],
  ['22021', 'character not in repertoire'],
  ['22022', 'indicator overflow'],
  ['22023', 'invalid parameter value'],
  ['22024', 'unterminated C string'],
  ['22025', 'invalid escape sequence'],
  ['22026', 'string data length mismatch'],
  ['22027', 'trim error'],
  ['2202E', 'array subscript error'],
  ['22P01', 'floating point exception'],
  ['22P02', 'invalid text representation'],
  ['22P03', 'invalid binary representation'],
  ['22P04', 'bad copy file format'],
  ['22P05', 'untranslatable character'],
  ['22P06', 'nonstandard use of escape character'],
  ['22030', 'duplicate JSON object key value'],
  ['22032', 'invalid JSON text'],
  ['22033', 'invalid SQL JSON subscript'],
  ['22034', 'more than one SQL JSON item'],
  ['22035', 'no SQL JSON item'],
  ['22036', 'non-numeric SQL JSON item'],
  ['22037', 'non-unique keys in a JSON object'],
  ['22038', 'singleton SQL JSON item required'],
  ['22039', 'SQL JSON array not found'],
  ['2203A', 'SQL JSON member not found'],
  ['2203B', 'SQL JSON number not found'],
  ['2203C', 'SQL JSON object not found'],
  ['2203D', 'too many JSON array elements'],
  ['2203E', 'too many JSON object members'],
  ['2203F', 'SQL JSON scalar required'],
  ['2203G', 'SQL JSON item cannot be cast to target type'],
  ['21000', 'cardinality violation'],
  ['38000', 'external routine exception'],
  ['38001', 'containing SQL not permitted'],
  ['38002', 'modifying SQL data not permitted'],
  ['38003', 'prohibited SQL statement attempted'],
  ['38004', 'reading SQL data not permitted'],
  ['39000', 'external routine invocation exception'],
  ['42501', 'insufficient privilege'],
  ['42702', 'ambiguous column'],
  ['42725', 'ambiguous function'],
  ['42804', 'datatype mismatch'],
  ['42883', 'undefined function'],
  ['42P01', 'undefined table'],
  ['53200', 'out of memory'],
  ['53100', 'disk full'],
  ['53300', 'too many connections'],
  ['54001', 'statement too complex'],
  ['54011', 'too many columns'],
  ['54023', 'too many arguments'],
  ['P0001', 'raise exception'],
  ['P0002', 'no data found'],
  ['P0003', 'too many rows'],
  ['P0004', 'assert failure']
]);

/**
 * Says in a few words which condition a SQLSTATE names, as PostgreSQL's own table of error codes
 * does (the condition name, spaces in place of underscores), for the codes a statement that
 * evaluates an expression on a row can end with: a data exception such as `22P02`, the codes a
 * function raises (`P0001`) and a few others. It never gives the server's message, which can quote
 * a value of the row.
 *
 * | Code    | Condition                    |
 * | ------- | ---------------------------- |
 * | `22P02` | `invalid text representation` |
 * | `22012` | `division by zero`           |
 * | `22003` | `numeric value out of range` |
 * | `P0001` | `raise exception`            |
 *
 * @param code - A SQLSTATE, such as `22P02`.
 * @returns The condition in words, or `undefined` for a code without words here.
 */
export function conditionOf(code: string): string | undefined {
  return SQLSTATE_CONDITIONS.get(code);
}
