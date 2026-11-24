// `optionsOf` of `bfloo gate`, read whole: what is needed, every problem at once in the order of
// the call, the defaults, and the switch

import { describe, expect, test } from 'bun:test';

import { plain, type Words } from '@bfloo/words';

import { render } from '../../output/terminal.ts';
import { DEFAULT_POSTGRES_IMAGE } from '../../pipeline/constants.ts';
import { type GateOptions, optionsOf } from './options.ts';

// The least a call needs
const NEEDED = { env: 'production', deployed: 'v1', migrate: 'bun run migrate' };

// A problem as a person reads it
interface ShownProblem {
  /** Its summary, as text. */
  summary: string;
  /** Each field: its label, and its value as text. */
  fields: string[][];
}

// What `--json` says of every problem of a call, or the options when it has none
function checked(values: Record<string, string | boolean>): GateOptions | string[] {
  const options = optionsOf(values);
  return 'problems' in options
    ? options.problems.flatMap(({ summary, messages }) => messages ?? [plain(summary)])
    : options;
}

// Every problem of a call as a person reads it: its summary, and its fields' labels and values
function shown(values: Record<string, string | boolean>): ShownProblem[] {
  const options = optionsOf(values);
  if (!('problems' in options)) {
    throw new Error('Expected the call to have problems.');
  }
  return options.problems.map(({ summary, fields = [] }) => ({
    summary: plain(summary),
    fields: fields.map(({ label, value }) => [label, render([value], 0).trimEnd()])
  }));
}

// The first problem of a call, as the words it is said in (marks kept)
function firstSummary(values: Record<string, string | boolean>): Words {
  const options = optionsOf(values);
  if (!('problems' in options)) {
    throw new Error('Expected the call to have problems.');
  }
  return options.problems[0]?.summary ?? [];
}

describe('optionsOf', () => {
  test('takes the least a call needs, with the defaults', () => {
    expect(checked(NEEDED)).toEqual({
      environment: 'production',
      start: 'v1',
      startOption: 'deployed',
      head: 'HEAD',
      migrate: 'bun run migrate',
      timeLimit: 600_000,
      postgresImage: DEFAULT_POSTGRES_IMAGE,
      passEnv: [],
      acceptDanger: false
    });
  });

  test('takes every option as given', () => {
    expect(
      checked({
        ...NEEDED,
        head: 'v2',
        install: 'npm ci',
        'url-variable': 'APP_DB',
        'time-limit': '3',
        'postgres-image': 'postgis/postgis:16-3.4',
        'pass-env': 'NPM_TOKEN',
        'accept-danger': true,
        record: 'out/record.json'
      })
    ).toEqual({
      environment: 'production',
      start: 'v1',
      startOption: 'deployed',
      head: 'v2',
      migrate: 'bun run migrate',
      install: 'npm ci',
      urlVariable: 'APP_DB',
      timeLimit: 180_000,
      postgresImage: 'postgis/postgis:16-3.4',
      passEnv: ['NPM_TOKEN'],
      acceptDanger: true,
      record: 'out/record.json'
    });
  });

  test('says every option left out or bad at once, --env first, for a script', () => {
    expect(checked({ 'time-limit': 'x' })).toEqual([
      'bfloo gate needs 3 more options.',
      '--env is needed: the environment in the config whose database is the target.',
      '--deployed is needed: the commit deployed to the target now.',
      '--migrate is needed: the command that runs your migrations.',
      '--time-limit must be a whole number of minutes from 1 to 35791'
    ]);
  });

  test("says the options left out as one problem: their count, each with its help's value and words", () => {
    expect(shown({ 'time-limit': 'x' })).toEqual([
      {
        summary: 'bfloo gate needs 3 more options',
        fields: [
          ['--env <name>', 'the environment in the config whose database is the target'],
          ['--deployed <ref>', 'the commit deployed to the target now'],
          ['--migrate <command>', 'the command that runs your migrations']
        ]
      },
      { summary: '--time-limit must be a whole number of minutes from 1 to 35791', fields: [] }
    ]);
  });

  test('says one option left out as one more option', () => {
    expect(shown({ env: 'production', deployed: 'v1' }).map(({ summary }) => summary)).toEqual([
      'bfloo gate needs 1 more option'
    ]);
  });

  test('does not read --base as the commit deployed: it fails as --deployed is missing', () => {
    expect(checked({ env: 'production', base: 'v1', migrate: 'bun run migrate' })).toEqual([
      'bfloo gate needs 1 more option.',
      '--deployed is needed: the commit deployed to the target now.'
    ]);
  });

  test('reads an empty --postgres-image, or one given with no text, as left out', () => {
    expect(checked({ ...NEEDED, 'postgres-image': '' })).toMatchObject({
      postgresImage: DEFAULT_POSTGRES_IMAGE
    });
    expect(checked({ ...NEEDED, 'postgres-image': true })).toMatchObject({
      postgresImage: DEFAULT_POSTGRES_IMAGE
    });
  });

  test('reads an empty --env as left out', () => {
    expect(checked({ ...NEEDED, env: '' })).toEqual([
      'bfloo gate needs 1 more option.',
      '--env is needed: the environment in the config whose database is the target.'
    ]);
  });
});

