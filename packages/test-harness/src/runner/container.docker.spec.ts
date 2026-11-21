// A container labelled apart from the test runs', as a playground's is: started with its own label,
// listed by it, passed over by a test run's sweep, and removed by it, its data volume with it. The
// label is the spec's own, so the developer's real playgrounds are never touched. Then whether
// Docker has an image, and a quiet pull's failure, said with Docker's words

import { expect, onTestFinished, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { Client } from 'pg';

import { describePostgres } from '../postgres.ts';
import {
  hasImage,
  hasStopped,
  labelledContainers,
  pullImage,
  removeRunContainers,
  startPostgres,
  sweepLeftovers,
  waitUntilReady
} from './container.ts';
import { imageFrom, POSTGRES_DOCKERFILE, RUN_LABEL } from './plan.ts';

// A label key of the spec's own, apart from the test runs' and the playgrounds'
const LABEL = 'bfloo-test.label-spec';

// The run's image, which the test script has pulled before any spec runs
const IMAGE = imageFrom(readFileSync(POSTGRES_DOCKERFILE, 'utf8'));

// Docker is there wherever the run started its PostgreSQL
describePostgres('a container labelled apart from the test runs', () => {
  test("is started and listed by its own label, kept by a test run's sweep, and removed by it", async () => {
    const name = randomUUID();
    onTestFinished(() => {
      removeRunContainers(name, LABEL);
    });
    await startPostgres(IMAGE, name, undefined, LABEL);
    const [started] = labelledContainers(LABEL).filter(({ value }) => value === name);

    sweepLeftovers(hostname());

    expect({
      started: started?.value,
      afterSweep: labelledContainers(LABEL).some(({ value }) => value === name),
      asARun: labelledContainers(RUN_LABEL).some(({ id }) => id === started?.id),
      removed: removeRunContainers(name, LABEL),
      afterRemoval: labelledContainers(LABEL).some(({ value }) => value === name)
    }).toEqual({
      started: name,
      afterSweep: true,
      asARun: false,
      removed: true,
      afterRemoval: false
    });
  });
});

describePostgres('a container started without certificates', () => {
  test('allows 300 connections, as the specs open many at a time', async () => {
    const name = randomUUID();
    onTestFinished(() => {
      removeRunContainers(name, LABEL);
    });
    const server = await startPostgres(IMAGE, name, undefined, LABEL);
    await waitUntilReady(server, () => hasStopped(name, LABEL));
    const client = new Client({ ...server, database: 'postgres' });
    await client.connect();

    const { rows } = await client.query('SHOW max_connections');
    await client.end();

    expect(rows).toEqual([{ max_connections: '300' }]);
  });
});

// The names of a container's volumes, as Docker inspects them
function volumesOf(id: string): string[] {
  const inspected = Bun.spawnSync([
    'docker',
    'inspect',
    '--format',
    '{{range .Mounts}}{{.Name}} {{end}}',
    id
  ]);
  return inspected.stdout.toString().trim().split(' ').filter(Boolean);
}

// Those of the volumes given that Docker still holds
function stillHeld(volumes: readonly string[]): string[] {
  const held = Bun.spawnSync(['docker', 'volume', 'ls', '--quiet']).stdout.toString().split('\n');
  return volumes.filter((volume) => held.includes(volume));
}

describePostgres('a removed container', () => {
  test('takes its data volume with it', async () => {
    const name = randomUUID();
    onTestFinished(() => {
      removeRunContainers(name, LABEL);
    });
    await startPostgres(IMAGE, name, undefined, LABEL);
    const [started] = labelledContainers(LABEL).filter(({ value }) => value === name);
    const volumes = volumesOf(started?.id ?? '');

    removeRunContainers(name, LABEL);

    expect({ had: volumes.length, left: stillHeld(volumes) }).toEqual({ had: 1, left: [] });
  });
});

// An image name Docker refuses at once, uppercase, so the pull fails without the network
const INVALID = 'BFLOO_NOT_AN_IMAGE:x';

describePostgres('hasImage and a quiet pullImage', () => {
  test.each([
    { image: "the run's image, pulled", given: IMAGE, has: true },
    { image: 'an image Docker refuses', given: INVALID, has: false }
  ])('says whether Docker has $image', ({ given, has }) => {
    expect(hasImage(given)).toBe(has);
  });

  test('fails quietly with what Docker said', async () => {
    expect(await pullImage(INVALID, true).catch((error: unknown) => error)).toEqual(
      new Error(
        `docker pull ${INVALID} failed, or took more than five minutes: check the network, then ` +
          'try again. Docker said: invalid reference format: repository name ' +
          '(library/BFLOO_NOT_AN_IMAGE) must be lowercase'
      )
    );
  });
});
