// How the server writes a number in memory, read from a constant it stored itself: the bytes of a
// constant (a machine word, a length, an array's header) mean nothing without it

import type { Client } from 'pg';

import { parseNodeTree } from '../lib/node-tree/parse.ts';
import type { NodeValue } from '../lib/node-tree/types.ts';
import { BYTE_ORDER, type ByteOrderRow } from './catalog.ts';
import { BYTE_ORDER_PROBE } from './constants.ts';
import type { ByteOrder } from './types.ts';

// The bytes of the datum of each constant in a tree whose type is the probe's and whose datum is
// as long as the probe's, in the order the tree holds them
function probeDatums(value: NodeValue): (readonly number[])[] {
  switch (value.kind) {
    case 'node': {
      const type = value.fields.get('consttype');
      const datum = value.fields.get('constvalue');
      const here =
        value.tag === 'CONST' &&
        type?.kind === 'token' &&
        type.text === String(BYTE_ORDER_PROBE.type) &&
        datum?.kind === 'datum' &&
        datum.bytes.length === BYTE_ORDER_PROBE.length
          ? [datum.bytes]
          : [];
      return [...here, ...[...value.fields.values()].flatMap(probeDatums)];
    }
    case 'list':
      return value.items.flatMap(probeDatums);
    default:
      return [];
  }
}

// Whether the first bytes of a datum are a header's
function startsWith(bytes: readonly number[], header: readonly number[]): boolean {
  return header.every((byte, index) => bytes[index] === byte);
}

/**
 * Tells the byte order a server writes in from the stored rule of a system view, as text (as of
 * 2026-12-10): the first constant of the type `text` whose datum is 12 bytes holds the view's
 * `'********'`, and its first four bytes are the header a `text` of that size has, written as
 * `12 << 2` by a little-endian server and as `12` by a big-endian one.
 *
 * @param rule - The view's stored rule as text (`pg_rewrite.ev_action`).
 * @returns `little` or `big`; `unknown` when the text does not parse, holds no such constant, or
 * holds one whose header is neither.
 */
export function byteOrderOf(rule: string): ByteOrder {
  // 1. The rule's tree needs no table of nodes to be read
  const parsed = parseNodeTree(rule);
  if ('problem' in parsed) {
    return 'unknown';
  }

  // 2. The first constant that is the probe, read by its header
  const [datum] = probeDatums(parsed.tree);
  if (datum === undefined) {
    return 'unknown';
  }
  if (startsWith(datum, BYTE_ORDER_PROBE.little)) {
    return 'little';
  }
  return startsWith(datum, BYTE_ORDER_PROBE.big) ? 'big' : 'unknown';
}

/**
 * Reads the byte order of the server a session is on, from the stored rule of `pg_roles`
 * (`BYTE_ORDER`, one statement, as of 2026-12-10); see {@link byteOrderOf} for how the rule is read.
 *
 * @param client - An open connection, in the read-only transaction of the snapshot.
 * @returns The byte order, `unknown` when the rule is not found or does not tell it.
 * @throws {unknown} What `pg` throws when the query fails.
 */
export async function readByteOrder(client: Client): Promise<ByteOrder> {
  const rows = await client.query<ByteOrderRow>(BYTE_ORDER);
  const row = rows.rows[0];
  return row === undefined ? 'unknown' : byteOrderOf(row.tree);
}
