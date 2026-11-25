// The pipeline's defaults held to the files that repeat them: the throwaway PostgreSQL images the
// CLI starts, one for each major, are the images the test harness runs the specs on (its
// Dockerfile), digest for digest. The GitHub Action holds no image of its own (its
// `postgres-image` input defaults to empty), so this table is the one place a digest lives

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { imagesFrom } from '@bfloo/test-harness';

import { DEFAULT_POSTGRES_MAJOR, POSTGRES_IMAGES } from './constants.ts';

// The repository's root, four folders above this one (packages/cli/src/pipeline)
const ROOT = join(import.meta.dirname, '..', '..', '..', '..');

describe('POSTGRES_IMAGES', () => {
  test('holds the four majors, 15 to 18', () => {
    expect(Object.keys(POSTGRES_IMAGES)).toEqual(['15', '16', '17', '18']);
  });

  test.each(Object.entries(POSTGRES_IMAGES))(
    'holds for %s an alpine image of that major pinned by digest',
    (major, image) => {
      expect(image).toMatch(new RegExp(`^postgres:${major}-alpine@sha256:[0-9a-f]{64}$`));
    }
  );

  // Whole, digest and all, on purpose: Dependabot bumps the harness's Dockerfile alone, so a bump
  // fails this spec until the table moves with it, and the image the tests run on stays the image
  // users get
  test("holds the same four images, digest for digest, as the test harness's Dockerfile", () => {
    const dockerfile = readFileSync(
      join(ROOT, 'packages', 'test-harness', 'postgres.Dockerfile'),
      'utf8'
    );

    expect(POSTGRES_IMAGES).toEqual(imagesFrom(dockerfile));
  });
});

describe('DEFAULT_POSTGRES_MAJOR', () => {
  test('is 16, a major the table holds an image for', () => {
    expect(DEFAULT_POSTGRES_MAJOR).toBe(16);
    expect(POSTGRES_IMAGES[DEFAULT_POSTGRES_MAJOR]).toMatch(
      /^postgres:16-alpine@sha256:[0-9a-f]{64}$/
    );
  });
});
