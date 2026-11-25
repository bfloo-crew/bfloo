// The pipeline's defaults held to the files that repeat them: the throwaway PostgreSQL images the
// CLI starts, one for each major, are the images the test harness runs the specs on (its
// Dockerfile), digest for digest, and the default image is the one the GitHub Action's
// `postgres-image` input defaults to, so a review on a laptop and in CI run on the same database

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { imagesFrom } from '@bfloo/test-harness';

import { DEFAULT_POSTGRES_IMAGE, DEFAULT_POSTGRES_MAJOR, POSTGRES_IMAGES } from './constants.ts';

// The repository's root, four folders above this one (packages/cli/src/pipeline)
const ROOT = join(import.meta.dirname, '..', '..', '..', '..');

// Whether a value is an object with keys, so its fields can be read
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// The default of the Action's `postgres-image` input, read from action.yml
function actionImage(): unknown {
  const action: unknown = Bun.YAML.parse(readFileSync(join(ROOT, 'action.yml'), 'utf8'));
  const input =
    isRecord(action) && isRecord(action.inputs) ? action.inputs['postgres-image'] : undefined;
  return isRecord(input) ? input.default : undefined;
}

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

describe('DEFAULT_POSTGRES_IMAGE', () => {
  test("is the image the GitHub Action's postgres-image input defaults to", () => {
    expect(actionImage()).toBe(DEFAULT_POSTGRES_IMAGE);
  });

  test('is the table’s image of the default major, PostgreSQL 16', () => {
    expect(DEFAULT_POSTGRES_MAJOR).toBe(16);
    expect(DEFAULT_POSTGRES_IMAGE).toBe(POSTGRES_IMAGES[DEFAULT_POSTGRES_MAJOR]);
    expect(DEFAULT_POSTGRES_IMAGE).toMatch(/^postgres:16-alpine@sha256:[0-9a-f]{64}$/);
  });
});
