// Telling which packages failed and what each left to show: the JSON of its failures read, or the
// package and the reason when it left none, from the run's lines, the progress file's logs and
// JSON paths, and a reader given by the spec

import { describe, expect, test } from 'bun:test';

import { collectFailures, type CollectInput } from './collect-failures.ts';
import type { FailuresFile, ReadFailures } from './failures-file.ts';

// The packages the lines are told by
const PACKAGES = ['@bfloo/alpha', '@bfloo/beta', '@bfloo/gamma'];

// A file of failures, of the package named, with nothing in it
function failuresOf(name: string): FailuresFile {
  return { version: 1, package: { name, folder: `packages/${name}` }, steps: [], lanes: [] };
}

// A reader that gives each path's file from a table, and says a path it has none of is missing
function readerOf(files: Record<string, ReadFailures>): (path: string) => ReadFailures {
  return (path) => files[path] ?? { problem: 'could not be read: ENOENT' };
}

// The sources of a run, with what a test changes
function sourcesWith(fields: Partial<CollectInput>): CollectInput {
  return { output: '', packages: PACKAGES, files: [], logged: [], ...fields };
}

describe('collectFailures', () => {
  test('reads the JSON of each failed package and misses none', () => {
    const alpha = failuresOf('@bfloo/alpha');
    const beta = failuresOf('@bfloo/beta');

    const collected = collectFailures(
      sourcesWith({
        output: '@bfloo/alpha test: Exited with code 1\n@bfloo/beta test: Exited with code 1\n',
        files: [
          { package: '@bfloo/alpha', path: '/a.json' },
          { package: '@bfloo/beta', path: '/b.json' }
        ],
        logged: ['@bfloo/alpha', '@bfloo/beta'],
        read: readerOf({ '/a.json': { failures: alpha }, '/b.json': { failures: beta } })
      })
    );

    expect(collected).toEqual({ failures: [alpha, beta], missing: [] });
  });

  test('reads a JSON once, however many lines name it', () => {
    const alpha = failuresOf('@bfloo/alpha');
    const file = { package: '@bfloo/alpha', path: '/a.json' };

    const collected = collectFailures(
      sourcesWith({
        output: '@bfloo/alpha test: Exited with code 1\n',
        files: [file, file],
        logged: ['@bfloo/alpha'],
        read: readerOf({ '/a.json': { failures: alpha } })
      })
    );

    expect(collected).toEqual({ failures: [alpha], missing: [] });
  });

  test('misses nothing of a run that passed', () => {
    const collected = collectFailures(
      sourcesWith({ output: '@bfloo/alpha test: Exited with code 0\n' })
    );

    expect(collected).toEqual({ failures: [], missing: [] });
  });

  test('says a package that exited with a code and wrote no JSON, nor a log, failed so', () => {
    const collected = collectFailures(
      sourcesWith({
        output: '@bfloo/alpha test: Exited with code 3\n@bfloo/beta test: Exited with code 0\n'
      })
    );

    expect(collected.missing).toEqual([
      { package: '@bfloo/alpha', why: 'it ended with code 3 and its run wrote no results file' }
    ]);
  });

  test('says a package that wrote a log and no JSON failed, whatever its exit code line says', () => {
    const collected = collectFailures(sourcesWith({ logged: ['@bfloo/beta'] }));

    expect(collected.missing).toEqual([
      { package: '@bfloo/beta', why: 'its failed run wrote a log but no results file' }
    ]);
  });

  test('names a package once when it both exited with a code and wrote a log', () => {
    const collected = collectFailures(
      sourcesWith({
        output: '@bfloo/beta test: Exited with code 1\n',
        logged: ['@bfloo/beta']
      })
    );

    expect(collected.missing).toEqual([
      { package: '@bfloo/beta', why: 'its failed run wrote a log but no results file' }
    ]);
  });

  test('says a JSON that cannot be read, or is refused, with the path and the reason', () => {
    const collected = collectFailures(
      sourcesWith({
        output: '@bfloo/alpha test: Exited with code 1\n',
        files: [
          { package: '@bfloo/alpha', path: '/a.json' },
          { package: '@bfloo/beta', path: '/gone.json' }
        ],
        read: readerOf({
          '/a.json': { problem: 'is of version 2, and only version 1 can be read' }
        })
      })
    );

    expect(collected).toEqual({
      failures: [],
      missing: [
        {
          package: '@bfloo/alpha',
          why: 'its results file /a.json is of version 2, and only version 1 can be read'
        },
        { package: '@bfloo/beta', why: 'its results file /gone.json could not be read: ENOENT' }
      ]
    });
  });

  test('refuses a JSON that is another package’s, never showing it as the package’s own', () => {
    const collected = collectFailures(
      sourcesWith({
        files: [{ package: '@bfloo/alpha', path: '/a.json' }],
        read: readerOf({ '/a.json': { failures: failuresOf('@bfloo/beta') } })
      })
    );

    expect(collected).toEqual({
      failures: [],
      missing: [
        {
          package: '@bfloo/alpha',
          why: 'its results file /a.json is of another package, @bfloo/beta'
        }
      ]
    });
  });

  test('shows the JSON that reads and names the package whose JSON is refused, in one run', () => {
    const alpha = failuresOf('@bfloo/alpha');

    const collected = collectFailures(
      sourcesWith({
        output: '@bfloo/alpha test: Exited with code 1\n@bfloo/beta test: Exited with code 1\n',
        files: [
          { package: '@bfloo/alpha', path: '/a.json' },
          { package: '@bfloo/beta', path: '/b.json' }
        ],
        read: readerOf({ '/a.json': { failures: alpha }, '/b.json': { problem: 'is not JSON: x' } })
      })
    );

    expect(collected.failures).toEqual([alpha]);
    expect(collected.missing).toEqual([
      { package: '@bfloo/beta', why: 'its results file /b.json is not JSON: x' }
    ]);
  });

  test('reads a package’s lines by the names the manifests give, never by a pattern', () => {
    // `@bfloo/cli` is the start of `@bfloo/cli-tools`: the longer name's line is its own
    const collected = collectFailures({
      output: '@bfloo/cli-tools test: Exited with code 1\n@bfloo/cli test: Exited with code 0\n',
      packages: ['@bfloo/cli', '@bfloo/cli-tools'],
      files: [],
      logged: []
    });

    expect(collected.missing.map((missing) => missing.package)).toEqual(['@bfloo/cli-tools']);
  });

  test('reads a code line a terminal coloured, and ignores a line no package wrote', () => {
    const collected = collectFailures(
      sourcesWith({
        output:
          '\x1b[31m@bfloo/alpha test: Exited with code 1\x1b[0m\nExited with code 1\n@bfloo/other test: Exited with code 1\n'
      })
    );

    expect(collected.missing.map((missing) => missing.package)).toEqual(['@bfloo/alpha']);
  });

  test('takes the last code a package printed', () => {
    const collected = collectFailures(
      sourcesWith({
        output: '@bfloo/alpha test: Exited with code 1\n@bfloo/alpha test: Exited with code 0\n'
      })
    );

    expect(collected.missing).toEqual([]);
  });
});
