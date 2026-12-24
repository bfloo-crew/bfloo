// An error's code and a file's reason: `errorCode` reading the code from anything thrown, `reason`
// saying the system's codes for a file in words, and `conditionOf` the condition of a SQLSTATE

import { describe, expect, test } from 'bun:test';

import { conditionOf, errorCode, reason } from './error-code.ts';

describe('errorCode', () => {
  test('reads the code of an error that carries one', () => {
    const error = Object.assign(new Error('no such file'), { code: 'ENOENT' });

    expect(errorCode(error)).toBe('ENOENT');
  });

  test('reads the code of a plain object, as libraries throw them', () => {
    expect(errorCode({ code: '28P01' })).toBe('28P01');
  });

  test('has no code for an error without one', () => {
    expect(errorCode(new Error('plain'))).toBeUndefined();
  });

  test('has no code when the code is not text', () => {
    expect(errorCode({ code: 28 })).toBeUndefined();
  });

  test.each([undefined, null, 'ENOENT', 42])('has no code for %p, which is no object', (thrown) => {
    expect(errorCode(thrown)).toBeUndefined();
  });
});

describe('reason', () => {
  test.each([
    ['EACCES', 'permission denied'],
    ['EPERM', 'permission denied'],
    ['ELOOP', 'a symbolic link points back at itself'],
    ['EISDIR', 'it is a folder'],
    ['ENOTDIR', 'part of the path is a file, not a folder'],
    ['ENOSPC', 'the disk is full'],
    ['EROFS', 'the disk is read-only'],
    ['EEXIST', 'something is there already'],
    ['ENOENT', 'nothing is at that path'],
    ['EBADF', 'no such stream is open']
  ])('says %s in words', (code, words) => {
    expect(reason(code)).toBe(words);
  });

  test('gives the code itself when it has no words here', () => {
    expect(reason('EMFILE')).toBe('EMFILE');
  });
});

describe('conditionOf', () => {
  test.each([
    ['22P02', 'invalid text representation'],
    ['22012', 'division by zero'],
    ['22003', 'numeric value out of range'],
    ['P0001', 'raise exception']
  ])('says %s in words', (code, words) => {
    expect(conditionOf(code)).toBe(words);
  });

  test('has no words for a code it does not know', () => {
    expect(conditionOf('XX000')).toBeUndefined();
  });
});
