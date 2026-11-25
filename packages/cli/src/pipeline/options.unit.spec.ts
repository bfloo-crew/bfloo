// The options `review` and `gate` share: the help of `--postgres-image` says the image left out is
// the pinned one of the major the replay needs, and leaving it out gives no image of its own (the
// replay chooses it, `replayOrRefuse`)

import { describe, expect, test } from 'bun:test';

import { pipelineOptions } from './options.ts';

describe('pipelineOptions, --postgres-image', () => {
  test('says in its help that the image left out is the pinned one of the major the replay needs', () => {
    const description = pipelineOptions('The head')['postgres-image']?.description;

    expect(description).toBe(
      "The throwaway PostgreSQL's image; the pinned postgres image of the major the replay needs when left out"
    );
  });
});
