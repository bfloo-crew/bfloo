// Reads the options of scripts/build.ts: `--version`, the version a release build stamps into the
// binary, `--outfile`, where the binary is written, and the two a build for another platform
// needs: `--target`, the platform Bun compiles for, and `--compile-executable-path`, the Bun
// executable it compiles on

import { statSync } from 'node:fs';
import { resolve } from 'node:path';

/** The one line of usage a refused call to scripts/build.ts is answered with, after the problem. */
export const BUILD_USAGE =
  'usage: bun scripts/build.ts [--version <x.y.z[-rc.N]>] [--outfile <path>] ' +
  '[--target <bun-os-arch>] [--compile-executable-path <path>]';

// A number as Semantic Versioning writes it: 0, or digits with no leading zero
const NUMBER = '(?:0|[1-9][0-9]*)';

// A version a release stamps: MAJOR.MINOR.PATCH, then optionally `-rc.N` with N at least 1. The
// value is written into a compile flag, so nothing else passes: no `v`, no build metadata, no
// space or quote
const VERSION_FORM = new RegExp(`^${NUMBER}\\.${NUMBER}\\.${NUMBER}(?:-rc\\.[1-9][0-9]*)?$`);

// The option that gives the version to stamp
const VERSION_OPTION = '--version';

// The option that gives the path the binary is written to
const OUTFILE_OPTION = '--outfile';

// The option that gives Bun's name for the platform to compile for
const TARGET_OPTION = '--target';

// The option that gives the Bun executable the binary is built on
const EXECUTABLE_OPTION = '--compile-executable-path';

// The options the script takes
const KNOWN_OPTIONS = [VERSION_OPTION, OUTFILE_OPTION, TARGET_OPTION, EXECUTABLE_OPTION] as const;

// A target as Bun names one (`bun-linux-arm64`): lowercase words joined by hyphens, the first of
// them `bun`. The value is written into a compile flag, so nothing else passes: no space, quote,
// equals sign or capital. The script does not know which targets Bun has, only this form
const TARGET_FORM = /^bun(?:-[a-z0-9]+)+$/;

/**
 * What a call to scripts/build.ts asked for. A field the call did not give is `undefined`.
 */
export type BuildOptions = {
  /** The version to stamp into the binary, already checked against the form a release has. */
  version: string | undefined;
  /** The path the binary is written to, as given: not yet resolved against any folder. */
  outfile: string | undefined;
  /** Bun's name for the platform to compile for, already checked against the form of one. */
  target: string | undefined;
  /**
   * The path of the Bun executable to compile on, as given: not yet resolved against any folder,
   * nor checked to exist (see {@link resolveCompileExecutable}). Only ever given with a target.
   */
  compileExecutablePath: string | undefined;
};

/**
 * Reads the arguments of a call to scripts/build.ts: `--version <x.y.z>` or `--version
 * <x.y.z-rc.N>`, `--outfile <path>`, `--target <bun-os-arch>` and `--compile-executable-path
 * <path>`, each at most once, the option then its value as the next argument. A call with nothing
 * gives no option.
 *
 * @param args - The arguments after the script's name.
 * @returns The options, or `{ problem }` for the first thing wrong with the call: an unknown
 * option, an option given twice, an option with no value, a version or a target of another form,
 * an executable with no target, an argument that is no option's value. Every problem is a sentence
 * without a full stop, to print above {@link BUILD_USAGE}.
 */
export function parseBuildOptions(
  args: readonly string[]
): { options: BuildOptions } | { problem: string } {
  // 1. What each option was given, filled in as the arguments are walked
  const given = new Map<string, string>();

  // 2. Every argument, in order: an option takes the one after it as its value
  for (let index = 0; index < args.length; index++) {
    // Satisfies noUncheckedIndexedAccess: an index inside the loop's bounds is never undefined
    const arg = args[index];
    if (arg === undefined) continue;

    // A word that is no option is a stray argument: the value of an option is taken below, with
    // its option, so none arrives here
    if (!arg.startsWith('--')) return { problem: `unexpected argument '${arg}'` };

    // An option this script does not have
    const name = KNOWN_OPTIONS.find((known) => known === arg);
    if (name === undefined) return { problem: `unknown option '${arg}'` };
    if (given.has(name)) return { problem: `'${name}' is given twice` };

    // The value is the next argument, and another option is no value
    const value = args[index + 1];
    if (value === undefined || value.startsWith('--')) {
      return { problem: `'${name}' needs a value` };
    }
    given.set(name, value);
    index++;
  }

  // 3. The version, held to the form a release has
  const version = given.get(VERSION_OPTION);
  if (version !== undefined && !VERSION_FORM.test(version)) {
    return {
      problem:
        `'${version}' is not a version to stamp: write MAJOR.MINOR.PATCH, with -rc.N after it ` +
        'for a release candidate, no number with a leading zero and N at least 1 (1.2.3, 1.2.3-rc.4)'
    };
  }

  // 4. The outfile, which must name something
  const outfile = given.get(OUTFILE_OPTION);
  if (outfile === '') return { problem: `'${OUTFILE_OPTION}' needs a value` };

  // 5. The target, held to the form Bun's names have
  const target = given.get(TARGET_OPTION);
  if (target !== undefined && !TARGET_FORM.test(target)) {
    return {
      problem:
        `'${target}' is not a target to compile for: write Bun's name for one, lowercase words ` +
        'joined by hyphens and starting with bun- (bun-linux-arm64)'
    };
  }

  // 6. The executable, which must name something and comes with its target: without the matching
  // target the compile fails or builds on another runtime (measured with Bun 1.4.4)
  const compileExecutablePath = given.get(EXECUTABLE_OPTION);
  if (compileExecutablePath === '') return { problem: `'${EXECUTABLE_OPTION}' needs a value` };
  if (compileExecutablePath !== undefined && target === undefined) {
    return {
      problem:
        `'${EXECUTABLE_OPTION}' needs '${TARGET_OPTION}' too: the executable builds only for ` +
        'the target it was made for'
    };
  }

  return { options: { version, outfile, target, compileExecutablePath } };
}

/**
 * Resolves the Bun executable a call gave against the folder the script was started from, and
 * checks that it is an existing file (a link to one counts).
 *
 * @param path - The `--compile-executable-path` value, as given.
 * @param cwd - The folder the script was started from.
 * @returns The absolute path, or `{ problem }` when nothing is there or what is there is no file.
 * The problem is a sentence without a full stop, to print above {@link BUILD_USAGE}.
 */
export function resolveCompileExecutable(
  path: string,
  cwd: string
): { path: string } | { problem: string } {
  // 1. The path against the folder the script started in
  const absolute = resolve(cwd, path);

  // 2. What is there: nothing, a folder and a file are told apart; `statSync` follows a link
  const found = statSync(absolute, { throwIfNoEntry: false });
  if (found === undefined) return { problem: `'${path}' is no file: nothing is there` };
  if (!found.isFile()) return { problem: `'${path}' is no file: it is not a regular file` };
  return { path: absolute };
}
