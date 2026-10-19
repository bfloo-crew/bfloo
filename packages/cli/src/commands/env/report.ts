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
 * @param files - The `.env` files the shown environments read, as found on disk, by their paths
 * as listed.
 * @returns The lines to print.
 */
export function renderEnv(
  environments: readonly EnvironmentReport[],
  files: ReadonlyMap<string, EnvFile>
): Text {
  // 1. The longest variable's name, which every name is padded to so the places start in line
  const width = Math.max(
    0,
    ...environments.flatMap(({ variables }) => variables.map(({ name }) => name.length))
  );

  // 2. Each environment's name in bold, then each variable it reads and where it comes from
  const report = environments.flatMap(({ name, variables, files: order }): Line[] => [
    [{ text: name, style: 'bold' }],
    ...(variables.length === 0
      ? [['  reads no variables']]
      : variables.map((variable) => [
          `  ${variable.name.padEnd(width)}  ${whereFrom(variable, order)}`
        ]))
  ]);

  // 3. The notes, each once, a set dropping the repeats
  const used = [...new Set(environments.flatMap(({ files: order }) => order))];
  const notes = new Set([
    // Each file the shown environments read that isn't there or can't be read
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
    // Then each value an unquoted `#` cut short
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

  // 4. The notes after the report, a blank line between, when there are any
  return notes.size === 0 ? report : [...report, [], ...[...notes].map((note) => [note])];
}

// Where one variable comes from, in words: a file and its line, the shell, or where it was looked
// for
function whereFrom(variable: Variable, files: readonly string[]): string {
  const { found } = variable;
  if (found === undefined) {
    // 1. Set, but only to nothing: said where
    if (variable.empty !== undefined) {
      return `set but empty in ${place(variable.empty)}`;
    }

    // 2. Set nowhere: every place looked in, the shell first
    const places = ['the shell', ...files];
    const last = places.pop();
    return `not set: looked in ${places.length === 0 ? last : `${places.join(', ')} and ${last}`}`;
  }

  // 3. From a file
  if (found.source.from === 'file') {
    return where(found.source);
  }

  // 4. From the shell, naming a file whose other value it hides
  return found.source.hides === undefined
    ? 'the shell'
    : `the shell (${where(found.source.hides)}, has another value, not used)`;
}

// A place a variable is set, in words: the shell, or a file and its line
function place(found: Place): string {
  return found.from === 'shell' ? 'the shell' : where(found);
}

// A file and its line, where known, in words
function where({ file, line }: FileLine): string {
  return line === undefined ? file : `${file}, line ${line}`;
}
