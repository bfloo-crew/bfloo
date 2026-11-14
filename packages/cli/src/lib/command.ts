// A shell command run in a folder with a given environment: its combined output kept to the last
// few kilobytes, and the command, its children included, stopped after a time limit, when asked to
// stop, or when bfloo itself ends. Nothing is printed. This is, with `lib/git.ts`, a home of
// `node:child_process`

import { spawn } from 'node:child_process';
import process, { kill } from 'node:process';

// How long a command's pipes may stay open after the command exited, in milliseconds: output
// already written is read within it, and a process that left the command's group and still holds
// a pipe is abandoned after it
const PIPE_GRACE = 200;

// The process group of each command still running, so that bfloo ending takes them with it
const running = new Set<number>();

/** What to run, where, with what, and for how long. */
export interface CommandOptions {
  /** The command line, run by the system's shell. */
  command: string;
  /** The folder it runs in, which exists. */
  folder: string;
  /** Its whole environment: nothing is added to it, the caller's own process included. */
  env: Readonly<Record<string, string | undefined>>;
  /** The time it may run, in milliseconds, before it is stopped. */
  timeLimit: number;
  /** The most bytes of output kept: the last ones. */
  keep: number;
  /** When it aborts, the command is stopped; left out: it only stops by itself or at the limit. */
  signal?: AbortSignal;
}

/** How a command ended. */
export interface CommandRun {
  /** The exit code; `null` when a signal ended it. */
  exit: number | null;
  /** The signal that ended it, such as `SIGKILL`; `null` when it exited by itself. */
  signal: string | null;
  /** Whether it was stopped for running past its time limit. */
  timedOut: boolean;
  /** Whether it was stopped because the caller's `signal` aborted. */
  aborted: boolean;
  /**
   * What it printed on standard output and standard error together, in the order it came: the
   * last `keep` bytes, a character cut at the start dropped.
   */
  output: string;
  /** Whether output came before the part kept. */
  truncated: boolean;
}

// Stops a command's whole process group: the shell and everything it started. A group already
// gone is not an error
function stopGroup(pid: number | undefined): void {
  if (pid === undefined) {
    return;
  }
  try {
    kill(-pid, 'SIGKILL');
  } catch {
    // Nothing left to stop
  }
}

// bfloo ending, by whatever way a process ends that runs 'exit' handlers, stops the commands it
// started: they are groups of their own, so the terminal's Ctrl-C would not reach them. The
// handler is synchronous, as all 'exit' handlers are, and `kill` needs no more
process.on('exit', () => {
  for (const pid of running) {
    stopGroup(pid);
  }
});

/**
 * Runs a command line in a folder and waits for it. The command is the group leader of its own
 * process group, which is stopped when the time limit passes, when `signal` aborts, when bfloo
 * ends, and again when the command has exited, so a tool's children neither outlive the limit nor
 * hold the output open. A process that leaves the group (a daemon that calls `setsid`) can't be
 * stopped, only abandoned: the run does not wait for it, and what it prints later is dropped.
 * Process groups are POSIX's: this does not run on Windows.
 *
 * @param options - What to run and how ({@link CommandOptions}).
 * @returns How it ended and what it printed ({@link CommandRun}).
 * @throws {Error} When the shell can't be started, such as a folder that doesn't exist: a bug of
 * the caller's, not the command's failure.
 */
export function runCommand(options: CommandOptions): Promise<CommandRun> {
  return new Promise((resolve, reject) => {
    // 1. The shell, in a group of its own, with no input and one pipe for each output
    const child = spawn(options.command, {
      cwd: options.folder,
      env: { ...options.env },
      shell: true,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const pid = child.pid;
    if (pid !== undefined) {
      running.add(pid);
    }

    // 2. The last bytes of both outputs, in arrival order: older chunks dropped whole, the first
    // kept one cut to what the bound leaves; nothing after the run is over
    let settled = false;
    let chunks: Buffer[] = [];
    let size = 0;
    let truncated = false;
    const keepChunk = (chunk: Buffer) => {
      if (settled) {
        return;
      }
      chunks.push(chunk);
      size += chunk.length;
      if (size > options.keep) {
        truncated = true;
        const joined = Buffer.concat(chunks);
        chunks = [joined.subarray(joined.length - options.keep)];
        size = options.keep;
      }
    };
    child.stdout.on('data', keepChunk);
    child.stderr.on('data', keepChunk);

    // 3. The end of the run, which happens once: the waiting stopped, and the output decoded, the
    // start of a character the bound cut dropped
    let timedOut = false;
    let aborted = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const settle = (): boolean => {
      if (settled) {
        return false;
      }
      settled = true;
      timers.forEach(clearTimeout);
      options.signal?.removeEventListener('abort', onAbort);
      if (pid !== undefined) {
        running.delete(pid);
      }
      return true;
    };
    const finish = (exit: number | null, signal: string | null) => {
      if (settle()) {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({
          exit,
          signal,
          timedOut,
          aborted,
          output: truncated ? text.replace(/^�+/, '') : text,
          truncated
        });
      }
    };

    // 4. Giving up on the pipes: closed from this end, so a process that kept one open can't hold
    // the run
    const abandon = (exit: number | null, signal: string | null) => {
      child.stdout.destroy();
      child.stderr.destroy();
      finish(exit, signal);
    };

    // 5. The time limit and the caller's abort: the group stopped, the pipes abandoned, and the run
    // told which it was
    timers.push(
      setTimeout(() => {
        timedOut = true;
        stopGroup(pid);
        abandon(null, 'SIGKILL');
      }, options.timeLimit)
    );
    function onAbort(): void {
      aborted = true;
      stopGroup(pid);
      abandon(null, 'SIGKILL');
    }
    options.signal?.addEventListener('abort', onAbort, { once: true });
    if (options.signal?.aborted === true) {
      onAbort();
    }

    // 6. A shell that could not start
    child.on('error', (error) => {
      if (settle()) {
        reject(error);
      }
    });

    // 7. The command's end: stragglers of its group stopped so the pipes close, and the pipes
    // abandoned if one outside the group still holds them after a short grace
    child.on('exit', (exit, signal) => {
      if (!settled) {
        stopGroup(pid);
        timers.push(setTimeout(() => abandon(exit, signal), PIPE_GRACE));
      }
    });

    // 8. Both pipes closed: the output complete, and the run over
    child.on('close', finish);
  });
}
