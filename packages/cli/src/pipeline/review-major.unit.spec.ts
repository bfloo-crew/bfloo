// `chooseReviewMajor`: the major a review replays on, by the option, then the config's keys (which
// must agree), then the database given, then the default; `databaseKeysOf`, the keys of the
// databases a review replays; and `majorSourceWords`, where the major came from, as the footer
// says it

import { describe, expect, test } from 'bun:test';

import { plain } from '@bfloo/words';

import { CONFIG_PROBLEM_DOCS } from '../config/constants.ts';
import { render } from '../output/terminal.ts';
import { chooseReviewMajor, databaseKeysOf, majorSourceWords } from './review-major.ts';
import type { ReplayExpectation } from './types.ts';

// What a refusal of keys that disagree says, as text: its summary, its fields as label and value,
// the next step, what `--json` says and the page it links; the test fails when the choice was no refusal
function refusedAsText(chosen: ReturnType<typeof chooseReviewMajor>) {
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

// The words that say where a major came from, as text; none when nothing is said
function sourceText(expected: ReplayExpectation): string | undefined {
  const words = majorSourceWords(expected);
  return words === undefined ? undefined : plain(words);
}

describe('chooseReviewMajor', () => {
  test('takes the option before everything else, the config and a database given included', () => {
    expect(
      chooseReviewMajor({
        option: 18,
        databases: [{ name: 'main', major: 15 }],
        given: true
      })
    ).toEqual({ expected: { major: 18, because: { found: 'option' } } });
  });

  test('takes the option even where the keys disagree: nothing is asked of them then', () => {
    expect(
      chooseReviewMajor({
        option: 17,
        databases: [
          { name: 'main', major: 15 },
          { name: 'analytics', major: 18 }
        ],
        given: false
      })
    ).toEqual({ expected: { major: 17, because: { found: 'option' } } });
  });

  test('takes the key of the one database that has it, naming it', () => {
    expect(
      chooseReviewMajor({
        databases: [{ name: 'main', major: 17 }, { name: 'analytics' }],
        given: false
      })
    ).toEqual({ expected: { major: 17, because: { found: 'config', databases: ['main'] } } });
  });

  test('takes keys that agree, naming every database that says it, in the config’s order', () => {
    expect(
      chooseReviewMajor({
        databases: [
          { name: 'main', major: 18 },
          { name: 'logs' },
          { name: 'analytics', major: 18 }
        ],
        given: false
      })
    ).toEqual({
      expected: { major: 18, because: { found: 'config', databases: ['main', 'analytics'] } }
    });
  });

  test('takes the config before a database given', () => {
    expect(chooseReviewMajor({ databases: [{ name: 'main', major: 15 }], given: true })).toEqual({
      expected: { major: 15, because: { found: 'config', databases: ['main'] } }
    });
  });

  test('refuses keys that disagree as a wrong call naming each database and its major, with both fixes', () => {
    const chosen = chooseReviewMajor({
      databases: [{ name: 'main', major: 16 }, { name: 'logs' }, { name: 'analytics', major: 17 }],
      given: false
    });

    expect(refusedAsText(chosen)).toEqual({
      summary:
        'bfloo/config.yaml names different PostgreSQL versions for the databases a review replays on one throwaway database',
      fields: [
        ['main', 'PostgreSQL 16'],
        ['analytics', 'PostgreSQL 17']
      ],
      next: 'replay one database with --db <name>, or say the version with --postgres-version.',
      messages: [
        'bfloo/config.yaml names different PostgreSQL versions for the databases a review replays on one throwaway database (main 16, analytics 17). Next: replay one database with --db <name>, or say the version with --postgres-version.'
      ],
      see: CONFIG_PROBLEM_DOCS
    });
  });

  test('has the database given say the major, to be read when it answers, when no key does', () => {
    expect(chooseReviewMajor({ databases: [{ name: 'main' }], given: true })).toEqual({
      expected: { follows: 'given' }
    });
    expect(chooseReviewMajor({ databases: [], given: true })).toEqual({
      expected: { follows: 'given' }
    });
  });

  test('falls back to 16 when nothing named a major', () => {
    expect(chooseReviewMajor({ databases: [{ name: 'main' }], given: false })).toEqual({
      expected: { major: 16, because: { found: 'default' } }
    });
    expect(chooseReviewMajor({ databases: [], given: false })).toEqual({
      expected: { major: 16, because: { found: 'default' } }
    });
  });
});

describe('databaseKeysOf', () => {
  // Three databases: two with a key, one without
  const DATABASES = {
    main: { postgres_version: 17 },
    logs: {},
    analytics: { postgres_version: 18 }
  };

  test('lists every database in the config’s order, each with its key when it has one', () => {
    expect(databaseKeysOf(DATABASES)).toEqual([
      { name: 'main', major: 17 },
      { name: 'logs' },
      { name: 'analytics', major: 18 }
    ]);
  });

  test('lists only the database --db names, so the keys of the others have no say', () => {
    expect(databaseKeysOf(DATABASES, 'analytics')).toEqual([{ name: 'analytics', major: 18 }]);
    expect(databaseKeysOf(DATABASES, 'logs')).toEqual([{ name: 'logs' }]);
  });

  test('lists nothing for a name the config lacks', () => {
    expect(databaseKeysOf(DATABASES, 'nowhere')).toEqual([]);
  });
});

describe('majorSourceWords', () => {
  test.each([
    {
      expected: { major: 17, because: { found: 'option' } } satisfies ReplayExpectation,
      says: '(--postgres-version)'
    },
    {
      expected: {
        major: 17,
        because: { found: 'config', databases: ['main'] }
      } satisfies ReplayExpectation,
      says: '(bfloo/config.yaml)'
    },
    {
      expected: { major: 15, because: { found: 'given' } } satisfies ReplayExpectation,
      says: '(BFLOO_REPLAY_DATABASE_URL)'
    },
    {
      expected: { follows: 'given' } satisfies ReplayExpectation,
      says: '(BFLOO_REPLAY_DATABASE_URL)'
    }
  ])('says $says for $expected', ({ expected, says }) => {
    expect(sourceText(expected)).toBe(says);
  });

  test.each([
    {
      name: 'the default',
      expected: { major: 16, because: { found: 'default' } } satisfies ReplayExpectation
    },
    {
      name: 'the database a gate checks',
      expected: {
        major: 17,
        because: { found: 'database', environment: 'production' }
      } satisfies ReplayExpectation
    }
  ] satisfies { name: string; expected: ReplayExpectation }[])(
    'says nothing for $name',
    ({ expected }) => {
      expect(majorSourceWords(expected)).toBeUndefined();
    }
  );

  test('marks the variable as a variable', () => {
    expect(majorSourceWords({ follows: 'given' })).toContainEqual({
      text: 'BFLOO_REPLAY_DATABASE_URL',
      style: 'variable'
    });
  });

  test('marks the option as a command and the file as a path', () => {
    expect(majorSourceWords({ major: 17, because: { found: 'option' } })).toContainEqual({
      text: '--postgres-version',
      style: 'command'
    });
    expect(
      majorSourceWords({ major: 17, because: { found: 'config', databases: ['main'] } })
    ).toContainEqual({ text: 'bfloo/config.yaml', style: 'path' });
  });
});
