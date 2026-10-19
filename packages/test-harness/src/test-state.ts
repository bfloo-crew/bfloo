// Test only: whether a test is running, for the helpers that make something for one test
// (tempFolder, freshDatabase)

// The setup turns it on before each test, before the file's own beforeEach, and off after. A thing
// made outside a test, in a beforeAll, would be removed after the first test and leave the next
// ones a thing that is gone
let insideTest = false;

/** Marks the start of a test, for the setup to call before each one. */
export function beginTest(): void {
  insideTest = true;
}

/** Marks the end of a test, for the setup to call after each one. */
export function endTest(): void {
  insideTest = false;
}

/**
 * Throws unless a test is running, for a helper that makes something the test that is running
 * owns.
 *
 * @param helper - The helper's name, for the message.
 * @param made - What the helper makes, for the message, such as `a folder`.
 * @throws {Error} When no test is running, as in a `beforeAll`.
 */
export function requireTest(helper: string, made: string): void {
  if (!insideTest) {
    throw new Error(
      `${helper}() makes ${made} for one test: call it in the test or a beforeEach. In a beforeAll it would be removed after the first test.`
    );
  }
}
