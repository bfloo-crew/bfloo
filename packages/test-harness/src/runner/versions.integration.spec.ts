// What the test script's plan finds on disk about the majors: the spec files that hold a suite for
// every major, among those a run selects

import { describe, expect, test } from 'bun:test';

import { project } from '../test/project.fixtures.ts';
import { findEverySpecs } from './versions.ts';

// The helper's name, written in two pieces: the test script reads a spec file's text loosely, so a
// spec that held it and the option's text whole would be given a pass on every major
const HELPER = 'describe' + 'Postgres';

// The option that declares a suite for every major, written in two pieces for the same reason
const EVERY = "versions: 'ev" + "ery'";

// A spec file's text that declares a suite for every major
const withEvery = `import { ${HELPER} } from '@bfloo/test-harness';\n${HELPER}('a', () => {}, { ${EVERY} });\n`;

// A spec file's text that declares a plain suite
const plain = `import { ${HELPER} } from '@bfloo/test-harness';\n${HELPER}('a', () => {});\n`;

describe('findEverySpecs', () => {
  test('picks the files that hold a suite for every major, in the order given, and no other', () => {
    const folder = project({
      'src/a.integration.spec.ts': plain,
      'src/b.integration.spec.ts': withEvery,
      'src/c.unit.spec.ts': 'test("x", () => {});\n',
      'src/d.integration.spec.ts': withEvery
    });

    expect(
      findEverySpecs(folder, [
        'src/d.integration.spec.ts',
        'src/c.unit.spec.ts',
        'src/b.integration.spec.ts',
        'src/a.integration.spec.ts'
      ])
    ).toEqual(['src/d.integration.spec.ts', 'src/b.integration.spec.ts']);
  });

  test('looks only at the files it is given, so a file the filters left out is not picked', () => {
    const folder = project({
      'src/a.integration.spec.ts': withEvery,
      'src/b.integration.spec.ts': withEvery
    });

    expect(findEverySpecs(folder, ['src/b.integration.spec.ts'])).toEqual([
      'src/b.integration.spec.ts'
    ]);
  });

  test('finds none among no files', () => {
    expect(findEverySpecs(project({}), [])).toEqual([]);
  });
});
