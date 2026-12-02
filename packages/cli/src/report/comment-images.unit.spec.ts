// `bannerMarkdown` and `iconMarkdown`: the banner of each verdict as one `<picture>` with a narrow
// file and a wide one, each at the size and with the alternative text of the table of images, and
// a small icon that stands in a line of text, which has none (the words beside it say the same)

import { describe, expect, test } from 'bun:test';

import { bannerMarkdown, iconMarkdown } from './comment-images.ts';
import { COMMENT_BANNERS, COMMENT_IMAGES } from './constants.ts';
import type { CommentVerdict } from './types.ts';

// Where a development build's images are read from
const ROOT = 'https://raw.githubusercontent.com/bfloo-crew/bfloo/main/assets/comment';

// Every verdict a banner shows
const VERDICTS: CommentVerdict[] = ['passed', 'accepted', 'failed', 'not-run'];

describe('bannerMarkdown', () => {
  test('writes the passed banner as a picture of a narrow source and a wide image', () => {
    expect(bannerMarkdown('passed', '0.0.0-dev')).toBe(
      `<picture><source media="(max-width: 1219px)" srcset="${ROOT}/banner-passed-narrow.svg" width="280" height="48"><img src="${ROOT}/banner-passed.svg" width="720" height="48" alt="bfloo review passed"></picture>`
    );
  });

  test.each([
    ['accepted', 'accepted', 'bfloo review passed with dangers accepted'],
    ['failed', 'failed', 'bfloo review failed'],
    ['not-run', 'not-run', 'bfloo review could not run']
  ] as const)(
    'writes the %s banner from its own two files with its words',
    (verdict, name, alt) => {
      const banner = bannerMarkdown(verdict, '0.0.0-dev');

      expect(banner).toContain(`srcset="${ROOT}/banner-${name}-narrow.svg"`);
      expect(banner).toContain(`<img src="${ROOT}/banner-${name}.svg" width="720" height="48"`);
      expect(banner).toEndWith(`alt="${alt}"></picture>`);
    }
  );

  test('reads a release’s images at the tag of its version', () => {
    expect(bannerMarkdown('failed', '0.1.0')).toContain(
      'https://raw.githubusercontent.com/bfloo-crew/bfloo/v0.1.0/assets/comment/banner-failed.svg'
    );
  });

  test.each(VERDICTS)(
    'gives the %s banner the size of each of its files in the table',
    (verdict) => {
      const { wide, narrow } = COMMENT_BANNERS[verdict];
      const sizeOf = (file: string) => COMMENT_IMAGES.find((image) => image.file === file);

      expect(bannerMarkdown(verdict, '0.0.0-dev')).toContain(
        `width="${sizeOf(narrow)?.width}" height="${sizeOf(narrow)?.height}"><img src="${ROOT}/${wide}" width="${sizeOf(wide)?.width}" height="${sizeOf(wide)?.height}"`
      );
    }
  );
});

describe('iconMarkdown', () => {
  test('writes the compared icon centred on its line and with no alternative text', () => {
    expect(iconMarkdown('compared.svg', '0.0.0-dev')).toBe(
      `<picture><img src="${ROOT}/compared.svg" width="14" height="16" align="absmiddle" alt=""></picture>`
    );
  });

  test('writes a group’s title icon at its own size, with no alternative text', () => {
    expect(iconMarkdown('danger-title.svg', '0.1.0')).toBe(
      '<picture><img src="https://raw.githubusercontent.com/bfloo-crew/bfloo/v0.1.0/assets/comment/danger-title.svg" width="19" height="22" align="absmiddle" alt=""></picture>'
    );
  });
});

describe('the alternative text of COMMENT_IMAGES', () => {
  test.each(COMMENT_IMAGES.filter((image) => image.file.startsWith('banner-')))(
    'is the verdict in words for $file, the one thing a banner says',
    (image) => {
      expect<string>(image.alt).toBe(image.title);
    }
  );

  test.each(COMMENT_IMAGES.filter((image) => !image.file.startsWith('banner-')))(
    'is empty for $file, an icon that stands before words that say the same',
    (image) => {
      expect(image.alt).toBe('');
    }
  );
});
