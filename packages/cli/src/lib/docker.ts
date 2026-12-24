// The docker command run as a program with an argument list, never through a shell: its output
// kept, a time limit on it, and Docker's absence and its stopped daemon told apart from any other
// failure. Nothing is printed. This is, with `lib/git.ts` and `lib/command.ts`, a home of
// `node:child_process`

import { spawn } from 'node:child_process';

import { programPath } from './programs.ts';

// The most characters kept of each output: its end, which is where docker says why it failed
const KEEP = 16_000;

// What docker's client says when it can't reach the daemon, whichever the platform or context
const NO_DAEMON =
  /cannot connect to the docker daemon|error during connect|is the docker daemon running|docker daemon is not running|failed to connect to the docker api/i;

/** What docker is given besides its arguments. */
export interface DockerOptions {
  /** Its whole environment: nothing is added to it. A value passed on by `--env NAME` is here. */
  env: Readonly<Record<string, string | undefined>>;
  /** The milliseconds it may run before it is stopped. */
  timeLimit: number;
}

/** How a docker command ended: it ran (with any exit code), or why it could not run to its end. */
export interface DockerRun {
  /**
   * `ran` when it ended, with any exit code; `no_docker` when there is no `docker` on the PATH;
   * `no_daemon` when docker is installed and its daemon can't be reached, for it is not running;
   * `timed_out` when it was stopped for running past its time limit.
   */
  found: 'ran' | 'no_docker' | 'no_daemon' | 'timed_out';
  /** The exit code; `null` when a signal ended it or when it did not run. */
  exit: number | null;
  /** The end of what it printed on standard output; empty when it did not run. */
  stdout: string;
  /** The end of what it printed on standard error; empty when it did not run. */
  stderr: string;
}

// What a run is when there is no docker to start
const NO_DOCKER: DockerRun = { found: 'no_docker', exit: null, stdout: '', stderr: '' };

// The end of an output, at most KEEP characters
function endOf(text: string): string {
  return text.length > KEEP ? text.slice(text.length - KEEP) : text;
}

/**
 * Runs `docker` with arguments and waits for it. The arguments reach docker as they are, with no
 * shell between: a value in one is never read as anything else. A secret goes in the environment
 * (`--env NAME`), not in an argument, which the list of processes shows.
 *
 * @param args - The arguments after `docker`.
 * @param options - Its environment and time limit ({@link DockerOptions}).
 * @returns How it ended ({@link DockerRun}); a run that failed for its own reasons is `ran` with
 * its exit code, and a daemon that is not running is told by what docker said.
 * @throws {Error} When the program can't be started for a reason other than its absence.
 */
export function runDocker(args: readonly string[], options: DockerOptions): Promise<DockerRun> {
  return new Promise((resolve, reject) => {
    // 1. The program, from the place it was found at first (`programPath`), with no input and one
    // pipe for each output, stopped at the time limit
    const docker = programPath('docker', options.env);
    if (docker === undefined) {
      resolve(NO_DOCKER);
      return;
    }
    const child = spawn(docker, [...args], {
      env: { ...options.env },
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: options.timeLimit,
      killSignal: 'SIGKILL'
    });

    // 2. The outputs, the end of each kept
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout = endOf(stdout + chunk.toString('utf8'));
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = endOf(stderr + chunk.toString('utf8'));
    });

    // 3. A program that is gone since is a value; any other failure to start is a bug
    child.on('error', (error) => {
      if ('code' in error && error.code === 'ENOENT') {
        resolve(NO_DOCKER);
      } else {
        reject(error);
      }
    });

    // 4. The end, once the outputs are complete: stopped by the limit, a daemon that is down, or
    // an ordinary end
    child.on('close', (exit, signal) => {
      if (signal === 'SIGKILL') {
        resolve({ found: 'timed_out', exit: null, stdout, stderr });
      } else if (exit !== 0 && NO_DAEMON.test(stderr)) {
        resolve({ found: 'no_daemon', exit, stdout, stderr });
      } else {
        resolve({ found: 'ran', exit, stdout, stderr });
      }
    });
  });
}
