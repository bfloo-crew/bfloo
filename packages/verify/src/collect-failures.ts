// What a failed test run left to show: the JSON of each failed package's failures
// (failures-file.ts) where the harness wrote one and it can be read, and for each package that
// failed and has none to show, which package and why, so the report never says nothing of a failure
// (the console's last lines then stand in). A package is told to have failed by what it says
// itself, never guessed: its `Exited with code N` line, N not 0, in the run's output (its lines
// told by the names the manifests give, workspace-lines.ts), or a `failure-log` line in the
// progress file; and a JSON it wrote is only its own, whatever path the progress file gives, and
// read once however many lines name it

import { type FailuresFile, type ReadFailures, readFailuresFile } from './failures-file.ts';
import { withoutControlCodes } from './plain-text.ts';
import type { FailureFile } from './test-progress.ts';
import { packageLinesOf } from './workspace-lines.ts';

// The line `bun run --workspaces` ends a package's lines with, and its code
const EXITED = /^Exited with code (\d+)$/;

/** A package that failed with no failures to show, and why. */
export interface MissingFailures {
  /** The package's name, such as `@bfloo/cli`. */
  package: string;
  /**
   * Why, as a sentence without a final stop, in words that follow the package's name: the run wrote
   * no JSON, or the JSON named could not be read or was refused (the reason says which field).
   */
  why: string;
}

/** What a failed test run left to show. */
export interface CollectedFailures {
  /** The failures of each package whose JSON was read, in the order the progress file names them. */
  failures: FailuresFile[];
  /**
   * The packages that failed and have no failures to show, each once per reason: those with no
   * JSON, then each JSON that could not be read. Empty when every failed package has its JSON.
   */
  missing: MissingFailures[];
}

/** What {@link collectFailures} tells the failed packages from. */
export interface CollectInput {
  /**
   * What the test script printed, each line prefixed by its package as `bun run --workspaces`
   * does.
   */
  output: string;
  /** The names of the packages with a test script, from their package.json. */
  packages: readonly string[];
  /** The JSON files the progress file names, by package. */
  files: readonly FailureFile[];
  /** The packages that wrote the log of a failed run (a `failure-log` line). */
  logged: readonly string[];
  /** Reads a JSON by its path; the file's own reader when left out. */
  read?: (path: string) => ReadFailures;
}

// The exit codes `bun run --workspaces` printed, by package: only the last of a package's counts
function exitCodes(output: string, packages: readonly string[]): Map<string, number> {
  const packageLine = packageLinesOf(packages);
  const codes = new Map<string, number>();
  for (const line of output.split('\n')) {
    const found = packageLine(withoutControlCodes(line));
    const code = found === undefined ? undefined : EXITED.exec(found.text)?.[1];
    if (found !== undefined && code !== undefined) {
      codes.set(found.name, Number(code));
    }
  }
  return codes;
}

/**
 * Reads the JSON of every failed package's failures and says which failed package has none to
 * show, and why.
 *
 * @param sources - What the run left: its output, the packages' names, the JSON files and logs its
 * progress file names.
 * @returns The failures read, and for each failed package with none to show its name and the
 * reason: no JSON was written, it could not be read, it is refused (a version or a field), or it
 * is another package's.
 */
export function collectFailures(sources: CollectInput): CollectedFailures {
  // 1. Each JSON the progress file names (once, if a line is repeated), read: a package's own,
  // else missing with the reason
  const read = sources.read ?? readFailuresFile;
  const failures: FailuresFile[] = [];
  const missing: MissingFailures[] = [];
  const seen = new Set<string>();
  for (const { package: name, path } of sources.files) {
    const key = `${name}\t${path}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const found = read(path);
    if ('problem' in found) {
      missing.push({ package: name, why: `its results file ${path} ${found.problem}` });
    } else if (found.failures.package.name !== name) {
      missing.push({
        package: name,
        why: `its results file ${path} is of another package, ${found.failures.package.name}`
      });
    } else {
      failures.push(found.failures);
    }
  }

  // 2. The packages that failed by their own words: a code that is not 0, or a log of a failed run
  const codes = exitCodes(sources.output, sources.packages);
  const failed = [
    ...[...codes].filter(([, code]) => code !== 0).map(([name]) => name),
    ...sources.logged
  ].filter((name, index, all) => all.indexOf(name) === index);

  // 3. Each of them that named no JSON at all, in the words of what it did say
  const named = new Set(sources.files.map((file) => file.package));
  for (const name of failed) {
    if (named.has(name)) {
      continue;
    }
    const code = codes.get(name);
    missing.push({
      package: name,
      why: sources.logged.includes(name)
        ? 'its failed run wrote a log but no results file'
        : `it ended with code ${code ?? '?'} and its run wrote no results file`
    });
  }
  return { failures, missing };
}
