// `bfloo licenses`: the licences of bfloo and of everything inside the program, as a list, or with
// `--full` with every text. The file a build put into the program is read here, around the pure
// report (`renderLicences`)

import { asCommand, say } from '@bfloo/words';

import { Licences_Schema } from '../../licences/schema.ts';
import { errorBlock } from '../../output/error-block.ts';
import type { Outcome } from '../../output/types.ts';
import type { Command, Context, OptionValues } from '../../program/types.ts';
import { renderLicences } from './report.ts';

// `LICENSES`' run: what is inside the program and under which licence, with the texts if asked
async function run(values: OptionValues, { licences }: Context): Promise<Outcome> {
  // 1. The file of the texts, which only a build puts in
  const file = await licences?.();
  if (file === undefined) {
    return {
      exitCode: 1,
      stdout: [],
      stderr: errorBlock({
        summary: ['This bfloo runs from source, and only a built one has the licence texts inside'],
        next: say`${asCommand('bun run build')} makes one.`
      })
    };
  }

  // 2. The report. Our own build wrote the file, so one that can't be read is a bug, and throws
  const inside = Licences_Schema.parse(JSON.parse(file));
  return { exitCode: 0, stdout: renderLicences(inside, values.full === true), stderr: [] };
}

/**
 * `bfloo licenses`: the licences of bfloo and of everything inside the program, Bun and its parts
 * and the npm packages, and with `--full` the text of each. It needs no project and no network: all
 * of it is in the program.
 *
 * Exit code 0 when they are shown; 1 when bfloo runs from source, where no build has put them in.
 *
 * It gives no JSON: the texts are for a person to read.
 */
export const LICENSES: Command = {
  summary: 'show the licences of bfloo and of everything inside it',
  examples: ['bfloo licenses', 'bfloo licenses --full'],
  exitCodes: [
    [0, 'shown'],
    [1, 'run from source, without the texts'],
    [2, 'a wrong call']
  ],
  options: {
    full: { type: 'boolean', description: 'Add the text of every licence' }
  },
  run
};
