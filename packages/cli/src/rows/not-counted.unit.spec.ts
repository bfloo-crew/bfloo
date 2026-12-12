// `notCountedOf`: the reason a read that gave no rows has, by what the session answered: a read
// that gave way, each of the three codes that are told apart, and any other failure with the
// server's words, which ends the session when it has no code of the server's

import { describe, expect, test } from 'bun:test';

import { asName, plain } from '@bfloo/words';

import { notCountedByEvaluationOf, notCountedOf, type Unanswered } from './not-counted.ts';

// A failed read, as the session answers one
function failed(code: string | undefined, what = 'the server said no'): Unanswered {
  return { problem: { what: [what], ...(code === undefined ? {} : { code }) }, code };
}

describe('notCountedOf', () => {
  test('says gave_way for a read the watcher cancelled', () => {
    expect(notCountedOf({ gaveWay: true })).toEqual({ reason: 'gave_way', over: false });
  });

  test.each([
    ['55P03', 'locked'],
    ['57014', 'time_limit'],
    ['40001', 'replica_conflict']
  ] as const)(
    'says the failure with code %s is %s, with no words of the server’s',
    (code, reason) => {
      expect(notCountedOf(failed(code))).toEqual({ reason, over: false });
    }
  );

  test('says failed, with the server’s words, for any other code, and goes on', () => {
    const why = notCountedOf(failed('42501', 'permission denied for table orders'));

    expect(why.reason).toBe('failed');
    expect(plain(why.problem ?? [])).toBe('permission denied for table orders');
    expect(why.over).toBe(false);
  });

  test('says failed and over for a failure with no code of the server’s, which the next read meets too', () => {
    const why = notCountedOf(failed(undefined, 'db:5432 closed the connection partway'));

    expect(why.reason).toBe('failed');
    expect(plain(why.problem ?? [])).toBe('db:5432 closed the connection partway');
    expect(why.over).toBe(true);
  });

  test('keeps the words of a failure as the server’s own marked words, not as text', () => {
    const marked = { what: [asName('orders'), ' is locked up'] };

    const why = notCountedOf({ problem: marked, code: '42P01' });

    expect(why.problem).toBe(marked.what);
  });
});

