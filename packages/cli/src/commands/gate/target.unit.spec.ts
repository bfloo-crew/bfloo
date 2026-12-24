// `targetSettingsOf`: the one database of an environment made into settings: an environment with
// no database or several, a variable not set, one found only in a `.env` file or in the shell too,
// an address that cannot be used (never printed), and TLS that checks nothing, refused with its fix
// as `bfloo ping` says it; `targetProblem`, `unsupportedVersionProblem` and `throwawayIsTarget`:
// the problems of a target that could not be reached or read, one that runs a PostgreSQL bfloo
// does not support, and a throwaway that is the target, never with a password

import { describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Settings } from '@bfloo/database/connection/settings';
import { tempFolder } from '@bfloo/test-harness';
import { asName, plain, say } from '@bfloo/words';

import type { RunProblem } from '../../pipeline/types.ts';
import { connectionSettings } from '../../variables/connection-settings.ts';
import {
  targetProblem,
  targetSettingsOf,
  throwawayIsTarget,
  unsupportedVersionProblem
} from './target.ts';

// A config whose `production` reaches its databases by the variables given, with `.env` listed
function configWith(connections: Record<string, { url: { env: string } }>) {
  return {
    env_files: ['.env'],
    databases: { main: { schemas: ['public'] }, analytics: { schemas: ['public'] } },
    environments: { production: { connections } }
  };
}

// A config whose `production` reaches `main` by DATABASE_URL
const ONE = configWith({ main: { url: { env: 'DATABASE_URL' } } });

// A project folder holding a `.env` file of the text given
function projectWith(env: string): string {
  const folder = tempFolder();
  writeFileSync(join(folder, '.env'), env);
  return folder;
}

// What `targetSettingsOf` says is wrong, as text; fails when it made settings
function problemOf(result: ReturnType<typeof targetSettingsOf>): string {
  if (!('problem' in result)) throw new Error('Expected a problem.');
  return textOf(result.problem);
}

// The problem `targetSettingsOf` gives; fails when it made settings
function refusedProblemOf(result: ReturnType<typeof targetSettingsOf>): RunProblem {
  if (!('problem' in result)) throw new Error('Expected a problem.');
  return result.problem;
}

// A problem as plain text, a line for each part: what failed, each field as `label: value`, and the
// next step
function textOf(problem: RunProblem): string {
  return [
    plain(problem.what),
    ...(problem.fields ?? []).map(({ label, value }) => `${label}: ${plain(value)}`),
    `next: ${plain(problem.next)}`
  ].join('\n');
}

// The sentence `bfloo ping` says of an address it refuses, from the same `connectionSettings`;
// fails when it made settings
function pingProblemOf(address: string): string {
  const made = connectionSettings(
    ONE.environments.production.connections.main,
    new Map([['DATABASE_URL', { value: address, source: { from: 'shell' } }]]),
    { root: '/work', files: ['.env'], originOf: () => 'unknown' }
  );
  if (!('problem' in made)) throw new Error('Expected ping to refuse the address.');
  return plain(made.problem);
}

