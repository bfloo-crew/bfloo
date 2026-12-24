// `gateEnvironmentOf`, `withoutTarget` and `targetVariableProblems`, pure: what the gate's commands
// start from (the list, `LC_*`, each only when the shell has it, the passed names, the names asked
// for and not set, a target's variable and a libpq variable never, the address never overridden)
// and the names it says it gave, in order; what bfloo's own programs run with; and the wrong call
// that asks for a variable the target is reached by

import { describe, expect, test } from 'bun:test';

import { plain } from '@bfloo/words';

import { GATE_ENVIRONMENT } from './constants.ts';
import { gateEnvironmentOf, targetVariableProblems, withoutTarget } from './environment.ts';

// What the gate is given by a spec that changes a part: a shell, nothing passed, no target variable
function environmentFor(
  shell: Record<string, string | undefined>,
  rest: { passEnv?: string[]; urlVariable?: string; targetVariables?: string[] } = {}
) {
  return gateEnvironmentOf({ shell, passEnv: [], targetVariables: [], ...rest });
}

describe('GATE_ENVIRONMENT', () => {
  test('is the documented list, which the manual and the failure line say in this order', () => {
    expect(GATE_ENVIRONMENT).toEqual([
      'PATH',
      'HOME',
      'USER',
      'SHELL',
      'LANG',
      'LC_*',
      'TZ',
      'TMPDIR',
      'TERM',
      'CI'
    ]);
  });
});

describe('gateEnvironmentOf, the small environment', () => {
  test('holds the listed variables the shell has, and their values', () => {
    const { environment } = environmentFor({
      PATH: '/bin',
      HOME: '/home/ci',
      USER: 'ci',
      SHELL: '/bin/sh',
      LANG: 'C.UTF-8',
      TZ: 'UTC',
      TMPDIR: '/tmp',
      TERM: 'dumb',
      CI: 'true'
    });

    expect(environment).toEqual({
      PATH: '/bin',
      HOME: '/home/ci',
      USER: 'ci',
      SHELL: '/bin/sh',
      LANG: 'C.UTF-8',
      TZ: 'UTC',
      TMPDIR: '/tmp',
      TERM: 'dumb',
      CI: 'true'
    });
  });

  test('gives only what the shell has: a listed variable it lacks is left out, and so is one with no value', () => {
    const { environment, given } = environmentFor({ PATH: '/bin', LANG: undefined });

    expect(environment).toEqual({ PATH: '/bin' });
    expect(given.names).toEqual(['PATH', 'DATABASE_URL']);
  });

  test('gives an empty value as it is, the variable being set', () => {
    const { environment } = environmentFor({ CI: '' });

    expect(environment).toEqual({ CI: '' });
  });

  test('gives nothing else of the shell, the deploy job’s secrets among it', () => {
    const { environment } = environmentFor({
      PATH: '/bin',
      AWS_SECRET_ACCESS_KEY: 'x',
      NPM_TOKEN: 'y',
      DOCKER_HOST: 'tcp://z',
      GITHUB_TOKEN: 'w',
      DATABASE_URL: 'postgresql://prod'
    });

    expect(environment).toEqual({ PATH: '/bin' });
  });

  test('gives every LC_ variable the shell has, sorted, where LC_* stands in the list', () => {
    const { environment, given } = environmentFor({
      TZ: 'UTC',
      LC_TIME: 'a',
      LANG: 'C',
      LC_ALL: 'b',
      LC_CTYPE: 'c',
      LCX: 'not one',
      LC: 'not one either'
    });

    expect(given.names).toEqual(['LANG', 'LC_ALL', 'LC_CTYPE', 'LC_TIME', 'TZ', 'DATABASE_URL']);
    expect(environment).not.toHaveProperty('LCX');
    expect(environment).not.toHaveProperty('LC');
  });

  test('lists the names in the order of the list, whatever the shell’s order', () => {
    const shell = {
      CI: 'v',
      TERM: 'v',
      TMPDIR: 'v',
      TZ: 'v',
      LC_ALL: 'v',
      LANG: 'v',
      SHELL: 'v',
      USER: 'v',
      HOME: 'v',
      PATH: 'v'
    };

    expect(environmentFor(shell).given.names).toEqual([
      'PATH',
      'HOME',
      'USER',
      'SHELL',
      'LANG',
      'LC_ALL',
      'TZ',
      'TMPDIR',
      'TERM',
      'CI',
      'DATABASE_URL'
    ]);
  });
});

