// What a command says when `--env` or `--db` names something the config doesn't have: a wrong
// call, as text or as JSON. One place, so every command that takes them says it the same way

import { plain } from '../lib/utils/words.ts';
import { problemsJson } from '../output/json.ts';
import type { Outcome } from '../output/types.ts';
import type { UnknownTarget } from '../project/targets.ts';
import type { Format } from './types.ts';

/**
 * Says that `--env` or `--db` named something the config doesn't have, with exit code 2: on
 * stderr as text, or on stdout as a `--json` document's problem, its `kind` the
 * {@link UnknownTarget}'s.
 *
 * @param unknown - The name refused, as `targetsOf` gives it.
 * @param format - `text` for a person, `json` when the command was given `--json`.
 * @returns What the command ends with.
 */
export function unknownTarget(unknown: UnknownTarget, format: Format): Outcome {
  // Said in the form asked for
  if (format === 'json') {
    return {
      exitCode: 2,
      stdout: problemsJson([{ kind: unknown.kind, message: plain(unknown.problem) }]),
      stderr: []
    };
  }
  return { exitCode: 2, stdout: [], stderr: [unknown.problem] };
}
