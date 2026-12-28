// Test only: reads the report Bun writes with `--reporter=junit` for a lane (docs/testing/README.md,
// "The log of a failed run"): which spec files it holds and which tests failed, each with its file,
// line, describe path, name, the failure's type, message and whole text, and the place the error's
// first stack frame names. The report is XML, read with Bun's own parser (`Bun.XML.parse`, as of
// 2026-11-28, Bun 1.4.4), and everything not known is refused as a `{ problem }`, never guessed at
// (runner/junit.unit.spec.ts over real reports, runner/junit.integration.spec.ts over a real run)

// The tree Bun's parser gives with `{ compact: false }`, which keeps the order of siblings
type XmlNode = Bun.XML.Node;

/** Where an error happened: the first stack frame of a failure's text. */
export interface JunitPlace {
  /** The frame's file, as Bun wrote it: relative to the folder `bun test` ran in. */
  file: string;
  /** The frame's line, from 1. */
  line: number;
  /** The frame's column, from 1. */
  column: number;
}

/** A test that failed, as the report names it. */
export interface JunitFailedTest {
  /** The spec file, as Bun wrote it without a leading `./`: the file the test's suite names. */
  file: string;
  /**
   * The line of the test's call, or `undefined` when the report has none: a failed `beforeAll` or
   * `afterAll` and a crashed worker are cases of Bun's own, `(unnamed)` and `(worker crashed)` (as
   * of 2026-11-28, Bun 1.4.4).
   */
  line: number | undefined;
  /** The describes the test is in, outermost first; empty for a test outside any. */
  describes: string[];
  /** The test's name, or `(unnamed)` for a failed `beforeAll` or `afterAll`. */
  name: string;
  /** The failure's type, such as `AssertionError`, `Error` or `TimeoutError`. */
  type: string;
  /**
   * The failure's message, or `undefined` when the report has none (an error that is not an
   * `Error`, such as a thrown object).
   */
  message: string | undefined;
  /**
   * The failure's whole text: the error, what it expected and received, and its stack frames;
   * two errors (a failing body and a failing `afterEach`) are both in it. Empty when the report
   * has none (a timeout, a test that ran no `expect`, a crashed worker; as of 2026-11-28, Bun
   * 1.4.4).
   */
  text: string;
  /**
   * Where the text's first stack frame says the error happened, which may be a helper's file;
   * `undefined` when the text has no frame.
   */
  place: JunitPlace | undefined;
}

/**
 * An error outside any test, as the report names it: a file that failed to load, or an error thrown
 * between tests. Bun writes it as a case of its own, `(unhandled error)`, with no line (as of
 * 2026-12-29, Bun 1.5.0).
 */
export interface JunitOutsideError {
  /** The spec file whose suite holds it, without a leading `./`. */
  file: string;
  /** The error's whole text, its stack frames included. */
  text: string;
}

/** How many cases a report holds, by what became of them: the counts its root states too. */
export interface JunitCounts {
  /** Every case, whatever became of it, an error outside a test included. */
  tests: number;
  /** The cases with a failure, an error outside a test included. */
  failures: number;
  /** The cases skipped, a todo and a test a name pattern left out included. */
  skipped: number;
}

/** What a report says. */
export interface JunitReport {
  /** The spec files with a suite in the report, as Bun wrote them without a leading `./`. */
  files: string[];
  /**
   * Those of the files with a case that is no error outside a test: a test of theirs ran, was
   * skipped, or never could (a failed `beforeAll`, a crashed worker).
   */
  tested: string[];
  /** The tests that failed, in the report's order. */
  failed: JunitFailedTest[];
  /** The errors outside any test, in the report's order, none of them among the failed tests. */
  outside: JunitOutsideError[];
  /** The counts, which agree with the report root's own. */
  counts: JunitCounts;
}

// What the reader found, as it walks the tree
interface Found {
  // The files with a case of a test so far
  tested: Set<string>;
  // The failed tests so far
  failed: JunitFailedTest[];
  // The errors outside tests so far
  outside: JunitOutsideError[];
  // The counts so far
  counts: JunitCounts;
}

