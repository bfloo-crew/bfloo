// The shape of `bfloo/config.yaml` as a whole, in zod: its `.env` files, its databases and the
// environments they run in. Every rule carries our message, never zod's, and a message that has one
// carries the text to write. Rules that compare one part of the file with another, or look inside
// every value, are checked beside the schema by `readConfig`

import { z } from 'zod';

import { Config_ConnectionSchema } from './connection.ts';
import { withFix } from './fixes.ts';
import { named, strict } from './mappings.ts';

// The text that writes one connection, for the fixes below
const CONNECTION_FIX = ['connections:', '  main: { url: { env: DATABASE_URL } }'];

// The text that writes one database
const DATABASES_FIX = ['databases:', '  main: { file: main.yaml }'];

// The text that writes one environment, with its connection
const ENVIRONMENTS_FIX = [
  'environments:',
  '  local:',
  ...CONNECTION_FIX.map((line) => `    ${line}`)
];

// The rule a file named in the config keeps to
const FILE_RULE = 'A file is named by its path, as text.';

// `.env` files to read variables from, relative to the project's root
const EnvFiles = z.array(z.string({ error: FILE_RULE }).min(1, { error: FILE_RULE }), {
  error: withFix("'env_files' lists .env files.", ['env_files: [.env]'])
});

// One database: its schema file
const Database = strict(
  {
    file: z
      .string({
        error: (issue) =>
          issue.input === undefined
            ? withFix("A database names its schema file, relative to bfloo/, under 'file'.", [
                'file: main.yaml'
              ])
            : "'file' is the schema file's path, relative to bfloo/, as text."
      })
      .min(1, { error: "'file' is the schema file's path, relative to bfloo/, as text." })
  },
  { wrong: withFix('A database names its schema file.', ['main: { file: main.yaml }']) }
);

// One place the databases run: how to reach each, and its own `.env` files
const Environment = strict(
  {
    connections: z
      .record(z.string(), Config_ConnectionSchema, {
        error: (issue) =>
          issue.input === undefined
            ? withFix(
                "An environment lists how to reach its databases under 'connections'.",
                CONNECTION_FIX
              )
            : withFix("'connections' maps each database's name to how to reach it.", CONNECTION_FIX)
      })
      .refine((connections) => Object.keys(connections).length > 0, {
        error: withFix(
          "An environment lists at least one connection under 'connections'.",
          CONNECTION_FIX
        )
      }),
    env_files: EnvFiles.optional()
  },
  { wrong: withFix('An environment lists its connections.', CONNECTION_FIX) }
);

/**
 * A project's `bfloo/config.yaml`: its databases, and the environments they run in.
 *
 * **Strict:** at every level, a key besides these is refused, named with the known key it most
 * likely meant.
 *
 * | Field          | Rules                                                          |
 * | -------------- | -------------------------------------------------------------- |
 * | `env_files`    | Optional: the `.env` files to read, each a path as text        |
 * | `databases`    | At least one, by name; each a {@link Database}                 |
 * | `environments` | At least one, by name; each an {@link Environment}             |
 *
 * **A database:** `file`, its schema file's path relative to `bfloo/`, as text.
 *
 * **An environment:** `connections`, at least one, by the name of a database, each a
 * {@link Config_ConnectionSchema}; and its own `env_files`, optional, as above.
 *
 * A name is lowercase letters, digits, `-` and `_`, starting with a letter. A variable is
 * `{ env: NAME }`, its name letters, digits and `_`, not starting with a digit. Text is never
 * empty. What the schema can't see, `readConfig` checks beside it: a connection to a database
 * not listed, an address with a password written anywhere, and a key named `__proto__`.
 */
export const Config_Schema = strict(
  {
    env_files: EnvFiles.optional(),
    databases: named(Database, {
      missing: withFix("The config lists its databases under 'databases'.", DATABASES_FIX),
      wrong: withFix("'databases' maps each database's name to its schema file.", DATABASES_FIX),
      empty: withFix("The config lists at least one database under 'databases'.", DATABASES_FIX)
    }),
    environments: named(Environment, {
      missing: withFix(
        "The config lists where its databases run under 'environments'.",
        ENVIRONMENTS_FIX
      ),
      wrong: withFix(
        "'environments' maps each environment's name to its connections.",
        ENVIRONMENTS_FIX
      ),
      empty: withFix(
        "The config lists at least one environment under 'environments'.",
        ENVIRONMENTS_FIX
      )
    })
  },
  {
    wrong: withFix("The file holds the project's 'databases' and 'environments'.", [
      ...DATABASES_FIX,
      ...ENVIRONMENTS_FIX
    ])
  }
);
