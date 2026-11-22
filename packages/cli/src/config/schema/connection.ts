// How the config writes the way to one database: a whole address read from a variable, or its
// parts, with how it is encrypted. Each shape speaks in its own words, never in a union's

import { z } from 'zod';

import { TLS_MODES, WEAK_TLS_MODES } from '@bfloo/database/lib/postgres';
import { asKey, listedKeys, say } from '@bfloo/words';

import { strict } from './mappings.ts';
import { said } from './said.ts';
import { Config_VariableSchema, secret, text } from './values.ts';

// A connection's key for its whole address, as messages name it
const URL = asKey('url');

// The TLS modes that check the server's certificate against an authority, the only ones a
// `ca_file` serves
const CHECKING_MODES: ReadonlySet<string> = new Set(['verify-ca', 'verify-full']);

// What an authority named for a mode that checks none is told, with the mode to write
const CA_FILE_UNUSED = said(
  say`${asKey('ca_file')} is checked only by verify-ca and verify-full: write one of them as ${asKey('mode')}.`,
  ['mode: verify-full']
);

// What a certificate's name given for a mode that doesn't check it is told, with the mode to write
const SERVER_NAME_UNUSED = said(
  say`${asKey('server_name')} is checked only by verify-full: write it as ${asKey('mode')}.`,
  ['mode: verify-full']
);

// The rule a port keeps to: TCP's ports, or one read from a variable
const PORT_RULE = said(
  say`${asKey('port')} is a number from 1 to 65535, or read from a variable as { env: NAME }.`
);

// A port in quotes where a number is wanted: the digits a port may be (the whole numbers 1 to
// 65535, as text)
const QUOTED_PORT = /^\d{1,5}$/;

// What a port written as a number in quotes says, with the number to write: the quotes are the
// only fault, so it says so, and the fix writes the number without them. One text, one message,
// so the same text always carries the same fix
function quotedPort(written: string): string {
  const port = String(Number(written));
  return said(say`The port is a number, such as ${port}: "${written}" in quotes is text.`, [
    `port: ${port}`
  ]);
}

// What a port written as something else than a whole number says: the quoted number's own words
// when the text is a port in quotes, the rule otherwise
function portMessage(written: unknown): string {
  if (typeof written === 'string' && QUOTED_PORT.test(written)) {
    const port = Number(written);
    if (port >= 1 && port <= 65535) {
      return quotedPort(written);
    }
  }
  return PORT_RULE;
}

// The rule of a connection's two shapes, with the text that writes the first
const CONNECTION_RULE = said(
  say`A connection is a ${URL} read from a variable, or its parts: ${listedKeys(['host', 'name', 'user'])}.`,
  ['url: { env: DATABASE_URL }']
);

// What a connection without a `url` may hold, none of which can sit beside one
const PARTS = ['host', 'port', 'name', 'user', 'password', 'tls'];

// The permission a connection gives to reach another machine's server without checking it, in
// either shape (`connectionSettings`): `true`; `false`, as when left out, for one written out
const AllowUnverifiedTls = z
  .boolean({ error: said(say`${asKey('allow_unverified_tls')} is true or false.`) })
  .optional();

/**
 * How a connection is encrypted.
 *
 * | Field         | Rules                                                                    |
 * | ------------- | ------------------------------------------------------------------------ |
 * | `mode`        | One of `TLS_MODES`                                                       |
 * | `ca_file`     | Optional: the authority's certificate file, text or read from a variable |
 * | `server_name` | Optional: the name the certificate holds, text or read from a variable   |
 *
 * libpq's `allow` and `prefer` are refused: they may connect without encryption. A `ca_file` is
 * refused beside `disable` or `require`, which check no certificate: it would go unused, where a
 * URL's `sslrootcert` makes `require` check the signer, as libpq does. A `server_name` is refused
 * beside any mode but `verify-full`, the only one that checks the certificate's name.
 */
export const Config_TlsSchema = strict(
  {
    mode: z.enum(TLS_MODES, {
      error: (issue) => {
        // 1. Left out: the modes, with the one to write
        if (issue.input === undefined) {
          return said(
            say`TLS names its ${asKey('mode')}: disable, require, verify-ca or verify-full.`,
            ['mode: verify-full']
          );
        }

        // 2. One of libpq's weak modes: why it is refused, and what to write instead
        if (typeof issue.input === 'string' && WEAK_TLS_MODES.has(issue.input)) {
          return (
            `'${issue.input}' may connect without encryption, and never checks the server: ` +
            "write 'verify-full'."
          );
        }

        // 3. Anything else: the modes
        return said(say`${asKey('mode')} is disable, require, verify-ca or verify-full.`);
      }
    }),
    ca_file: text('ca_file').optional(),
    server_name: text('server_name').optional()
  },
  {
    wrong: said(say`${asKey('tls')} is written as { mode: verify-full }.`, [
      'tls: { mode: verify-full }'
    ])
  }
).superRefine((tls, context) => {
  // 1. An authority named for a mode that checks none would be read and never used, the server
  // left as unchecked as without it: the mode that checks it is written instead
  if (tls.ca_file !== undefined && !CHECKING_MODES.has(tls.mode)) {
    context.addIssue({ code: 'custom', path: ['ca_file'], message: CA_FILE_UNUSED });
  }

  // 2. A name for the certificate, which only verify-full checks: unused beside any other mode
  if (tls.server_name !== undefined && tls.mode !== 'verify-full') {
    context.addIssue({ code: 'custom', path: ['server_name'], message: SERVER_NAME_UNUSED });
  }
});

