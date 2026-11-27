// A container labelled apart from the test runs', as a playground's is: started with its own label,
// listed by it, passed over by a test run's sweep, and removed by it, its data volume with it. The
// label is the spec's own, so the developer's real playgrounds are never touched. Then whether
// Docker has an image, and a quiet pull's failure, said with Docker's words

import { expect, onTestFinished, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { Client } from 'pg';

import { imagesFrom, type PostgresMajor, PRIMARY_MAJOR } from '../harness-env.ts';
import { describePostgres } from '../postgres.ts';
import {
  hasImage,
  hasStopped,
  labelledContainers,
  pullImage,
  removeRunContainers,
  requireMajor,
  startPostgres,
  sweepLeftovers,
  waitUntilReady
} from './container.ts';
import { POSTGRES_DOCKERFILE, RUN_LABEL } from './plan.ts';

// A label key of the spec's own, apart from the test runs' and the playgrounds'
const LABEL = 'bfloo-test.label-spec';

// The run's image, which the test script has pulled before any spec runs
const IMAGE = imagesFrom(readFileSync(POSTGRES_DOCKERFILE, 'utf8'))[PRIMARY_MAJOR];

// A major other than the primary, which the server does not run
const OTHER_MAJOR: PostgresMajor = PRIMARY_MAJOR === 17 ? 18 : 17;

// What a failure says: its message, or the failure itself when it is no error
function messageOf(failure: unknown): unknown {
  return failure instanceof Error ? failure.message : failure;
}

// Docker is there wherever the run started its PostgreSQL
describePostgres('a container labelled apart from the test runs', () => {
  test("is started and listed by its own label, kept by a test run's sweep, and removed by it", async () => {
    const name = randomUUID();
    onTestFinished(() => {
      removeRunContainers(name, LABEL);
    });
    await startPostgres(IMAGE, PRIMARY_MAJOR, name, undefined, LABEL);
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
    const server = await startPostgres(IMAGE, PRIMARY_MAJOR, name, undefined, LABEL);
    await waitUntilReady(server, () => hasStopped(name, LABEL));
    const client = new Client({ ...server, database: 'postgres' });
    await client.connect();

    const { rows } = await client.query('SHOW max_connections');
    await client.end();

    expect(rows).toEqual([{ max_connections: '300' }]);
  });

  test('is accepted for the major it runs and refused for another', async () => {
    const name = randomUUID();
    onTestFinished(() => {
      removeRunContainers(name, LABEL);
    });
    const server = await startPostgres(IMAGE, PRIMARY_MAJOR, name, undefined, LABEL);
    await waitUntilReady(server, () => hasStopped(name, LABEL));

    const accepted = await requireMajor(server, PRIMARY_MAJOR);
    const refused = await requireMajor(server, OTHER_MAJOR).catch(messageOf);

    expect({ accepted, refused }).toEqual({
      accepted: undefined,
      refused: expect.stringContaining(`chosen for PostgreSQL ${OTHER_MAJOR}`)
    });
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
    await startPostgres(IMAGE, PRIMARY_MAJOR, name, undefined, LABEL);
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
    // The tries wait for nothing, so the spec doesn't wait out the real pauses between them
    const failure = await pullImage(INVALID, true, async () => {}).catch((error: unknown) => error);

    expect(failure).toEqual(
      new Error(
        `docker pull ${INVALID} failed, tried 3 times (a try takes five minutes at most): check ` +
          'the network, then try again. Docker said: invalid reference format: repository name ' +
          '(library/BFLOO_NOT_AN_IMAGE) must be lowercase'
      )
    );
  });
});
