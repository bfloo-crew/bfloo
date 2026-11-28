// The JSON of a failed run's failures on disk (runner/failure-json.ts): where it is written and
// named, what the file holds, that it never overwrites another, how it is pruned with the log
// beside it as a pair, and that it and the log are written apart, so one that cannot be written
// leaves the other

import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempFolder } from '../temp-folder.ts';
import { failuresOf, writeFailuresJson } from './failure-json.ts';
import {
  FAILURE_LOG_FOLDER,
  type FailureLog,
  failuresName,
  KEPT_LOGS,
  logName,
  writeFailureLog
} from './failure-log.ts';

// A log of a run that failed with no test's name, whose package and process the test chooses
function failureLog(packageName: string, pid: number, date = new Date()): FailureLog {
  return {
    date,
    pid,
    packageName,
    folder: '/somewhere/packages/x',
    commit: 'abc1234, clean',
    flags: [],
    steps: [{ name: 'Build', exitCode: 1, output: 'broke\n', sentence: 'The build failed.' }]
  };
}

// The names of a folder's files, sorted
function namesIn(folder: string): string[] {
  return readdirSync(folder).sort();
}

describe('writeFailuresJson', () => {
  test("writes the JSON beside the log's place, under the log's name with .json, and says its path", () => {
    const root = tempFolder();
    const date = new Date('2026-11-23T14:15:02Z');

    const written = writeFailuresJson(root, failureLog('@bfloo/cli', 7, date));

    expect(written).toEqual({
      path: join(root, FAILURE_LOG_FOLDER, failuresName(logName(date, '@bfloo/cli', 7)))
    });
    expect(namesIn(join(root, FAILURE_LOG_FOLDER))).toEqual([
      '2026-11-23T141502Z-bfloo-cli-7.json'
    ]);
  });

  test('holds what failuresOf says, as JSON, the folder relative to the root it was given', () => {
    const root = tempFolder();
    const log = { ...failureLog('@bfloo/cli', 7), folder: join(root, 'packages', 'cli') };

    const written = writeFailuresJson(root, log);

    expect('path' in written && JSON.parse(readFileSync(written.path, 'utf8'))).toEqual(
      failuresOf(root, log)
    );
    expect(failuresOf(root, log).package.folder).toBe('packages/cli');
  });

  test('never overwrites a JSON of the same name, and says so', () => {
    const root = tempFolder();
    const date = new Date('2026-11-23T14:15:02Z');
    const first = writeFailuresJson(root, failureLog('@bfloo/cli', 1, date));

    const second = writeFailuresJson(root, {
      ...failureLog('@bfloo/cli', 1, date),
      steps: [{ name: 'Docker', exitCode: 1, output: '', sentence: 'second run' }]
    });

    expect('problem' in second).toBe(true);
    expect('path' in first && readFileSync(first.path, 'utf8')).not.toContain('second run');
  });

  test('says why it could not write instead of throwing', () => {
    const root = tempFolder();
    writeFileSync(join(root, FAILURE_LOG_FOLDER), 'a file where the folder goes');

    expect('problem' in writeFailuresJson(root, failureLog('@bfloo/cli', 1))).toBe(true);
  });

  test('keeps the JSONs of two packages and two processes apart', () => {
    const root = tempFolder();
    const date = new Date('2026-11-23T14:15:02Z');

    writeFailuresJson(root, failureLog('@bfloo/cli', 1, date));
    writeFailuresJson(root, failureLog('@bfloo/words', 1, date));
    writeFailuresJson(root, failureLog('@bfloo/cli', 2, date));

    expect(namesIn(join(root, FAILURE_LOG_FOLDER))).toEqual([
      '2026-11-23T141502Z-bfloo-cli-1.json',
      '2026-11-23T141502Z-bfloo-cli-2.json',
      '2026-11-23T141502Z-bfloo-words-1.json'
    ]);
  });
});

describe('the log and its JSON, written apart', () => {
  test('are two files with one stem, so one run', () => {
    const root = tempFolder();
    const log = failureLog('@bfloo/cli', 7, new Date('2026-11-23T14:15:02Z'));

    writeFailureLog(root, log);
    writeFailuresJson(root, log);

    expect(namesIn(join(root, FAILURE_LOG_FOLDER))).toEqual([
      '2026-11-23T141502Z-bfloo-cli-7.json',
      '2026-11-23T141502Z-bfloo-cli-7.log'
    ]);
  });

  test('leave the JSON when the log cannot be written', () => {
    const root = tempFolder();
    const log = failureLog('@bfloo/cli', 7, new Date('2026-11-23T14:15:02Z'));
    // A folder where the log goes, so writing the log fails and the JSON's path is free
    const folder = join(root, FAILURE_LOG_FOLDER);
    mkdirSync(join(folder, logName(log.date, log.packageName, log.pid)), { recursive: true });

    const writtenLog = writeFailureLog(root, log);
    const writtenJson = writeFailuresJson(root, log);

    expect('problem' in writtenLog).toBe(true);
    expect('path' in writtenJson && existsSync(writtenJson.path)).toBe(true);
  });

  test('leave the log when the JSON cannot be written', () => {
    const root = tempFolder();
    const log = failureLog('@bfloo/cli', 7, new Date('2026-11-23T14:15:02Z'));
    // A folder where the JSON goes, so writing it fails and the log's path is free
    const folder = join(root, FAILURE_LOG_FOLDER);
    mkdirSync(join(folder, failuresName(logName(log.date, log.packageName, log.pid))), {
      recursive: true
    });

    const writtenJson = writeFailuresJson(root, log);
    const writtenLog = writeFailureLog(root, log);

    expect('problem' in writtenJson).toBe(true);
    expect('path' in writtenLog && existsSync(writtenLog.path)).toBe(true);
  });
});

// A folder of old runs: for each minute of an hour, a log and its JSON, the first the oldest
function runsFolderWith(count: number): { folder: string; stems: string[] } {
  const folder = join(tempFolder(), FAILURE_LOG_FOLDER);
  mkdirSync(folder);
  const names = Array.from({ length: count }, (_, minute) =>
    logName(new Date(Date.UTC(2026, 10, 1, 8, minute)), 'old', 1)
  );
  for (const name of names) {
    writeFileSync(join(folder, name), 'old log\n');
    writeFileSync(join(folder, failuresName(name)), '{}\n');
  }
  return { folder, stems: names.map((name) => name.replace(/\.log$/, '')) };
}

describe('writing a JSON into a folder of old runs', () => {
  test('prunes the older runs, log and JSON together, so the newest runs stay whole', () => {
    const { folder, stems } = runsFolderWith(KEPT_LOGS + 3);

    writeFailuresJson(join(folder, '..'), failureLog('@bfloo/cli', 1));

    const left = namesIn(folder);

    // The 20 newest runs: 19 old ones, both files each, and the new run, its JSON alone
    expect(left).toHaveLength((KEPT_LOGS - 1) * 2 + 1);
    expect(left.some((name) => stems.slice(0, 4).some((stem) => name.startsWith(stem)))).toBe(
      false
    );
    expect(left.filter((name) => name.endsWith('.log'))).toHaveLength(KEPT_LOGS - 1);
  });
});
