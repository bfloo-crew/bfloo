// What `bfloo env` shows, pure: each environment's variables and where each comes from, never a
// value, then what a person should know about the `.env` files; or the same facts as `--json`
// data. The unit specs check both whole

import { asPath, asVariable, joinedWords, plain, say, type Words } from '../../lib/utils/words.ts';
import { columnLine } from '../../output/layout.ts';
import type { Line, Text } from '../../output/types.ts';
import type { EnvFile } from '../../variables/env-files.ts';
import type { FileLine, Place, Resolution, Variable } from '../../variables/resolve.ts';

/** One environment's variables, as {@link renderEnv} shows them: its name, and its resolution. */
export interface EnvironmentReport extends Resolution {
  /** The environment's name. */
  name: string;
}

/**
 * Renders where each environment's variables come from, never a value, then what a person should
 * know about the `.env` files:
 *
 * - each environment's name, as a heading, then each variable it reads and where it is found: `the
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

  // 2. Each environment's name as a heading, then each variable it reads and where it comes from,
  // carrying on under its start
  const report = environments.flatMap(({ name, variables, files: order }): Line[] => [
    [{ text: name, style: 'heading' }],
    ...(variables.length === 0
      ? [['  reads no variables']]
      : variables.map((variable) =>
          columnLine(['  ', asVariable(variable.name)], width + 4, whereFrom(variable, order))
        ))
  ]);

  // 3. The notes, in order
  const used = [...new Set(environments.flatMap(({ files: order }) => order))];
  const notes = [
    // Each file the shown environments read that isn't there or can't be read
    ...used.flatMap((file) => {
      const read = files.get(file);
      if (read?.found === 'missing') {
        return [say`${asPath(file)} is listed but doesn't exist.`];
      }
      if (read?.found === 'unreadable') {
        return [say`${asPath(file)} can't be read: ${read.reason}.`];
      }
      return [];
    }),
    // Then each value an unquoted `#` cut short
    ...environments
      .flatMap(({ variables }) => variables)
      .flatMap(({ name, found }) =>
        found?.source.from === 'file' && found.source.cut
          ? [
              say`${asVariable(name)} in ${where(found.source)}: the value stops at '#', and the rest is read as a comment. Quote the value to keep it.`
            ]
          : []
      )
  ];

  // 4. Each note once, by its text, after the report, a blank line between, when there are any
  const once = [...new Map(notes.map((note) => [plain(note), note])).values()];
  return once.length === 0 ? report : [...report, [], ...once];
}

/** The shell, as a place in `bfloo env --json`. */
export interface JsonShell {
  /** Always `shell`: the process's environment. */
  from: 'shell';
}

/** A `.env` file, as a place in `bfloo env --json`. */
export interface JsonFile {
  /** Always `file`. */
  from: 'file';
  /** The file, as the config lists it. */
  file: string;
  /** The line, from 1; left out where the file's reader couldn't tell it. */
  line?: number;
}

/** Where a set variable's value comes from, in `bfloo env --json`. */
export type JsonSource =
  | (JsonShell & {
      /** The file whose other value the shell's hides, when one does. */
      hides?: Omit<JsonFile, 'from'>;
    })
  | (JsonFile & {
      /** Whether an unquoted `#` cut the value short there. */
      cut: boolean;
    });

/** One variable in `bfloo env --json`, by its `status`; never its value. */
export type JsonVariable =
  | {
      /** The variable's name. */
      name: string;
      /** It has a value. */
      status: 'set';
      /** Where the value comes from. */
      source: JsonSource;
    }
  | {
      /** The variable's name. */
      name: string;
      /** It is set, but only to nothing, which counts as not set. */
      status: 'empty';
      /** The first place that sets it so. */
      where: JsonShell | JsonFile;
    }
  | {
      /** The variable's name. */
      name: string;
      /** No place it is read from has a value for it. */
      status: 'not_set';
      /** Every place it was looked for, the shell first, then each file in order, without lines. */
      looked_in: (JsonShell | Omit<JsonFile, 'line'>)[];
    };

/** One `.env` file in `bfloo env --json`, as found on disk. */
export interface JsonEnvFile {
  /** The file, as the config lists it. */
  path: string;
  /** Read; not there (`missing`), as in CI; or there but `unreadable`. */
  status: 'read' | 'missing' | 'unreadable';
  /** Why it can't be read, such as `permission denied`; only for `unreadable`. */
  reason?: string;
}

