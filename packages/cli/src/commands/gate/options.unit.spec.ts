// `optionsOf` of `bfloo gate`, read whole: what is needed, every problem at once in the order of
// the call, the defaults, and the switch

import { describe, expect, test } from 'bun:test';

import { plain } from '@bfloo/words';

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
