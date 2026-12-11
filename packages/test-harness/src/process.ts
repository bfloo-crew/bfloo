// Test only: running a program as a person runs it, for the binary tests and the specs of programs
// the repository runs (git, the checks in .husky/checks)

import { BINARY_VARIABLE, requireHarness } from './harness-env.ts';

/** What a program did, start to finish. */
export interface ProcessRun {
  /** The code it exited with, or `null` when a signal ended it. */
  exitCode: number | null;
  /**
   * The signal that ended it, such as `SIGTERM`, or its number when it has no name (a Linux
   * real-time signal); `null` when it exited by itself.
   */
  signal: NodeJS.Signals | number | null;
  /** Everything it wrote to standard output. */
  stdout: string;
  /** Everything it wrote to standard error. */
  stderr: string;
}

/** How a program is run. */
export interface RunOptions {
  /** The folder it runs in. */
  cwd: string;
  /**
   * Its environment: exactly these variables, plus `PATH` from the test's own unless given here.
   * Nothing else of the developer's shell or `.env` reaches it. Left out: `PATH` alone.
   */
  env?: Record<string, string>;
  /** Text fed to its standard input, as a pipe would. Left out: none, the input closed. */
  stdin?: string;
  /**
   * How long it may run, in milliseconds. Left out: 15 seconds, so the limit and the quarter of a
   * second its output may take to arrive stay under a test's own 20, and the run fails with its
   * own message. The limit stops a hang, not a slow start: it is generous so a busy machine
   * doesn't fail a test (as of 2026-11-12).
   */
  timeout?: number;
}

// How long a program may run when the call gives no limit, in milliseconds (`RunOptions.timeout`)
const DEFAULT_TIMEOUT = 15_000;

// How long a program's output may keep arriving after it ended. A child it started can hold the
// output open long after (seen: a `sleep` outliving the shell that ran it kept a run waiting
// 30 seconds), and the run is over by then
const OUTPUT_GRACE = 250;

// Reads a stream to the end as text, starting at once so a full pipe never stalls the program. The
// function it returns waits for the end at most `grace` milliseconds, then stops reading
function collect(stream: ReadableStream<Uint8Array>): (grace: number) => Promise<string> {
  // 1. The text so far, its reader and its decoder, which keeps a character split between two
  // chunks whole
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = '';

  // 2. The reading, started at once: a chunk at a time, until the stream ends
  const finished = (async () => {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        text += decoder.decode();
        return;
      }
      text += decoder.decode(value, { stream: true });
    }
  })().catch(() => {
    // A stream cancelled below ends its read with an error; what arrived before stays in `text`
  });

  // 3. The wait: for the end, or for the grace, whichever comes first, then the reading stops
  return async (grace) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([finished, new Promise((resolve) => (timer = setTimeout(resolve, grace)))]);
    clearTimeout(timer);
    await reader.cancel().catch(() => {});
    return text;
  };
}

/**
 * Runs a program with arguments, a folder and an exact environment, and waits for it to end.
 *
 * Both output streams are read as it runs, so a program that writes more than a pipe holds never
 * stalls. A program still running when its time is up is killed with `SIGKILL`, and the run fails
 * with what it had written by then. Only the program itself is killed: a process it started and
 * left behind runs on, its output no longer read.
 *
 * @param command - The program and its arguments.
 * @param options - The folder, environment, input and time limit.
 * @returns How it ended, and everything it wrote.
 * @throws {Error} When it was still running after `options.timeout`.
 */
export async function runProcess(command: string[], options: RunOptions): Promise<ProcessRun> {
  // 1. The program, in its folder, with exactly its environment, both outputs read from the start
  const timeout = options.timeout ?? DEFAULT_TIMEOUT;
  const child = Bun.spawn(command, {
    cwd: options.cwd,
    env: { PATH: process.env.PATH ?? '', ...options.env },
    stdin: options.stdin === undefined ? 'ignore' : new Response(options.stdin),
    stdout: 'pipe',
    stderr: 'pipe'
  });
  const stdout = collect(child.stdout);
  const stderr = collect(child.stderr);

  // 2. Its end, or a kill when its time is up, then what it wrote, within the grace
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill('SIGKILL');
  }, timeout);
  await child.exited;
  clearTimeout(timer);
  const [out, err] = await Promise.all([stdout(OUTPUT_GRACE), stderr(OUTPUT_GRACE)]);

  // 3. A run past its time fails with what it had written; otherwise how it ended: its code, or
  // the signal that ended it
  if (timedOut) {
    throw new Error(
      `${command.join(' ')} was still running after ${timeout} ms, and was killed.\n` +
        `stdout:\n${out}\nstderr:\n${err}`
    );
  }
  return {
    exitCode: child.signalCode === null ? child.exitCode : null,
    signal: child.signalCode,
    stdout: out,
    stderr: err
  };
}

/**
 * Runs the compiled `bfloo` the test script built for this run, as a person runs it: see
 * {@link runProcess} for what goes in and comes out.
 *
 * @param args - `bfloo`'s arguments.
 * @param options - The folder, environment, input and time limit.
 * @returns How `bfloo` ended, and everything it wrote.
 * @throws {Error} When the run bypassed the test script; when the package has no binary specs, so
 * no binary was built; or when `bfloo` was still running after `options.timeout`.
 */
export async function runBfloo(args: string[], options: RunOptions): Promise<ProcessRun> {
  return runProcess([builtBinary('runBfloo'), ...args], options);
}

/**
 * The path of the compiled `bfloo` the test script built for this run, for a binary test that
 * starts it some other way than {@link runBfloo}, such as from a shell given to {@link runProcess}.
 *
 * @returns The binary's absolute path.
 * @throws {Error} When the run bypassed the test script, or when the package has no binary specs,
 * so no binary was built.
 */
export function bflooBinary(): string {
  return builtBinary('bflooBinary');
}

// The binary's path, or an error naming the helper that needed it
function builtBinary(helper: string): string {
  // Only under the test script, which names the binary only for a package with binary specs
  requireHarness(helper);
  const binary = process.env[BINARY_VARIABLE];
  if (binary === undefined) {
    throw new Error(
      `${helper}() has no binary: the test script builds one only for a run that runs a *.binary.spec.ts.`
    );
  }
  return binary;
}