// What the reader throws, deep inside its walk, for the one function at its edge (`readJunit`) to
// turn into a `{ problem }`: the reason, in words
class ReportRefusal extends Error {}

// Refuses the report, saying why
function refuse(why: string): never {
  throw new ReportRefusal(why);
}

/**
 * Writes a spec file's path as the reader compares paths, and Bun writes them in a report: without
 * a leading `./`.
 *
 * @param path - A path, such as `./src/a.spec.ts`.
 * @returns The path without its `./`, if it had one.
 */
export function plainPath(path: string): string {
  return path.startsWith('./') ? path.slice(2) : path;
}

// Reads a whole, non-negative number from an attribute's text, which the report must give
function countOf(node: XmlNode, name: string): number {
  const text: string | undefined = node.attributes[name];
  if (text === undefined || !/^\d+$/.test(text)) {
    return refuse(`<${node.name}> has no whole number in '${name}': ${JSON.stringify(text)}`);
  }
  return Number(text);
}

// Reads a text attribute the report must give, and that is not empty
function requiredText(node: XmlNode, name: string): string {
  const text: string | undefined = node.attributes[name];
  return text === undefined || text === '' ? refuse(`a <${node.name}> has no '${name}'`) : text;
}

// Reads a name the report must give but that may be empty: a test or a describe called `''` is
// written `name=""` (as of 2026-11-28, Bun 1.4.4), so only a missing attribute is refused
function givenName(node: XmlNode): string {
  const text: string | undefined = node.attributes.name;
  return text === undefined ? refuse(`a <${node.name}> has no 'name'`) : text;
}

// Lists the elements an element holds, which must be among `allowed`: any other element, a comment,
// a processing instruction and any text that is not blank is refused, as the report has none
function elementsOf(node: XmlNode, allowed: readonly string[]): XmlNode[] {
  const elements: XmlNode[] = [];
  for (const child of node.children) {
    // Blank text is layout; any other text is something the reader does not know
    if (typeof child === 'string') {
      if (child.trim() !== '') {
        refuse(`<${node.name}> holds text it should not: ${JSON.stringify(child.trim())}`);
      }
      continue;
    }

    // An element named in `allowed`; a comment or a processing instruction has no name at all
    if (!('name' in child) || !allowed.includes(child.name)) {
      refuse(
        `<${node.name}> holds ${'name' in child ? `<${child.name}>` : 'a comment or an instruction'}, which the reader does not know`
      );
    }
    elements.push(child);
  }
  return elements;
}

// What a `<failure>` says apart from its attributes: its text, empty for a self-closing one
function textOf(failure: XmlNode): string {
  return failure.children
    .map((child) =>
      typeof child === 'string' ? child : refuse('a <failure> holds more than its text')
    )
    .join('');
}

// The first frame of a failure's text, `      at file:line:col` or `      at name (file:line:col)`:
// Bun indents its frames with six spaces, which a message's own lines rarely do (as of 2026-11-28,
// Bun 1.4.4)
const FIRST_FRAME = /^ {6}at (?:.+ \()?(.+):(\d+):(\d+)\)?$/m;

/**
 * Finds where an error happened, in a failure's text: its first stack frame, in either of the two
 * forms Bun writes, `at file:line:col` and `at function (file:line:col)`. The first frame is the
 * error's own: a helper's file when the helper threw. A line of the error's message that looks
 * like a frame, indented as Bun indents them, would be read as one.
 *
 * @param text - A failure's whole text.
 * @returns The place, or `undefined` when the text has no frame (a timeout, a test that ran no
 * `expect`, a failed `beforeAll` that carries none).
 */
export function placeOf(text: string): JunitPlace | undefined {
  // The first line shaped like a frame, its three parts captured
  const found = FIRST_FRAME.exec(text);
  const [, file, line, column] = found ?? [];
  return file === undefined || line === undefined || column === undefined
    ? undefined
    : { file, line: Number(line), column: Number(column) };
}

