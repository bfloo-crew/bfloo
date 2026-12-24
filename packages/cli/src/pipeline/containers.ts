// What bfloo reads of docker's answers about its throwaway containers, pure: the labelled
// containers it listed, the port Docker picked, and which containers an earlier run left behind;
// and what it tells docker of them: the labels a container carries and the arguments it starts with

import { isOver, type RunMark, type Sweeper } from '../lib/process.ts';
import { CONTAINER_PORT, THROWAWAY_LABEL, UNTIL_LABEL } from './constants.ts';

/** A container bfloo started, as docker lists it. */
export interface Labelled {
  /** The container's id. */
  id: string;
  /** The throwaway label's value: the place of the run and its process's id ({@link throwawayLabelOf}). */
  run: string;
  /** The until label's value: the latest moment the run can still be going; empty without one. */
  until: string;
}

// The throwaway label's value as `throwawayLabelOf` writes it: its groups the place and the id
const RUN_VALUE = /^([0-9a-z]+)\/([1-9]\d*)$/;

// The until label's value as `runArguments` writes it, a time in UTC to the millisecond
const UNTIL_VALUE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/**
 * Writes the throwaway label's value for a run, `<place>/<process id>`.
 *
 * @param mark - The run's mark (`ownMark`).
 * @returns The value.
 */
export function throwawayLabelOf(mark: RunMark): string {
  return `${mark.place}/${String(mark.processId)}`;
}

// What a container's id looks like as docker prints it: 12 to 64 lowercase hexadecimal digits. A
// name, which docker takes for an id in a command, never has this shape unless it is one's own
const CONTAINER_ID = /^[0-9a-f]{12,64}$/;

/**
 * Reads `docker ps --format '{{.ID}}\t{{.Label "…"}}\t{{.Label "…"}}'`: a container a line, its id,
 * the throwaway label's value and the until label's apart by tabs. A label's value is the image's
 * to write, line breaks and tabs included, so a line whose first part is not an id (12 to 64
 * lowercase hexadecimal digits) is no container: it is part of a label, and names nothing.
 *
 * @param output - What docker printed.
 * @returns Each container listed; a line with no id, or with a first part that is no id, is
 * skipped.
 */
export function labelledIn(output: string): Labelled[] {
  return output
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => {
      const [id = '', run = '', until = ''] = line.split('\t');
      return { id: id.trim(), run: run.trim(), until: until.trim() };
    })
    .filter(({ id }) => CONTAINER_ID.test(id));
}

// The mark of the run a container's labels name; `undefined` when either label is not as bfloo
// writes it now, the id alone of a 0.1 release among them
function markOf({ run, until }: Labelled): RunMark | undefined {
  // 1. The place and the process's id
  const [, place, processId] = RUN_VALUE.exec(run) ?? [];
  if (place === undefined || processId === undefined || !UNTIL_VALUE.test(until)) return undefined;

  // 2. The moment, which a date that is none (a 13th month) doesn't give
  const moment = Date.parse(until);
  return Number.isNaN(moment) ? undefined : { place, processId: Number(processId), until: moment };
}

/**
 * Chooses the containers an earlier run left behind: those whose run is certainly over (`isOver`),
 * so a run in another container or on another machine that shares this Docker keeps its own (as of
 * 2026-12-23). A container whose labels are not as bfloo writes them is not one to judge, and
 * stays; so does one a 0.1 release started, whose label doesn't say where its process ran.
 *
 * @param labelled - The containers carrying the throwaway label ({@link labelledIn}).
 * @param sweeper - What the sweep judges by (`ownSweeper`).
 * @returns The ids of the containers to remove.
 */
export function leftoversOf(labelled: readonly Labelled[], sweeper: Sweeper): string[] {
  return labelled
    .filter((container) => {
      const mark = markOf(container);
      return mark !== undefined && isOver(mark, sweeper);
    })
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
 * @param mark - The mark of the run that starts it, for its two labels ({@link THROWAWAY_LABEL},
 * {@link UNTIL_LABEL}).
 * @returns The arguments after `docker`.
 */
export function runArguments(image: string, mark: RunMark): string[] {
  return [
    'run',
    '--detach',
    '--rm',
    '--label',
    `${THROWAWAY_LABEL}=${throwawayLabelOf(mark)}`,
    '--label',
    `${UNTIL_LABEL}=${new Date(mark.until).toISOString()}`,
    '--env',
    'POSTGRES_PASSWORD',
    '--publish',
    `127.0.0.1::${CONTAINER_PORT}`,
    image
  ];
}
