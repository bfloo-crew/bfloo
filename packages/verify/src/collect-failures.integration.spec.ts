// Collecting a failed run's failures from files on disk, as the progress file names them: the
// JSON the harness's writer made read, and a path that is no file said

import { describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempFolder } from '@bfloo/test-harness';

import { collectFailures } from './collect-failures.ts';

describe('collectFailures, over files', () => {
  test('reads the JSON the harness made for a failed package', () => {
    const path = join(tempFolder(), 'failures.json');
    // The JSON of a package whose build failed, in the shape the harness writes
    // (failures-file.integration.spec.ts holds the reader to a real run's)
    const made = {
      version: 1,
      package: { name: '@bfloo/alpha', folder: 'packages/alpha' },
      steps: [{ name: 'Build', exitCode: 1, sentence: 'The build failed.' }],
      lanes: []
    };
    writeFileSync(path, JSON.stringify(made));

    const collected = collectFailures({
      output: '@bfloo/alpha test: Exited with code 1\n',
      packages: ['@bfloo/alpha'],
      files: [{ package: '@bfloo/alpha', path }],
      logged: ['@bfloo/alpha']
    });

    expect(collected).toEqual({ failures: [JSON.parse(JSON.stringify(made))], missing: [] });
  });

  test('says a JSON that is not there, with its path', () => {
    const path = join(tempFolder(), 'gone.json');

    const collected = collectFailures({
      output: '',
      packages: ['@bfloo/alpha'],
      files: [{ package: '@bfloo/alpha', path }],
      logged: []
    });

    expect(collected.failures).toEqual([]);
    expect(collected.missing).toHaveLength(1);
    expect(collected.missing[0]?.why).toStartWith(`its results file ${path} could not be read: `);
  });
});
