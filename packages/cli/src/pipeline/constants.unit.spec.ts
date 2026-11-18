// The pipeline's defaults held to the files that repeat them: the throwaway PostgreSQL image the
// CLI starts when `--postgres-image` is left out is the one the GitHub Action's `postgres-image`
// input defaults to, so a review on a laptop and in CI run on the same database

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { DEFAULT_POSTGRES_IMAGE } from './constants.ts';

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

describe('DEFAULT_POSTGRES_IMAGE', () => {
  test("is the image the GitHub Action's postgres-image input defaults to", () => {
    expect(actionImage()).toBe(DEFAULT_POSTGRES_IMAGE);
  });

  test('is PostgreSQL 16, pinned by digest', () => {
    expect(DEFAULT_POSTGRES_IMAGE).toMatch(/^postgres:16-alpine@sha256:[0-9a-f]{64}$/);
  });
});
