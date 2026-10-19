// Test only: a throwaway project on disk, for the specs of the test script and its plan
// (run.integration.spec.ts, runner/plan.integration.spec.ts)

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { tempFolder } from '../temp-folder.ts';

/**
 * Makes a throwaway project holding the given files, in a folder of its own that the harness
 * removes after the test.
 *
 * @param files - Each file's text, by its path relative to the project's folder; the folders on
 * the way are made.
 * @returns The project's folder.
 */
export function project(files: Record<string, string>): string {
  // A folder of the test's own, then each file in it, its folders made first
  const folder = tempFolder();
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  return folder;
}
