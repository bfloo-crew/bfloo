// The rule about the packages' test scripts, held against this repository's own manifests

import { describe, expect, test } from 'bun:test';

import { isRecord, readManifests } from './lockfile.ts';
import { ROOT } from './test/checks.ts';
import { workspaceTests } from './workspace-scripts.ts';

// The test script a parsed package.json holds, none when it holds none
function testScriptOf(manifest: unknown): unknown {
  return isRecord(manifest) && isRecord(manifest.scripts) ? manifest.scripts.test : undefined;
}

describe('workspaceTests, in this repository', () => {
  test('finds every package with tests on bfloo-test, the harness on its own script', async () => {
    const found = workspaceTests(await readManifests(ROOT));

    expect(found.problems).toEqual([]);
    // The packages that have specs are named, so their lines are told apart
    expect(found.names).toContain('@bfloo/cli');
    expect(found.names).toContain('@bfloo/test-harness');
    expect(found.names).toContain('@bfloo/verify');
  });

  // The names are read from `bun run --workspaces`'s `<name> test: ` prefix, so the root's script
  // is what makes them the lines' owners
  test('has a root test script that runs every package’s, which prefixes its lines', async () => {
    const manifests = await readManifests(ROOT);

    expect(testScriptOf(manifests.get(''))).toBe('bun run --workspaces --if-present test');
  });
});
