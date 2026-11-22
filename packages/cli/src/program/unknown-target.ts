// What a command says when `--env` or `--db` names something the config doesn't have: a wrong
// call, as an error or as JSON. One place, so every command that takes them says it the same way

import { asCommand, plain, say, type Words } from '@bfloo/words';

import { withFullStop } from '../lib/utils/english.ts';
import { errorBlock } from '../output/error-block.ts';
import { problemsJson } from '../output/json.ts';
import type { Outcome } from '../output/types.ts';
import type { UnknownTarget } from '../project/targets.ts';
import type { Format } from './types.ts';

// Where to look for the names there are: the command that lists each kind
const NEXT_OF: Readonly<Record<UnknownTarget['kind'], Words>> = {
  unknown_environment: say`${asCommand('bfloo env')} lists every environment and what it reads.`,
  unknown_database: say`${asCommand('bfloo env')} lists every database and what it reads.`
};

/**
 * Says that `--env` or `--db` named something the config doesn't have, with exit code 2: on
 * stderr as an error, its summary naming what is missing and the name it likely meant, or else
 * every name there is as a field, and the command that lists them as the next step; or on stdout
 * as a `--json` document's problem, its `kind` the {@link UnknownTarget}'s, its message the
 * summary and the names, as a sentence.
 *
 * @param unknown - The name refused, as `targetsOf` gives it.
 * @param format - `text` for a person, `json` when the command was given `--json`.
 * @returns What the command ends with.
 */
export function unknownTarget(unknown: UnknownTarget, format: Format): Outcome {
  // Said in the form asked for: a script's message is one sentence, the names listed in it
  const { kind, problem, known } = unknown;
  if (format === 'json') {
    const names = known === undefined ? '' : ` The ${known.label} are ${plain(known.names)}.`;
    return {
      exitCode: 2,
      stdout: problemsJson([{ kind, message: `${withFullStop(plain(problem))}${names}` }]),
      stderr: []
    };
  }
  return {
    exitCode: 2,
    stdout: [],
    stderr: errorBlock({
      summary: problem,
      ...(known === undefined ? {} : { fields: [{ label: known.label, value: known.names }] }),
      next: NEXT_OF[kind]
    })
  };
}
