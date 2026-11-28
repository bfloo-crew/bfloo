// `.github/dependabot.yml`: the claims other files rest on, which nothing else holds (as of
// 2026-11-28): Dependabot watches the Docker images pinned in the test harness's folder
// (`postgres.Dockerfile`, `supabase.Dockerfile` and `pgbouncer.Dockerfile`), and a major of any
// image is a decision, not a bump; and every `FROM` of every Dockerfile in that folder is pinned by
// a digest, so a tag that moves changes nothing a run pulls

import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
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

  test.each(['postgres', 'supabase/postgres', 'edoburu/pgbouncer'])(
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

// The folder Dependabot watches for Docker images
const HARNESS = join(ROOT, 'packages', 'test-harness');

// What a pinned FROM line reads as: an image with a tag and a sha256 digest, and a stage's name
// when it has one. The tag is the part after the image's last `/`, so a registry's port (`host:5000/`)
// is no tag
const PINNED_FROM = /^FROM\s+(?:[^\s@/]+\/)*[^\s@/:]+:[^\s@/]+@sha256:[0-9a-f]{64}(\s+AS\s+\S+)?$/i;

// The FROM lines of a Dockerfile's text, comments left out, each trimmed
function fromLinesOf(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^FROM\s/i.test(line));
}

describe('the Dockerfiles of packages/test-harness', () => {
  const files = readdirSync(HARNESS).filter((name) => name.endsWith('.Dockerfile'));

  test('are the three that name the images the specs run', () => {
    expect(files.sort()).toEqual([
      'pgbouncer.Dockerfile',
      'postgres.Dockerfile',
      'supabase.Dockerfile'
    ]);
  });

  test.each(files)('%s pins every FROM by a digest', (name) => {
    const froms = fromLinesOf(readFileSync(join(HARNESS, name), 'utf8'));

    expect(froms.length).toBeGreaterThan(0);
    expect(froms.filter((line) => !PINNED_FROM.test(line))).toEqual([]);
  });

  test('refuses a FROM that names a tag alone, or a digest that is cut short, or no tag', () => {
    const digest = `sha256:${'a'.repeat(64)}`;

    expect(
      fromLinesOf(
        `# FROM c:3\nFROM a:1\nFROM b:2@sha256:abc\nFROM d:4@${digest}\nFROM e:5@${digest} AS five\n` +
          `FROM host:5000/f@${digest}\nFROM host:5000/g:6@${digest}\n`
      ).filter((line) => !PINNED_FROM.test(line))
    ).toEqual(['FROM a:1', 'FROM b:2@sha256:abc', `FROM host:5000/f@${digest}`]);
  });
});