// A connection by its whole address, read from a variable. A part beside it is refused as a part,
// not as an unknown key
const UrlConnection = strict(
  {
    url: secret(
      'url',
      "The address can't be written in this file, as it usually holds a password: read it from a " +
        'variable.',
      'DATABASE_URL'
    ),
    allow_unverified_tls: AllowUnverifiedTls
  },
  {
    wrong: CONNECTION_RULE,
    unknown: (keys) =>
      keys.every((key) => PARTS.includes(key))
        ? said(
            say`A connection is written as a ${URL} or as its parts, not both: remove ${listedKeys(keys)}.`
          )
        : undefined
  }
);

// What a connection by its parts says of a needed part left out
function needs(part: string): string {
  return said(say`A connection without a ${URL} needs ${asKey(part)}.`);
}

// A connection by its parts: each needed one missing is a problem of its own
const PartsConnection = strict(
  {
    host: text('host', needs('host')),
    port: z
      .union(
        [
          z.number().int().min(1, { error: PORT_RULE }).max(65535, { error: PORT_RULE }),
          Config_VariableSchema
        ],
        { error: (issue) => portMessage(issue.input) }
      )
      .optional(),
    name: text('name', needs('name')),
    user: text('user', needs('user')),
    password: secret(
      'password',
      "A password can't be written in this file: read it from a variable.",
      'DB_PASSWORD'
    ).optional(),
    tls: Config_TlsSchema.optional(),
    allow_unverified_tls: AllowUnverifiedTls
  },
  { wrong: CONNECTION_RULE }
);

/**
 * How to reach one database, in one of two shapes told apart by `url`. Checking the shape it has
 * gives every problem at once, in that shape's words, where a zod union answers only "invalid
 * input" for the whole connection; and what comes out is one shape or the other, never a mix.
 *
 * | Field      | With `url`           | Without                                       |
 * | ---------- | -------------------- | --------------------------------------------- |
 * | `url`      | Read from a variable | Not written                                   |
 * | `host`     | Not written          | Text, or read from a variable                 |
 * | `port`     | Not written          | Optional: 1 to 65535, or read from a variable |
 * | `name`     | Not written          | Text, or read from a variable                 |
 * | `user`     | Not written          | Text, or read from a variable                 |
 * | `password` | Not written          | Optional: read from a variable                |
 * | `tls`      | Not written          | Optional: a {@link Config_TlsSchema}          |
 * | `allow_unverified_tls` | Optional: true or false | Optional: true or false |
 *
 * In either shape, `allow_unverified_tls: true` lets the connection reach another machine's server
 * with TLS that doesn't check it (`require`, or `disable`), which is refused otherwise; `false` is
 * the same as leaving it out.
 *
 * A shape's issues come out as custom issues, which {@link issueOf} reads back.
 */
export const Config_ConnectionSchema = z.unknown().transform((value, context) => {
  // The shape the connection is written in: `url` makes it the address, its parts otherwise
  const shape =
    typeof value === 'object' && value !== null && 'url' in value ? UrlConnection : PartsConnection;
  const parsed = shape.safeParse(value, { reportInput: true });
  if (parsed.success) {
    return parsed.data;
  }

  // Its issues, passed on. zod takes an issue back only as a new one, typed by its code; each goes
  // back as a custom issue carrying its code and keys, which `readConfig` reads through `issueOf`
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
 * What an issue of the config's schema (`Config_Schema`) is: its code and the keys it names,
 * whether zod raised it directly or a connection's shape raised it and passed it on as a custom
 * issue ({@link Config_ConnectionSchema}).
 *
 * @param issue - One of the schema's issues.
 * @returns The issue's code, `unrecognized_keys` included, and the unknown keys it names; none for
 * any other code.
 */
export function issueOf(issue: z.core.$ZodIssue): { code: string; keys: readonly string[] } {
  // 1. Raised by zod itself: its own code and keys
  if (issue.code === 'unrecognized_keys') {
    return { code: issue.code, keys: issue.keys };
  }

  // 2. Passed on by a connection's shape: the code and keys it carries
  const passed = issue.code === 'custom' ? issue.params : undefined;
  if (typeof passed?.code === 'string' && Array.isArray(passed.keys)) {
    return { code: passed.code, keys: passed.keys.filter((key) => typeof key === 'string') };
  }

  // 3. Any other names no key
  return { code: issue.code, keys: [] };
}