/** The document `bfloo env --json` gives when the report can be made. */
export interface EnvJson {
  /** Each environment shown, in order. */
  environments: {
    /** The environment's name. */
    name: string;
    /** Its `.env` files, in the order they are looked in. */
    files: string[];
    /** Each variable its connections read, once, in the order the config writes them. */
    variables: JsonVariable[];
  }[];
  /** Each file the shown environments read, once, in the order first listed. */
  files: JsonEnvFile[];
}

/**
 * The same facts as {@link renderEnv}, as the data of `bfloo env --json` ({@link EnvJson}): each
 * environment with its files and variables, then each file as found on disk. No value is ever in
 * it.
 *
 * | `status`  | The variable                    | Beside it                                       |
 * | --------- | ------------------------------- | ----------------------------------------------- |
 * | `set`     | Has a value                     | `source`: the shell, or a file and its line     |
 * | `empty`   | Is set, but only to nothing     | `where`: the first place that sets it so        |
 * | `not_set` | Has no value anywhere it's read | `looked_in`: the shell, then each file in order |
 *
 * `empty` counts as not set: with `--env`, either fails the run. Each file is `read`, `missing`,
 * or `unreadable` with its `reason`.
 *
 * @param environments - Each environment shown, in order.
 * @param files - The `.env` files the shown environments read, as found on disk, by their paths
 * as listed.
 * @returns The document's data.
 */
export function envJson(
  environments: readonly EnvironmentReport[],
  files: ReadonlyMap<string, EnvFile>
): EnvJson {
  // Each environment, its files and each variable's status and place, built field by field so no
  // value can slip in; then each file the shown environments read, once, as found on disk
  const used = [...new Set(environments.flatMap(({ files: order }) => order))];
  return {
    environments: environments.map(({ name, variables, files: order }) => ({
      name,
      files: [...order],
      variables: variables.map((variable) => variableJson(variable, order))
    })),
    files: used.map((path) => fileJson(path, files.get(path)))
  };
}

// One variable as `--json` gives it: its status and where it comes from, never its value
function variableJson(variable: Variable, files: readonly string[]): JsonVariable {
  // 1. Set: where its value comes from, a file it hides beside a shell's value
  if (variable.found !== undefined) {
    const { source } = variable.found;
    return {
      name: variable.name,
      status: 'set',
      source:
        source.from === 'shell'
          ? {
              from: 'shell',
              ...(source.hides === undefined ? {} : { hides: fileLine(source.hides) })
            }
          : { from: 'file', ...fileLine(source), cut: source.cut }
    };
  }

  // 2. Set, but only to nothing: the first place that sets it so
  if (variable.empty !== undefined) {
    const { empty } = variable;
    return {
      name: variable.name,
      status: 'empty',
      where: empty.from === 'shell' ? { from: 'shell' } : { from: 'file', ...fileLine(empty) }
    };
  }

  // 3. Set nowhere: every place looked in, the shell first
  return {
    name: variable.name,
    status: 'not_set',
    looked_in: [
      { from: 'shell' },
      ...files.map((file): Omit<JsonFile, 'line'> => ({ from: 'file', file }))
    ]
  };
}

// One `.env` file as found on disk, with why when it can't be read
function fileJson(path: string, read: EnvFile | undefined): JsonEnvFile {
  // Unreadable: with the reason, in a few words
  if (read?.found === 'unreadable') {
    return { path, status: 'unreadable', reason: read.reason };
  }

  // Otherwise missing, or read
  return { path, status: read?.found === 'missing' ? 'missing' : 'read' };
}

// A file and its line, where known, as the JSON places a variable in a file
function fileLine({ file, line }: FileLine): Omit<JsonFile, 'from'> {
  return line === undefined ? { file } : { file, line };
}

// Where one variable comes from, in words: a file and its line, the shell, or where it was looked
// for
function whereFrom(variable: Variable, files: readonly string[]): Words {
  const { found } = variable;
  if (found === undefined) {
    // 1. Set, but only to nothing: said where
    if (variable.empty !== undefined) {
      return say`set but empty in ${place(variable.empty)}`;
    }

    // 2. Set nowhere: every place looked in, the shell first
    return say`not set: looked in ${joinedWords(['the shell', ...files.map(asPath)])}`;
  }

  // 3. From a file
  if (found.source.from === 'file') {
    return where(found.source);
  }

  // 4. From the shell, naming a file whose other value it hides
  return found.source.hides === undefined
    ? ['the shell']
    : say`the shell (${where(found.source.hides)}, has another value, not used)`;
}

// A place a variable is set, in words: the shell, or a file and its line
function place(found: Place): Words {
  return found.from === 'shell' ? ['the shell'] : where(found);
}

// A file and its line, where known, in words
function where({ file, line }: FileLine): Words {
  return line === undefined ? [asPath(file)] : say`${asPath(file)}, line ${String(line)}`;
}
