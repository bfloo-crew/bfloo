// `imagesFrom`, the one reader of the Dockerfile that pins the PostgreSQL images: the four stages
// read, and each way a Dockerfile can fail to hold exactly pg15 to pg18, refused with a message
// that says which; `postgresMajorOf`, which reads a major from a value that comes from outside; and
// the version suffix of a suite's title and the test name pattern that matches it;
// `laneOfPass` and `laneLineOf`, the name of a pass's lane and the line the test script says as a
// lane starts; and `makePassword`, the password of a server or a test role, which ends in
// characters that mean something in an address

import { describe, expect, test } from 'bun:test';

import {
  CONTAINER_LANE,
  imagesFrom,
  laneLineOf,
  laneOfPass,
  makePassword,
  PASSWORD_ENDING,
  POSTGRES_MAJORS,
  postgresMajorOf,
  QUICK_LANE,
  versionPatternOf,
  versionSuffixOf
} from './harness-env.ts';

// A digest of 64 hexadecimal digits, made of one digit repeated, so a stage's image is told apart
const digest = (digit: string) => `sha256:${digit.repeat(64)}`;

// The image a stage pins for a major, its tag and its digest of the digit given
const image = (major: number, digit = String(major % 10)) =>
  `postgres:${major}-alpine@${digest(digit)}`;

// A stage's `FROM` line
const stage = (major: number, name = `pg${major}`, pinned = image(major)) =>
  `FROM ${pinned} AS ${name}`;

// The four stages with the image given under pg17, whatever it is
const withPg17 = (pinned: string) =>
  [stage(15), stage(16), stage(17, 'pg17', pinned), stage(18)].join('\n');

// A Dockerfile of the four stages, past a comment, as the harness's own reads
const FOUR = ['# Images', ...[15, 16, 17, 18].map((major) => stage(major))].join('\n');

describe('imagesFrom', () => {
  test('reads the image of each of the four stages, past the comments', () => {
    expect(imagesFrom(`${FOUR}\n`)).toEqual({
      15: image(15),
      16: image(16),
      17: image(17),
      18: image(18)
    });
  });

  test.each([
    { form: 'no FROM line', text: '# nothing\n', count: 0 },
    {
      form: 'a missing stage',
      text: [15, 16, 17].map((major) => stage(major)).join('\n'),
      count: 3
    },
    {
      form: 'a fifth stage',
      text: `${FOUR}\n${stage(19)}`,
      count: 5
    }
  ])('refuses a Dockerfile with $form', ({ text, count }) => {
    expect(() => imagesFrom(text)).toThrow(
      new Error(
        `The Dockerfile names ${count} stages on FROM lines, not 4: one for each of PostgreSQL ` +
          '15, 16, 17, 18, named pg15, pg16, pg17, pg18.'
      )
    );
  });

  test.each([
    {
      form: 'out of order',
      text: [16, 15, 17, 18].map((major) => stage(major)).join('\n'),
      message: 'Stage 1 of the Dockerfile is named pg16, not pg15'
    },
    {
      form: 'duplicated',
      text: [15, 16, 16, 18].map((major) => stage(major)).join('\n'),
      message: 'Stage 3 of the Dockerfile is named pg16, not pg17'
    },
    {
      form: 'unnamed',
      text: [stage(15), `FROM ${image(16)}`, stage(17), stage(18)].join('\n'),
      message: 'Stage 2 of the Dockerfile is unnamed, not pg16'
    }
  ])('refuses stages $form', ({ text, message }) => {
    expect(() => imagesFrom(text)).toThrow(
      new Error(`${message}: the stages come in order, pg15 to pg18, each once.`)
    );
  });

  test.each([
    { form: 'no digest', pinned: 'postgres:17-alpine' },
    { form: 'a short digest', pinned: `postgres:17-alpine@sha256:${'a'.repeat(63)}` },
    { form: 'another image', pinned: `mysql:17-alpine@${digest('a')}` },
    { form: 'a tag that is not alpine', pinned: `postgres:17@${digest('a')}` }
  ])('refuses a stage whose image has $form', ({ pinned }) => {
    const text = withPg17(pinned);

    expect(() => imagesFrom(text)).toThrow(
      new Error(
        `Stage pg17 names ${pinned}, not postgres:17-alpine@sha256:<64 hexadecimal digits>.`
      )
    );
  });

  test("refuses a stage whose tag is another major than the stage's", () => {
    const text = withPg17(image(18));

    expect(() => imagesFrom(text)).toThrow(
      new Error(
        `Stage pg17 names ${image(18)}, an image of PostgreSQL 18: a stage's tag is its own major.`
      )
    );
  });

  test("refuses a zero-padded tag, which only reads as the stage's major", () => {
    const padded = `postgres:017-alpine@${digest('a')}`;
    const text = withPg17(padded);

    expect(() => imagesFrom(text)).toThrow(
      new Error(
        `Stage pg17 names ${padded}, an image of PostgreSQL 017: a stage's tag is its own major.`
      )
    );
  });
});

