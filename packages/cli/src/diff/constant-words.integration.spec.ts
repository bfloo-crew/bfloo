// `constantSides` against PostgreSQL's own text of a float on every supported major: the words a
// `float4` or a `float8` is said as are what the server's `::text` writes, in plain digits or in
// exponent form (as of 2026-12-11)

import { expect, test } from 'bun:test';

import { describePostgres, freshDatabase } from '@bfloo/test-harness';

import type { Normalized } from '../lib/node-tree/types.ts';
import { constantSides } from './constant-words.ts';

// Numbers as text, on both sides of where each type changes to the exponent form: six digits for a
// `float4`, fifteen for a `float8`, and below 0.0001 for both
const VALUES = [
  '0',
  '1',
  '0.1',
  '0.3',
  '4.35',
  '100',
  '99999',
  '100000',
  '123456',
  '999999',
  '1000000',
  '16777216',
  '123456790',
  '1e10',
  '123456789012345',
  '999999999999999',
  '1e15',
  '1e16',
  '1.5e20',
  '0.0001',
  '0.00012345',
  '0.00001',
  '1.5e-5',
  '2.5e-10',
  '-1000000',
  '-0.00001'
];

// A constant of a float type, from the bytes of its value in the order the server writes them
function floatConstant(type: 'float4' | 'float8', value: number): Normalized {
  const size = type === 'float4' ? 4 : 8;
  const view = new DataView(new ArrayBuffer(size));
  if (type === 'float4') view.setFloat32(0, value, true);
  else view.setFloat64(0, value, true);
  const owner = { schema: 'pg_catalog' };
  return {
    type: { kind: 'type', owner, name: type, typeKind: 'base', base: null },
    value: { bytes: [...new Uint8Array(view.buffer)] }
  };
}

// The words a float is said as: the earlier side of a pair with a number that is another, which
// `undefined` when the constant has none
function wordsOf(type: 'float4' | 'float8', value: number): string | undefined {
  const sides = constantSides(floatConstant(type, value), floatConstant(type, 0.5), {
    littleEndian: true,
    text: 'utf8'
  });
  return typeof sides === 'object' ? sides.before : undefined;
}

describePostgres(
  'the words of a float constant',
  () => {
    test('are what the server writes for a float4 and for a float8', async () => {
      const { sql } = await freshDatabase();

      const written = await sql.query<{ value: string; single: string; double: string }>(
        `SELECT v AS value, v::float4::text AS single, v::float8::text AS double
         FROM unnest($1::text[]) AS v`,
        [VALUES]
      );

      expect(
        written.rows.map((row) => ({
          value: row.value,
          single: wordsOf('float4', Math.fround(Number(row.value))),
          double: wordsOf('float8', Number(row.value))
        }))
      ).toEqual(
        written.rows.map((row) => ({ value: row.value, single: row.single, double: row.double }))
      );
    });
  },
  { versions: 'every' }
);