// The name of the case Bun writes for an error outside any test, which has no line, as a person's
// own test of that name does (as of 2026-12-29, Bun 1.5.0)
const OUTSIDE_NAME = '(unhandled error)';

// Reads one test case, and keeps it in what was found: counted, and kept in full when it failed
function readCase(testcase: XmlNode, file: string, describes: string[], found: Found): void {
  // 1. The case's name and the file it claims, which must be the suite's: a case under another
  // file's suite would be told under the wrong file
  const name = givenName(testcase);
  const caseFile = requiredText(testcase, 'file');
  if (plainPath(caseFile) !== file) {
    refuse(`the test '${name}' names the file ${caseFile} under the suite of ${file}`);
  }

  // 2. Its line, which a failed `beforeAll` and a crashed worker lack
  const lineText: string | undefined = testcase.attributes.line;
  if (lineText !== undefined && !/^\d+$/.test(lineText)) {
    refuse(`the test '${name}' has a line that is no number: ${JSON.stringify(lineText)}`);
  }
  const line = lineText === undefined ? undefined : Number(lineText);

  // 3. What became of it: one failure, or skipped, or neither, never both or more
  const outcomes = elementsOf(testcase, ['failure', 'skipped']);
  const failures = outcomes.filter((outcome) => outcome.name === 'failure');
  if (outcomes.length > 1) {
    refuse(
      `the test '${name}' has ${outcomes.length} results (${outcomes.map((outcome) => outcome.name).join(', ')}), one is all the reader knows`
    );
  }
  found.counts.tests += 1;
  if (outcomes.some((outcome) => outcome.name === 'skipped')) {
    found.counts.skipped += 1;
  }

  // 4. An error outside any test, which is no test of the file, kept apart
  const [failure] = failures;
  if (failure !== undefined && name === OUTSIDE_NAME && line === undefined) {
    found.counts.failures += 1;
    found.outside.push({ file, text: textOf(failure) });
    return;
  }
  found.tested.add(file);

  // 5. A failure kept whole
  if (failure !== undefined) {
    found.counts.failures += 1;
    const text = textOf(failure);
    found.failed.push({
      file,
      line,
      describes,
      name,
      type: requiredText(failure, 'type'),
      message: failure.attributes.message,
      text,
      place: placeOf(text)
    });
  }
}

// Checks the properties Bun opens a file's suite with when the run has a CI's or a commit's
// variables (`GITHUB_SHA`, which every GitHub Actions job has, `GIT_SHA`, `CI_COMMIT_SHA`,
// `CI_JOB_URL`, GitHub's run variables; as of 2026-12-01, Bun 1.4.4): the job's address and the
// commit, which say nothing of the tests, so only their shape is checked, each a `<property>` with
// a name and a value and nothing inside
function checkProperties(properties: XmlNode): void {
  for (const property of elementsOf(properties, ['property'])) {
    requiredText(property, 'name');
    if (property.attributes.value === undefined) {
      refuse("a <property> has no 'value'");
    }
    elementsOf(property, []);
  }
}

// Reads the cases and the describes of a suite, which holds only those, but for a file's own suite
// (no describe above it), which may open with Bun's properties; the describes' names make the path
// of each case, outermost first
function readSuite(suite: XmlNode, file: string, describes: string[], found: Found): void {
  // 1. The elements the suite may hold: properties only in a file's own suite
  const isFile = describes.length === 0;
  const elements = elementsOf(
    suite,
    isFile ? ['properties', 'testsuite', 'testcase'] : ['testsuite', 'testcase']
  );

  // 2. Each in turn: properties, once and first, checked and left aside; a case kept; a describe
  // read under its name
  for (const [index, child] of elements.entries()) {
    if (child.name === 'properties') {
      if (index > 0) {
        refuse(`the suite of ${file} holds <properties> after its tests`);
      }
      checkProperties(child);
      continue;
    }
    if (child.name === 'testcase') {
      readCase(child, file, describes, found);
      continue;
    }

    // A describe: its file must be the suite's too, and its name goes on the path
    const describeFile = child.attributes.file;
    if (describeFile !== undefined && plainPath(describeFile) !== file) {
      refuse(`a describe names the file ${describeFile} under the suite of ${file}`);
    }
    readSuite(child, file, [...describes, givenName(child)], found);
  }
}

