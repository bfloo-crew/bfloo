// The text of bfloo/config.yaml for a config, for a project's first config (`bfloo init`, not built
// as of 2026-10-20): only what the config holds, each part with a short comment saying what it is
// for, under a header saying where every option is told

import type { z } from 'zod';

import { writeYaml } from '../lib/yaml/write.ts';
import { CONFIG_DOCS } from './constants.ts';
import type { Config_Schema } from './schema/file.ts';

// The file's first lines: what it is, why it holds no secret, and where every option is told
const HEADER = [
  "bfloo's config: the project's databases, and where they run. It is committed with the code,",
  'so it holds no secret: a password, or an address with one, is read from a variable.',
  `Every option: ${CONFIG_DOCS}`
];

// The comment above each of the file's top keys
const TOP_COMMENTS: ReadonlyMap<string, readonly string[]> = new Map([
  [
    'env_files',
    [
      '.env files every environment reads variables from, relative to the folder that holds bfloo/.',
      'A variable set in the shell wins over them.'
    ]
  ],
  ['databases', ['Each database: a name you choose, and its schema file, relative to bfloo/.']],
  ['environments', ['Where the databases run: how each environment reaches them, by name.']]
]);

// The comment above each key of an environment, whatever its name
const ENVIRONMENT_COMMENTS: ReadonlyMap<string, readonly string[]> = new Map([
  [
    'env_files',
    [
      '.env files this environment reads variables from, before any the whole project reads.',
      'A variable set in the shell wins over them.'
    ]
  ],
  [
    'connections',
    [
      'How to reach each database: its address, or its parts, each read from a variable or',
      'written here (a password only read).'
    ]
  ]
]);

/**
 * Writes a config as the text of `bfloo/config.yaml`, which `readConfig` reads back as the same
 * config.
 *
 * **Comments:** a header saying what the file is and where every option is told
 * ({@link CONFIG_DOCS}), and a line or two above each top key and each environment's keys. Only
 * what the config holds is written: no option it leaves out, commented or not.
 *
 * @param config - The config, as `Config_Schema` gives it.
 * @returns The file's text, ending with a line break.
 */
export function writeConfig(config: z.infer<typeof Config_Schema>): string {
  return writeYaml(config, { header: HEADER, above: commentAbove });
}

// The comment above a key, by where it sits: a top key by its name, an environment's key by its
// name under whichever environment
function commentAbove(path: readonly PropertyKey[]): readonly string[] | undefined {
  // 1. A top key
  const [top, environment, key] = path;
  if (path.length === 1 && typeof top === 'string') {
    return TOP_COMMENTS.get(top);
  }

  // 2. A key of an environment
  if (path.length === 3 && top === 'environments' && typeof environment === 'string') {
    return typeof key === 'string' ? ENVIRONMENT_COMMENTS.get(key) : undefined;
  }

  // 3. Any other key, deeper in, goes uncommented
  return undefined;
}
