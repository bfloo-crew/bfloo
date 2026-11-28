// The pooler the lock specs run through (`startPooler`, in pooler.fixtures.ts), against the real
// docker: a PostgreSQL and a PgBouncer answering on localhost, a query going through the pooler,
// every container and the network labelled with the run and gone once stopped, a start that fails
// (an image that does not exist, a PgBouncer that never answers, a test that ends before the start
// does) leaving no container and no network behind, and the sweep of what a run that was killed
// left, on containers and networks the spec plants under names of its own. Each test removes what
// it started

import { expect, onTestFinished, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';

import { describePostgres } from '@bfloo/test-harness';

import { runDocker } from '../lib/docker.ts';
import { dockerShell } from './docker.fixtures.ts';
import {
  haveImage,
  PGBOUNCER_IMAGE,
  POOLER_RUN,
  POOLER_RUN_LABEL,
  poolerLeftovers,
  startPooler,
  sweepPoolerLeftovers
} from './pooler.fixtures.ts';

// The time a test that starts a PostgreSQL, a PgBouncer and maybe pulls an image may take
const START = 180_000;

// Runs docker with the arguments given and returns what it printed; a docker that did not run to
// success fails the test with its words
async function docker(...args: string[]): Promise<string> {
  const ran = await runDocker(args, { env: dockerShell(), timeLimit: 60_000 });
  if (ran.found !== 'ran' || ran.exit !== 0) {
    throw new Error(`docker ${args[0] ?? ''} failed: ${ran.stderr.trim()}`);
  }
  return ran.stdout.trim();
}

// The names of this run's pooler containers, stopped ones included: only this run's, whatever other
// runs have on the same Docker
async function namesOfThisRun(): Promise<string[]> {
  const listed = await docker(
    'ps',
    '--all',
    '--filter',
    `label=${POOLER_RUN_LABEL}=${POOLER_RUN}`,
    '--format',
    '{{.Names}}'
  );
  return listed.split('\n').filter((line) => line !== '');
}

// Plants a container, none started, on a network of its own, for each of three runs, labelled as a
// pooler's: a run of this machine whose process has ended (the run that was killed), one whose
// process runs (this one's parent) and another machine's. Removed as the test ends. The planted
// get names made for them, the name of each said by `name('gone' | 'live' | 'other')`
async function plantedRuns(): Promise<{ id: string; name: (which: string) => string }> {
  // 1. A process that has ended, for its ID
  const ended = Bun.spawn([process.execPath, '-e', '0']);
  await ended.exited;
  const runs = {
    gone: `${hostname()}/${String(ended.pid)}`,
    live: `${hostname()}/${String(process.ppid)}`,
    other: `other-machine/${String(ended.pid)}`
  };

  // 2. Each one's network and container, with the run's label
  const id = randomUUID();
  const name = (which: string) => `bfloo-test-sweep-${id}-${which}`;
  await haveImage(PGBOUNCER_IMAGE, performance.now() + 120_000);
  onTestFinished(async () => {
    for (const which of Object.keys(runs)) {
      await docker('rm', '--force', '--volumes', name(which)).catch(() => {});
      await docker('network', 'rm', name(which)).catch(() => {});
    }
  });
  for (const [which, run] of Object.entries(runs)) {
    await docker('network', 'create', '--label', `${POOLER_RUN_LABEL}=${run}`, name(which));
    await docker(
      'create',
      '--label',
      `${POOLER_RUN_LABEL}=${run}`,
      '--name',
      name(which),
      '--network',
      name(which),
      PGBOUNCER_IMAGE
    );
  }
  return { id, name };
}

describePostgres('startPooler', () => {
  test(
    'starts a PostgreSQL and a PgBouncer a query goes through, labels them with the run, and removes them',
    async () => {
      const pooler = await startPooler({ mode: 'transaction', poolSize: 2 });

      const database = await pooler.newDatabase();
      const through = await pooler.query(
        'SELECT current_database() AS name',
        [],
        database.direct.database
      );
      const labelled = await namesOfThisRun();
      await pooler.stop();

      expect({
        pooledPort: pooler.pooled.port === pooler.direct.port,
        through: through[0]?.name === database.direct.database,
        labelled: labelled.length,
        after: await poolerLeftovers()
      }).toEqual({
        pooledPort: false,
        through: true,
        labelled: 2,
        after: { containers: [], networks: [] }
      });
    },
    START
  );

  test(
    'is set to the mode and the pool size it is given, which the admin console says',
    async () => {
      const pooler = await startPooler({ mode: 'statement', poolSize: 3 });
      const database = await pooler.newDatabase();

      const pools = await pooler.admin('SHOW CONFIG');
      const named = (key: string) => pools.find((row) => row.key === key)?.value;

      expect({ mode: named('pool_mode'), size: named('default_pool_size') }).toEqual({
        mode: 'statement',
        size: '3'
      });
      expect(database.pooled.port).toBe(pooler.pooled.port);
    },
    START
  );

  test(
    'leaves nothing behind when an image does not exist',
    async () => {
      await expect(
        startPooler({
          mode: 'transaction',
          poolSize: 2,
          images: { pgbouncer: 'edoburu/pgbouncer:v0.0.0-no-such-tag' }
        })
      ).rejects.toThrow('docker pull failed');

      expect(await poolerLeftovers()).toEqual({ containers: [], networks: [] });
    },
    START
  );

  test(
    'leaves nothing behind when PgBouncer stops as it starts, and says why with its log',
    async () => {
      // A pooling mode PgBouncer does not have, so it refuses its own settings and stops
      const started = startPooler({
        mode: 'transaction',
        poolSize: 2,
        settings: { POOL_MODE: 'no-such-mode' }
      });

      await expect(started).rejects.toThrow('PgBouncer stopped as it started');
      expect(await poolerLeftovers()).toEqual({ containers: [], networks: [] });
    },
    START
  );

  test(
    'leaves nothing behind when PgBouncer runs and never answers, and says so within its limit',
    async () => {
      // PgBouncer listening where Docker published nothing, so no query reaches it
      const started = startPooler({
        mode: 'transaction',
        poolSize: 2,
        settings: { LISTEN_PORT: '6432' },
        readyLimit: 10_000
      });

      await expect(started).rejects.toThrow('PgBouncer did not answer within 10 seconds');
      expect(await poolerLeftovers()).toEqual({ containers: [], networks: [] });
    },
    START
  );
});

// The start the first test below leaves running as its test ends: how it ended, once it has
let cutStart: Promise<'started' | 'stopped'> | undefined;

// The start the test before left running; the second test goes with it, and fails saying so when
// it is run alone
function cutStartOfTheTestBefore(): Promise<'started' | 'stopped'> {
  if (cutStart === undefined) {
    throw new Error('This test follows the one that starts the pooler: run both together.');
  }
  return cutStart;
}

describePostgres('startPooler, cut by the end of its test', () => {
  test('is left running when the test that started it ends at once', () => {
    // Not waited for: the test ends before the start does, as a test's time limit would end it
    cutStart = startPooler({ mode: 'transaction', poolSize: 2 }).then(
      () => 'started',
      () => 'stopped'
    );

    expect(cutStart).toBeInstanceOf(Promise);
  });

  test(
    'finds itself ended and leaves nothing behind',
    async () => {
      // The cut start ends on its own, once the step it was in is done, and removes what it made
      const ended = await cutStartOfTheTestBefore();

      expect(ended).toBe('stopped');
      expect(await poolerLeftovers()).toEqual({ containers: [], networks: [] });
    },
    START
  );
});

describePostgres('sweepPoolerLeftovers', () => {
  test(
    'removes the containers and networks of a run of this machine that has ended, and keeps a live run’s and another machine’s',
    async () => {
      // 1. A container on a network of its own for a run that has ended, a run that lives and
      // another machine's
      const { id, name } = await plantedRuns();

      // 2. The sweep, and what is left of the planted
      await sweepPoolerLeftovers();
      const filter = ['--filter', `name=bfloo-test-sweep-${id}`];
      const namesOf = (listed: string) =>
        listed
          .split('\n')
          .filter((line) => line !== '')
          .sort();

      expect({
        containers: namesOf(await docker('ps', '--all', ...filter, '--format', '{{.Names}}')),
        networks: namesOf(await docker('network', 'ls', ...filter, '--format', '{{.Name}}'))
      }).toEqual({
        containers: [name('live'), name('other')].sort(),
        networks: [name('live'), name('other')].sort()
      });
    },
    START
  );
});
