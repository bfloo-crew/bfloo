// When a run of verify is recorded: a whole pass outside CI, in a tree that was clean at the same
// commit and tree at both ends, and no other run, with the reason said for each that is not

import { describe, expect, test } from 'bun:test';

import { type TreeLook, whyNotRecorded } from './verified-trees.ts';

// A tree at a commit, clean unless said
const look = (head: string, clean = true, tree = `tree-of-${head}`): TreeLook => ({
  head,
  tree,
  clean
});

// The check names of a run that named none
const NO_NAMES: string[] = [];

// The run that is recorded, which each test changes one thing of
const RECORDED = {
  passed: true,
  names: NO_NAMES,
  ci: false,
  before: look('a'),
  after: look('a')
};

describe('whyNotRecorded', () => {
  test('records a whole pass, outside CI, of a clean tree that stayed one commit', () => {
    expect(whyNotRecorded(RECORDED)).toBeUndefined();
  });

  test.each([
    ['a failure or a stop', { passed: false }],
    ['check names', { names: ['types'] }],
    ['CI', { ci: true }],
    ['a tree dirty at the start', { before: look('a', false) }],
    ['a tree dirty at the end', { after: look('a', false) }],
    ['a commit made during the run', { after: look('b') }],
    ['the same commit with another tree at the end', { after: look('a', true, 'other') }],
    ['a start git could not look at', { before: undefined }],
    ['an end git could not look at', { after: undefined }]
  ])('records nothing for %s', (_name, change) => {
    expect(whyNotRecorded({ ...RECORDED, ...change })).toEqual(expect.any(String));
  });
});
