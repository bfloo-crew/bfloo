// Test only: what `bfloo --help` prints for the real commands, piped, for run.unit.spec.ts,
// run.integration.spec.ts and main.binary.spec.ts

import { MANUAL_FOLDER } from '../manual/folder.ts';

/**
 * The Exit codes line of a help, as the help prints it piped: each code with its meaning, all
 * ordinary spaces, three of them between one pair and the next.
 *
 * @param pairs - Each code and its meaning, as `1 a danger`.
 * @returns The line.
 */
export function exitCodesLine(...pairs: string[]): string {
  return `Exit codes   ${pairs.join('   ')}`;
}

/** What `bfloo --help` prints, with no colour and no wrapping, ending with its line break. */
export const BFLOO_HELP = [
  "bfloo: review a pull request's database migrations, and gate a deploy",
  '',
  'Usage',
  '  bfloo <command> [options]',
  '',
  'Commands',
  "  init       Start a project's config from the database address it already sets",
  "  env        Show where the config's variables come from, never their values",
  '  ping       Check that each database the config lists can be reached, safely',
  "  review     Replay a pull request's migrations on a throwaway database and report what they do",
  '  gate       Block a deploy to a database that has drifted, or a dangerous change',
  '  licenses   Show the licences of bfloo and of everything inside it',
  '',
  'Options',
  '  -h, --help      Show this help',
  "      --version   Show bfloo's version",
  '',
  'Examples',
  '  bfloo review --base main --migrate "npx drizzle-kit migrate"',
  '  bfloo init',
  '',
  exitCodesLine(
    '0 done',
    '1 a problem or a no',
    '2 a wrong call',
    '4 a review or gate could not be made'
  ),
  `Manual       ${MANUAL_FOLDER}README.md`,
  ''
].join('\n');
