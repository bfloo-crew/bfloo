// The source lines of a failure in the report, read from disk as they are in a run: the file of a
// place, and only inside the package's folder, which is itself only inside the repository, whatever
// a place or a results file names

import { describe, expect, test } from 'bun:test';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempFolder } from '@bfloo/test-harness';

import { failureReport } from './failure-report.ts';
import type { FailuresFile } from './failures-file.ts';

// A results file of the package `@bfloo/words`, in the folder given, with one failed test whose
// error's place is the file given, at line 2
function resultsAt(folder: string, file: string): FailuresFile {
  return {
    version: 1,
    package: { name: '@bfloo/words', folder },
    steps: [],
    lanes: [
      {
        name: 'Quick lane',
        line: 'Quick lane: 1 spec file, 4 workers',
        exitCode: 1,
        failed: [
          {
            file: 'src/a.unit.spec.ts',
            line: 2,
            describes: ['a'],
            name: 'b',
            type: 'Error',
            message: 'boom',
            text: 'Error: boom',
            place: { file, line: 2, column: 1 }
          }
        ],
        loadFailures: [],
        unhandled: [],
        noTests: [],
        reportProblem: null,
        sentence: null,
        console: null,
        notes: []
      }
    ]
  };
}

// A repository whose `packages/words` holds `src/a.unit.spec.ts` (`one`, `two`, `three`) and whose
// root holds `secret.ts` (`top`, `hidden`, `lines`)
function repository(): string {
  const root = join(tempFolder(), 'root');
  mkdirSync(join(root, 'packages', 'words', 'src'), { recursive: true });
  writeFileSync(join(root, 'packages', 'words', 'src', 'a.unit.spec.ts'), 'one\ntwo\nthree\n');
  writeFileSync(join(root, 'secret.ts'), 'top\nhidden\nlines\n');
  return root;
}

// The whole report, in a pipe, of the results given, read from the root given
function reportOf(results: FailuresFile, root: string): string {
  const sources = { failures: [results], missing: [], output: '', packages: ['@bfloo/words'] };

  return failureReport(sources, { root, colours: 0 }).whole;
}

describe('failureReport, the source of a place, read from disk', () => {
  test('shows the lines around a place in the package’s folder', () => {
    const report = reportOf(resultsAt('packages/words', 'src/a.unit.spec.ts'), repository());

    expect(report).toContain('  1 | one\n  2 | two\n      ^\n');
  });

  test.each([
    ['a path up out of the package folder', '../../secret.ts'],
    ['a path far up', '../../../../../../etc/hosts']
  ])('leaves out the source of a place outside the package folder: %s', (_, file) => {
    const report = reportOf(resultsAt('packages/words', file), repository());

    expect(report).not.toContain('hidden');
    expect(report).not.toContain(' | ');
    expect(report).toContain(`✗ a > b\n  ${file}:2:1\n`);
  });

  test('leaves out the source of an absolute path outside the package folder', () => {
    const root = repository();

    const report = reportOf(resultsAt('packages/words', join(root, 'secret.ts')), root);

    expect(report).not.toContain('hidden');
    expect(report).not.toContain(' | ');
  });

  test('leaves out the source of a link that leads out of the package folder', () => {
    const root = repository();
    symlinkSync(join(root, 'secret.ts'), join(root, 'packages', 'words', 'src', 'link.ts'));

    const report = reportOf(resultsAt('packages/words', 'src/link.ts'), root);

    expect(report).not.toContain('hidden');
    expect(report).not.toContain(' | ');
  });

  test.each([
    ['the root itself', '.'],
    ['a folder up out of the root', '../'],
    ['a path that goes up and down again', 'packages/words/../..'],
    ['an absolute folder', '/']
  ])(
    'leaves out the source when the results file names %s as the package’s folder',
    (_, folder) => {
      const root = repository();

      // The place is a file the folder would hold if it were believed: the root's own secret
      const report = reportOf(resultsAt(folder, 'secret.ts'), root);
      const outside = reportOf(resultsAt(folder, 'root/secret.ts'), root);

      expect(report).not.toContain('hidden');
      expect(outside).not.toContain('hidden');
      expect(outside).not.toContain(' | ');
    }
  );

  test('leaves out the source when the root has no such package folder', () => {
    const report = reportOf(resultsAt('packages/words', 'src/a.unit.spec.ts'), tempFolder());

    expect(report).not.toContain(' | ');
    expect(report).toContain('✗ a > b');
  });
});
