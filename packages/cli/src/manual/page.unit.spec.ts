// `manualFolder` and `manualPage`: the address of the manual's folder and of one of its pages on
// GitHub, at the tag of a release and on `main` for a development build, with and without an anchor

import { describe, expect, test } from 'bun:test';

import { manualFolder, manualPage } from './page.ts';

// The address every link of the manual starts with, up to the ref
const BLOB = 'https://github.com/bfloo-crew/bfloo/blob';

describe('manualFolder', () => {
  test('is the manual’s folder at the tag of a release, with its closing slash', () => {
    expect(manualFolder('0.1.0')).toBe(`${BLOB}/v0.1.0/manual/cli/`);
  });

  test('is the manual’s folder at the tag of a release candidate', () => {
    expect(manualFolder('0.1.0-rc.2')).toBe(`${BLOB}/v0.1.0-rc.2/manual/cli/`);
  });

  test('is the manual’s folder on main for a development build', () => {
    expect(manualFolder('0.0.0-dev')).toBe(`${BLOB}/main/manual/cli/`);
  });
});

describe('manualPage', () => {
  test('is a page at the tag of a release', () => {
    expect(manualPage('0.1.0', 'config.md')).toBe(`${BLOB}/v0.1.0/manual/cli/config.md`);
  });

  test('is a page on main for a development build', () => {
    expect(manualPage('0.0.0-dev', 'config.md')).toBe(`${BLOB}/main/manual/cli/config.md`);
  });

  test('ends with the anchor after a hash at a release', () => {
    expect(manualPage('0.1.0', 'findings.md', 'column-dropped')).toBe(
      `${BLOB}/v0.1.0/manual/cli/findings.md#column-dropped`
    );
  });

  test('ends with the anchor after a hash in a development build', () => {
    expect(manualPage('0.0.0-dev', 'findings.md', 'column-dropped')).toBe(
      `${BLOB}/main/manual/cli/findings.md#column-dropped`
    );
  });
});
