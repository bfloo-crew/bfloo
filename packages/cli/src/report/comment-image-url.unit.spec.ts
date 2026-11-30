// `commentImageUrl`: a release's images are read at its tag, a candidate's at its own tag and a
// development build's on main; and the shape of `COMMENT_IMAGES` (its files against the folder are
// held in `packages/verify`)

import { describe, expect, test } from 'bun:test';

import { commentImageUrl } from './comment-image-url.ts';
import { COMMENT_IMAGES } from './constants.ts';

// The address of the one image these specs read
const BASE = 'https://raw.githubusercontent.com/Bfloo-App/bfloo';

describe('commentImageUrl', () => {
  test('reads a release at its tag', () => {
    expect(commentImageUrl('banner-passed.svg', '0.1.0')).toBe(
      `${BASE}/v0.1.0/assets/comment/banner-passed.svg`
    );
  });

  test('reads a release candidate at its own tag', () => {
    expect(commentImageUrl('danger.svg', '0.2.0-rc.1')).toBe(
      `${BASE}/v0.2.0-rc.1/assets/comment/danger.svg`
    );
  });

  test('reads a development build on main', () => {
    expect(commentImageUrl('compared.svg', '0.0.0-dev')).toBe(
      `${BASE}/main/assets/comment/compared.svg`
    );
  });

  test('reads any version ending in -dev on main', () => {
    expect(commentImageUrl('note.svg', '1.2.3-dev')).toBe(`${BASE}/main/assets/comment/note.svg`);
  });

  test('reads a version that only looks like -dev at its own tag', () => {
    expect(commentImageUrl('note.svg', '0.1.0-develop')).toBe(
      `${BASE}/v0.1.0-develop/assets/comment/note.svg`
    );
  });
});

describe('COMMENT_IMAGES', () => {
  test('names each file once', () => {
    const files = COMMENT_IMAGES.map((image) => image.file);

    expect(new Set(files).size).toBe(files.length);
  });

  test('gives every image a size and an alternative text', () => {
    const wrong = COMMENT_IMAGES.filter(
      (image) => !(image.width > 0 && image.height > 0 && image.alt.length > 0)
    ).map((image) => image.file);

    expect(wrong).toEqual([]);
  });
});
