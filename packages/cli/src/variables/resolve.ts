// Where each variable an environment reads comes from: the shell first, then the environment's own
// `.env` files, then the project's, the first with a value winning. Decided here from values read
// elsewhere (`readEnvFiles`, main.ts), so every case is a unit test

import type { z } from 'zod';

import type { Config_Schema } from '../config/schema/file.ts';
import type { EnvFile } from './env-files.ts';

/** A place in a `.env` file: the file, as the config lists it, and the line, where known. */
export interface FileLine {
  /** The file, as the config lists it. */
  file: string;
  /** The line, from 1; left out when the file's reader couldn't tell (`parseEnvFile`). */
  line?: number;
}

/** Where a variable was found set: the shell, or a `.env` file. */
export type Place =
  | {
      /** In the process's environment. */
      from: 'shell';
    }
  | ({
      /** In a `.env` file, at the {@link FileLine} beside it. */
      from: 'file';
    } & FileLine);

/** Where the value used comes from, with what a person should know about it there. */
export type Source =
  | {
      /** The process's environment. */
      from: 'shell';
      /** A file that sets the variable to another value, which the shell's value hides. */
      hides?: FileLine;
    }
  | ({
      /** A `.env` file, at the {@link FileLine} beside it. */
      from: 'file';
      /** Whether an unquoted `#` cut the value short there (`DB_NAME=app#2`). */
      cut: boolean;
    } & FileLine);

/** A variable's value, and where it comes from. */
export interface Found {
  /** The value: for connecting, never for printing. Never empty. */
  value: string;
  /** Where it comes from. */
  source: Source;
}

/** One variable an environment reads: found, or not set anywhere bfloo looks. */
export type Variable =
  | {
      /** The variable's name, as the config's `{ env: NAME }` writes it. */
      name: string;
      /** Its value, and where it comes from. */
      found: Found;
    }
  | {
      /** The variable's name, as the config's `{ env: NAME }` writes it. */
      name: string;
      /** Not set: no place bfloo looks has a value for it. */
      found: undefined;
      /** The first place that sets it empty, when one does: set, but to nothing. */
      empty?: Place;
    };

/** Where an environment's variables come from: each variable, and the files looked in. */
export interface Resolution {
  /** Each variable its connections read, once, in the order the config writes them. */
  variables: Variable[];
  /** Its `.env` files, in the order they are looked in ({@link envFilesOf}). */
  files: string[];
}

/**
 * The `.env` files an environment reads, in the order they are looked in: its own `env_files`,
 * then the project's, each once.
 *
 * @param config - The project's config.
 * @param environment - The environment's name: one of `config.environments`.
 * @returns The files, by their paths as the config lists them.
 */
export function envFilesOf(config: z.infer<typeof Config_Schema>, environment: string): string[] {
  return [
    ...new Set([
      ...(config.environments[environment]?.env_files ?? []),
      ...(config.env_files ?? [])
    ])
  ];
}

/**
 * Finds where each variable one environment reads comes from. Its variables are every
 * `{ env: NAME }` its connections hold, each once, in the order the file writes them.
 *
 * For each, the first place with a value wins:
 *
 * 1. the shell, the process's own environment: CI's secrets, `DB_HOST=<host> bfloo check`;
 * 2. the environment's own `env_files`, in order;
 * 3. the project's `env_files`, in order.
 *
 * An empty value is no value: no connection wants an empty host, user or password, and a secret
 * misnamed in CI often arrives empty. It is passed over, and a variable set only to nothing is not
 * set, with the first place that sets it so named. A file that is missing or can't be read has no
 * variables. When the shell's value hides another a file sets, the file is named, so a person knows
 * which value is used.
 *
 * @param config - The project's config.
 * @param environment - The environment's name: one of `config.environments`.
 * @param shell - The process's environment.
 * @param files - Every `.env` file the config lists, read, by its path as listed.
 * @returns Its variables, and the files looked in.
 */
export function resolveEnvironment(
  config: z.infer<typeof Config_Schema>,
  environment: string,
  shell: Readonly<Record<string, string | undefined>>,
  files: ReadonlyMap<string, EnvFile>
): Resolution {
  const order = envFilesOf(config, environment);
  const connections = Object.values(config.environments[environment]?.connections ?? {});
  const names = [...new Set(connections.flatMap(variablesIn))];

  const variables = names.map((name): Variable => {
    // Only the shell's own variables: `constructor` is no variable, though every object has one
    const fromShell = Object.hasOwn(shell, name) ? shell[name] : undefined;
    const inFiles = order.flatMap((file) => {
      const read = files.get(file);
      const written = read?.found === 'file' ? read.values.get(name) : undefined;
      return written === undefined ? [] : [{ file, ...written }];
    });
    const inFile = inFiles.find(({ value }) => value !== '');

    if (fromShell !== undefined && fromShell !== '') {
      const hides = inFile !== undefined && inFile.value !== fromShell ? inFile : undefined;
      return {
        name,
        found: {
          value: fromShell,
          source: { from: 'shell', ...(hides === undefined ? {} : { hides: at(hides) }) }
        }
      };
    }
    if (inFile !== undefined) {
      return {
        name,
        found: { value: inFile.value, source: { from: 'file', cut: inFile.cut, ...at(inFile) } }
      };
    }
    // Every place left sets it empty, if any does: the first is named
    const [emptyFile] = inFiles;
    if (fromShell === '') {
      return { name, found: undefined, empty: { from: 'shell' } };
    }
    if (emptyFile !== undefined) {
      return { name, found: undefined, empty: { from: 'file', ...at(emptyFile) } };
    }
    return { name, found: undefined };
  });

  return { variables, files: order };
}

// A file and its line, where known
function at({ file, line }: { file: string; line?: number }): FileLine {
  return line === undefined ? { file } : { file, line };
}

/**
 * Every variable a value of the config reads: each `{ env: NAME }` wherever it sits, in the order
 * it is written, as often as it is written.
 *
 * @param value - Any value of the config, such as one connection.
 * @returns The variables' names.
 */
export function variablesIn(value: unknown): string[] {
  if (typeof value !== 'object' || value === null) {
    return [];
  }
  if ('env' in value && typeof value.env === 'string') {
    return [value.env];
  }
  return Object.values(value).flatMap(variablesIn);
}
