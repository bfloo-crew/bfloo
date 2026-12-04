// `placeMarkdown` and `notCheckedAnchor`: how a comment says the database and the project's folder
// it is about, and the anchor of its own that holds them, which no other comment's can be

import { describe, expect, test } from 'bun:test';

import { type CommentPlace, NO_PLACE, notCheckedAnchor, placeMarkdown } from './comment-place.ts';

describe('placeMarkdown', () => {
  test.each<[CommentPlace, string]>([
    [NO_PLACE, ''],
    [{ database: 'billing', folder: '' }, ' for the database `billing`'],
    [{ database: null, folder: 'apps/api' }, ' in `apps/api`'],
    [{ database: 'billing', folder: 'apps/api' }, ' for the database `billing` in `apps/api`']
  ])('says %j as %j', (place, words) => {
    expect(placeMarkdown(place)).toBe(words);
  });

  test('keeps a folder of any name in its code span, on the one line', () => {
    expect(placeMarkdown({ database: null, folder: 'a`b</details>\n# x' })).toBe(
      ' in ``a`b</details>\\n# x``'
    );
  });
});

describe('notCheckedAnchor', () => {
  test.each<[CommentPlace, string]>([
    [NO_PLACE, 'bfloo-not-checked'],
    [{ database: 'billing', folder: '' }, 'bfloo-not-checked-database-billing'],
    [{ database: null, folder: 'apps/api' }, 'bfloo-not-checked-dir-apps_2f_api'],
    [
      { database: 'billing', folder: 'apps/api' },
      'bfloo-not-checked-dir-apps_2f_api-database-billing'
    ]
  ])('names the anchor of %j', (place, name) => {
    expect(notCheckedAnchor(place)).toBe(name);
  });

  test('gives two places that look alike two names', () => {
    const places: CommentPlace[] = [
      { database: null, folder: 'a/b' },
      { database: null, folder: 'a-b' },
      { database: null, folder: 'a_b' },
      { database: null, folder: 'a_2f_b' },
      { database: null, folder: 'a-database-b' },
      { database: 'b', folder: 'a' },
      { database: 'a-b', folder: '' },
      { database: 'a_b', folder: '' }
    ];

    expect(new Set(places.map(notCheckedAnchor)).size).toBe(places.length);
  });

  test('holds only characters an anchor and a link can hold, whatever the folder is called', () => {
    expect(notCheckedAnchor({ database: null, folder: 'é "x")</a> 💾' })).toMatch(
      /^[A-Za-z0-9_-]+$/
    );
  });
});
