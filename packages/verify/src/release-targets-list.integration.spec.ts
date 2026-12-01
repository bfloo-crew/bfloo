// The table's lister as the release workflow runs it: `release-targets-list.ts` with no argument,
// its lines read back the way the build job reads them, and a call with an argument refused

import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';

import { runProcess, tempFolder } from '@bfloo/test-harness';

import { RELEASE_TARGETS, releaseTargetLines } from './release-targets.ts';

// The entry point under test
const LIST = join(import.meta.dirname, 'release-targets-list.ts');

describe('release-targets-list.ts', () => {
  test('prints a line for each platform of the table and nothing on standard error', async () => {
    const run = await runProcess([process.execPath, LIST], { cwd: tempFolder() });

    expect(run).toEqual({
      exitCode: 0,
      signal: null,
      stdout: `${releaseTargetLines(RELEASE_TARGETS).join('\n')}\n`,
      stderr: ''
    });
  });

  test('refuses an argument with exit code 2 and prints nothing on standard output', async () => {
    const run = await runProcess([process.execPath, LIST, 'extra'], { cwd: tempFolder() });

    expect(run).toEqual({
      exitCode: 2,
      signal: null,
      stdout: '',
      stderr: 'x Usage: bun packages/verify/src/release-targets-list.ts\n'
    });
  });
});
