// Reads the options of scripts/build.ts: `--version`, the version a release build stamps into the
// binary, and `--outfile`, where the binary is written

/** The one line of usage a refused call to scripts/build.ts is answered with, after the problem. */
export const BUILD_USAGE =
  'usage: bun scripts/build.ts [--version <x.y.z[-rc.N]>] [--outfile <path>]';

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

// The options the script takes
const KNOWN_OPTIONS = [VERSION_OPTION, OUTFILE_OPTION] as const;

/**
 * What a call to scripts/build.ts asked for. A field the call did not give is `undefined`.
 */
export type BuildOptions = {
  /** The version to stamp into the binary, already checked against the form a release has. */
  version: string | undefined;
  /** The path the binary is written to, as given: not yet resolved against any folder. */
  outfile: string | undefined;
};

/**
 * Reads the arguments of a call to scripts/build.ts: `--version <x.y.z>` or `--version
 * <x.y.z-rc.N>`, and `--outfile <path>`, each at most once, the option then its value as the next
 * argument. A call with nothing gives no version and no outfile.
 *
 * @param args - The arguments after the script's name.
 * @returns The options, or `{ problem }` for the first thing wrong with the call: an unknown
 * option, an option given twice, an option with no value, a version of another form, an argument
 * that is no option's value. Every problem is a sentence without a full stop, to print above
 * {@link BUILD_USAGE}.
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

  return { options: { version, outfile } };
}
