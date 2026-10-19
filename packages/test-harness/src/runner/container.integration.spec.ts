// A container labelled apart from the test runs', as a playground's is: started with its own label,
// listed by it, passed over by a test run's sweep, and removed by it. The label is the spec's own,
// so the developer's real playgrounds are never touched

import { expect, onTestFinished, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { hostname } from 'node:os';

import { describePostgres } from '../postgres.ts';
import {
  labelledContainers,
  removeRunContainers,
  startPostgres,
  sweepLeftovers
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
