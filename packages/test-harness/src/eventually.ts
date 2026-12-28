// Test only: waiting for a state, the one wait the testing guides allow. Bun has waits of its own
// since 1.5.0, `expect.poll` and `vi.waitFor`, with a time limit of one second (as of 2026-12-29)

/** How long to keep trying, and how often. */
export interface EventuallyOptions {
  /**
   * How long to keep trying, in milliseconds. Left out: 4 seconds, well under a test's own 20, so
   * the check's last failure is what the test reports; a longer wait needs a longer test timeout.
   */
  timeout?: number;
  /** How long to wait between tries, in milliseconds. Left out: 50. */
  interval?: number;
}

/**
 * Runs a check until it passes or its time is up: for a state another process reaches on its own
 * clock, such as a server that has started or a session that has ended. Never a way to wait for a
 * fixed time.
 *
 * The time is measured with `performance.now()`, which a test's faked date leaves running.
 *
 * @typeParam T - What the check returns once it passes.
 * @param check - The check: it throws, usually through `expect`, until the state is reached.
 * @param options - How long to keep trying, and how often.
 * @returns What the check returned the first time it passed.
 * @throws {unknown} The check's last failure, when it still fails at the deadline.
 */
export async function eventually<T>(
  check: () => T | Promise<T>,
  options: EventuallyOptions = {}
): Promise<T> {
  // When to give up, and how long to wait between tries
  const deadline = performance.now() + (options.timeout ?? 4_000);
  const interval = options.interval ?? 50;

  // Each try: the check's value once it passes; its failure kept back until the deadline, then
  // thrown
  for (;;) {
    try {
      return await check();
    } catch (error) {
      if (performance.now() >= deadline) {
        throw error;
      }
    }
    await Bun.sleep(interval);
  }
}
