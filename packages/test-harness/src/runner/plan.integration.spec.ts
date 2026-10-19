// What the test script's plan finds on disk: the binary specs and the PostgreSQL specs of a
// project, and the PostgreSQL image its Dockerfile pins

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

import { project } from '../test/project.fixtures.ts';
import { findBinarySpecs, findPostgresSpecs, imageFrom, POSTGRES_DOCKERFILE } from './plan.ts';

describe('findBinarySpecs', () => {
  test('lists the binary specs under src/, in order, and nothing else', () => {
    const folder = project({
      'src/z.binary.spec.ts': '',
      'src/commands/a.binary.spec.ts': '',
      'src/a.unit.spec.ts': '',
      'scripts/b.binary.spec.ts': ''
    });

    expect(findBinarySpecs(folder)).toEqual([
      'src/commands/a.binary.spec.ts',
      'src/z.binary.spec.ts'
    ]);
  });
});

// A drift check: a Dependabot update, or a hand, could leave the tag alone and the digest out
describe('postgres.Dockerfile', () => {
  test('pins PostgreSQL 16 by its digest', () => {
    expect(imageFrom(readFileSync(POSTGRES_DOCKERFILE, 'utf8'))).toMatch(
      /^postgres:16-alpine@sha256:[0-9a-f]{64}$/
    );
  });
});

describe('findPostgresSpecs', () => {
  test('lists the test files under src/ that call describePostgres, in order', () => {
    const uses = "describePostgres('database', () => {});\n";
    const folder = project({
      'src/z.integration.spec.ts': uses,
      'src/check/a.integration.spec.ts': uses,
      'src/database.fixtures.ts': uses,
      'src/test/postgres.ts': uses,
      'src/a.unit.spec.ts': "describe('database', () => {});\n",
      'src/shipped.ts': uses,
      'scripts/b.integration.spec.ts': uses
    });

    expect(findPostgresSpecs(folder)).toEqual([
      'src/check/a.integration.spec.ts',
      'src/database.fixtures.ts',
      'src/test/postgres.ts',
      'src/z.integration.spec.ts'
    ]);
  });
});
