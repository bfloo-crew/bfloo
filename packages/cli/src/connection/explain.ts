// Why a connection failed, in a person's words: what the network, TLS or PostgreSQL said, as
// what to do about it, in the words of the way the connection is written (a URL's parameters, or
// the words the settings give for their parts). The password is never in a message, whatever a
// library wrote

import { errorCode } from '../lib/utils/error-code.ts';
import { asVariable, say, type Words } from '../lib/utils/words.ts';
import { NO_PASSWORD } from './constants.ts';
import { namesOf, placeOf, type Settings } from './settings.ts';
import { unverified } from './tls.ts';

// What each failure is, by its code: a system's (ECONNREFUSED), TLS's (CERT_HAS_EXPIRED),
// PostgreSQL's (28P01) or bfloo's own, as text, or as words where it names the variable. The place
// is the server's `host:port`
const BY_CODE = new Map<string, (settings: Settings, place: string) => string | Words>([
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
  ['57014', (_, place) => `${place} didn't answer in time.`],
  [
    '57P01',
    (_, place) =>
      `${place} ended the session: an administrator or a shutdown stopped it. Try again.`
  ],
  [
    NO_PASSWORD,
    (settings) =>
      say`The server asks for a password, and ${settings.url === undefined ? say`the connection gives none: add ${namesOf(settings).password}` : say`${asVariable(settings.url)} gives none`}.`
  ],
  ...[
    'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
    'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
    'SELF_SIGNED_CERT_IN_CHAIN',
    'DEPTH_ZERO_SELF_SIGNED_CERT'
  ].map((code): [string, (settings: Settings) => Words] => [
    code,
    (settings) =>
      say`The server's certificate isn't signed by an authority trusted here: ${
        settings.url === undefined
          ? say`set ${namesOf(settings).caFile} to the certificate of the authority that signed it.`
          : say`add sslrootcert= with the certificate of the authority that signed it to ${asVariable(settings.url)}.`
      }`
  ]),
  [
    'ERR_TLS_CERT_ALTNAME_INVALID',
    (settings) =>
      say`The server's certificate isn't for '${settings.tls.serverName ?? settings.host}': ${
        settings.url === undefined
          ? say`set ${namesOf(settings).serverName} to the name it is for.`
          : say`connect by the name it is for, in ${asVariable(settings.url)}.`
      }`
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
 * | Failure                                                     | Says                         |
 * | ----------------------------------------------------------- | ---------------------------- |
 * | Refused, unknown host, unreachable, closed, timed out       | Which, and where             |
 * | A statement past the server's time limit (`57014`)          | That it didn't answer        |
 * | A session the server ended (`57P01`), or closed partway     | Which, and to try again      |
 * | Wrong password or role (`28P01`), no database (`3D000`)     | Which, naming which          |
 * | Too many connections (`53300`), starting up (`57P03`)       | Which, and to try again      |
 * | A password asked for and none given                         | Where to give it             |
 * | A certificate untrusted, for another name, expired, revoked | Which, and what fixes it     |
 * | No TLS at a server bfloo asks it of                         | Turn TLS on, or don't ask    |
 * | TLS only, where the connection doesn't ask for it           | To ask for it                |
 * | Anything else                                               | Its message, password hidden |
 *
 * What to change is said in the words of the way the connection is written: `sslmode=` and
 * `sslrootcert=` for a URL, the settings' `names` for parts. The password is taken out of
 * the error's own message, as written and as an address encodes it; bfloo's own words never hold
 * it.
 *
 * Where the server is, it is `host:port`, an IPv6 address in brackets (`placeOf`). Once connected
 * (`reading`), a connection closed under it is said to have closed partway, and anything else
 * is what the server answered, not a connection that couldn't be made.
 *
 * @param error - What connecting, or a statement once connected, threw.
 * @param settings - How the database was reached.
 * @param during - `connecting`, unless given: or `reading`, once the connection is open.
 * @returns The message, one or more sentences, the variable that holds an address marked.
 */
export function explain(
  error: unknown,
  settings: Settings,
  during: 'connecting' | 'reading' = 'connecting'
): Words {
  // 1. Where the server is, and what the error says and its code
  const place = placeOf(settings);
  const message = error instanceof Error ? error.message : String(error);
  const code = errorCode(error);

  // 2. Once connected, a connection closed under it: pg says so with a system's code, or in words
  if (
    during === 'reading' &&
    (code === 'ECONNRESET' ||
      code === 'EPIPE' ||
      /connection terminated|not queryable/i.test(message))
  ) {
    return say`${place} closed the connection partway: try again.`;
  }

  // 3. A failure known by its code
  const known = code === undefined ? undefined : BY_CODE.get(code);
  if (known !== undefined) {
    // Its text, or its words, given as words either way
    return say`${known(settings, place)}`;
  }

  // 4. A server with no TLS, asked for it: turn TLS on there, or off for the connection, in the
  // words of the way the connection is written; pg says so in words only, with no code. TLS off to
  // another machine needs the connection's permission too (`unverified`), so it is said with it
  const { url, tls, host } = settings;
  const names = namesOf(settings);
  if (/does not support SSL/i.test(message)) {
    const asked = tls.chosen ? 'bfloo asks for TLS by default' : 'the connection asks for TLS';
    const lower =
      url === undefined
        ? say`set ${names.tlsMode} to 'disable'`
        : say`add sslmode=disable to ${asVariable(url)}`;
    const allowed = unverified({ mode: 'disable', chosen: false }, host)
      ? say` and allow it with ${names.allowUnverified}`
      : '';
    return say`${place} doesn't encrypt connections, and ${asked}: turn TLS on at the server, or, if the network between is yours, ${lower}${allowed}.`;
  }

  // 5. A server that takes only encrypted connections, reached without: its code, 28000, is that of
  // every refusal its access rules make, so the words tell this one apart
  if (code === '28000' && /no encryption/i.test(message)) {
    const raise =
      url === undefined
        ? say`set ${names.tlsMode} to 'verify-full'`
        : say`add sslmode=verify-full to ${asVariable(url)}`;
    return say`${place} only takes encrypted connections: ${raise}.`;
  }

  // 6. A time limit reached: pg's own limits say so in words, with no code
  if (/timeout/i.test(message)) {
    return say`${place} didn't answer in time.`;
  }

  // 7. Anything else, in the library's words, the password taken out: a connection that couldn't
  // be made, or, once connected, what the server answered
  const said = hide(message, settings);
  return during === 'connecting'
    ? say`Couldn't connect to ${place}: ${said}`
    : say`${place} answered with an error: ${said}`;
}

// A library's message with the password taken out, as written and as an address encodes it
function hide(message: string, { password }: Settings): string {
  // No password, nothing to hide
  if (password === undefined || password === '') {
    return message;
  }

  // The percent-encoded form first, as it is the longer, so no part of it is left behind
  return [encodeURIComponent(password), password].reduce(
    (text, secret) => text.split(secret).join('***'),
    message
  );
}
