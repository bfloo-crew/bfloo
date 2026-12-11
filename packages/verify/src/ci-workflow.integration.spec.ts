// The real checks of a pull request (.github/workflows/ci.yml) held to their rules: `Checks`
// gathers every other job. Also what the jobs run, against the code they run: between them, every
// check of verify once, and the parts of the tests over every major the harness knows, the primary
// major's in its two lanes, each part given to the harness by its two variables. The rules'
// examples are in ci-workflow.unit.spec.ts

import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';

import {
  LANE_VARIABLE,
  POSTGRES_MAJORS,
  PRIMARY_MAJOR,
  VERSIONS_VARIABLE
} from '@bfloo/test-harness';

import { CHECKS } from './checklist.ts';
import { ciWorkflowProblems } from './ci-workflow.ts';
import { ROOT } from './test/checks.ts';
import { isString, jobsOf, listOf, recordOf, stepsOf } from './workflow-parts.ts';

// What the workflow parses to
const PARSED: unknown = Bun.YAML.parse(
  await Bun.file(join(ROOT, '.github', 'workflows', 'ci.yml')).text()
);

// A job of the workflow by its id, as a mapping
function jobNamed(id: string): Record<string, unknown> {
  return jobsOf(PARSED).find(([jobId]) => jobId === id)?.[1] ?? {};
}

// The checks of verify a job's steps name, from each `bun run verify <checks>` line
function verifiedBy(id: string): string[] {
  return stepsOf(jobNamed(id))
    .map((step) => step.run)
    .filter(isString)
    .flatMap((run) => [...run.matchAll(/^bun run verify((?: [a-z]+)*)$/gm)])
    .flatMap(([, names = '']) => names.split(' ').filter((name) => name !== ''));
}

// The Tests jobs' parts: each `include` entry of the matrix
const PARTS = listOf(recordOf(recordOf(jobNamed('tests').strategy).matrix).include).map(recordOf);

// The parts a major's tests take, as `<major> <lane>`: the primary major's two lanes apart, any
// other major's pass whole
function partsOf(major: number): string[] {
  return major === PRIMARY_MAJOR ? [`${major} quick`, `${major} container`] : [`${major} both`];
}

describe('.github/workflows/ci.yml', () => {
  test('follows the rules of the checks', () => {
    expect(ciWorkflowProblems(PARSED)).toEqual([]);
  });

  test("runs every check of verify once between the Code and Tests jobs, the Bun version's aside", () => {
    const named = [...verifiedBy('code'), ...verifiedBy('tests')].toSorted();
    const checks = CHECKS.map(({ name }) => name)
      .filter((name) => name !== 'bun')
      .toSorted();

    expect(named).toEqual(checks);
  });

  test("runs a part for each major the harness knows, and the primary major's in its two lanes", () => {
    const parts = PARTS.map(
      ({ versions, lane }) => `${String(versions)} ${String(lane ?? 'both')}`
    );

    expect(parts.toSorted()).toEqual(POSTGRES_MAJORS.flatMap(partsOf).toSorted());
  });

  test('gives each part to the harness by its two variables', () => {
    expect(recordOf(jobNamed('tests').env)).toEqual({
      [VERSIONS_VARIABLE]: '${{ matrix.versions }}',
      [LANE_VARIABLE]: '${{ matrix.lane }}'
    });
  });
});
