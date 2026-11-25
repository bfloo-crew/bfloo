// `postgresMajorOf` and `replayImageOf`: a number read as one of the four majors bfloo has an image
// for, and the image a replay starts, the person's or the expected major's pinned one

import { describe, expect, test } from 'bun:test';

import { POSTGRES_IMAGES } from './constants.ts';
import { postgresMajorOf, replayImageOf } from './expected-major.ts';

describe('postgresMajorOf', () => {
  test.each([15, 16, 17, 18])('reads %i as a major with an image', (major) => {
    expect(postgresMajorOf(major)).toBe(major);
  });

  test.each([0, 14, 19, 16.5, Number.NaN])('reads %p as none', (value) => {
    expect(postgresMajorOf(value)).toBeUndefined();
  });
});

describe('replayImageOf', () => {
  test('is the pinned image of the major when none was given', () => {
    expect(replayImageOf(15, undefined)).toBe(POSTGRES_IMAGES[15]);
    expect(replayImageOf(18, undefined)).toBe(POSTGRES_IMAGES[18]);
  });

  test('is the image given, whatever the major', () => {
    expect(replayImageOf(16, 'postgis/postgis:16-3.4')).toBe('postgis/postgis:16-3.4');
  });
});
