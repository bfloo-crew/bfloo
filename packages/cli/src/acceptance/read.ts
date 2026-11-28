// Reading `bfloo/accepted-dangers.yaml` from its text: YAML first (`readYaml`), then the schema
// (`Acceptances_Schema`) and the rules of each entry, every problem placed where a person will look
// for it

import { inFileOrder, problemsOfIssues } from '../config/schema/issues.ts';
import type { Problem } from '../lib/problems.ts';
import { readYaml } from '../lib/yaml/read.ts';
import { acceptedDangers } from './rules.ts';
import { Acceptances_Schema } from './schema.ts';
import type { AcceptedDanger } from './types.ts';

/**
 * Reads the accepted dangers from the file's text, and checks every rule of
 * {@link Acceptances_Schema} and those of each entry ({@link acceptedDangers}).
 *
 * Every problem comes at once, in the order of the text, each where a person looks for it: an
 * unknown key or code, a key the entry's code doesn't take, a key it needs left out, a reason
 * missing or only spaces, a danger written twice. Never throws, whatever the text: a YAML problem
 * stops the reading there, since the schema has nothing to check; otherwise the schema's and the
 * rules' problems come together. An empty file, a file of only comments and `dangers: []` hold no
 * entry and no problem.
 *
 * @param text - The file's text.
 * @param databases - The names of the config's databases, which an entry's `database` must be one
 * of; left out for the base's file, whose config is not read: only the naming rule is checked then.
 * @returns The entries, in the order of the file; or every problem in it.
 */
export function readAcceptances(
  text: string,
  databases?: readonly string[]
): { entries: AcceptedDanger[] } | { problems: Problem[] } {
  // 1. The YAML; a problem there stops the reading, as the schema would have nothing to check
  const file = readYaml(text);
  if ('problems' in file) {
    return file;
  }

  // 2. The schema's issues as problems, and the rules of each entry beside them, in the order of
  // the text
  const parsed = Acceptances_Schema.safeParse(file.value, { reportInput: true });
  const { entries, problems: ruled } = acceptedDangers(file, databases);
  const problems = [
    ...problemsOfIssues(parsed.success ? [] : parsed.error.issues, file),
    ...ruled
  ].sort(inFileOrder);

  // 3. The entries only when neither the schema nor a rule found a problem
  return problems.length > 0 ? { problems } : { entries };
}
