// Why a connection failed, in a person's words: what the network, TLS or PostgreSQL said, as
// what to do about it, in the words of the way the connection is written (a URL's parameters, or
// the config's keys). The password is never in a message, whatever a library wrote

import { NO_PASSWORD } from './client-config.ts';
import type { Settings } from './settings.ts';

// What each failure is, by its code: a system's (ECONNREFUSED), TLS's (CERT_HAS_EXPIRED),
// PostgreSQL's (28P01) or bfloo's own. The place is the server's `host:port`
const BY_CODE = new Map<string, (settings: Settings, place: string) => string>([
  ['ECONNREFUSED', (_, place) => `${place} refused the connection: is PostgreSQL running there?`],
  ['ENOTFOUND', ({ host }) => `The host '${host}' can't be found.`],
  ['EAI_AGAIN', ({ host }) => `The host '${host}' can't be found right now: is the network up?`],
  ['ETIMEDOUT', (_, place) => `${place} didn't answer in time.`],
  ['EHOSTUNREACH', (_, place) => `${place} can't be reached from this machine.`],
  ['ENETUNREACH', (_, place) => `${place} can't be reached: this machine has no route to it.`],
  ['ECONNRESET', (_, place) => `${place} closed the connection before it was made.`],
  ['EPIPE', (_, place) => `${place} closed the connection before it was made.`],
  [
    '28P01',
    ({ user }) => `The server refused the password for '${user}', or has no role by that name.`
  ],
  ['3D000', ({ database }, place) => `${place} has no database '${database}'.`],
  [
    '53300',
    (_, place) => `${place} has too many connections open: try again, or raise its max_connections.`
  ],
  ['57P03', (_, place) => `${place} is starting up or shutting down: try again in a moment.`],
  [
    NO_PASSWORD,
    ({ url }) =>
      `The server asks for a password, and ${url === undefined ? 'the connection gives none: add password: { env: … }' : `${url} gives none`}.`
  ],
  ...[
    'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
    'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
    'SELF_SIGNED_CERT_IN_CHAIN',
    'DEPTH_ZERO_SELF_SIGNED_CERT'
  ].map((code): [string, (settings: Settings) => string] => [
    code,
    ({ url }) =>
      "The server's certificate isn't signed by an authority trusted here: " +
      (url === undefined
        ? 'set tls.ca_file to the certificate of the authority that signed it.'
        : `add sslrootcert= with the certificate of the authority that signed it to ${url}.`)
  ]),
  [
    'ERR_TLS_CERT_ALTNAME_INVALID',
    ({ host, tls, url }) =>
      `The server's certificate isn't for '${tls.serverName ?? host}': ` +
      (url === undefined
        ? 'set tls.server_name to the name it is for.'
        : `connect by the name it is for, in ${url}.`)
  ],
  ['CERT_HAS_EXPIRED', () => "The server's certificate has expired: the server needs a new one."],
  [
    'CERT_NOT_YET_VALID',
    () => "The server's certificate isn't valid yet: is this machine's clock right?"
  ],
  ['CERT_REVOKED', () => "The server's certificate has been revoked."],
  [
    'ERR_SSL_WRONG_VERSION_NUMBER',
    (_, place) => `${place} doesn't speak TLS as PostgreSQL does: is it a PostgreSQL server?`
  ]
]);

/**
 * Says why a connection failed, in a person's words: what to do, not what the library threw.
 *
 * | Failure                                                     | Says                                  |
 * | ----------------------------------------------------------- | ------------------------------------- |
 * | Refused, unknown host, unreachable, closed, timed out       | Which, and where                      |
 * | Wrong password or role (`28P01`), no database (`3D000`)     | Which, naming the user or database    |
 * | Too many connections (`53300`), starting up (`57P03`)       | Which, and to try again               |
 * | A password asked for and none given                         | Where to give it                      |
 * | A certificate untrusted, for another name, expired, revoked | Which, and what puts it right         |
 * | No TLS at a server bfloo asks it of                         | To turn TLS on, or not to ask for it  |
 * | TLS only, where the connection doesn't ask for it           | To ask for it                         |
 * | Anything else                                               | Its own message, the password out     |
 *
 * What to change is said in the words of the way the connection is written: `sslmode=` and
 * `sslrootcert=` for a URL, `tls.mode` and `tls.ca_file` for parts. The password is taken out of
 * the error's own message, as written and as an address encodes it; bfloo's own words never hold
 * it.
 *
 * @param error - What connecting threw.
 * @param settings - How the database was reached.
 * @returns The message, one or more sentences.
 */
export function explain(error: unknown, settings: Settings): string {
  const place = `${settings.host}:${settings.port}`;
  const message = error instanceof Error ? error.message : String(error);
  const code =
    typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
      ? error.code
      : undefined;

  const known = code === undefined ? undefined : BY_CODE.get(code);
  if (known !== undefined) {
    return known(settings, place);
  }
  const { url, tls } = settings;
  if (/does not support SSL/i.test(message)) {
    const asked = tls.chosen ? 'bfloo asks for TLS by default' : 'the connection asks for TLS';
    const lower = url === undefined ? "set tls.mode to 'disable'" : `add sslmode=disable to ${url}`;
    return `${place} doesn't encrypt connections, and ${asked}: turn TLS on at the server, or ${lower} if the network between is yours.`;
  }
  if (code === '28000' && /no encryption/i.test(message)) {
    const raise =
      url === undefined ? "set tls.mode to 'verify-full'" : `add sslmode=verify-full to ${url}`;
    return `${place} only takes encrypted connections: ${raise}.`;
  }
  if (/timeout/i.test(message)) {
    return `${place} didn't answer in time.`;
  }
  return `Couldn't connect to ${place}: ${hide(message, settings)}`;
}

// A library's message with the password taken out: the percent-encoded form first, as it is the
// longer, so no part of it is left behind
function hide(message: string, { password }: Settings): string {
  if (password === undefined || password === '') {
    return message;
  }
  return [encodeURIComponent(password), password].reduce(
    (text, secret) => text.split(secret).join('***'),
    message
  );
}
