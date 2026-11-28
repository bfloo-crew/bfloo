// `.github/dependabot.yml`: the claims other files rest on, which nothing else holds (as of
// 2026-11-28): Dependabot watches the Docker images pinned in the test harness's folder
// (`postgres.Dockerfile` and `supabase.Dockerfile`), and a major of either image is a decision, not
// a bump

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ROOT } from './test/checks.ts';

// Whether a value is an object with keys, so its fields can be read
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// The update entry for the Docker images in the test harness's folder, as the file says it
function harnessImagesUpdate(): Record<string, unknown> {
  const file: unknown = Bun.YAML.parse(readFileSync(join(ROOT, '.github/dependabot.yml'), 'utf8'));
  const updates = isRecord(file) ? file.updates : undefined;
  if (!Array.isArray(updates)) throw new Error('dependabot.yml has no updates');
  const found = updates.find(
    (update) =>
      isRecord(update) &&
      update['package-ecosystem'] === 'docker' &&
      update.directory === '/packages/test-harness'
  );
  if (!isRecord(found)) throw new Error('dependabot.yml has no docker update for the harness');
  return found;
}

describe('dependabot.yml', () => {
  test('watches the Docker images in packages/test-harness', () => {
    expect(harnessImagesUpdate()['package-ecosystem']).toBe('docker');
  });

  test.each(['postgres', 'supabase/postgres'])(
    'leaves a major of %s to a decision, never a bump',
    (name) => {
      const ignore = harnessImagesUpdate().ignore;

      expect(ignore).toContainEqual({
        'dependency-name': name,
        'update-types': ['version-update:semver-major']
      });
    }
  );
});