describe('targetSettingsOf', () => {
  test('makes the settings of the only database from the shell', () => {
    const result = targetSettingsOf(ONE, tempFolder(), 'production', {
      DATABASE_URL: 'postgresql://app:secret@db.example.com:6543/prod?sslmode=verify-full'
    });

    expect(result).toMatchObject({
      settings: { host: 'db.example.com', port: 6543, database: 'prod', user: 'app' },
      variables: ['DATABASE_URL']
    });
  });

  test('refuses an environment with no database, naming the environment', () => {
    const result = targetSettingsOf(configWith({}), tempFolder(), 'production', {});

    expect(problemOf(result)).toBe(
      'the environment production lists no database\nnext: list the database the gate checks for the environment in the config.'
    );
  });

  test('refuses an environment with several databases, naming them in the config order', () => {
    const config = configWith({
      main: { url: { env: 'DATABASE_URL' } },
      analytics: { url: { env: 'ANALYTICS_URL' } }
    });

    expect(problemOf(targetSettingsOf(config, tempFolder(), 'production', {}))).toBe(
      'the environment production lists 2 databases\ndatabases: main and analytics\nnext: the gate checks one database per run: list one for the environment, or choose another environment with --env.'
    );
  });

  test('names a variable that is not set, as a variable', () => {
    const result = targetSettingsOf(ONE, tempFolder(), 'production', {});

    expect(problemOf(result)).toBe(
      'production could not be reached\ndatabase: main\nvariable: DATABASE_URL (not set)\nnext: set DATABASE_URL in the shell or a file the environment reads.'
    );
    expect(result).toMatchObject({
      problem: {
        fields: [{}, { value: [{ text: 'DATABASE_URL', style: 'variable' }, ' (not set)'] }]
      }
    });
  });

  test('takes a variable set only in a .env file from the file', () => {
    const folder = projectWith(
      'DATABASE_URL=postgresql://app:filepw@file.example.com:5432/fromfile\n'
    );

    expect(targetSettingsOf(ONE, folder, 'production', {})).toMatchObject({
      settings: { host: 'file.example.com', database: 'fromfile' }
    });
  });

  test('takes the shell over a .env file', () => {
    const folder = projectWith(
      'DATABASE_URL=postgresql://app:filepw@file.example.com:5432/fromfile\n'
    );

    const result = targetSettingsOf(ONE, folder, 'production', {
      DATABASE_URL: 'postgresql://app:shellpw@shell.example.com:5432/fromshell?sslmode=verify-full'
    });

    expect(result).toMatchObject({
      settings: { host: 'shell.example.com', database: 'fromshell' }
    });
  });

  test('refuses an address it cannot use, without the address or its password', () => {
    const address = 'mysql://app:hunter2secret@db.example.com/prod';

    const said = problemOf(
      targetSettingsOf(ONE, tempFolder(), 'production', { DATABASE_URL: address })
    );

    expect(said).toContain('DATABASE_URL');
    expect(said).toStartWith('production could not be reached\ndatabase: main\nwhy: ');
    expect(said).toEndWith(
      'next: bfloo ping --env production checks the connection; bfloo env --env production shows where its variables come from.'
    );
    expect(said).not.toContain('hunter2secret');
    expect(said).not.toContain(address);
  });

  test('refuses TLS that checks nothing on a remote server, saying the fix as ping does', () => {
    const address = 'postgresql://app:secret@db.example.com:5432/prod?sslmode=require';
    const asPingSaysIt = pingProblemOf(address);

    const result = targetSettingsOf(ONE, tempFolder(), 'production', { DATABASE_URL: address });
    const said = problemOf(result);

    expect(said).toBe(
      `production could not be reached\ndatabase: main\nwhy: ${asPingSaysIt}\nnext: add it to the connection main in the config, if you accept a connection that checks nothing on the server.`
    );
    expect(said).not.toContain('secret@');
  });

  test('refuses a password from the shell for a host the config writes, with where both come from', () => {
    const config = {
      ...ONE,
      environments: {
        production: {
          connections: {
            main: {
              host: 'db.example.com',
              name: 'prod',
              user: 'app',
              password: { env: 'DB_PASSWORD' }
            }
          }
        }
      }
    };

    const said = problemOf(
      targetSettingsOf(config, tempFolder(), 'production', { DB_PASSWORD: 'hunter2secret' })
    );

    expect(said).toBe(
      [
        "DB_PASSWORD would go to a host that only the project's files name",
        'database: main',
        'host: db.example.com, from bfloo/config.yaml',
        'password: DB_PASSWORD, from the shell',
        'next: if that host is yours, set DB_HOST in the shell beside DB_PASSWORD, and write host in the config as { env: DB_HOST }.'
      ].join('\n')
    );
  });

  // The text to write is shown as text to copy, behind the edge as `bfloo ping` shows it, not
  // marked as keys inside a sentence
  test('gives the fix as lines to copy, not as marked words', () => {
    const address = 'postgresql://app:secret@db.example.com:5432/prod?sslmode=require';

    const result = targetSettingsOf(ONE, tempFolder(), 'production', { DATABASE_URL: address });

    const problem = refusedProblemOf(result);

    expect(problem.fix).toEqual(['allow_unverified_tls: true']);
    expect(problem.next.some((word) => typeof word !== 'string' && word.style === 'key')).toBe(
      false
    );
  });

  // The gate's `why` is the sentence ping gives as its `what`, ending where the fix starts, with
  // no colon left hanging
  test('says why as ping does, ending before the fix', () => {
    const address = 'postgresql://app:secret@db.example.com:5432/prod?sslmode=require';

    const result = targetSettingsOf(ONE, tempFolder(), 'production', { DATABASE_URL: address });
    const why = plain(
      refusedProblemOf(result).fields?.find(({ label }) => label === 'why')?.value ?? []
    );

    expect(why).toBe(pingProblemOf(address));
    expect(why).toEndWith('in the configuration file');
  });
});