describe('gateEnvironmentOf, the variables --pass-env names', () => {
  test('gives a passed variable the shell has, after the list’s, in the order given', () => {
    const { environment, given } = environmentFor(
      { PATH: '/bin', HTTPS_PROXY: 'p', NPM_TOKEN: 't' },
      { passEnv: ['NPM_TOKEN', 'HTTPS_PROXY'] }
    );

    expect(environment).toEqual({ PATH: '/bin', NPM_TOKEN: 't', HTTPS_PROXY: 'p' });
    expect(given).toEqual({
      names: ['PATH', 'NPM_TOKEN', 'HTTPS_PROXY', 'DATABASE_URL'],
      notSet: []
    });
  });

  test('says a passed variable the shell does not set as not set, and does not give it', () => {
    const { environment, given } = environmentFor(
      { PATH: '/bin', HTTPS_PROXY: 'p' },
      { passEnv: ['NPM_TOKEN', 'HTTPS_PROXY', 'OTHER'] }
    );

    expect(environment).not.toHaveProperty('NPM_TOKEN');
    expect(given.names).toEqual(['PATH', 'HTTPS_PROXY', 'DATABASE_URL']);
    expect(given.notSet).toEqual(['NPM_TOKEN', 'OTHER']);
  });

  test('says a passed variable with no value as not set', () => {
    const { given } = environmentFor({ NPM_TOKEN: undefined }, { passEnv: ['NPM_TOKEN'] });

    expect(given.notSet).toEqual(['NPM_TOKEN']);
  });

  test('counts a passed variable that the list holds once, at the list’s place', () => {
    const { environment, given } = environmentFor(
      { PATH: '/bin', HOME: '/h', CI: '1' },
      { passEnv: ['CI', 'PATH'] }
    );

    expect(given.names).toEqual(['PATH', 'HOME', 'CI', 'DATABASE_URL']);
    expect(Object.keys(environment)).toEqual(['PATH', 'HOME', 'CI']);
  });

  test('gives a passed variable of the locale as the list does, once', () => {
    const { given } = environmentFor({ LC_ALL: 'C' }, { passEnv: ['LC_ALL'] });

    expect(given.names).toEqual(['LC_ALL', 'DATABASE_URL']);
  });

  test('says a listed variable that was asked for and is not set as not set', () => {
    const { given } = environmentFor({}, { passEnv: ['TZ'] });

    expect(given.notSet).toEqual(['TZ']);
  });
});

describe('gateEnvironmentOf, what is never given', () => {
  test('gives no variable the target’s connection reads, a listed one or a passed one', () => {
    const { environment, given } = environmentFor(
      { PATH: '/bin', DB_HOST: 'prod', HOME: '/h', DB_PASSWORD: 'secret' },
      { passEnv: ['DB_HOST', 'DB_PASSWORD'], targetVariables: ['DB_HOST', 'DB_PASSWORD', 'HOME'] }
    );

    expect(environment).toEqual({ PATH: '/bin' });
    expect(given.names).toEqual(['PATH', 'DATABASE_URL']);
    expect(given.notSet).toEqual([]);
  });

  test.each(['PGHOST', 'PGPASSWORD', 'PGSSLMODE', 'PGDATABASE'])(
    'gives no libpq variable, %s among them, even when named',
    (name) => {
      const { environment, given } = environmentFor(
        { PATH: '/bin', [name]: 'x' },
        { passEnv: [name] }
      );

      expect(environment).toEqual({ PATH: '/bin' });
      expect(given.names).toEqual(['PATH', 'DATABASE_URL']);
      expect(given.notSet).toEqual([]);
    }
  );

  test('gives a variable that only starts like libpq’s', () => {
    const { environment } = environmentFor({ PG: 'x', PG_X: 'y' }, { passEnv: ['PG', 'PG_X'] });

    expect(environment).toEqual({ PG: 'x', PG_X: 'y' });
  });
});

