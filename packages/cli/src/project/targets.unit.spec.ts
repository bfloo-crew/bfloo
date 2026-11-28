// `targetsOf`: the databases a command covers with no option, `--env`, `--db` or both, in the
// config's order, and each name the config doesn't have, refused with the one it likely meant

import { describe, expect, test } from 'bun:test';

import { asCommand, asName, asPath, asTyped, say } from '@bfloo/words';

import { readConfig } from '../config/read.ts';
import { CONFIG_FILE } from './constants.ts';
import { targetsOf } from './targets.ts';

// The config's path, marked, as every refusal names it
const CONFIG_PATH = asPath(CONFIG_FILE);

// A config of two environments: local reaches main and analytics, production main alone
const CONFIG = (() => {
  const read = readConfig(
    'databases:\n  main: { schemas: [public] }\n  analytics: { schemas: [public] }\n' +
      'environments:\n' +
      '  local:\n    connections:\n' +
      '      main: { url: { env: DATABASE_URL } }\n' +
      '      analytics: { url: { env: ANALYTICS_URL } }\n' +
      '  production:\n    connections:\n' +
      '      main: { url: { env: PRODUCTION_URL } }\n'
  );
  if ('problems' in read) {
    throw new Error(`The spec's config has problems: ${JSON.stringify(read.problems)}`);
  }
  return read.config;
})();

describe('targetsOf', () => {
  test.each([
    {
      asked: 'nothing',
      options: {},
      targets: [
        { environment: 'local', databases: ['main', 'analytics'] },
        { environment: 'production', databases: ['main'] }
      ]
    },
    {
      asked: 'an environment',
      options: { environment: 'local' },
      targets: [{ environment: 'local', databases: ['main', 'analytics'] }]
    },
    {
      asked: 'a database every environment lists',
      options: { database: 'main' },
      targets: [
        { environment: 'local', databases: ['main'] },
        { environment: 'production', databases: ['main'] }
      ]
    },
    {
      asked: 'a database one environment lists',
      options: { database: 'analytics' },
      targets: [{ environment: 'local', databases: ['analytics'] }]
    },
    {
      asked: 'an environment and a database',
      options: { environment: 'production', database: 'main' },
      targets: [{ environment: 'production', databases: ['main'] }]
    }
    // Each row's targets are copied out of the table, which Bun hands back read-only
  ])("covers, asked $asked, what it names in the config's order", ({ options, targets }) => {
    expect(targetsOf(CONFIG, options)).toEqual({
      targets: targets.map(({ environment, databases }) => ({
        environment,
        databases: [...databases]
      }))
    });
  });

  test.each([
    {
      name: 'an environment, with the one it likely meant',
      options: { environment: 'prodution' },
      refused: {
        kind: 'unknown_environment',
        problem: say`${CONFIG_PATH} has no environment ${asTyped(asName('prodution'))}. Did you mean ${asName('production')}?`
      }
    },
    {
      name: 'an environment like none, with every one there is as a list apart',
      options: { environment: 'staging' },
      refused: {
        kind: 'unknown_environment',
        problem: say`${CONFIG_PATH} has no environment ${asTyped(asName('staging'))}`,
        known: { label: 'environments', names: say`${asName('local')} and ${asName('production')}` }
      }
    },
    {
      name: 'a database, with the one it likely meant',
      options: { database: 'analitics' },
      refused: {
        kind: 'unknown_database',
        problem: say`${CONFIG_PATH} has no database ${asTyped(asName('analitics'))}. Did you mean ${asName('analytics')}?`
      }
    },
    {
      name: 'a database like none, with every one any environment lists',
      options: { database: 'billing' },
      refused: {
        kind: 'unknown_database',
        problem: say`${CONFIG_PATH} has no database ${asTyped(asName('billing'))}`,
        known: {
          label: 'databases',
          names: say`${asName('main')} and ${asName('analytics')}`
        }
      }
    },
    {
      // production lists main alone, so analytics is unknown there, and the message says where
      name: 'a database the environment asked for lacks',
      options: { environment: 'production', database: 'analytics' },
      refused: {
        kind: 'unknown_database',
        problem: say`${CONFIG_PATH} has no database ${asTyped(asName('analytics'))} in ${asName('production')}`,
        known: { label: 'databases', names: say`${asName('main')}` }
      }
    },
    {
      // An empty name is no name: said as the option needing one, never `has no environment `
      name: 'an empty environment, with every one there is',
      options: { environment: '' },
      refused: {
        kind: 'unknown_environment',
        problem: say`${asCommand('--env')} needs a name`,
        known: { label: 'environments', names: say`${asName('local')} and ${asName('production')}` }
      }
    },
    {
      name: 'an empty database, with every one any environment lists',
      options: { database: '' },
      refused: {
        kind: 'unknown_database',
        problem: say`${asCommand('--db')} needs a name`,
        known: { label: 'databases', names: say`${asName('main')} and ${asName('analytics')}` }
      }
    }
  ])('refuses $name, each name marked as a name, never quoted', ({ options, refused }) => {
    expect(targetsOf(CONFIG, options)).toEqual(refused);
  });
});
