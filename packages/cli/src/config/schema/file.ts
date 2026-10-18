// The shape of `bfloo/config.yaml`, in zod: what each key holds, and what a person reads when it
// doesn't. Every rule carries our message, never zod's, and a message that has one carries the
// text to write. Rules that compare one part of the file with another, or look inside every value,
// are checked beside the schema by `readConfig`

import { z } from 'zod';

import { listed } from '../../lib/problems.ts';
import { nearest } from '../../lib/utils/nearest.ts';

// The text to write that puts a message right, by the message (fixFor)
const FIXES = new Map<string, readonly string[]>();

// A message whose problem comes with the text that puts it right. One message has one fix: a
// second, different fix for the same words is a mistake in this file, refused as it loads
function withFix(message: string, fix: readonly string[]): string {
  const registered = FIXES.get(message);
  if (registered !== undefined && registered.join('\n') !== fix.join('\n')) {
    throw new Error(`Two fixes for one message: ${message}`);
  }
  FIXES.set(message, fix);
  return message;
}

/**
 * The text to write that puts a problem right, for a message the schema gives.
 *
 * @param message - The message of one of the schema's issues.
 * @returns The lines to write, or `undefined` when the message says it all.
 */
export function fixFor(message: string): readonly string[] | undefined {
  return FIXES.get(message);
}

const CONNECTION_FIX = ['connections:', '  main: { url: { env: DATABASE_URL } }'];
const DATABASES_FIX = ['databases:', '  main: { file: main.yaml }'];
const ENVIRONMENTS_FIX = [
  'environments:',
  '  local:',
  ...CONNECTION_FIX.map((line) => `    ${line}`)
];

const NAME_RULE = "A name is lowercase letters, digits, '-' and '_', starting with a letter.";
const VARIABLE_RULE = "A variable's name is letters, digits and '_', not starting with a digit.";
const PORT_RULE = "'port' is a number from 1 to 65535, or read from a variable as { env: NAME }.";
const FILE_RULE = 'A file is named by its path, as text.';
const CONNECTION_RULE = withFix(
  "A connection is a 'url' read from a variable, or its parts: 'host', 'name', 'user'.",
  ['url: { env: DATABASE_URL }']
);
/**
 * The TLS modes a connection takes, libpq's words, weakest first.
 *
 * | Mode          | Encrypted | The server's certificate checked                 |
 * | ------------- | --------- | ------------------------------------------------ |
 * | `disable`     | No        | No                                               |
 * | `require`     | Yes       | No                                               |
 * | `verify-ca`   | Yes       | Signed by a trusted authority; its name not      |
 * | `verify-full` | Yes       | Signed by a trusted authority, and for this host |
 *
 * libpq's `allow` and `prefer` are left out ({@link WEAK_MODES}).
 */
export const TLS_MODES = ['disable', 'require', 'verify-ca', 'verify-full'] as const;

/** libpq's modes that may connect with no encryption at all, and never check the server. */
export const WEAK_MODES: ReadonlySet<string> = new Set(['allow', 'prefer']);
// What a connection without a `url` may hold, none of which can sit beside one
const PARTS = ['host', 'port', 'name', 'user', 'password', 'tls'];

// The messages a mapping's own issues get: one that is missing (left out where it must be
// written), one that is something else than a mapping, which may depend on what it is, and, in
// place of the usual one, a message for keys it doesn't know, when the keys call for another
interface Messages {
  missing?: string;
  wrong: string | ((written: unknown) => string);
  unknown?: (keys: readonly string[]) => string | undefined;
}

