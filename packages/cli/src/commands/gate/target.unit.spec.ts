// `targetSettingsOf`: the one database of an environment made into settings: an environment with
// no database or several, a variable not set, one found only in a `.env` file or in the shell too,
// an address that cannot be used (never printed), and TLS that checks nothing, refused with its fix
// as `bfloo ping` says it

import { describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempFolder } from '@bfloo/test-harness';

import { plain } from '../../lib/utils/words.ts';
import { connectionSettings } from '../../variables/connection-settings.ts';
import { targetSettingsOf } from './target.ts';

// A config whose `production` reaches its databases by the variables given, with `.env` listed
function configWith(connections: Record<string, { url: { env: string } }>) {
  return {
    env_files: ['.env'],
    databases: { main: { file: 'main.yaml' }, analytics: { file: 'analytics.yaml' } },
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
  return plain(result.problem);
}

// The sentence `bfloo ping` says of an address it refuses, from the same `connectionSettings`;
// fails when it made settings
function pingProblemOf(address: string): string {
  const made = connectionSettings(
    ONE.environments.production.connections.main,
    new Map([['DATABASE_URL', address]]),
    '/work'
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

    expect(problemOf(result)).toBe("The environment 'production' lists no database.");
  });

  test('refuses an environment with several databases, naming them in the config order', () => {
    const config = configWith({
      main: { url: { env: 'DATABASE_URL' } },
      analytics: { url: { env: 'ANALYTICS_URL' } }
    });

    expect(problemOf(targetSettingsOf(config, tempFolder(), 'production', {}))).toBe(
      "The environment 'production' lists 2 databases (main and analytics): the gate checks one database per run."
    );
  });

  test('names a variable that is not set, as a variable', () => {
    const result = targetSettingsOf(ONE, tempFolder(), 'production', {});

    expect(problemOf(result)).toBe(
      "DATABASE_URL isn't set, which the connection 'main' of the environment 'production' reads."
    );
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
    expect(said).not.toContain('hunter2secret');
    expect(said).not.toContain(address);
  });

  test('refuses TLS that checks nothing on a remote server, saying the fix as ping does', () => {
    const address = 'postgresql://app:secret@db.example.com:5432/prod?sslmode=require';
    const asPingSaysIt = pingProblemOf(address);

    const said = problemOf(
      targetSettingsOf(ONE, tempFolder(), 'production', { DATABASE_URL: address })
    );

    expect(said).toBe(`${asPingSaysIt}\n  allow_unverified_tls: true`);
    expect(said).not.toContain('secret@');
  });
});