// Reads a report's tree into what it says, refusing what the reader does not know by throwing
// `ReportRefusal`
function readRoot(root: XmlNode): JunitReport {
  // 1. The root is `testsuites`, with the counts it states
  if (root.name !== 'testsuites') {
    refuse(`the root is <${root.name}>, not <testsuites>`);
  }
  const stated: JunitCounts = {
    tests: countOf(root, 'tests'),
    failures: countOf(root, 'failures'),
    skipped: countOf(root, 'skipped')
  };

  // 2. Each file's suite, once, and what is under it
  const files: string[] = [];
  const found: Found = {
    tested: new Set(),
    failed: [],
    outside: [],
    counts: { tests: 0, failures: 0, skipped: 0 }
  };
  for (const suite of elementsOf(root, ['testsuite'])) {
    const file = plainPath(requiredText(suite, 'file'));
    if (files.includes(file)) {
      refuse(`the report holds two suites for ${file}`);
    }
    files.push(file);
    readSuite(suite, file, [], found);
  }

  // 3. The counts the reader made must be the ones the root states: every real report measured
  // agreed (a failed hook, a crashed worker, a name pattern, a todo, retries, reruns; as of
  // 2026-11-28, Bun 1.4.4, on macOS), so a difference means the shape changed, or a case went unread
  for (const kind of ['tests', 'failures', 'skipped'] as const) {
    if (found.counts[kind] !== stated[kind]) {
      refuse(
        `the root states ${stated[kind]} ${kind}, and the reader counts ${found.counts[kind]}`
      );
    }
  }
  const { counts, failed, outside, tested } = found;
  return { files, tested: [...tested], failed, outside, counts };
}

/**
 * Reads the XML report Bun writes with `--reporter=junit`. The report lists a suite for each spec
 * file Bun came to, and holds each failure under the file it happened in, an error outside any test
 * too. Two things it does not say: a file with several syntax errors has an empty suite, as one
 * that registers no test has, and a lane that a test ended by exiting writes no report at all (as
 * of 2026-12-29, Bun 1.5.0). So an empty suite, or a file with none, is not known to have passed.
 * The properties a file's suite opens with in a CI job, the job's address and the commit (as of
 * 2026-12-01), are checked and left aside.
 *
 * **Refused**, with a `problem` that says why: text that is not XML, a root that is not
 * `testsuites`, an element or text the reader does not know (a retried test's `flakyFailure` too,
 * as no test here is retried), a test case without a name or a file, a case under
 * another file's suite, two suites for one file, a case with more than one result, a failure
 * without a type, and counts on the root that differ from the cases'. Properties are refused
 * anywhere but first in a file's own suite, and when they hold anything but a property with a name
 * and a value.
 *
 * @param text - The report's text.
 * @returns The `report`, or the `problem` in words.
 */
export function readJunit(text: string): { report: JunitReport } | { problem: string } {
  try {
    // 1. The XML parsed, in the form that keeps the order of siblings, a throw (a SyntaxError for
    // text that isn't XML, a RangeError for one nested too deep) refused
    let root: XmlNode;
    try {
      root = Bun.XML.parse(text, { compact: false });
    } catch (error) {
      return {
        problem: `the report is not readable XML: ${error instanceof Error ? error.message : String(error)}`
      };
    }

    // 2. The tree read
    return { report: readRoot(root) };
  } catch (error) {
    // 3. A refusal of the reader's own becomes a value; any other throw is a bug and goes on
    if (error instanceof ReportRefusal) {
      return { problem: error.message };
    }
    throw error;
  }
}