describe('notCountedByEvaluationOf', () => {
  // The server's message of a failure on a row, which quotes the row's value
  const MESSAGE = 'invalid input syntax for type integer: "abc"';

  test('sorts a read that gave way and the three codes it tells apart as notCountedOf does', () => {
    expect(notCountedByEvaluationOf({ gaveWay: true }, 'expression')).toEqual({
      reason: 'gave_way',
      over: false
    });
    expect(notCountedByEvaluationOf(failed('55P03'), 'expression')).toEqual({
      reason: 'locked',
      over: false
    });
    expect(notCountedByEvaluationOf(failed('57014'), 'condition')).toEqual({
      reason: 'time_limit',
      over: false
    });
    expect(notCountedByEvaluationOf(failed('40001'), 'condition')).toEqual({
      reason: 'replica_conflict',
      over: false
    });
  });

  test('says no_read_right for a right the role lacks, such as running a function', () => {
    const why = notCountedByEvaluationOf(failed('42501', MESSAGE), 'expression');

    expect(why.reason).toBe('no_read_right');
    expect(why.over).toBe(false);
    expect(plain(why.problem ?? [])).toBe(
      "the gate's role may not run a function the key uses or read a column it reads"
    );
  });

  test('names the check, not the key, for the right a check lacks (as of 2026-12-12)', () => {
    const why = notCountedByEvaluationOf(failed('42501', MESSAGE), 'check');

    expect(why.reason).toBe('no_read_right');
    expect(plain(why.problem ?? [])).toBe(
      "the gate's role may not run a function the check uses or read a column it reads"
    );
  });

  test('says the check fails on a row, by its SQLSTATE alone, never the server’s message (as of 2026-12-12)', () => {
    const why = notCountedByEvaluationOf(failed('22012', MESSAGE), 'check');

    expect(why.reason).toBe('failed');
    expect(plain(why.problem ?? [])).toBe(
      'the check fails on a row (22012, division by zero): the migration fails on it too'
    );
  });

  test('names the foreign key for the right it lacks, and says it fails on a row (as of 2026-12-12)', () => {
    const lacking = notCountedByEvaluationOf(failed('42501', MESSAGE), 'foreign key');
    const failing = notCountedByEvaluationOf(failed('22012', MESSAGE), 'foreign key');

    expect(lacking.reason).toBe('no_read_right');
    expect(plain(lacking.problem ?? [])).toBe(
      "the gate's role may not run a function the foreign key uses or read a column it reads"
    );
    expect(plain(failing.problem ?? [])).toBe(
      'the foreign key fails on a row (22012, division by zero): the migration fails on it too'
    );
  });

  test('says the connection failed, with no message, for a code that is no SQLSTATE', () => {
    const why = notCountedByEvaluationOf(failed('ECONNRESET', MESSAGE), 'expression');

    expect(why.reason).toBe('failed');
    expect(plain(why.problem ?? [])).toBe('the connection failed (ECONNRESET)');
    expect(why.over).toBe(true);
  });

  test('says the server stopped the count for an object dropped between the check and the scan', () => {
    const why = notCountedByEvaluationOf(failed('42883', MESSAGE), 'expression');

    expect(plain(why.problem ?? [])).toBe(
      'the server stopped the count (42883, undefined function)'
    );
    expect(why.over).toBe(false);
  });

  test('says the expression fails on a row, by its SQLSTATE and its condition’s name, and never the server’s message', () => {
    const why = notCountedByEvaluationOf(failed('22P02', MESSAGE), 'expression');

    expect(why.reason).toBe('failed');
    expect(plain(why.problem ?? [])).toBe(
      "the key's expression fails on a row (22P02, invalid text representation): the migration fails on it too"
    );
    expect(why.over).toBe(false);
  });

  test.each([
    ['expression', "the key's expression fails on a row"],
    ['condition', "the key's condition fails on a row"],
    ['expression or condition', "the key's expression or condition fails on a row"]
  ] as const)('names what the key evaluates: the %s', (evaluating, words) => {
    const why = notCountedByEvaluationOf(failed('22012', MESSAGE), evaluating);

    expect(plain(why.problem ?? [])).toBe(
      `${words} (22012, division by zero): the migration fails on it too`
    );
  });

  test('gives the code alone for a SQLSTATE with no words here, never a message', () => {
    const why = notCountedByEvaluationOf(failed('22P99', MESSAGE), 'expression');

    expect(plain(why.problem ?? [])).toBe(
      "the key's expression fails on a row (22P99): the migration fails on it too"
    );
  });

  test('says the migration fails on a row for what a function raises itself', () => {
    const why = notCountedByEvaluationOf(failed('P0001', 'bad value: secret@x'), 'expression');

    expect(plain(why.problem ?? [])).toBe(
      "the key's expression fails on a row (P0001, raise exception): the migration fails on it too"
    );
  });

  test.each([
    ['53200', 'the server stopped the count (53200, out of memory)'],
    ['57P01', 'the server stopped the count (57P01)'],
    ['08006', 'the server stopped the count (08006)']
  ])('says the server stopped the count, not that a row failed, for %s', (code, words) => {
    const why = notCountedByEvaluationOf(failed(code, MESSAGE), 'expression');

    expect(plain(why.problem ?? [])).toBe(words);
    expect(why.reason).toBe('failed');
  });

  test('keeps the connection’s words, which hold no value, for a failure with no code of the server’s', () => {
    const why = notCountedByEvaluationOf(
      failed(undefined, 'db:5432 closed the connection'),
      'expression'
    );

    expect(plain(why.problem ?? [])).toBe('db:5432 closed the connection');
    expect(why.over).toBe(true);
  });
});
