// `poolerOf`: the two transaction poolers bfloo recognises by address, Neon's pooled host and
// Supabase's pooler on its transaction port, and everything that only looks like one, and the
// host and port an address as written gives it through the run's settings

import { describe, expect, test } from 'bun:test';

import { poolerOf } from './pooler-address.ts';
import { throwawayOf } from './repository.ts';

// What `poolerOf` says of an address as a person writes it in BFLOO_REPLAY_DATABASE_URL, through
// the settings the run makes of it (`throwawayOf`), so what is held is the host and port the
// settings give, as typed or by default
function poolerOfUrl(url: string) {
  const made = throwawayOf({ BFLOO_REPLAY_DATABASE_URL: url }, '/work');
  if (!('settings' in made)) {
    throw new Error(`The address was not usable: ${url}`);
  }
  return poolerOf(made.settings);
}

describe('poolerOf, on an address as it is written', () => {
  test("recognises Neon's pooled host with the port left out, in capitals, and with a trailing dot", () => {
    const tail = '/db?sslmode=verify-full';

    expect(poolerOfUrl(`postgresql://u@ep-a-pooler.us-east-2.aws.neon.tech${tail}`)).toBe('neon');
    expect(poolerOfUrl(`postgresql://u@EP-A-POOLER.US-EAST-2.AWS.NEON.TECH:5432${tail}`)).toBe(
      'neon'
    );
    expect(poolerOfUrl(`postgresql://u@ep-a-pooler.us-east-2.aws.neon.tech.${tail}`)).toBe('neon');
  });

  test("recognises Supabase's pooler on 6543, and not on 5432 or with the port left out", () => {
    const host = 'aws-0-us-east-1.pooler.supabase.com';
    const tail = '/postgres?sslmode=verify-full';

    expect(poolerOfUrl(`postgresql://u@${host}:6543${tail}`)).toBe('supabase');
    expect(poolerOfUrl(`postgresql://u@${host}:5432${tail}`)).toBe(undefined);
    expect(poolerOfUrl(`postgresql://u@${host}${tail}`)).toBe(undefined);
  });

  test('refuses an address that names its host in a parameter or names several hosts, so none is mistaken', () => {
    const refused = (url: string) =>
      'problem' in throwawayOf({ BFLOO_REPLAY_DATABASE_URL: url }, '/work');

    expect(
      refused(
        'postgresql://u@x.neon.tech/db?host=ep-a-pooler.us-east-2.aws.neon.tech&sslmode=verify-full'
      )
    ).toBe(true);
    expect(
      refused('postgresql://u@h1,ep-a-pooler.us-east-2.aws.neon.tech/db?sslmode=verify-full')
    ).toBe(true);
  });
});

describe('poolerOf', () => {
  test("recognises Neon's pooled host, whose first label ends with -pooler, on any port", () => {
    expect(
      poolerOf({ host: 'ep-cool-darkness-123456-pooler.us-east-2.aws.neon.tech', port: 5432 })
    ).toBe('neon');
    expect(poolerOf({ host: 'ep-a-pooler.c-3.eu-central-1.aws.neon.tech', port: 6432 })).toBe(
      'neon'
    );
  });

  test("does not take Neon's direct host, nor -pooler in a label other than the first", () => {
    expect(poolerOf({ host: 'ep-cool-darkness-123456.us-east-2.aws.neon.tech', port: 5432 })).toBe(
      undefined
    );
    expect(poolerOf({ host: 'ep-a.pooler.neon.tech', port: 5432 })).toBe(undefined);
    expect(poolerOf({ host: 'ep-a.us-east-2-pooler.aws.neon.tech', port: 5432 })).toBe(undefined);
  });

  test('does not take a host that only looks like Neon', () => {
    expect(poolerOf({ host: 'ep-a-pooler.neon.tech.example.com', port: 5432 })).toBe(undefined);
    expect(poolerOf({ host: 'ep-a-pooler.neonxtech', port: 5432 })).toBe(undefined);
    expect(poolerOf({ host: 'ep-a-pooler.myneon.tech', port: 5432 })).toBe(undefined);
    expect(poolerOf({ host: '-pooler.neon.tech', port: 5432 })).toBe(undefined);
    expect(poolerOf({ host: 'neon.tech', port: 5432 })).toBe(undefined);
    expect(poolerOf({ host: 'pooler.neon.tech', port: 5432 })).toBe(undefined);
  });

  test("recognises Supabase's pooler on port 6543, and not its session pooler on 5432", () => {
    expect(poolerOf({ host: 'aws-0-us-east-1.pooler.supabase.com', port: 6543 })).toBe('supabase');
    expect(poolerOf({ host: 'aws-0-us-east-1.pooler.supabase.com', port: 5432 })).toBe(undefined);
    expect(poolerOf({ host: 'aws-0-us-east-1.pooler.supabase.com', port: 6544 })).toBe(undefined);
  });

  test('does not take a host that only looks like Supabase', () => {
    expect(poolerOf({ host: 'aws-0-us-east-1.pooler.supabase.com.example.com', port: 6543 })).toBe(
      undefined
    );
    // Supabase's dedicated pooler (Pro plan and above) is a transaction pooler too, on this host,
    // but it is not recognised (as of 2026-11-28): the choice is the manual's to say, not an
    // oversight (`review.md`, "A migrate command that fails")
    expect(poolerOf({ host: 'db.abcdefgh.supabase.co', port: 6543 })).toBe(undefined);
    expect(poolerOf({ host: 'xpooler.supabase.com', port: 6543 })).toBe(undefined);
    expect(poolerOf({ host: 'pooler.supabase.com', port: 6543 })).toBe(undefined);
    expect(poolerOf({ host: '.pooler.supabase.com', port: 6543 })).toBe(undefined);
  });

  test('ignores the case of the host and one trailing dot', () => {
    expect(poolerOf({ host: 'EP-A-POOLER.US-EAST-2.AWS.NEON.TECH', port: 5432 })).toBe('neon');
    expect(poolerOf({ host: 'ep-a-pooler.us-east-2.aws.neon.tech.', port: 5432 })).toBe('neon');
    expect(poolerOf({ host: 'AWS-0-US-EAST-1.POOLER.SUPABASE.COM', port: 6543 })).toBe('supabase');
  });

  test('never takes an IP address, a local host or a host that is empty', () => {
    expect(poolerOf({ host: '127.0.0.1', port: 6543 })).toBe(undefined);
    expect(poolerOf({ host: '::1', port: 6543 })).toBe(undefined);
    expect(poolerOf({ host: '54.12.0.9', port: 5432 })).toBe(undefined);
    expect(poolerOf({ host: 'localhost', port: 6543 })).toBe(undefined);
    expect(poolerOf({ host: '', port: 6543 })).toBe(undefined);
  });
});
