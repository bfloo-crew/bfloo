// What `bun run verify` is asked on its command line: the options (`-v`, `-q`, `-h`) and the names
// of the checks to run, read strictly. A wrong call comes back as a value with the one line that
// says what is wrong, for main.ts to print above the usage with exit code 2

/** The name of a check, as a person types it. */
export type CheckName = 'bun' | 'lockfile' | 'formatting' | 'types' | 'lint' | 'tests';

/**
 * The checks' names, in the order they run, each with the other words that name it. A name is
 * matched ignoring case.
 */
export const CHECK_NAMES: readonly { name: CheckName; aliases: readonly string[] }[] = [
  { name: 'bun', aliases: [] },
  { name: 'lockfile', aliases: [] },
  { name: 'formatting', aliases: ['format'] },
  { name: 'types', aliases: [] },
  { name: 'lint', aliases: [] },
  { name: 'tests', aliases: [] }
];

/** What a call to verify asks for. */
export interface Call {
  /** Which way: `run` for the checks, `help` for the usage. */
  kind: 'run' | 'help';
  /** Whether each tool's own output streams as it runs (`-v`). */
  verbose: boolean;
  /** Whether only the verdict, and a failure's report, is printed (`-q`). */
  quiet: boolean;
  /** The checks asked for by name, in the order they run; none: every check. */
  names: CheckName[];
}

/** A call that can't be understood: the one line saying why. */
export interface WrongCall {
  /** What is wrong, one line, such as `verify has no option -x`. */
  problem: string;
}

/**
 * The usage of `bun run verify`: its options, the names of the checks and its exit codes.
 *
 * @returns The usage, lines joined by newlines, no trailing newline.
 */
export function usage(): string {
  const names = CHECK_NAMES.map(({ name }) => name).join(', ');
  return [
    'Usage: bun run verify [options] [check...]',
    '',
    'Runs the checks of the code and the lockfile, one at a time.',
    '',
    'Options:',
    '  -q, --quiet    print only the verdict, and a failed check with its output',
    '  -v, --verbose  stream each tool’s own output as it runs',
    '  -h, --help     show this usage',
    '',
    `Checks (any of them, in any case; \`format\` is formatting): ${names}`,
    'With none named, every check runs. The Bun version always runs first.',
    '',
    'Exit codes: 0 every check passed, 1 a check failed, 2 a wrong call,',
    '130 stopped with Ctrl+C, 143 stopped with SIGTERM.'
  ].join('\n');
}

// An argument as a line may show it: each control character (an escape code's first one among
// them) replaced by `�`, so a wrong call never acts on the terminal it is printed to
// eslint-disable-next-line no-control-regex -- the control characters are what this replaces
const printable = (arg: string) => arg.replace(/[\x00-\x1f\x7f]/g, '�');

// How many edits apart a word may be from a check's name and still be offered for it
const NEAREST_DISTANCE = 2;

// How many single-character edits turn one word into another: a change, a drop, an add, or a swap
// of two neighbours, each one edit
function distance(from: string, to: string): number {
  // 1. The table: the cell at row i, column j is the distance between the first i characters of
  // `from` and the first j of `to`; the first row and column are all drops or all adds
  const table = Array.from({ length: from.length + 1 }, (_, row) =>
    Array.from({ length: to.length + 1 }, (_, column) =>
      row === 0 ? column : column === 0 ? row : 0
    )
  );
  const at = (row: number, column: number) => table[row]?.[column] ?? 0;

  // 2. Each cell the cheapest of a change, a drop, an add, and a swap of the last two characters
  for (let row = 1; row <= from.length; row++) {
    for (let column = 1; column <= to.length; column++) {
      const same = from[row - 1] === to[column - 1];
      let best = Math.min(
        at(row - 1, column - 1) + (same ? 0 : 1),
        at(row - 1, column) + 1,
        at(row, column - 1) + 1
      );
      if (
        row > 1 &&
        column > 1 &&
        from[row - 1] === to[column - 2] &&
        from[row - 2] === to[column - 1]
      ) {
        best = Math.min(best, at(row - 2, column - 2) + 1);
      }
      const cells = table[row];
      if (cells !== undefined) {
        cells[column] = best;
      }
    }
  }
  return at(from.length, to.length);
}

// The check a word names, ignoring case, or none
function nameOf(word: string): CheckName | undefined {
  const lower = word.toLowerCase();
  return CHECK_NAMES.find(({ name, aliases }) => name === lower || aliases.includes(lower))?.name;
}

// The check whose name is nearest to a word, if any is near enough
function nearestName(word: string): CheckName | undefined {
  // 1. Each name and alias with its distance from the word, the nearest first
  const lower = word.toLowerCase();
  const candidates = CHECK_NAMES.flatMap(({ name, aliases }) =>
    [name, ...aliases].map((spelling) => ({ name, away: distance(lower, spelling) }))
  ).sort((a, b) => a.away - b.away);

  // 2. The nearest, when it is near
  const best = candidates[0];
  return best !== undefined && best.away <= NEAREST_DISTANCE ? best.name : undefined;
}

/**
 * Reads what verify was called with. An option is `-v`, `-q` or `-h` (or `--verbose`, `--quiet`,
 * `--help`); anything else without a dash is the name of a check, in any case. `-v` and `-q`
 * together, an option verify doesn't have and a name it doesn't know are wrong calls; a name given
 * twice is the same check once. `--help` wins over everything but a wrong option.
 *
 * @param args - The arguments after `verify`.
 * @returns What it asks for, or what is wrong with it.
 */
export function parseCall(args: readonly string[]): Call | WrongCall {
  // 1. Each argument in turn: an option, or a check's name
  let verbose = false;
  let quiet = false;
  let help = false;
  const asked = new Set<CheckName>();
  for (const arg of args) {
    if (arg === '-v' || arg === '--verbose') {
      verbose = true;
    } else if (arg === '-q' || arg === '--quiet') {
      quiet = true;
    } else if (arg === '-h' || arg === '--help') {
      help = true;
    } else if (arg.startsWith('-')) {
      return { problem: `verify has no option ${printable(arg)}. The options: -q, -v, -h` };
    } else {
      // 2. A name: the check it names, or the nearest as a suggestion
      const name = nameOf(arg);
      if (name === undefined) {
        const near = nearestName(arg);
        const checks = CHECK_NAMES.map((check) => check.name).join(', ');
        return {
          problem: `verify has no check ${printable(arg)}. ${near === undefined ? '' : `Did you mean ${near}? `}The checks: ${checks}`
        };
      }
      asked.add(name);
    }
  }

  // 3. The options that can't go together
  if (verbose && quiet && !help) {
    return { problem: 'verify can’t be quiet and verbose at once: -q and -v exclude each other' };
  }

  // 4. The call, its names in the order the checks run
  const names = CHECK_NAMES.map(({ name }) => name).filter((name) => asked.has(name));
  return { kind: help ? 'help' : 'run', verbose, quiet, names };
}
