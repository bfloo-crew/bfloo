// The version `bfloo --version` prints: the one a release build stamps in, or a development one

// The version a release build stamps in: `bun build --define` replaces this name with a string at
// compile time (`scripts/build.ts --version`). A build that defines nothing leaves it undeclared at
// run time, which only `typeof` may read without throwing
declare const BFLOO_VERSION: string | undefined;

/**
 * The version `bfloo --version` prints, and the one the records and the crash report carry: the
 * version a release build stamped in (`0.1.0`, `0.1.0-rc.1`), or `0.0.0-dev` for a build from
 * source, which stamps none (as of 2026-11-30).
 */
export const VERSION = typeof BFLOO_VERSION === 'string' ? BFLOO_VERSION : '0.0.0-dev';
