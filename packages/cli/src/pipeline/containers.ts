// What bfloo reads of docker's answers about its throwaway containers, pure: the labelled
// containers it listed, the port Docker picked, and which containers an earlier run left behind

import { CONTAINER_PORT } from './constants.ts';

/** A container bfloo started, as docker lists it. */
export interface Labelled {
  /** The container's id. */
  id: string;
  /** The label's value: the id of the bfloo process that started it, as text. */
  process: string;
}

/**
 * Reads `docker ps --format '{{.ID}}\t{{.Label "…"}}'`: a container a line, its id and the
 * label's value apart by a tab.
 *
 * @param output - What docker printed.
 * @returns Each container listed; a line with no id is skipped.
 */
export function labelledIn(output: string): Labelled[] {
  return output
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => {
      const [id = '', process = ''] = line.split('\t');
      return { id: id.trim(), process: process.trim() };
    })
    .filter(({ id }) => id !== '');
}

/**
 * Chooses the containers an earlier run left behind: those whose label holds the id of a process
 * that is no longer running. A label that is not a process id is not bfloo's own to judge, and its
 * container stays.
 *
 * @param labelled - The containers carrying the throwaway label ({@link labelledIn}).
 * @param isRunning - Says whether a process with an id runs on this machine.
 * @returns The ids of the containers to remove.
 */
export function leftoversOf(
  labelled: readonly Labelled[],
  isRunning: (process: number) => boolean
): string[] {
  return labelled
    .filter(({ process }) => /^[1-9]\d*$/.test(process) && !isRunning(Number(process)))
    .map(({ id }) => id);
}

/**
 * Reads the port Docker published PostgreSQL's on, from `docker port <id> 5432/tcp`, which names
 * one line a host: only the one on `127.0.0.1` counts, as the container is published there alone.
 *
 * @param output - What docker printed.
 * @returns The port; `undefined` while Docker names none.
 */
export function portOf(output: string): number | undefined {
  const port = /^127\.0\.0\.1:(\d+)$/m.exec(output)?.[1];
  return port === undefined ? undefined : Number(port);
}

/**
 * Writes the arguments `docker run` starts a throwaway container with. The password is not among
 * them: `--env POSTGRES_PASSWORD` takes it from docker's own environment, so the list of
 * processes never shows it.
 *
 * @param image - The image to start.
 * @param process - The id of the bfloo process that starts it, for the label.
 * @param label - The label's key.
 * @returns The arguments after `docker`.
 */
export function runArguments(image: string, process: number, label: string): string[] {
  return [
    'run',
    '--detach',
    '--rm',
    '--label',
    `${label}=${process}`,
    '--env',
    'POSTGRES_PASSWORD',
    '--publish',
    `127.0.0.1::${CONTAINER_PORT}`,
    image
  ];
}
