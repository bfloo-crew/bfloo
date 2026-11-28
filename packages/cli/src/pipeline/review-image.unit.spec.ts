// `chooseReviewImage`: the image the throwaway starts from, by the option, then the config's keys
// (which must agree), else none; and `databaseImagesOf`, the keys of the databases a review replays

import { describe, expect, test } from 'bun:test';

import { plain } from '@bfloo/words';

import { CONFIG_PROBLEM_DOCS } from '../config/constants.ts';
import { render } from '../output/terminal.ts';
import { chooseReviewImage, databaseImagesOf } from './review-image.ts';

// The image of Supabase's platform, for the examples
const SUPABASE = 'supabase/postgres:17.12.0.002';

// What a refusal of keys that disagree says, as text: its summary, its fields as label and value,
// the next step, what `--json` says and the page it links; the test fails when the choice was no
// refusal
function refusedAsText(chosen: ReturnType<typeof chooseReviewImage>) {
  if (!('problem' in chosen)) {
    throw new Error('The choice was not refused.');
  }
  return {
    summary: plain(chosen.problem.summary),
    fields: (chosen.problem.fields ?? []).map(({ label, value }) => [
      label,
      render([value], 0).trimEnd()
    ]),
    next: plain(chosen.next),
    messages: chosen.problem.messages,
    see: chosen.problem.see
  };
}

describe('chooseReviewImage', () => {
  test('takes the option before the config, even where the keys disagree', () => {
    expect(
      chooseReviewImage({
        option: 'postgres:18',
        databases: [
          { name: 'main', image: SUPABASE },
          { name: 'logs', image: 'postgres:16' }
        ]
      })
    ).toEqual({ found: 'option', image: 'postgres:18' });
  });

  test('takes the key of the one database that has it, naming it', () => {
    expect(
      chooseReviewImage({ databases: [{ name: 'main', image: SUPABASE }, { name: 'logs' }] })
    ).toEqual({ found: 'config', image: SUPABASE, databases: ['main'] });
  });

  test('takes keys that agree, naming every database that says it, in the config’s order', () => {
    expect(
      chooseReviewImage({
        databases: [
          { name: 'main', image: SUPABASE },
          { name: 'logs' },
          { name: 'analytics', image: SUPABASE }
        ]
      })
    ).toEqual({ found: 'config', image: SUPABASE, databases: ['main', 'analytics'] });
  });

  test('refuses keys that disagree as a wrong call naming each database and its image, with both ways out', () => {
    const chosen = chooseReviewImage({
      databases: [
        { name: 'main', image: SUPABASE },
        { name: 'logs' },
        { name: 'analytics', image: 'postgres:17-alpine' }
      ]
    });

    expect(refusedAsText(chosen)).toEqual({
      summary:
        'bfloo/config.yaml names different images for the databases a review replays on one throwaway database',
      fields: [
        ['main', SUPABASE],
        ['analytics', 'postgres:17-alpine']
      ],
      next: 'replay one database with --db <name>, or say the image with --engine-image.',
      messages: [
        `bfloo/config.yaml names different images for the databases a review replays on one throwaway database (main ${SUPABASE}, analytics postgres:17-alpine). Next: replay one database with --db <name>, or say the image with --engine-image.`
      ],
      see: CONFIG_PROBLEM_DOCS
    });
  });

  test('says none when no database names an image, and when there is no database', () => {
    expect(chooseReviewImage({ databases: [{ name: 'main' }] })).toEqual({ found: 'none' });
    expect(chooseReviewImage({ databases: [] })).toEqual({ found: 'none' });
  });
});

describe('databaseImagesOf', () => {
  // Three databases: two with a key, one without
  const DATABASES = {
    main: { image: SUPABASE },
    logs: {},
    analytics: { image: 'postgres:17-alpine' }
  };

  test('reads every database in the config’s order, a key only where there is one', () => {
    expect(databaseImagesOf(DATABASES)).toEqual([
      { name: 'main', image: SUPABASE },
      { name: 'logs' },
      { name: 'analytics', image: 'postgres:17-alpine' }
    ]);
  });

  test('reads only the database --db names', () => {
    expect(databaseImagesOf(DATABASES, 'analytics')).toEqual([
      { name: 'analytics', image: 'postgres:17-alpine' }
    ]);
  });

  test('leaves out a name the config lacks', () => {
    expect(databaseImagesOf(DATABASES, 'nowhere')).toEqual([]);
  });
});
