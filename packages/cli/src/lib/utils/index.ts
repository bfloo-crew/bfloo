// lib/utils: small helpers that know nothing of the product, one topic a file: constants.ts (their
// settings), english.ts (text written as a sentence is), nearest.ts (what a mistyped word meant),
// error-code.ts (an error's code, and a file's in words). It imports nothing of src/

export { listed, withFullStop } from './english.ts';
export { errorCode, reason } from './error-code.ts';
export { nearest } from './nearest.ts';
