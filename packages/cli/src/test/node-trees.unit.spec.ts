// `onServer` and `parsedForms` (node-trees.fixtures.ts): an expected value's node trees said as the
// snapshot of each PostgreSQL major keeps them, the string `bfloo review` compares (which holds the
// rewrite for each major: the walk's own form is pinned by hand in snapshot/trees.unit.spec.ts),
// and the forms in a value read as the structures they are

import { describe, expect, test } from 'bun:test';

import { readExpression, treeReaderOf } from '../snapshot/trees.ts';
import { onServer, parsedForms } from './node-trees.fixtures.ts';

// A variable of a node tree as PostgreSQL 16 writes it, with its location cut out as the specs
// pin it
const VAR_16 =
  '{VAR :varno 1 :varattno 2 :vartype 23 :vartypmod -1 :varcollid 0 :varnullingrels (b) ' +
  ':varlevelsup 0 :varnosyn 1 :varattnosyn 2 }';

// The same variable as each major writes it, with its location: 15 has no `:varnullingrels`, and
// 18 adds `:varreturningtype 0`
const VAR_WRITTEN = {
  15: VAR_16.replace(' :varnullingrels (b)', '').replace(' }', ' :location -1}'),
  16: VAR_16.replace(' }', ' :location -1}'),
  17: VAR_16.replace(' }', ' :location -1}'),
  18: VAR_16.replace(' :varlevelsup 0', ' :varlevelsup 0 :varreturningtype 0').replace(
    ' }',
    ' :location -1}'
  )
} as const;

// The majors a spec runs on
const MAJORS = [15, 16, 17, 18] as const;

// What the snapshot of a major keeps of a tree it wrote: the string `bfloo review` compares
function keptBy(major: (typeof MAJORS)[number], written: string): string | undefined {
  return readExpression(written, treeReaderOf(major))?.review;
}

describe('onServer', () => {
  test.each(MAJORS)('gives a node tree as the snapshot of PostgreSQL %d keeps it', (major) => {
    expect(onServer({ major }, VAR_16)).toBe(keptBy(major, VAR_WRITTEN[major]));
  });

  test('keeps the ids and the numbers of the tree, so a spec still pins them', () => {
    const other = VAR_16.replace(':vartype 23', ':vartype 20');

    expect(onServer({ major: 16 }, VAR_16)).not.toBe(onServer({ major: 16 }, other));
  });

  test('changes a string at any depth of an object and an array, and no key', () => {
    const expected = { [VAR_16]: [VAR_16, { inner: VAR_16 }] };
    const kept = keptBy(15, VAR_WRITTEN[15]);

    expect(onServer({ major: 15 }, expected)).toEqual({ [VAR_16]: [kept, { inner: kept }] });
  });

  test('changes a list of nodes, as an index’s expressions are stored', () => {
    const kept = keptBy(16, `(${VAR_WRITTEN[16]} ${VAR_WRITTEN[16]})`);

    expect(onServer({ major: 16 }, `(${VAR_16} ${VAR_16})`)).toBe(kept);
  });

  test('leaves a tree the table of nodes cannot read as it is', () => {
    const unknown = '{AGGREF :aggfnoid 1}';

    expect(onServer({ major: 16 }, unknown)).toBe(unknown);
  });

  test('leaves a number, a boolean, null and a date as they are', () => {
    const date = new Date(0);

    expect(onServer({ major: 18 }, [7, true, null, date])).toEqual([7, true, null, date]);
  });

  test('leaves a matcher working, so the value still stands for any number', () => {
    expect<unknown>({ oid: 71230, tree: keptBy(18, VAR_WRITTEN[18]) }).toEqual(
      onServer({ major: 18 }, { oid: expect.any(Number), tree: VAR_16 })
    );
  });

  test('leaves a string without a node tree as it is', () => {
    expect(onServer({ major: 15 }, 'CHECK ((a > 0))')).toBe('CHECK ((a > 0))');
  });

  test('does not change the value it is given', () => {
    const expected = { text: VAR_16 };

    onServer({ major: 15 }, expected);

    expect(expected).toEqual({ text: VAR_16 });
  });
});

// The review form of a node a spec writes by hand: a constant of the type 25
const FORM = '{"tag":"CONST","fields":{"consttype":25}}';

describe('parsedForms', () => {
  test('gives the structure of a string that is a form', () => {
    expect(parsedForms(FORM)).toEqual({ tag: 'CONST', fields: { consttype: 25 } });
  });

  test('gives the structure of a list of forms', () => {
    expect(parsedForms(`[${FORM}]`)).toEqual([{ tag: 'CONST', fields: { consttype: 25 } }]);
  });

  test('gives the array of the parts of a string joined by a bar, the forms parsed', () => {
    expect(parsedForms(`${FORM} | null`)).toEqual([
      { tag: 'CONST', fields: { consttype: 25 } },
      'null'
    ]);
  });

  test('gives a string without a form as it is, a bar in it or not', () => {
    expect([parsedForms('null | an index'), parsedForms('CHECK ((a > 0))')]).toEqual([
      'null | an index',
      'CHECK ((a > 0))'
    ]);
  });

  test('gives the text of a tree that could not be read as it is', () => {
    expect(parsedForms('{AGGREF :aggfnoid 1 }')).toBe('{AGGREF :aggfnoid 1 }');
  });

  test('parses at any depth of an object and an array, and leaves a matcher and a number as they are', () => {
    const value = { forms: [FORM, { inner: FORM }], oid: expect.any(Number), count: 3 };

    expect<unknown>({
      forms: [
        { tag: 'CONST', fields: { consttype: 25 } },
        { inner: { tag: 'CONST', fields: { consttype: 25 } } }
      ],
      oid: 7,
      count: 3
    }).toEqual(parsedForms(value));
  });

  test('lets a form that holds a number a run decides be matched by its structure', () => {
    const received = parsedForms(`{"tag":"CONST","fields":{"consttype":71230}} | null`);

    expect<unknown>(received).toEqual([
      { tag: 'CONST', fields: { consttype: expect.any(Number) } },
      'null'
    ]);
  });
});
