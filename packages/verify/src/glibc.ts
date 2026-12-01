// What a Linux binary needs of the system's C library, read from the output of `objdump -T` on it:
// the highest glibc version it asks for and whether it asks for a libstdc++ name, and the problems
// that make against a platform's floor (`release-targets.ts`). The reading is pure, over the text;
// glibc-check.ts runs `objdump` and ends with the exit code

// A glibc version a symbol is tagged with, as objdump writes it: `GLIBC_2.17`. `GLIBCXX_` is not
// matched: its letters stand where the digits must
const GLIBC_VERSION = /\bGLIBC_(\d+(?:\.\d+)*)\b/g;

// A name that ties a binary to the system's libstdc++, which a glibc floor does not cover: any
// name that starts so, versions (`GLIBCXX_3.4.30`) and nodes such as `CXXABI_TM_1` alike
const LIBSTDCXX_NAME = /\b(?:GLIBCXX|CXXABI)_/;

/**
 * What a binary needs of the system's C library.
 */
export type GlibcNeeds = {
  /** The highest `GLIBC_` version any symbol carries, as written (`2.17`); `undefined` for none. */
  highest: string | undefined;
  /** Whether any `GLIBCXX_` or `CXXABI_` name appears: the binary needs the system's libstdc++. */
  libstdcxx: boolean;
};

/**
 * Compares two dotted versions as numbers, part by part, so `2.9` is below `2.17`. A version with
 * fewer parts counts the missing ones as zero (`2.17` equals `2.17.0`).
 *
 * @param a - A version of digits and dots, like `2.17`.
 * @param b - Another.
 * @returns A negative number when `a` is lower, a positive one when it is higher, 0 when equal.
 */
export function compareVersions(a: string, b: string): number {
  // 1. Each version's parts as numbers
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);

  // 2. The first part that differs decides; a part a version lacks is 0
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/**
 * Reads what a binary needs of glibc from the output of `objdump -T <binary>`.
 *
 * @param objdump - The output's text.
 * @returns The highest glibc version in it and whether a libstdc++ name appears in it.
 */
export function glibcNeeds(objdump: string): GlibcNeeds {
  // 1. Every glibc version named in the output, and the highest of them
  let highest: string | undefined;
  for (const [, version] of objdump.matchAll(GLIBC_VERSION)) {
    // Satisfies noUncheckedIndexedAccess: the pattern's one group always matched
    if (version === undefined) continue;
    if (highest === undefined || compareVersions(version, highest) > 0) highest = version;
  }

  // 2. Whether the binary names libstdc++
  return { highest, libstdcxx: LIBSTDCXX_NAME.test(objdump) };
}

/**
 * Checks a Linux binary against its platform's glibc floor.
 *
 * @param objdump - The output of `objdump -T <binary>`.
 * @param floor - The highest glibc version the binary may need, like `2.17`.
 * @returns Each problem as a sentence without a full stop: no `GLIBC_` version at all (not a glibc
 * binary, or not an objdump output), a highest version above the floor, a `GLIBCXX_` or `CXXABI_`
 * name. None when the binary is within its floor.
 */
export function glibcProblems(objdump: string, floor: string): string[] {
  const problems: string[] = [];
  const needs = glibcNeeds(objdump);

  // 1. A version above the floor, or none to compare at all
  if (needs.highest === undefined) {
    problems.push('no GLIBC_ version appears in the output: this is not a glibc binary');
  } else if (compareVersions(needs.highest, floor) > 0) {
    problems.push(`the binary needs GLIBC_${needs.highest}, above the floor GLIBC_${floor}`);
  }

  // 2. A libstdc++ name, which the system's libstdc++ would have to provide
  if (needs.libstdcxx) {
    problems.push('a GLIBCXX_ or CXXABI_ name appears: the binary needs the system libstdc++');
  }
  return problems;
}
