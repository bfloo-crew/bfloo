// What `bfloo env` shows, pure: each environment's variables and where each comes from, never a
// value, then what a person should know about the `.env` files. The unit specs check it whole

import type { Line, Text } from '../../output/index.ts';
import type { EnvFile, FileLine, Place, Resolution, Variable } from '../../variables/index.ts';

/** One environment's variables, as {@link renderEnv} shows them: its name, and its resolution. */
export interface EnvironmentReport extends Resolution {
  /** The environment's name. */
  name: string;
}

/**
 * Renders where each environment's variables come from, never a value, then what a person should
 * know about the `.env` files:
 *
 * - each environment's name, in bold, then each variable it reads and where it is found: `the
 *   shell`, or a file and its line; a file whose value the shell hides is named beside it; one set
 *   only to nothing says where; one found nowhere says where it was looked for;
 * - then, after a blank line, each file listed but not there or that can't be read, and each value
 *   an unquoted `#` cut short, each once.
 *
 * @param environments - Each environment shown, in order.
 * @param files - Every `.env` file the config lists, read, by its path as listed.
 * @returns The lines to print.
 */
export function renderEnv(
  environments: readonly EnvironmentReport[],
  files: ReadonlyMap<string, EnvFile>
): Text {
  const width = Math.max(
    0,
    ...environments.flatMap(({ variables }) => variables.map(({ name }) => name.length))
  );
  const report = environments.flatMap(({ name, variables, files: order }): Line[] => [
    [{ text: name, style: 'bold' }],
    ...(variables.length === 0
      ? [['  reads no variables']]
      : variables.map((variable) => [
          `  ${variable.name.padEnd(width)}  ${whereFrom(variable, order)}`
        ]))
  ]);

  const used = [...new Set(environments.flatMap(({ files: order }) => order))];
  const notes = new Set([
    ...used.flatMap((file) => {
      const read = files.get(file);
      if (read?.found === 'missing') {
        return [`${file} is listed but doesn't exist.`];
      }
      if (read?.found === 'unreadable') {
        return [`${file} can't be read: ${read.reason}.`];
      }
      return [];
    }),
    ...environments
      .flatMap(({ variables }) => variables)
      .flatMap(({ name, found }) =>
        found?.source.from === 'file' && found.source.cut
          ? [
              `${name} in ${where(found.source)}: the value stops at '#', and the rest is read as ` +
                'a comment. Quote the value to keep it.'
            ]
          : []
      )
  ]);
  return notes.size === 0 ? report : [...report, [], ...[...notes].map((note) => [note])];
}

function whereFrom(variable: Variable, files: readonly string[]): string {
  const { found } = variable;
  if (found === undefined) {
    if (variable.empty !== undefined) {
      return `set but empty in ${place(variable.empty)}`;
    }
    const places = ['the shell', ...files];
    const last = places.pop();
    return `not set: looked in ${places.length === 0 ? last : `${places.join(', ')} and ${last}`}`;
  }
  if (found.source.from === 'file') {
    return where(found.source);
  }
  return found.source.hides === undefined
    ? 'the shell'
    : `the shell (${where(found.source.hides)}, has another value, not used)`;
}

function place(found: Place): string {
  return found.from === 'shell' ? 'the shell' : where(found);
}

function where({ file, line }: FileLine): string {
  return line === undefined ? file : `${file}, line ${line}`;
}
