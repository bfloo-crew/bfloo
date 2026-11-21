// Test only: the name of the package a run is in, which the lines the test script and the setup add
// to `verify`'s progress file (PROGRESS_VARIABLE) begin with

import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

/**
 * Reads the name of the package in a folder, by the name its package.json gives.
 *
 * @param folder - The package's folder.
 * @returns The name, such as `@bfloo/cli`, or the folder's own name where the folder has no
 * package.json to read, or one with no name.
 */
export function packageName(folder: string): string {
  // The manifest's name when it has a readable one
  try {
    const manifest: unknown = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
    if (typeof manifest === 'object' && manifest !== null && 'name' in manifest) {
      return typeof manifest.name === 'string' ? manifest.name : basename(folder);
    }
  } catch {
    // No readable package.json: the folder's name stands
  }
  return basename(folder);
}
