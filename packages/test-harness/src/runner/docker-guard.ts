// Test only: the stand-in `docker` that guards the quick lane, which the test script (run.ts) puts
// first on the PATH of the spec files that must start no container: a spec that runs docker there
// fails with a message saying to name it `*.docker.spec.ts`, so no file hides in the wrong lane

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** What the stand-in `docker` writes to stderr, and exits with 1, when a quick-lane spec runs it. */
export const DOCKER_GUARD_MESSAGE =
  'This spec runs docker: name it *.docker.spec.ts, so it runs in the container lane.';

// The stand-in for a shell that finds `docker` by that name: macOS, Linux, and Git Bash on Windows
const SHELL_STAND_IN = `#!/bin/sh\necho '${DOCKER_GUARD_MESSAGE}' >&2\nexit 1\n`;

// The stand-in for Windows' own command line, which finds `docker.cmd` through PATHEXT
const CMD_STAND_IN = `@echo off\r\necho ${DOCKER_GUARD_MESSAGE} 1>&2\r\nexit /b 1\r\n`;

/** A folder holding the stand-in `docker`, made for one run. */
export interface DockerGuard {
  /** The folder, to put first on the PATH of the quick lane. */
  folder: string;
  /** Deletes the folder. */
  remove: () => void;
}

/**
 * Makes the stand-in `docker` in a temporary folder of its own: a `docker` shell script, and on
 * Windows a `docker.cmd` too. A program that finds `docker` by running it through a shell, or by
 * the PATH on macOS and Linux, finds this one first. On Windows a program that starts `docker.exe`
 * without a shell is not stopped, as only an `.exe` is found that way (as of 2026-11-21: the guard
 * is best effort there, where nothing in this repository runs yet). A temporary folder mounted
 * `noexec` makes the stand-in silently inert: the script cannot run, so the real `docker` is the
 * next on the PATH and runs.
 *
 * @param platform - The system the run is on, as `process.platform` names it.
 * @returns The folder and how to remove it.
 */
export function makeDockerGuard(platform: NodeJS.Platform = process.platform): DockerGuard {
  // 1. A folder of its own, and the script in it, executable
  const folder = mkdtempSync(join(tmpdir(), 'bfloo-test-docker-guard-'));
  writeFileSync(join(folder, 'docker'), SHELL_STAND_IN, { mode: 0o755 });

  // 2. On Windows, the same for its command line
  if (platform === 'win32') {
    writeFileSync(join(folder, 'docker.cmd'), CMD_STAND_IN);
  }

  // 3. The folder, and how to delete it
  return { folder, remove: () => rmSync(folder, { recursive: true, force: true }) };
}

/**
 * Puts a folder first on the PATH of an environment: Windows' variable is `Path`, found by any
 * case, and its folders are separated by `;`.
 *
 * @param env - The environment to start from, left as it is.
 * @param folder - The folder to put first.
 * @param platform - The system the run is on, as `process.platform` names it.
 * @returns A copy of the environment, with the folder first on its PATH.
 */
export function withFirstOnPath(
  env: Readonly<Record<string, string | undefined>>,
  folder: string,
  platform: NodeJS.Platform = process.platform
): Record<string, string | undefined> {
  // The variable's own spelling, and what it holds now
  const windows = platform === 'win32';
  const key = windows
    ? (Object.keys(env).find((name) => name.toLowerCase() === 'path') ?? 'Path')
    : 'PATH';
  const current = env[key];

  // The folder in front of it
  const joined =
    current === undefined || current === '' ? folder : `${folder}${windows ? ';' : ':'}${current}`;
  return { ...env, [key]: joined };
}
