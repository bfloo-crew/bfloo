// What the test script's plan finds on disk: the spec files, the binary specs and the PostgreSQL
// specs of a project, and the PostgreSQL images its Dockerfile pins

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

import { imagesFrom } from '../harness-env.ts';
import { project } from '../test/project.fixtures.ts';
import { findBinarySpecs, findPostgresSpecs, findSpecFiles, POSTGRES_DOCKERFILE } from './plan.ts';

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

// A drift check: a Dependabot update, or a hand, could leave the tag alone and the digest out, or
// put a digest under another version's stage
describe('postgres.Dockerfile', () => {
  test('pins PostgreSQL 15, 16, 17 and 18 by their digests, each under its own stage', () => {
    expect(imagesFrom(readFileSync(POSTGRES_DOCKERFILE, 'utf8'))).toEqual({
      15: expect.stringMatching(/^postgres:15-alpine@sha256:[0-9a-f]{64}$/),
      16: expect.stringMatching(/^postgres:16-alpine@sha256:[0-9a-f]{64}$/),
      17: expect.stringMatching(/^postgres:17-alpine@sha256:[0-9a-f]{64}$/),
      18: expect.stringMatching(/^postgres:18-alpine@sha256:[0-9a-f]{64}$/)
    });
  });
});

describe('findSpecFiles', () => {
  test('lists the spec files of every kind under src/, in order, and nothing else', () => {
    const folder = project({
      'src/z.unit.spec.ts': '',
      'src/commands/a.docker.spec.ts': '',
      'src/commands/a.integration.spec.ts': '',
      'src/main.binary.spec.ts': '',
      'src/test/project.fixtures.ts': '',
      'src/shipped.ts': '',
      'node_modules/dep/dep.spec.ts': '',
      'scripts/b.unit.spec.ts': ''
    });

    expect(findSpecFiles(folder)).toEqual([
      'src/commands/a.docker.spec.ts',
      'src/commands/a.integration.spec.ts',
      'src/main.binary.spec.ts',
      'src/z.unit.spec.ts'
    ]);
  });
});

describe('findPostgresSpecs', () => {
  test('lists the test files under src/ that import describePostgres, in order', () => {
    const uses =
      "import { describePostgres } from '@bfloo/test-harness';\n\ndescribePostgres('database', () => {});\n";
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

  test.each([
    {
      case: 'an import across several lines',
      text: "import {\n  describePostgres,\n  freshDatabase\n} from '@bfloo/test-harness';\n",
      found: true
    },
    {
      case: 'an import with other names',
      text: "import { type DatabaseConnection, describePostgres } from './postgres.ts';\n",
      found: true
    },
    {
      case: 'a call with no import',
      text: "describePostgres('database', () => {});\n",
      found: false
    },
    {
      case: 'the name in a string of code under test',
      text: "const code = `\n  import { describePostgres } from 'x';\n  describePostgres('a', () => {});\n`;\n",
      found: false
    },
    {
      // A documented limit (DESCRIBE_POSTGRES_IMPORT): the text is not parsed, so an import in
      // column 0 of a template string counts
      case: 'an import in column 0 of a string of code under test',
      text: "const code = `\nimport { describePostgres } from 'x';\n`;\n",
      found: true
    },
    {
      case: 'the name in a comment',
      text: '// Calls describePostgres(…) for the server.\n',
      found: false
    },
    {
      case: 'an import of another name',
      text: "import { freshDatabase } from '@bfloo/test-harness';\n",
      found: false
    }
  ])('finds a file with $case: $found', ({ text, found }) => {
    const folder = project({ 'src/a.integration.spec.ts': text });

    expect(findPostgresSpecs(folder).length === 1).toBe(found);
  });
});
