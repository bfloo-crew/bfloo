// `leftOutWhy`: the decision of which table a snapshot leaves out and why, every branch and the
// order of the three reasons

import { describe, expect, test } from 'bun:test';

import { leftOutWhy } from './left-out.ts';

describe('leftOutWhy', () => {
  test('leaves out the bfloo namespace, whatever the table is called', () => {
    expect(leftOutWhy('bfloo', 'reviews', null)).toEqual({ why: 'bfloo' });
    expect(leftOutWhy('bfloo', 'users', null)).toEqual({ why: 'bfloo' });
  });

  test('leaves out a table an extension created, naming the extension', () => {
    expect(leftOutWhy('public', 'spatial_ref_sys', 'postgis')).toEqual({
      why: 'extension',
      extension: 'postgis'
    });
  });

  test('leaves out a bookkeeping name in any schema, naming the tool', () => {
    expect(leftOutWhy('public', 'schema_migrations', null)).toEqual({
      why: 'bookkeeping',
      tool: 'Rails, golang-migrate, dbmate and Ecto'
    });
    expect(leftOutWhy('app', 'schema_migrations', null)).toEqual({
      why: 'bookkeeping',
      tool: 'Rails, golang-migrate, dbmate and Ecto'
    });
    expect(leftOutWhy('public', 'ar_internal_metadata', null)).toEqual({
      why: 'bookkeeping',
      tool: 'Rails'
    });
    expect(leftOutWhy('foo', '_prisma_migrations', null)).toEqual({
      why: 'bookkeeping',
      tool: 'Prisma'
    });
    expect(leftOutWhy('myorm', '__drizzle_migrations', null)).toEqual({
      why: 'bookkeeping',
      tool: 'Drizzle'
    });
  });

  test('matches a bookkeeping name exactly, in its case', () => {
    expect(leftOutWhy('public', 'SequelizeMeta', null)).toEqual({
      why: 'bookkeeping',
      tool: 'Sequelize'
    });
    expect(leftOutWhy('public', 'sequelizemeta', null)).toBeNull();
    expect(leftOutWhy('public', 'schema_migrations_backup', null)).toBeNull();
    expect(leftOutWhy('public', 'migrations', null)).toBeNull();
  });

  test('keeps a table no reason matches', () => {
    expect(leftOutWhy('public', 'users', null)).toBeNull();
  });

  test('gives bfloo precedence over an extension and over a bookkeeping name', () => {
    expect(leftOutWhy('bfloo', 'users', 'pg_trgm')).toEqual({ why: 'bfloo' });
    expect(leftOutWhy('bfloo', 'schema_migrations', null)).toEqual({ why: 'bfloo' });
  });

  test('gives an extension precedence over a bookkeeping name', () => {
    expect(leftOutWhy('public', 'schema_migrations', 'pg_trgm')).toEqual({
      why: 'extension',
      extension: 'pg_trgm'
    });
  });
});
