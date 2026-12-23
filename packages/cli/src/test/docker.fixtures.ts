// Test only: the pieces the specs of the throwaway database bfloo starts with Docker share
// (pipeline/throwaway.docker.spec.ts, commands/review/throwaway.docker.spec.ts,
// commands/gate/throwaway.docker.spec.ts, lib/docker.docker.spec.ts): the image they
// start, the environment docker needs, a look at the containers bfloo labels, and a fake `docker`
// program for the specs that need no daemon

import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  gitEnvironment,
  imagesFrom,
  type PostgresMajor,
  PRIMARY_MAJOR,
  tempFolder
} from '@bfloo/test-harness';

import { runDocker } from '../lib/docker.ts';
import { ownMark } from '../lib/process.ts';
import { THROWAWAY_LABEL } from '../pipeline/constants.ts';
import { throwawayLabelOf } from '../pipeline/containers.ts';

// The harness's Dockerfile, which pins the PostgreSQL images the integration specs run against
const DOCKERFILE = join(import.meta.dirname, '../../../test-harness/postgres.Dockerfile');

/**
 * The images the harness runs its PostgreSQL from, one for each major, pinned by digest, read from
 * its Dockerfile by the harness's own reader (`imagesFrom`), so the specs pull no image of their
 * own: the harness has pulled these already.
 */
export const PINNED_IMAGES: Record<PostgresMajor, string> = imagesFrom(
  readFileSync(DOCKERFILE, 'utf8')
);

/** The primary major's image of {@link PINNED_IMAGES}. */
export const PINNED_IMAGE: string = PINNED_IMAGES[PRIMARY_MAJOR];

/**
 * Builds the environment a run needs to reach docker as the test script reaches it: git's
 * environment (`PATH`, no settings of the developer's), and the variables docker finds its
 * configuration and its daemon by.
 *
 * @returns The environment.
 */
export function dockerShell(): Record<string, string> {
  const own = process.env;
  return {
    ...gitEnvironment(),
    HOME: own.HOME ?? '',
    ...(own.DOCKER_HOST === undefined ? {} : { DOCKER_HOST: own.DOCKER_HOST }),
    ...(own.DOCKER_CONTEXT === undefined ? {} : { DOCKER_CONTEXT: own.DOCKER_CONTEXT }),
    ...(own.DOCKER_CONFIG === undefined ? {} : { DOCKER_CONFIG: own.DOCKER_CONFIG })
  };
}

/**
 * Says the value of the throwaway label on the containers this process starts: its place and its
 * id.
 *
 * @returns The value.
 */
export function ownLabel(): string {
  return throwawayLabelOf(ownMark(0));
}

/**
 * Lists the containers bfloo labels as its throwaway databases, stopped ones included, with the
 * label's value. By default only this process's, so another run's live containers never show.
 *
 * @param owner - The label's value to list; `null` for every run's.
 * @returns Each container's id and the label's value, the place and the id of the process that
 * started it.
 * @throws {Error} When docker can't list them.
 */
export async function throwawayContainers(
  owner: string | null = ownLabel()
): Promise<{ id: string; run: string }[]> {
  const listed = await runDocker(
    [
      'ps',
      '--all',
      '--filter',
      `label=${owner === null ? THROWAWAY_LABEL : `${THROWAWAY_LABEL}=${owner}`}`,
      '--format',
      `{{.ID}}\t{{.Label "${THROWAWAY_LABEL}"}}`
    ],
    { env: dockerShell(), timeLimit: 30_000 }
  );
  if (listed.found !== 'ran' || listed.exit !== 0) {
    throw new Error(`docker ps failed: ${listed.stderr}`);
  }
  return listed.stdout
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => {
      const [id = '', run = ''] = line.split('\t');
      return { id, run };
    });
}

/**
 * Removes containers by id, for a test that made some of its own.
 *
 * @param ids - The containers' ids.
 */
export async function removeContainers(ids: readonly string[]): Promise<void> {
  await runDocker(['rm', '--force', '--volumes', ...ids], {
    env: dockerShell(),
    timeLimit: 30_000
  });
}

/** A fake `docker` program on a PATH of its own. */
export interface FakeDocker {
  /**
   * The environment to run with: a PATH holding the fake alone, so only shell builtins and
   * absolute paths work inside it.
   */
  shell: Record<string, string>;
  /** The arguments of every call so far, one string a call, in order. */
  calls: () => string[];
  /** The folder the fake is in, for a script to write its own files to. */
  folder: string;
}

/**
 * Makes a `docker` shell script that records every call's arguments, then runs the body given,
 * so a spec can answer as a daemon never would (a start that prints nothing, a list that fails)
 * and see what was asked, without a daemon.
 *
 * @param body - The script's lines after the recording: they see the arguments as `$1`, `$2`, ….
 * @param mode - The file's permissions; left out, executable.
 * @returns The fake ({@link FakeDocker}).
 */
export function fakeDocker(body: string, mode = 0o755): FakeDocker {
  // 1. The folder, with the file that records the calls
  const folder = tempFolder();
  const log = join(folder, 'calls');
  writeFileSync(log, '');

  // 2. The script: the recording, then the body
  const script = join(folder, 'docker');
  writeFileSync(script, `#!/bin/sh\necho "$*" >> '${log}'\n${body}\n`);
  chmodSync(script, mode);
  return {
    shell: { PATH: folder },
    calls: () =>
      readFileSync(log, 'utf8')
        .split('\n')
        .filter((line) => line !== ''),
    folder
  };
}
