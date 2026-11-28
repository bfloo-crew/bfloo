// Which transaction pooler an address is, when it is one bfloo recognises (as of 2026-11-28): the
// hint of a failed migrate command that the team's tool may need a direct address

import { POOLER_ADDRESSES } from './constants.ts';

/** A transaction pooler bfloo recognises by its address: Neon's pooled host, or Supabase's. */
export type PoolerName = 'neon' | 'supabase';

/**
 * Tells which transaction pooler an address is, from the host and the port alone (nothing is
 * connected to). Only the two shapes of `POOLER_ADDRESSES` count: a host that merely looks like one
 * (`neon.tech.example.com`, `pooler.supabase.com` with nothing before it, `-pooler` in a label
 * other than the first) is none, a host's case and one trailing dot are ignored, an IP address is
 * never one, and Supabase's session pooler (port 5432) is not a transaction pooler. A self-hosted
 * PgBouncer or any other pooler is not recognised: no host name says it.
 *
 * @param address - Where the server is: its host (a name or an address, as written) and its port.
 * @returns The pooler it is; `undefined` when it is none bfloo recognises.
 */
export function poolerOf(address: { host: string; port: number }): PoolerName | undefined {
  // 1. The host as a name: lower case, without one trailing dot
  const host = address.host.toLowerCase().replace(/\.$/, '');

  // 2. Neon's: a label before `.neon.tech`, the first, that ends with `-pooler` after a name
  const neon = POOLER_ADDRESSES.neon;
  if (host.endsWith(neon.suffix)) {
    const first = host.slice(0, host.length - neon.suffix.length).split('.')[0] ?? '';
    return first.length > neon.label.length && first.endsWith(neon.label) ? 'neon' : undefined;
  }

  // 3. Supabase's, on its transaction port only, with a name before the suffix
  const supabase = POOLER_ADDRESSES.supabase;
  if (
    host.endsWith(supabase.suffix) &&
    host.length > supabase.suffix.length &&
    address.port === supabase.port
  ) {
    return 'supabase';
  }
  return undefined;
}
