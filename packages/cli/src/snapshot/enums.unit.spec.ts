// `enumsOf` on hand-built catalog rows: one type per run of rows with the labels in the rows'
// order, a type with no label, the numbers pg may type as strings turned into numbers, and bfloo's
// namespace left out

import { describe, expect, test } from 'bun:test';

import type { EnumRow } from './catalog.ts';
import { enumsOf } from './enums.ts';

// A row of the label `label` of the type `oid` named `name` in `public`, whose array type's oid is
// 1000 above its own
function row(oid: number, name: string, labelOid: number | null, label: string | null): EnumRow {
  return { oid, array_oid: oid + 1000, namespace: 'public', name, label_oid: labelOid, label };
}

describe('enumsOf', () => {
  test('gives no type for no row', () => {
    expect(enumsOf([])).toEqual([]);
  });

  test('groups the rows of a type, in their order, and starts a new type at the next oid', () => {
    const rows = [
      row(1, 'mood', 10, 'sad'),
      row(1, 'mood', 11, 'happy'),
      row(2, 'tone', 20, 'low')
    ];

    expect(enumsOf(rows)).toEqual([
      {
        oid: 1,
        arrayOid: 1001,
        namespace: 'public',
        name: 'mood',
        labels: [
          { oid: 10, label: 'sad' },
          { oid: 11, label: 'happy' }
        ]
      },
      {
        oid: 2,
        arrayOid: 1002,
        namespace: 'public',
        name: 'tone',
        labels: [{ oid: 20, label: 'low' }]
      }
    ]);
  });

  test('keeps a type with no label, as a type with an empty list', () => {
    const rows = [row(1, 'nothing', null, null), row(2, 'mood', 20, 'a')];

    expect(enumsOf(rows).map((found) => [found.name, found.labels.length])).toEqual([
      ['nothing', 0],
      ['mood', 1]
    ]);
  });

  test('turns the numbers pg may type as strings into numbers', () => {
    // The interface types them as numbers, which pg may not give; the assignment is how a test
    // hands over strings without a cast
    const typedAsStrings = Object.assign(row(1, 'mood', 10, 'sad'), {
      oid: '1',
      array_oid: '1001',
      label_oid: '10'
    });

    const [found] = enumsOf([typedAsStrings]);

    expect([found?.oid, found?.arrayOid, found?.labels[0]?.oid]).toEqual([1, 1001, 10]);
  });

  test('leaves out the types of bfloo’s namespace', () => {
    const rows = [
      { ...row(1, 'state', 10, 'a'), namespace: 'bfloo' },
      { ...row(1, 'state', 11, 'b'), namespace: 'bfloo' },
      row(2, 'mood', 20, 'a')
    ];

    expect(enumsOf(rows).map((found) => found.name)).toEqual(['mood']);
  });
});
