// The shape of `bfloo/config.yaml` as a whole, in zod: its `.env` files, its databases and the
// environments they run in. Every rule carries our message, never zod's, and a message that has one
// carries the text to write. Rules that compare one part of the file with another, or look inside
// every value, are checked beside the schema by `readConfig`

import { z } from 'zod';

import { asKey, asTyped, joinedWords, say } from '@bfloo/words';

import { Config_ConnectionSchema } from './connection.ts';
import { named, strict } from './mappings.ts';
import { said } from './said.ts';

// The text that writes one connection, for the fixes below
const CONNECTION_FIX = ['connections:', '  main: { url: { env: DATABASE_URL } }'];

// The text that writes one database
const DATABASE_TEXT = 'main: {}';

// The text that writes one database, under its key, for the fixes below
const DATABASES_FIX = ['databases:', `  ${DATABASE_TEXT}`];

// What an unknown key under a database is told, after the key: it has none
const NO_KEYS = `a database has no keys, only its name: ${DATABASE_TEXT}.`;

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
  error: said(say`${asKey('env_files')} lists .env files.`, ['env_files: [.env]'])
});

// One database: no keys, so any key is unknown. An empty value, `main:`, reads as the empty
// mapping, `main: {}`, so no caller deals with null
const Database = z.preprocess(
  (value) => (value === null ? {} : value),
  strict(
    {},
    {
      wrong: said(`A database is written as its name: ${DATABASE_TEXT}.`, [DATABASE_TEXT]),
      unknown: (keys) =>
        said(
          keys.length === 1 && keys[0] !== undefined
            ? say`Unknown key ${asTyped(asKey(keys[0]))}: ${NO_KEYS}`
            : say`Unknown keys ${joinedWords(keys.map((typed) => asTyped(asKey(typed))))}: ${NO_KEYS}`
        )
    }
  )
);

// An environment's key for its connections, as messages name it
const CONNECTIONS = asKey('connections');

// The config's key for its databases, as messages name it
const DATABASES = asKey('databases');

// The config's key for its environments, as messages name it
const ENVIRONMENTS = asKey('environments');

// One place the databases run: how to reach each, and its own `.env` files
const Environment = strict(
  {
    connections: z
      .record(z.string(), Config_ConnectionSchema, {
        error: (issue) =>
          issue.input === undefined
            ? said(
                say`An environment lists how to reach its databases under ${CONNECTIONS}.`,
                CONNECTION_FIX
              )
            : said(
                say`${CONNECTIONS} maps each database's name to how to reach it.`,
                CONNECTION_FIX
              )
      })
      .refine((connections) => Object.keys(connections).length > 0, {
        error: said(
          say`An environment lists at least one connection under ${CONNECTIONS}.`,
          CONNECTION_FIX
        )
      }),
    env_files: EnvFiles.optional()
  },
  { wrong: said('An environment lists its connections.', CONNECTION_FIX) }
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
 * **A database:** a name and no keys, `main: {}`: it has no settings of its own today, so any key
 * under it is refused. `main:` with nothing after it reads as `main: {}`.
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
      missing: said(say`The config lists its databases under ${DATABASES}.`, DATABASES_FIX),
      wrong: said(say`${DATABASES} maps each database's name to {}.`, DATABASES_FIX),
      empty: said(say`The config lists at least one database under ${DATABASES}.`, DATABASES_FIX)
    }),
    environments: named(Environment, {
      missing: said(
        say`The config lists where its databases run under ${ENVIRONMENTS}.`,
        ENVIRONMENTS_FIX
      ),
      wrong: said(
        say`${ENVIRONMENTS} maps each environment's name to its connections.`,
        ENVIRONMENTS_FIX
      ),
      empty: said(
        say`The config lists at least one environment under ${ENVIRONMENTS}.`,
        ENVIRONMENTS_FIX
      )
    })
  },
  {
    wrong: said(say`The file holds the project's ${DATABASES} and ${ENVIRONMENTS}.`, [
      ...DATABASES_FIX,
      ...ENVIRONMENTS_FIX
    ])
  }
);
