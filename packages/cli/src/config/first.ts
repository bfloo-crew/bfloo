// A project's first config, as `bfloo init` builds it: one database, one environment reaching it,
// and the `.env` files that environment reads, from names and a connection already chosen

import type { z } from 'zod';

import type { Config_ConnectionSchema } from './schema/connection.ts';
import type { Config_Schema } from './schema/file.ts';

/** What a project's first config is built from, each already chosen and checked. */
export interface FirstConfig {
  /** The database's name. */
  database: string;
  /** The schemas the database compares, as the person chose them: at least one. */
  schemas: readonly string[];
  /** The environment's name. */
  environment: string;
  /** How the environment reaches the database, every value read from a variable. */
  connection: z.infer<typeof Config_ConnectionSchema>;
  /**
   * The `.env` files the environment reads, in the order looked in, relative to the project's
   * folder; none when its variables come from the shell alone.
   */
  files: readonly string[];
}

/**
 * Builds a project's first config: the database, by its name and the schemas it compares, and the
 * environment, its own `.env` files (none written when there are none) above its one connection,
 * the order `writeConfig` writes them in.
 *
 * @param first - What it is built from ({@link FirstConfig}).
 * @returns The config, as `Config_Schema` gives one.
 */
export function firstConfig(first: FirstConfig): z.infer<typeof Config_Schema> {
  return {
    databases: { [first.database]: { schemas: [...first.schemas] } },
    environments: {
      [first.environment]: {
        ...(first.files.length === 0 ? {} : { env_files: [...first.files] }),
        connections: { [first.database]: first.connection }
      }
    }
  };
}