// A mapping with only these keys: an unknown key is named, with the known one it most likely meant
function strict<Shape extends z.ZodRawShape>(shape: Shape, messages: Messages) {
  const known = Object.keys(shape);
  const wrong = (written: unknown) =>
    typeof messages.wrong === 'string' ? messages.wrong : messages.wrong(written);
  return z.strictObject(shape, {
    error: (issue) => {
      if (issue.code === 'unrecognized_keys') {
        // A key already written isn't what a mistyped one was meant as
        const written = typeof issue.input === 'object' && issue.input !== null ? issue.input : {};
        const open = known.filter((key) => !(key in written));
        return messages.unknown?.(issue.keys) ?? unknownKeys(issue.keys, known, open);
      }
      return issue.input === undefined
        ? (messages.missing ?? wrong(undefined))
        : wrong(issue.input);
    }
  });
}

function unknownKeys(
  keys: readonly string[],
  known: readonly string[],
  open: readonly string[]
): string {
  const [key] = keys;
  if (keys.length === 1 && key !== undefined) {
    const meant = nearest(key, open);
    return meant === undefined
      ? `Unknown key '${key}': the keys here are ${listed(known)}.`
      : `Unknown key '${key}': did you mean '${meant}'?`;
  }
  return `Unknown keys ${listed(keys)}: the keys here are ${listed(known)}.`;
}

// A mapping from names a person picks to what each names, holding at least one
function named<Value extends z.ZodType>(
  value: Value,
  messages: { missing: string; wrong: string; empty: string }
) {
  return z
    .record(z.string().regex(/^[a-z][a-z0-9_-]*$/), value, {
      error: (issue) => {
        if (issue.code === 'invalid_key') {
          return NAME_RULE;
        }
        return issue.input === undefined ? messages.missing : messages.wrong;
      }
    })
    .refine((names) => Object.keys(names).length > 0, { error: messages.empty });
}

// The name of a variable to read a value from
const VariableName = z
  .string({
    error: (issue) =>
      issue.input === undefined ? "A variable is named under 'env'." : VARIABLE_RULE
  })
  .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, { error: VARIABLE_RULE });

// A value read from a variable: `{ env: NAME }`
const Variable = strict({ env: VariableName }, { wrong: 'A variable is read as { env: NAME }.' });

// A value written in the file as text, or read from a variable, with its message when it must be
// written and isn't. zod reports the problem of the form a value is written in (a variable with a
// wrong name), and the union's message otherwise
function text(key: string, missing?: string) {
  const message = `'${key}' is text, or read from a variable as { env: NAME }.`;
  return z.union([z.string().min(1, { error: message }), Variable], {
    error: (issue) => (issue.input === undefined && missing !== undefined ? missing : message)
  });
}

// A secret: read only from a variable, never written in the file. One written as text gets the
// message that matters: it can't be in this file at all
function secret(key: string, inFile: string, variable: string) {
  const fix = [`${key}: { env: ${variable} }`];
  const written = withFix(inFile, fix);
  const wrong = withFix(`'${key}' is read from a variable.`, fix);
  return strict(
    { env: VariableName },
    { wrong: (value) => (typeof value === 'string' ? written : wrong) }
  );
}

// How a connection is encrypted
const Tls = strict(
  {
    mode: z.enum(TLS_MODES, {
      error: (issue) => {
        if (issue.input === undefined) {
          return withFix("TLS names its 'mode': disable, require, verify-ca or verify-full.", [
            'mode: verify-full'
          ]);
        }
        if (typeof issue.input === 'string' && WEAK_MODES.has(issue.input)) {
          return (
            `'${issue.input}' may connect without encryption, and never checks the server: ` +
            "write 'require', or 'verify-full' to check it too."
          );
        }
        return "'mode' is disable, require, verify-ca or verify-full.";
      }
    }),
    ca_file: text('ca_file').optional(),
    server_name: text('server_name').optional()
  },
  { wrong: withFix("'tls' is written as { mode: verify-full }.", ['tls: { mode: verify-full }']) }
);