// The settings of a target whose user and password must never be shown
const SETTINGS: Settings = {
  host: 'db.example.com',
  port: 5432,
  database: 'prod',
  user: 'app_user',
  password: 'hunter2secret',
  tls: { mode: 'verify-full', chosen: true },
  channelBinding: 'prefer',
  ignored: [],
  limits: { connect: 1, query: 1 }
};

describe('targetProblem', () => {
  test('says the target could not be reached, with its database, its place, why and what to do', () => {
    const problem = targetProblem('reached', 'production', 'main', SETTINGS, {
      what: ['db.example.com:5432 refused the connection'],
      next: ['start PostgreSQL there, or check the host and port']
    });

    expect(textOf(problem)).toBe(
      [
        'production could not be reached',
        'database: main',
        'address: db.example.com:5432',
        'why: db.example.com:5432 refused the connection',
        'next: start PostgreSQL there, or check the host and port.'
      ].join('\n')
    );
    expect(problem.what).toContainEqual({ text: 'production', style: 'name' });
  });

  // The failure says nothing to do but check: the two commands that check the connection say it
  test('says to check the connection and its variables when the failure has no next of its own', () => {
    const problem = targetProblem('reached', 'production', 'main', SETTINGS, {
      what: say`the server refused the password for ${asName('app_user')}, or has no role by that name`
    });

    expect(textOf(problem)).toContain(
      'next: bfloo ping --env production checks the connection; bfloo env --env production shows where its variables come from.'
    );
    expect(problem.next).toContainEqual({ text: 'bfloo ping --env production', style: 'command' });
  });

  test('says the target could not be read', () => {
    const problem = targetProblem('read', 'production', 'main', SETTINGS, {
      what: ['it timed out']
    });

    expect(plain(problem.what)).toBe('production could not be read');
  });

  test('never shows the user or the password of the settings', () => {
    const text = textOf(
      targetProblem('reached', 'production', 'main', SETTINGS, { what: ['failed'] })
    );

    expect(text).not.toContain('hunter2secret');
    expect(text).not.toContain('app_user');
  });

  test('puts an IPv6 host in brackets, so its port can’t be read as part of it', () => {
    const problem = targetProblem(
      'reached',
      'production',
      'main',
      { ...SETTINGS, host: '::1' },
      { what: ['failed'] }
    );

    expect(textOf(problem)).toContain('address: [::1]:5432');
  });
});

describe('unsupportedVersionProblem', () => {
  test('says the target runs a version bfloo does not support, not that it was not reached', () => {
    const problem = unsupportedVersionProblem(
      'production',
      'main',
      SETTINGS,
      say`db.example.com:5432 runs PostgreSQL 14.12: Bfloo supports PostgreSQL 15 to 18.`
    );

    expect(textOf(problem)).toBe(
      [
        'production runs a PostgreSQL version bfloo does not support',
        'database: main',
        'address: db.example.com:5432',
        'why: db.example.com:5432 runs PostgreSQL 14.12: Bfloo supports PostgreSQL 15 to 18.',
        'next: use a database on PostgreSQL 15 to 18, the versions the gate works with.'
      ].join('\n')
    );
    expect(problem.what).toContainEqual({ text: 'production', style: 'name' });
  });

  test('names a range of versions as from and to, and never shows a user or a password', () => {
    const problem = unsupportedVersionProblem('production', 'main', SETTINGS, say`why`, {
      from: 15,
      to: 17
    });

    expect(plain(problem.next)).toContain('PostgreSQL 15 to 17');
    expect(textOf(problem)).not.toContain('hunter2secret');
  });
});

describe('throwawayIsTarget', () => {
  test('says the throwaway database is the target, naming the variable and the target', () => {
    const problem = throwawayIsTarget('production', 'main');

    expect(textOf(problem)).toBe(
      [
        'the throwaway database is the target',
        'variable: BFLOO_REPLAY_DATABASE_URL',
        'target: main of production',
        'next: the replay runs migrations: set BFLOO_REPLAY_DATABASE_URL to a separate empty PostgreSQL database.'
      ].join('\n')
    );
  });
});
