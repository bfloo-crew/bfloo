// Test only: the collaborators the quick-start rules need, built from the CLI's own code, for
// quick-start.integration.spec.ts: its reading of a config (`readConfig`), of a call of `bfloo
// review` or `bfloo gate` (`parse` against the options' tables, and the required options a call
// left out) and the tables it leaves out as a tool's own (`BOOKKEEPING_TABLES`), their messages
// as plain text (`plain`, of the words package). It imports the CLI's and the words package's
// source by path, as this package depends on neither

import { GATE_OPTIONS } from '../../../cli/src/commands/gate/options.ts';
import { REVIEW_OPTIONS } from '../../../cli/src/commands/review/options.ts';
import { readConfig } from '../../../cli/src/config/read.ts';
import { missingOptions } from '../../../cli/src/pipeline/options.ts';
import { HELP_OPTION } from '../../../cli/src/program/options.ts';
import { parse } from '../../../cli/src/program/parse.ts';
import { BOOKKEEPING_TABLES } from '../../../cli/src/snapshot/constants.ts';
import { plain } from '../../../words/src/words.ts';
import type { QuickStartCollaborators } from '../quick-start.ts';

// The options each command takes, with the help switch every command takes
const TABLES = {
  review: { ...REVIEW_OPTIONS, help: HELP_OPTION },
  gate: { ...GATE_OPTIONS, help: HELP_OPTION }
};

/**
 * The collaborators of the quick-start rules, as the CLI's code builds them: a config is read by
 * `readConfig`, a call by `parse` against the command's options and `missingOptions` for those a
 * call left out, and the bookkeeping tables are `BOOKKEEPING_TABLES`'.
 *
 * @returns The collaborators.
 */
export function cliCollaborators(): QuickStartCollaborators {
  return {
    configProblems: (text) => {
      const read = readConfig(text);
      return 'problems' in read ? read.problems.map(({ message }) => plain(message)) : [];
    },
    callProblems: (command, args) => {
      // 1. The call's refusal, the first thing wrong with it
      const call = parse(args, TABLES[command], command);
      if ('problem' in call) return [plain(call.problem.summary)];

      // 2. The required options it left out, each as the CLI's own message says it
      const missing = missingOptions(command, TABLES[command], call.values);
      return missing === undefined ? [] : [...(missing.messages ?? [plain(missing.summary)])];
    },
    bookkeepingTables: BOOKKEEPING_TABLES.map(({ name }) => name)
  };
}
