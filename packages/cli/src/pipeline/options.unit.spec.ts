// The options `review` and `gate` share: the image the help names for the throwaway PostgreSQL is
// the default's name without its digest

import { describe, expect, test } from 'bun:test';

import { DEFAULT_POSTGRES_IMAGE } from './constants.ts';
import { NAMED_POSTGRES_IMAGE, pipelineOptions } from './options.ts';

describe('NAMED_POSTGRES_IMAGE', () => {
  test('is the default image without its digest, a prefix of the whole reference', () => {
    expect(NAMED_POSTGRES_IMAGE).not.toContain('@');
    expect(NAMED_POSTGRES_IMAGE).not.toBe('');
    expect(DEFAULT_POSTGRES_IMAGE.startsWith(`${NAMED_POSTGRES_IMAGE}@sha256:`)).toBe(true);
  });

  test('is the image the help of --postgres-image shows', () => {
    const description = pipelineOptions('The head')['postgres-image']?.description;

    expect(description).toBe(
      `The throwaway PostgreSQL's image; a pinned ${NAMED_POSTGRES_IMAGE} when left out`
    );
  });
});
