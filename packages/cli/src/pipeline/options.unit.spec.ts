// The options `review` and `gate` share: the help of `--engine-image` says the image left out is
// the config's, else the pinned one of the major the replay needs, and leaving it out gives no
// image of its own (the command chooses the config's, `chooseReviewImage`, and the replay the
// pinned one, `replayOrRefuse`)

import { describe, expect, test } from 'bun:test';

import { pipelineOptions } from './options.ts';

describe('pipelineOptions, --engine-image', () => {
  test('says in its help that the image left out is the pinned one of the major the replay needs', () => {
    const description = pipelineOptions('The head')['engine-image']?.description;

    expect(description).toBe(
      "The throwaway PostgreSQL's image; the config's image, else the pinned postgres image of the major the replay needs, when left out"
    );
  });
});
