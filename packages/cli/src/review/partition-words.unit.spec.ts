// `partitionsPhrase`, `partitionPieces` and `partitionNames`: how many partitions, and which by
// name, at most three, with the rest counted

import { describe, expect, test } from 'bun:test';

import { tableCode, tableText } from './names.ts';
import { partitionNames, partitionPieces, partitionsPhrase } from './partition-words.ts';
import { at } from './review.fixtures.ts';

// Tables `p1` to `p<count>`, in `public`
function tables(count: number) {
  return Array.from({ length: count }, (_, index) => at(`p${index + 1}`));
}

describe('partitionsPhrase', () => {
  test('says the singular for one and the plural for any other count', () => {
    expect(partitionsPhrase(1)).toBe('1 partition');
    expect(partitionsPhrase(6)).toBe('6 partitions');
  });
});

describe('partitionNames', () => {
  test('names one partition, two joined by and, three as a list', () => {
    expect(partitionNames(tables(1), tableText)).toBe('p1');
    expect(partitionNames(tables(2), tableText)).toBe('p1 and p2');
    expect(partitionNames(tables(3), tableText)).toBe('p1, p2 and p3');
  });

  test('names three and counts the rest for four or more', () => {
    expect(partitionNames(tables(4), tableText)).toBe('p1, p2, p3 and 1 more');
    expect(partitionNames(tables(7), tableText)).toBe('p1, p2, p3 and 4 more');
  });

  test('keeps the schema of a partition outside public', () => {
    expect(partitionNames([at('a'), at('b', 'archive')], tableText)).toBe('a and archive.b');
    expect(partitionNames([at('b', 'archive')], tableCode)).toBe('`archive.b`');
  });

  test('says nothing for no partitions', () => {
    expect(partitionNames([], tableText)).toBe('');
  });
});

describe('partitionPieces', () => {
  test('gives each name as the caller shows it, with plain text between', () => {
    expect(partitionPieces(tables(4), (table) => ({ name: table.name }))).toEqual([
      { name: 'p1' },
      ', ',
      { name: 'p2' },
      ', ',
      { name: 'p3' },
      ' and 1 more'
    ]);
  });
});
