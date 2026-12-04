// `nearest`: the known word a mistyped one meant, and the words too far from any to mean one

import { describe, expect, test } from 'bun:test';

import { nearest } from './nearest.ts';

describe('nearest', () => {
  test.each([
    { word: 'enviroments', known: ['databases', 'environments'], meant: 'environments' },
    { word: 'mian', known: ['main', 'analytics'], meant: 'main' },
    { word: 'Databases', known: ['databases'], meant: 'databases' },
    { word: 'conections', known: ['env_files', 'connections'], meant: 'connections' }
  ])('takes $word for $meant', ({ word, known, meant }) => {
    expect(nearest(word, known)).toBe(meant);
  });

  test('counts two swapped letters as one edit, whatever the order of the known words', () => {
    expect(nearest('pnig', ['init', 'ping'])).toBe('ping');
    expect(nearest('pnig', ['ping', 'init'])).toBe('ping');
  });

  test.each([
    { word: 'production', known: ['local'], why: 'far from every known word' },
    { word: 'x', known: ['main'], why: 'shorter than the edits it would take' },
    { word: 'ab', known: ['cd'], why: 'as many edits away as it has letters' },
    { word: 'anything', known: [], why: 'with nothing known' }
  ])('finds nothing for $word, $why', ({ word, known }) => {
    expect(nearest(word, known)).toBe(undefined);
  });

  test('prefers the first of words equally close', () => {
    expect(nearest('fole', ['fold', 'file', 'role'])).toBe('fold');
  });

  test('prefers a closer word listed later', () => {
    expect(nearest('fil', ['filed', 'file'])).toBe('file');
  });
});
