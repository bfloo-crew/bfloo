// `targetsOf`: the databases a command covers with no option, `--env`, `--db` or both, in the
// config's order, and each name the config doesn't have, refused with the one it likely meant

import { describe, expect, test } from 'bun:test';

import { readConfig } from '../config/read.ts';
import { asKey, say } from '../lib/utils/words.ts';
import { targetsOf } from './targets.ts';

// A config of two environments: local reaches main and analytics, production main alone
const CONFIG = (() => {
  const read = readConfig(
    'databases:\n  main: { file: main.yaml }\n  analytics: { file: analytics.yaml }\n' +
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
        problem: say`Unknown environment '${asKey('prodution')}': did you mean '${asKey('production')}'?`
      }
    },
    {
      name: 'an environment like none, with every one there is',
      options: { environment: 'staging' },
      refused: {
        kind: 'unknown_environment',
        problem: say`Unknown environment '${asKey('staging')}': the environments are '${asKey('local')}' and '${asKey('production')}'.`
      }
    },
    {
      name: 'a database, with the one it likely meant',
      options: { database: 'analitics' },
      refused: {
        kind: 'unknown_database',
        problem: say`Unknown database '${asKey('analitics')}': did you mean '${asKey('analytics')}'?`
      }
    },
    {
      // production lists main alone, so analytics is unknown there, and the message says where
      name: 'a database the environment asked for lacks',
      options: { environment: 'production', database: 'analytics' },
      refused: {
        kind: 'unknown_database',
        problem: say`Unknown database '${asKey('analytics')}' in ${asKey('production')}: the databases are '${asKey('main')}'.`
      }
    }
  ])('refuses $name, each name a key', ({ options, refused }) => {
    expect(targetsOf(CONFIG, options)).toEqual(refused);
  });
});
