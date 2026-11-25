// The shape of `bfloo/config.yaml` as a whole, in zod: its `.env` files, its databases and the
// environments they run in. Every rule carries our message, never zod's, and a message that has one
// carries the text to write. Rules that compare one part of the file with another, or look inside
// every value, are checked beside the schema by `readConfig`

import { z } from 'zod';

import { asKey, asTyped, say } from '@bfloo/words';

import { POSTGRES_VERSIONS } from '../constants.ts';
import { Config_ConnectionSchema } from './connection.ts';
import { named, strict } from './mappings.ts';
import { said } from './said.ts';

// The text that writes one connection, for the fixes below
const CONNECTION_FIX = ['connections:', '  main: { url: { env: DATABASE_URL } }'];

// The text that writes one database with no keys
const DATABASE_TEXT = 'main: {}';

// The major the examples and fixes of `postgres_version` write: one value, inside the range
const EXAMPLE_MAJOR = 17;

// The text that writes one database that names the PostgreSQL major its team runs
const DATABASE_KEYED_TEXT = `main: { postgres_version: ${EXAMPLE_MAJOR} }`;

// The text that writes one database, under its key, for the fixes below
const DATABASES_FIX = ['databases:', `  ${DATABASE_TEXT}`];

// A database's key for the PostgreSQL major its team runs, as messages name it
const POSTGRES_VERSION = asKey('postgres_version');

// The text that writes the key, for the fixes of its messages
const POSTGRES_VERSION_FIX = [`postgres_version: ${EXAMPLE_MAJOR}`];

// The majors a database's `postgres_version` takes, as a person reads them: `15 to 18`
const POSTGRES_MAJORS = `${POSTGRES_VERSIONS.from} to ${POSTGRES_VERSIONS.to}`;

// Whether a text is a whole number inside the majors, as `"17"` is: the quotes are its only fault
function quotedMajor(written: unknown): written is string {
  return (
    typeof written === 'string' &&
    /^\d{1,3}$/.test(written) &&
    Number(written) >= POSTGRES_VERSIONS.from &&
    Number(written) <= POSTGRES_VERSIONS.to
  );
}

// What a `postgres_version` that is no major says, echoing the value as typed between single
// quotes (a number or a text; a value of another kind has no echo), as `--postgres-version` does.
// A major written in quotes says that the quotes are the fault, with the number to write: one
// text, one message, so the same text always carries the same fix
function postgresVersionMessage(written: unknown): string {
  // 1. A major in quotes: the quotes are the only fault
  if (quotedMajor(written)) {
    return said(say`${POSTGRES_VERSION} is a number: "${written}" in quotes is text.`, [
      `postgres_version: ${Number(written)}`
    ]);
  }

  // 2. Any other value: the rule, with the value echoed when it is a scalar
  const rule = say`${POSTGRES_VERSION} must be a PostgreSQL major from ${POSTGRES_MAJORS}`;
  const scalar = ['number', 'string', 'boolean'].includes(typeof written);
  return said(
    scalar ? say`${rule}, not ${asTyped(String(written))}.` : say`${rule}.`,
    POSTGRES_VERSION_FIX
  );
}

// What every rule of a `postgres_version` says when it fails: the message of the value written
const BAD_MAJOR = { error: (issue: { input?: unknown }) => postgresVersionMessage(issue.input) };

// The PostgreSQL major a database's team runs: a whole number from the first major to the last,
// whatever else is written (a decimal, text, a quoted number) refused with the value echoed
const PostgresVersion = z
  .number(BAD_MAJOR)
  .int(BAD_MAJOR)
  .min(POSTGRES_VERSIONS.from, BAD_MAJOR)
  .max(POSTGRES_VERSIONS.to, BAD_MAJOR);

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

// One database: the one key it takes, `postgres_version`, which may be left out. An empty value,
// `main:`, reads as the empty mapping, `main: {}`, so no caller deals with null
const Database = z.preprocess(
  (value) => (value === null ? {} : value),
  strict(
    { postgres_version: PostgresVersion.optional() },
    {
      wrong: said(
        `A database is its keys under its name: ${DATABASE_TEXT}, or ${DATABASE_KEYED_TEXT}.`,
        [DATABASE_TEXT]
      )
    }
  )
);

/**
 * Every key a database takes, as the schema declares them: the list the manual's Databases section
 * is held to (`databases-docs.unit.spec.ts`), so the first key a database takes cannot go
 * undocumented.
 */
export const Config_DatabaseKeys: readonly string[] = Object.keys(Database.out.shape);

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
 * **A database:** a name and, optionally, its keys: `main: {}` or `main: { postgres_version: 17 }`.
 * `main:` with nothing after it reads as `main: {}`. Every key a database takes is held to the
 * manual's Databases section (`config/schema/databases-docs.unit.spec.ts`).
 *
 * | Key                | Rules                                                                      |
 * | ------------------ | -------------------------------------------------------------------------- |
 * | `postgres_version` | Optional: the PostgreSQL major the team runs, a whole number 15 to 18      |
 *
 * `postgres_version` is refused when it is a decimal (`17.4`), text (`"17"` or `x`) or outside 15 to
 * 18, each with the value echoed and `postgres_version: 17` as the fix. What `bfloo review` does
 * with it is `chooseReviewMajor`'s, and the gate only says when it differs from its target's.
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
      wrong: said(
        say`${DATABASES} maps each database's name to its keys, {} for none.`,
        DATABASES_FIX
      ),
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
