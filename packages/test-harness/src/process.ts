// Test only: running a program as a person runs it, for the binary tests and the specs of programs
// the repository runs (git, the checks in .husky/checks)

// Project
import { BINARY_VARIABLE, requireHarness } from './harness-env.ts';

/** What a program did, start to finish. */
export interface ProcessRun {
  /** The code it exited with, or `null` when a signal ended it. */
  exitCode: number | null;
  /** The signal that ended it, such as `SIGTERM`, or `null` when it exited by itself. */
  signal: NodeJS.Signals | null;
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
   * How long it may run, in milliseconds. Left out: 3 seconds, so the limit and the quarter of a
   * second its output may take to arrive stay under a test's own 5, and the run fails with its own
   * message.
   */
  timeout?: number;
}

const DEFAULT_TIMEOUT = 3_000;

// How long a program's output may keep arriving after it ended. A child it started can hold the
// output open long after (seen: a `sleep` outliving the shell that ran it kept a run waiting
// 30 seconds), and the run is over by then
const OUTPUT_GRACE = 250;

// Reads a stream to the end as text, starting at once so a full pipe never stalls the program. The
// function it returns waits for the end at most `grace` milliseconds, then stops reading
function collect(stream: ReadableStream<Uint8Array>): (grace: number) => Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = '';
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

  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill('SIGKILL');
  }, timeout);
  await child.exited;
  clearTimeout(timer);
  const [out, err] = await Promise.all([stdout(OUTPUT_GRACE), stderr(OUTPUT_GRACE)]);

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
  requireHarness(helper);
  const binary = process.env[BINARY_VARIABLE];
  if (binary === undefined) {
    throw new Error(
      `${helper}() has no binary: the test script builds one only for a package with a *.binary.spec.ts.`
    );
  }
  return binary;
}