describe('postgresMajorOf', () => {
  test.each([
    { value: 15, major: 15 },
    { value: 18, major: 18 },
    { value: '16', major: 16 },
    { value: '17', major: 17 }
  ])('reads $value as the major $major', ({ value, major }) => {
    expect(postgresMajorOf(value)).toBe(major);
  });

  test.each([
    { value: 14 },
    { value: 19 },
    { value: '016' },
    { value: '17.0' },
    { value: ' 17' },
    { value: '' },
    { value: 'all' },
    { value: 16.5 },
    { value: null },
    { value: undefined },
    { value: [16] }
  ])('reads $value as no major', ({ value }) => {
    expect(postgresMajorOf(value)).toBeUndefined();
  });
});

describe('versionSuffixOf and versionPatternOf', () => {
  test.each(POSTGRES_MAJORS.map((major) => ({ major })))(
    'words the suffix of $major as the one the title ends with',
    ({ major }) => {
      expect(versionSuffixOf(major)).toBe(`(PostgreSQL ${major})`);
    }
  );

  test.each(
    POSTGRES_MAJORS.flatMap((major) =>
      POSTGRES_MAJORS.map((other) => ({ major, other, matches: major === other }))
    )
  )('matches the suffix of $other with the pattern of $major: $matches', (run) => {
    const pattern = new RegExp(versionPatternOf(run.major));

    expect(pattern.test(`a suite ${versionSuffixOf(run.other)}`)).toBe(run.matches);
  });

  test('escapes the parentheses, so the pattern needs them in the text', () => {
    expect(versionPatternOf(17)).toBe(String.raw`\(PostgreSQL 17\)`);
    expect(new RegExp(versionPatternOf(17)).test('a suite PostgreSQL 17')).toBe(false);
  });
});

describe('laneOfPass', () => {
  test.each([
    { major: 16, name: 'Quick lane' },
    { major: 15, name: 'Quick lane, PostgreSQL 15' },
    { major: 17, name: 'Quick lane, PostgreSQL 17' },
    { major: 18, name: 'Quick lane, PostgreSQL 18' }
  ] as const)('names the quick lane of the pass over $major $name', ({ major, name }) => {
    expect(laneOfPass(QUICK_LANE, major)).toBe(name);
  });
});

describe('laneLineOf', () => {
  test.each([
    {
      name: QUICK_LANE,
      count: 127,
      how: '8 workers',
      line: 'Quick lane: 127 spec files, 8 workers'
    },
    {
      name: CONTAINER_LANE,
      count: 1,
      how: 'one at a time',
      line: 'Container lane: 1 spec file, one at a time'
    },
    {
      name: laneOfPass(QUICK_LANE, 18),
      count: 2,
      how: '4 workers',
      line: 'Quick lane, PostgreSQL 18: 2 spec files, 4 workers'
    }
  ])('says $line', ({ name, count, how, line }) => {
    expect(laneLineOf(name, count, how)).toBe(line);
  });
});

describe('makePassword', () => {
  test('ends every password with the characters an address must encode', () => {
    expect(makePassword()).toMatch(/^[0-9a-f-]{36}@:\/%41 x$/);
    expect(PASSWORD_ENDING).toBe('@:/%41 x');
  });

  test('holds no quote and no backslash, so it is safe between quotes in CREATE ROLE', () => {
    expect(PASSWORD_ENDING).not.toMatch(/['"`\\]/);
  });

  test('makes a different password each time', () => {
    expect(makePassword()).not.toBe(makePassword());
  });

  test('is read back whole from an address that percent-encodes it', () => {
    const password = makePassword();

    expect(new URL(`postgres://u:${encodeURIComponent(password)}@h/d`).password).toBe(
      encodeURIComponent(password)
    );
    expect(decodeURIComponent(encodeURIComponent(password))).toBe(password);
  });
});
