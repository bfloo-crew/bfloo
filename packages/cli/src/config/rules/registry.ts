// The rules of `bfloo/config.yaml` a schema can't hold, in the order `readConfig` runs them: one
// part of the file checked against another, and every value looked into

import { addressesWithPasswords } from './addresses-with-passwords.ts';
import { listedSchemas } from './listed-schemas.ts';
import { reservedKeys } from './reserved-keys.ts';
import type { ConfigRule } from './types.ts';
import { unlistedDatabases } from './unlisted-databases.ts';

/**
 * The rules across the file, in the order `readConfig` runs them: a database a connection names
 * that isn't listed, a schema that can't be listed, a reserved key, and an address with a
 * password. A rule about a value yields where the schema already spoke of it (`yieldsToSchema`).
 */
export const CONFIG_RULES: readonly ConfigRule[] = [
  { check: unlistedDatabases, yieldsToSchema: false },
  { check: listedSchemas, yieldsToSchema: false },
  { check: reservedKeys, yieldsToSchema: true },
  { check: addressesWithPasswords, yieldsToSchema: true }
];
