// `releaseRef`: the ref a version of the CLI reads its files at, which is `main` for a development
// build, exactly one ending in `-dev`, and the release's own tag for any other version

import { describe, expect, test } from 'bun:test';

import { releaseRef } from './release-ref.ts';

describe('releaseRef', () => {
  test('is main for the development build', () => {
    expect(releaseRef('0.0.0-dev')).toBe('main');
  });

  test('is the tag of a release', () => {
    expect(releaseRef('0.1.0')).toBe('v0.1.0');
  });

  test('is the tag of a release candidate', () => {
    expect(releaseRef('0.1.0-rc.2')).toBe('v0.1.0-rc.2');
  });

  test('is the version’s own tag when a dev suffix is followed by a number', () => {
    expect(releaseRef('0.1.0-dev.1')).toBe('v0.1.0-dev.1');
  });

  test('is the version’s own tag when the suffix only starts with dev', () => {
    expect(releaseRef('0.1.0-develop')).toBe('v0.1.0-develop');
  });

  test('is main for any version that ends in exactly -dev', () => {
    expect(releaseRef('0.2.0-dev')).toBe('main');
  });
});
