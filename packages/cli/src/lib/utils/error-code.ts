// An error's code, read once for every kind of error that carries one (the system's, TLS's, a
// database's), and the system's codes for a file put into a few words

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

// The system's codes for a file that can't be looked at or read, in a person's words
const REASONS = new Map([
  ['EACCES', 'permission denied'],
  ['EPERM', 'permission denied'],
  ['ELOOP', 'a symbolic link points back at itself'],
  ['EISDIR', 'it is a folder']
]);

/**
 * Says in a few words why the system refused to look at or read a file.
 *
 * | Code     | Reason                                  |
 * | -------- | --------------------------------------- |
 * | `EACCES` | `permission denied`                     |
 * | `EPERM`  | `permission denied`                     |
 * | `ELOOP`  | `a symbolic link points back at itself` |
 * | `EISDIR` | `it is a folder`                        |
 *
 * @param code - The system's error code, such as `EACCES`.
 * @returns The reason in words, or the code itself for one without words here.
 */
export function reason(code: string): string {
  return REASONS.get(code) ?? code;
}
