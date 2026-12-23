// `optionsOf` of `bfloo gate`, read whole: what is needed, every problem at once in the order of
// the call, the defaults, the switch, and the options that tell whether and for how long the
// target's rows are counted (`--no-rows`, `--rows-time-limit`)

import { describe, expect, test } from 'bun:test';

import { plain, type Words } from '@bfloo/words';

import { render } from '../../output/terminal.ts';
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
      passEnv: [],
      acceptDanger: false,
      noRows: false,
      rowsTimeLimit: 60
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
        'engine-image': 'postgis/postgis:16-3.4',
        'pass-env': 'NPM_TOKEN',
        'accept-danger': true,
        'rows-time-limit': '120',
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
      engineImage: 'postgis/postgis:16-3.4',
      passEnv: ['NPM_TOKEN'],
      acceptDanger: true,
      noRows: false,
      rowsTimeLimit: 120,
      record: 'out/record.json'
    });
  });

  test('says every option left out or bad at once, --env first, for a script', () => {
    expect(checked({ 'time-limit': 'x' })).toEqual([
      'bfloo gate needs 3 more options.',
      '--env is needed: the environment in the config whose database is the target.',
      '--deployed is needed: the commit deployed to the target now.',
      '--migrate is needed: the command that runs your migrations.',
      "--time-limit must be a whole number of minutes from 1 to 35791, not 'x'"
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
      {
        summary: "--time-limit must be a whole number of minutes from 1 to 35791, not 'x'",
        fields: []
      }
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

  test('reads an empty --engine-image, or one given with no text, as left out', () => {
    expect(checked({ ...NEEDED, 'engine-image': '' })).not.toHaveProperty('engineImage');
    expect(checked({ ...NEEDED, 'engine-image': true })).not.toHaveProperty('engineImage');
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
      "--time-limit must be a whole number of minutes from 1 to 35791, not 'x'",
      `--pass-env takes variables' names, and '1A' is not one: a name is letters, digits and underscores, and starts with no digit`,
      `--pass-env can't give 'PGHOST': libpq's variables are never passed to your commands; the throwaway's address is in DATABASE_URL`,
      `--pass-env takes variables' names, and 'B-' is not one: a name is letters, digits and underscores, and starts with no digit`
    ]);
  });

  test('reads a switch given with no text as left out', () => {
    expect(passed(true)).toEqual([]);
  });
});

describe('optionsOf, --no-rows and --rows-time-limit', () => {
  // The two options of a call that has what it needs, as `checked` reads them
  function rowsOptions(extra: Record<string, string | boolean>) {
    const options = checked({ ...NEEDED, ...extra });
    if (Array.isArray(options)) return options;
    return { noRows: options.noRows, rowsTimeLimit: options.rowsTimeLimit };
  }

  test('counts the rows for 60 seconds when neither is given', () => {
    expect(rowsOptions({})).toEqual({ noRows: false, rowsTimeLimit: 60 });
  });

  test('reads --no-rows as a switch', () => {
    expect(rowsOptions({ 'no-rows': true })).toEqual({ noRows: true, rowsTimeLimit: 60 });
  });

  test.each(['1', '45', '3600'])('takes %s seconds, a whole number in the range', (seconds) => {
    expect(rowsOptions({ 'rows-time-limit': seconds })).toEqual({
      noRows: false,
      rowsTimeLimit: Number(seconds)
    });
  });

  test.each([
    ['0', 'zero'],
    ['3601', 'one over the longest'],
    ['-5', 'below zero'],
    ['1.5', 'no whole number'],
    ['1e3', 'written as a power'],
    ['abc', 'no number'],
    ['05', 'one with a leading zero'],
    [' 30', 'one with a space'],
    ['', 'empty']
  ])('refuses %j (%s), saying the range and echoing the value as typed', (typed) => {
    expect(checked({ ...NEEDED, 'rows-time-limit': typed })).toEqual([
      `--rows-time-limit must be a whole number of seconds from 1 to 3600, not '${typed}'`
    ]);
  });

  test('marks the option as a command in the words of the problem, and echoes the value as typed', () => {
    expect(firstSummary({ ...NEEDED, 'rows-time-limit': 'abc' })).toEqual([
      { text: '--rows-time-limit', style: 'command' },
      " must be a whole number of seconds from 1 to 3600, not 'abc'"
    ]);
  });

  test('marks --time-limit as a command in the words of its problem, and echoes the value as typed', () => {
    expect(firstSummary({ ...NEEDED, 'time-limit': '-5' })).toEqual([
      { text: '--time-limit', style: 'command' },
      " must be a whole number of minutes from 1 to 35791, not '-5'"
    ]);
  });

  test('refuses a time limit given with --no-rows, which counts nothing to limit', () => {
    expect(checked({ ...NEEDED, 'no-rows': true, 'rows-time-limit': '30' })).toEqual([
      '--rows-time-limit has nothing to limit with --no-rows, which counts no rows'
    ]);
  });

  test('says both problems when the limit is wrong and --no-rows is given', () => {
    expect(checked({ ...NEEDED, 'no-rows': true, 'rows-time-limit': 'x' })).toEqual([
      `--rows-time-limit must be a whole number of seconds from 1 to 3600, not 'x'`,
      '--rows-time-limit has nothing to limit with --no-rows, which counts no rows'
    ]);
  });

  test('says its problems beside those of the other options, in the order of the call', () => {
    expect(
      checked({ ...NEEDED, 'time-limit': 'x', 'pass-env': '1A', 'rows-time-limit': '0' })
    ).toEqual([
      "--time-limit must be a whole number of minutes from 1 to 35791, not 'x'",
      `--pass-env takes variables' names, and '1A' is not one: a name is letters, digits and underscores, and starts with no digit`,
      `--rows-time-limit must be a whole number of seconds from 1 to 3600, not '0'`
    ]);
  });

  test('reads a limit given as a switch, with no number, as left out', () => {
    expect(rowsOptions({ 'rows-time-limit': true })).toEqual({ noRows: false, rowsTimeLimit: 60 });
  });
});
