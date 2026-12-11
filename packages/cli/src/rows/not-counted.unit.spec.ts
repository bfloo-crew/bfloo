// `notCountedOf`: the reason a read that gave no rows has, by what the session answered: a read
// that gave way, each of the three codes that are told apart, and any other failure with the
// server's words, which ends the session when it has no code of the server's

import { describe, expect, test } from 'bun:test';

import { asName, plain } from '@bfloo/words';

import { notCountedOf, type Unanswered } from './not-counted.ts';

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