// A connection by its whole address, read from a variable. A part beside it is refused as a part,
// not as an unknown key
const UrlConnection = strict(
  {
    url: secret(
      'url',
      "The address can't be written in this file, as it usually holds a password: read it from a " +
        'variable.',
      'DATABASE_URL'
    )
  },
  {
    wrong: CONNECTION_RULE,
    unknown: (keys) =>
      keys.every((key) => PARTS.includes(key))
        ? `A connection is written as a 'url' or as its parts, not both: remove ${listed(keys)}.`
        : undefined
  }
);

// A connection by its parts: each needed one missing is a problem of its own
const PartsConnection = strict(
  {
    host: text('host', "A connection without a 'url' needs 'host'."),
    port: z
      .union(
        [z.number().int().min(1, { error: PORT_RULE }).max(65535, { error: PORT_RULE }), Variable],
        { error: PORT_RULE }
      )
      .optional(),
    name: text('name', "A connection without a 'url' needs 'name'."),
    user: text('user', "A connection without a 'url' needs 'user'."),
    password: secret(
      'password',
      "A password can't be written in this file: read it from a variable.",
      'DB_PASSWORD'
    ).optional(),
    tls: Tls.optional()
  },
  { wrong: CONNECTION_RULE }
);

// A connection takes one of two shapes, told apart by its keys: with a `url`, the address; without,
// its parts. Checking the shape it has gives every problem at once, in that shape's words, where a
// zod union answers only "invalid input" for the whole connection; and what comes out is one shape
// or the other, never a mix
const Connection = z.unknown().transform((value, context) => {
  const shape =
    typeof value === 'object' && value !== null && 'url' in value ? UrlConnection : PartsConnection;
  const parsed = shape.safeParse(value, { reportInput: true });
  if (parsed.success) {
    return parsed.data;
  }
  // zod takes an issue back only as a new one, typed by its code; each goes back as a custom issue
  // carrying its code and keys, which `readConfig` reads through `issueOf`
  for (const issue of parsed.error.issues) {
    context.issues.push({
      code: 'custom',
      message: issue.message,
      path: issue.path,
      input: issue.input,
      params: { code: issue.code, keys: issue.code === 'unrecognized_keys' ? issue.keys : [] }
    });
  }
  return z.NEVER;
});

/**
 * What an issue of {@link Config_Schema} is: its code and the keys it names, whether zod raised it
 * directly or a connection's shape raised it and passed it on as a custom issue.
 *
 * @param issue - One of the schema's issues.
 * @returns The issue's code, `unrecognized_keys` included, and the unknown keys it names; none for
 * any other code.
 */
export function issueOf(issue: z.core.$ZodIssue): { code: string; keys: readonly string[] } {
  if (issue.code === 'unrecognized_keys') {
    return { code: issue.code, keys: issue.keys };
  }
  const passed = issue.code === 'custom' ? issue.params : undefined;
  if (typeof passed?.code === 'string' && Array.isArray(passed.keys)) {
    return { code: passed.code, keys: passed.keys.filter((key) => typeof key === 'string') };
  }
  return { code: issue.code, keys: [] };
}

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
      .record(z.string(), Connection, {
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
 * {@link Connection}; and its own `env_files`, optional, as above.
 *
 * **A connection** has one of two shapes, told apart by `url`:
 *
 * | Field      | With `url`           | Without                                       |
 * | ---------- | -------------------- | --------------------------------------------- |
 * | `url`      | Read from a variable | Not written                                   |
 * | `host`     | Not written          | Text, or read from a variable                 |
 * | `port`     | Not written          | Optional: 1 to 65535, or read from a variable |
 * | `name`     | Not written          | Text, or read from a variable                 |
 * | `user`     | Not written          | Text, or read from a variable                 |
 * | `password` | Not written          | Optional: read from a variable                |
 * | `tls`      | Not written          | Optional: a {@link Tls}                       |
 *
 * **TLS:** `mode`, one of `disable`, `require`, `verify-ca` and `verify-full` (libpq's `allow` and
 * `prefer` are refused, as they may connect without encryption); `ca_file` and `server_name`,
 * optional, text or read from a variable.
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