describe('gateEnvironmentOf, the address', () => {
  test('is the last name given, in DATABASE_URL when no variable is named, and is not in the environment', () => {
    const { environment, given } = environmentFor({ PATH: '/bin', DATABASE_URL: 'prod' });

    expect(given.names.at(-1)).toBe('DATABASE_URL');
    expect(environment).not.toHaveProperty('DATABASE_URL');
  });

  test('is in the variable named with --url-variable, and the default variable is then no special name', () => {
    const { environment, given } = environmentFor(
      { PATH: '/bin', DATABASE_URL: 'prod', APP_DB: 'x' },
      { urlVariable: 'APP_DB', passEnv: ['DATABASE_URL'] }
    );

    expect(given.names).toEqual(['PATH', 'DATABASE_URL', 'APP_DB']);
    expect(environment).toEqual({ PATH: '/bin', DATABASE_URL: 'prod' });
  });

  test('is never overridden: its variable named in --pass-env is said once, last, and given no value', () => {
    const { environment, given } = environmentFor(
      { PATH: '/bin', DATABASE_URL: 'prod' },
      { passEnv: ['DATABASE_URL', 'PATH'] }
    );

    expect(given).toEqual({ names: ['PATH', 'DATABASE_URL'], notSet: [] });
    expect(environment).toEqual({ PATH: '/bin' });
  });

  test('is not said as not set when its variable is named and the shell lacks it', () => {
    const { given } = environmentFor({}, { passEnv: ['DATABASE_URL'] });

    expect(given).toEqual({ names: ['DATABASE_URL'], notSet: [] });
  });
});

describe('withoutTarget', () => {
  test('leaves out the variables the target is reached by, and keeps every other', () => {
    expect(
      withoutTarget({ PATH: '/bin', DB_HOST: 'db', DB_PASSWORD: 'p', DOCKER_HOST: 'd' }, [
        'DB_HOST',
        'DB_PASSWORD',
        'DB_USER'
      ])
    ).toEqual({ PATH: '/bin', DOCKER_HOST: 'd' });
  });
});

describe('targetVariableProblems', () => {
  test('says nothing when no passed name is one the target is reached by', () => {
    expect(targetVariableProblems(['NPM_TOKEN'], ['DB_HOST'])).toBeUndefined();
    expect(targetVariableProblems([], ['DB_HOST'])).toBeUndefined();
  });

  test('says the name, and to leave it out of --pass-env', () => {
    const refused = targetVariableProblems(['NPM_TOKEN', 'DB_HOST'], ['DB_HOST', 'DB_PASSWORD']);

    expect(refused?.problems).toHaveLength(1);
    expect(plain(refused?.problems[0]?.summary ?? [])).toBe(
      'bfloo gate never gives your commands the variables its target is reached by'
    );
    expect(refused?.problems[0]?.fields).toEqual([
      { label: 'variable', value: [{ text: 'DB_HOST', style: 'variable' }] }
    ]);
    expect(plain(refused?.next ?? [])).toBe('leave DB_HOST out of --pass-env.');
  });

  test('says each name, in the order given, with the one next step for them all', () => {
    const refused = targetVariableProblems(
      ['DB_PASSWORD', 'OTHER', 'DB_HOST'],
      ['DB_HOST', 'DB_PASSWORD']
    );

    expect(refused?.problems.map(({ fields }) => fields?.[0]?.value)).toEqual([
      [{ text: 'DB_PASSWORD', style: 'variable' }],
      [{ text: 'DB_HOST', style: 'variable' }]
    ]);
    expect(plain(refused?.next ?? [])).toBe('leave DB_PASSWORD and DB_HOST out of --pass-env.');
  });

  test('gives a script one message for each name, with the next step in it', () => {
    const refused = targetVariableProblems(['DB_HOST'], ['DB_HOST']);

    expect(refused?.problems[0]?.messages).toEqual([
      'bfloo gate never gives your commands the variables its target is reached by: DB_HOST. Leave DB_HOST out of --pass-env.'
    ]);
  });
});