describe('optionsOf, --pass-env', () => {
  // The names a call passes, or what was wrong with it
  function passed(value: string | boolean | undefined) {
    const options = checked({ ...NEEDED, ...(value === undefined ? {} : { 'pass-env': value }) });
    return Array.isArray(options) ? options : options.passEnv;
  }

  test('passes no variable when left out', () => {
    expect(passed(undefined)).toEqual([]);
  });

  test('reads names separated by commas, in the order given', () => {
    expect(passed('NPM_TOKEN,HTTPS_PROXY')).toEqual(['NPM_TOKEN', 'HTTPS_PROXY']);
  });

  test('trims the spaces around a name', () => {
    expect(passed(' NPM_TOKEN ,  HTTPS_PROXY\t')).toEqual(['NPM_TOKEN', 'HTTPS_PROXY']);
  });

  test('counts a name given twice once, at its first place', () => {
    expect(passed('A,B, A ,B,C')).toEqual(['A', 'B', 'C']);
  });

  test('takes a name of letters, digits and underscores, an underscore or a lowercase letter first', () => {
    expect(passed('_X,x1,A_1')).toEqual(['_X', 'x1', 'A_1']);
  });

  test('takes a name that only starts like a libpq variable', () => {
    expect(passed('PG,PG_X,pghost')).toEqual(['PG', 'PG_X', 'pghost']);
  });

  test.each(['', '   '])('refuses an empty list, %p', (value) => {
    expect(passed(value)).toEqual(["--pass-env needs at least one variable's name"]);
  });

  test.each([
    ['A,,B', "--pass-env has an empty name in 'A,,B'"],
    ['NPM_TOKEN,', "--pass-env has an empty name in 'NPM_TOKEN,'"],
    [',A', "--pass-env has an empty name in ',A'"]
  ])('refuses an empty name in %p, quoting what was given', (value, said) => {
    expect(passed(value)).toEqual([said]);
  });

  test.each(['1ABC', 'A-B', 'A B', 'A.B', 'NPM=TOKEN', '$HOME', 'ÅB'])(
    'refuses %p, which is not a name, quoting it',
    (name) => {
      expect(passed(`OK,${name}`)).toEqual([
        `--pass-env takes variables' names, and '${name}' is not one: a name is letters, digits and underscores, and starts with no digit`
      ]);
    }
  );

  test.each(['PGHOST', 'PGPASSWORD', 'PGSSLMODE'])(
    'refuses the libpq variable %s, saying where the address is',
    (name) => {
      expect(passed(name)).toEqual([
        `--pass-env can't give '${name}': libpq's variables are never passed to your commands; the throwaway's address is in DATABASE_URL`
      ]);
    }
  );

  test('keeps the variable mark of a libpq name inside the quotes', () => {
    const summary = firstSummary({ ...NEEDED, 'pass-env': 'PGHOST' });

    // The name keeps its mark, and the quotes around it are plain text
    expect(summary).toContainEqual({ text: 'PGHOST', style: 'variable' });
    expect(plain(summary)).toContain("can't give 'PGHOST': ");
  });

  test('says the variable the address is in, as --url-variable names it, for a libpq name', () => {
    expect(checked({ ...NEEDED, 'url-variable': 'APP_DB', 'pass-env': 'PGHOST' })).toEqual([
      `--pass-env can't give 'PGHOST': libpq's variables are never passed to your commands; the throwaway's address is in APP_DB`
    ]);
  });

  test('says every wrong name at once, in the order given, beside the other options’ problems', () => {
    expect(checked({ ...NEEDED, 'time-limit': 'x', 'pass-env': '1A,PGHOST,OK,B-' })).toEqual([
      '--time-limit must be a whole number of minutes from 1 to 35791',
      `--pass-env takes variables' names, and '1A' is not one: a name is letters, digits and underscores, and starts with no digit`,
      `--pass-env can't give 'PGHOST': libpq's variables are never passed to your commands; the throwaway's address is in DATABASE_URL`,
      `--pass-env takes variables' names, and 'B-' is not one: a name is letters, digits and underscores, and starts with no digit`
    ]);
  });

  test('reads a switch given with no text as left out', () => {
    expect(passed(true)).toEqual([]);
  });
});
