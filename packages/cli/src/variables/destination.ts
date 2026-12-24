// Where a connection's values go: a value of the person's own is sent only to a host that is the
// person's too, never to one that only the project's files name. Decided here from where each
// value was found (`resolve.ts`) and whose each file is, so every case is a unit test

import type { z } from 'zod';

import { asKey, asPath, asVariable, joinedWords, say, type Words } from '@bfloo/words';

import type { Config_ConnectionSchema } from '../config/schema/connection.ts';
import { CONFIG_FILE } from '../project/constants.ts';
import type { FileOrigin } from '../project/file-origin.ts';
import type { Found, Source } from './resolve.ts';

/** What a connection's values are judged by, beside the values themselves. */
export interface Whereabouts {
  /** Whose a `.env` file is, by its path as the config lists it (`fileOrigin`). */
  originOf: (file: string) => FileOrigin;
  /** The environment's `.env` files, in the order they are looked in (`envFilesOf`). */
  files: readonly string[];
}

/** A value a connection sends, or the host it is sent to, as a labelled line of a refusal. */
export interface ValueField {
  /** The key the config writes it under, such as `password`. */
  label: string;
  /** What it is and where it comes from: a variable's name, never its value, or the host. */
  value: Words;
}

/** Values that would go to a host that isn't shown to be the person's, in words. */
export interface StrayValues {
  /** What would go where, short and without a full stop. */
  problem: Words;
  /** The host, then each value, by the key the config writes it under: what, and where from. */
  fields: ValueField[];
  /** What to do if the host is the person's, a phrase in lowercase without a full stop. */
  next: Words;
}

// The parts of a connection, beside its host, whose values reach the server
const SENT = ['port', 'name', 'user', 'password'] as const;

// The end of a variable's name that says which part it holds, in place of which the host's is named
const PART_ENDING = /(?:PASSWORD|PASS|PWD|USERNAME|USER|DATABASE|NAME|PORT)$/;

// The variable a host is commonly read from
const HOST_VARIABLE = 'DB_HOST';

/**
 * Finds the values of the person's own that a connection would send to a host the person never
 * named. Pure.
 *
 * A value is the person's when it comes from the shell or from a `.env` file git doesn't track,
 * and the project's when the config writes it or git tracks its file. A connection is sound when
 * its host is the person's; when nothing but the project's own values goes to it; or when a value
 * sits in the same file as the host, put there beside it. A file git can't say the origin of gives
 * neither: a host in it isn't shown to be the person's, nor a value in it the project's. A
 * connection written as a `url` is always sound, as its host and its password are one value.
 *
 * Whether the host is this machine is the caller's to ask first: nothing leaves it.
 *
 * @param connection - The connection, as the config gives it.
 * @param found - Each variable it reads, with its value and where that comes from.
 * @param whereabouts - Whose each file is, and the files' order ({@link Whereabouts}).
 * @returns The values, the host and what to do ({@link StrayValues}); `undefined` when the
 * connection is sound.
 */
export function strayValues(
  connection: z.infer<typeof Config_ConnectionSchema>,
  found: ReadonlyMap<string, Found>,
  { originOf, files }: Whereabouts
): StrayValues | undefined {
  // 1. A whole address is one value; and a host from the shell, or from a file of the person's own,
  // is the person's
  if ('url' in connection) return undefined;
  const host = readFrom(connection.host, found);
  if (host?.source.from === 'shell') return undefined;
  const hostFile = host?.source.from === 'file' ? host.source.file : undefined;
  const hostOrigin = hostFile === undefined ? 'project' : originOf(hostFile);
  if (hostOrigin === 'yours') return undefined;

  // 2. The values sent to it that are neither beside it in its file nor the project's own
  const stray = SENT.flatMap((key) => {
    const value = readFrom(connection[key], found);
    if (value === undefined) return [];
    const { source } = value;
    const sound =
      source.from === 'file' && (source.file === hostFile || originOf(source.file) === 'project');
    return sound ? [] : [{ key, ...value }];
  });
  const [first] = stray;
  if (first === undefined) return undefined;

  // 3. Where the host would be the person's: beside the values when they share one file, looked in
  // before the host's own; the shell otherwise, which is looked in first
  const beside = first.source.from === 'file' ? first.source.file : undefined;
  const alone = stray.every(({ source }) => source.from === 'file' && source.file === beside);
  const before = hostFile === undefined || files.indexOf(beside ?? '') < files.indexOf(hostFile);
  const place = beside !== undefined && alone && before ? asPath(beside) : 'the shell';

  // 4. What would go where, each with where it comes from, and what to do
  const names = joinedWords([...new Set(stray.map(({ variable }) => variable))].map(asVariable));
  const variable = host?.variable ?? hostVariableBeside(first.variable);
  const setIt = say`if that host is yours, set ${asVariable(variable)} in ${place} beside ${asVariable(first.variable)}`;
  return {
    problem:
      hostOrigin === 'project'
        ? say`${names} would go to a host that only the project's files name`
        : say`${names} would go to a host that bfloo can't tell is yours`,
    fields: [
      { label: 'host', value: hostWords(connection.host, host, hostOrigin) },
      ...stray.map(({ key, variable: name, source }) => ({
        label: key,
        value: say`${asVariable(name)}, from ${sourceWords(source)}`
      }))
    ],
    next:
      host === undefined
        ? say`${setIt}, and write ${asKey('host')} in the config as { env: ${variable} }`
        : setIt
  };
}

// The variable a part of the connection reads, with its value and where that comes from; none for
// a part left out, written in the config, or read from a variable that isn't set
function readFrom(
  part: string | number | { env: string } | undefined,
  found: ReadonlyMap<string, Found>
): ({ variable: string } & Found) | undefined {
  if (typeof part !== 'object') return undefined;
  const value = found.get(part.env);
  return value === undefined ? undefined : { variable: part.env, ...value };
}

// The host and where it is named: the config, which holds it in plain sight, or a variable of a
// file, by its name and never its value, with what git says of the file, as that is why it isn't
// taken for the person's
function hostWords(
  written: string | { env: string },
  host: ({ variable: string } & Found) | undefined,
  origin: FileOrigin
): Words {
  if (host === undefined) {
    return say`${typeof written === 'string' ? written : ''}, from ${asPath(CONFIG_FILE)}`;
  }
  const why = origin === 'project' ? 'which git tracks' : "a file git can't say is yours";
  return say`${asVariable(host.variable)}, from ${sourceWords(host.source)}, ${why}`;
}

// A place a value was found: the shell, or the file and its line where known
function sourceWords(source: Source): Words {
  if (source.from === 'shell') return ['the shell'];
  return source.line === undefined
    ? [asPath(source.file)]
    : [asPath(`${source.file}:${source.line}`)];
}

// The variable a host would be read from beside another part's: `PROD_DB_HOST` beside
// `PROD_DB_PASSWORD`; the common name when the other's says no part
function hostVariableBeside(variable: string): string {
  return PART_ENDING.test(variable) ? variable.replace(PART_ENDING, 'HOST') : HOST_VARIABLE;
}
