// Why a connection failed, in a person's words: what the network, TLS or PostgreSQL said, as a
// short phrase and what to do about it, in the words of the way the connection is written (a
// URL's parameters, or the words the settings give for their parts). The password is never in a
// message, whatever a library wrote

import { errorCode } from '@bfloo/error-code';
import {
  asName,
  asVariable,
  say,
  sentence,
  startingSentence,
  type Word,
  type Words
} from '@bfloo/words';

import { NO_PASSWORD, WRONG_PASSWORD } from './constants.ts';
import { hideSecrets } from './secret.ts';
import { namesOf, placeOf, type Settings } from './settings.ts';
import { unverified } from './tls.ts';

/**
 * Why a connection failed, as a short phrase and what to do about it.
 *
 * | Field      | Holds                                                                        |
 * | ---------- | ---------------------------------------------------------------------------- |
 * | `what`     | What happened, as a phrase to read in a row or after a label: its first      |
 * |            | letter lowercase unless an address or a marked name starts it, no full stop, |
 * |            | every name (host, role, database, server name) marked `asName`, never quoted |
 * | `next`     | What to do, a lowercase phrase with no full stop; left out where there is    |
 * |            | nothing to do but try again, or where a program's own next step says it      |
 * |            | better                                                                       |
 * | `code`     | The code that told the failure apart, when one did (`28P01`), for a program  |
 * |            | that says more of one failure than the words do; left out for the rest       |
 * | `timedOut` | `true` when a time limit ran out (as of 2026-11-28): pg's own limit, the     |
 * |            | server's `statement_timeout` (57014) or a pooler's wait error (PgBouncer's   |
 * |            | `query_wait_timeout`, 08P01); left out for the rest                          |
 */
export interface Failure {
  /** What happened, as above. */
  what: Words;
  /** What to do, as above; left out: nothing but to try again, or the program's own. */
  next?: Words;
  /** The code that told the failure apart; left out when none did. */
  code?: string;
  /** Whether a time limit ran out, as above; left out when none did. */
  timedOut?: true;
}

// What a failure says before its code is known: its phrase, and what to do
type Said = Omit<Failure, 'code'>;

// The server's own limits that end a session, by the code PostgreSQL gives when one runs out, and
// the setting that holds it: `transaction_timeout` (PostgreSQL 17 and later), then
// `idle_in_transaction_session_timeout` and `idle_session_timeout`. Their messages hold "timeout",
// and the connection may close as the server ends the session, so the code is read before both
const SESSION_LIMITS = new Map([
  ['25P04', 'transaction_timeout'],
  ['25P03', 'idle_in_transaction_session_timeout'],
  ['57P05', 'idle_session_timeout']
]);

// What each failure is, by its code: a system's (ECONNREFUSED), TLS's (CERT_HAS_EXPIRED),
// PostgreSQL's (28P01) or bfloo's own, as what it is and what to do. The place is the server's
// `host:port`, which a phrase may start with, as it is an address
const BY_CODE = new Map<string, (settings: Settings, place: string) => Said>([
  [
    'ECONNREFUSED',
    (_, place) => ({
      what: [`${place} refused the connection`],
      next: ['start PostgreSQL there, or check the host and port']
    })
  ],
  [
    'ENOTFOUND',
    ({ host }) => ({
      what: say`${asName(host)} can't be found`,
      next: ["check the host's name, or the network"]
    })
  ],
  [
    'EAI_AGAIN',
    ({ host }) => ({
      what: say`${asName(host)} can't be found right now`,
      next: ['check that the network is up, then try again']
    })
  ],
  ['ETIMEDOUT', (_, place) => timedOut(place)],
  [
    'EHOSTUNREACH',
    (_, place) => ({
      what: [`${place} can't be reached from this machine`],
      next: ["check the host's name, or the network"]
    })
  ],
  [
    'ENETUNREACH',
    (_, place) => ({
      what: [`${place} can't be reached, as this machine has no route to it`],
      next: ['check the network']
    })
  ],
  ['ECONNRESET', (_, place) => closedEarly(place)],
  ['EPIPE', (_, place) => closedEarly(place)],
  [
    WRONG_PASSWORD,
    ({ user }) => ({
      what: say`the server refused the password for ${asName(user)}, or has no role by that name`
    })
  ],
  [
    '3D000',
    ({ database }, place) => ({
      what: say`${place} has no database ${asName(database)}`,
      next: ["create it, or check the database's name"]
    })
  ],
  [
    '53300',
    (_, place) => ({
      what: [`${place} has too many connections open`],
      next: ['try again, or raise its max_connections']
    })
  ],
  [
    '57P03',
    (_, place) => ({
      what: [`${place} is starting up or shutting down`],
      next: ['try again in a moment']
    })
  ],
  // The server's own time limit on a statement, `statement_timeout`, as said when no connection
  // is open yet; once connected, `explain` says it as a read that did not finish in time
  ['57014', (_, place) => ({ what: [`${place} didn't answer in time`], timedOut: true })],
  [
    '57P01',
    (_, place) => ({
      what: [`${place} ended the session, as an administrator or a shutdown stopped it`],
      next: ['try again']
    })
  ],
  ...[...SESSION_LIMITS].map(
    ([code, setting]): [string, (settings: Settings, place: string) => Said] => [
      code,
      (_, place) => ({
        what: say`${place} ended the session when its ${asName(setting)} ran out`,
        next: say`raise ${asName(setting)} for the role the Bfloo CLI connects as, or turn it off`
      })
    ]
  ),
  [
    NO_PASSWORD,
    (settings) =>
      settings.url === undefined
        ? {
            what: ['the server asks for a password, and the connection gives none'],
            next: say`add ${namesOf(settings).password}`
          }
        : { what: say`the server asks for a password, and ${asVariable(settings.url)} gives none` }
  ],
  ...[
    'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
    'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
    'SELF_SIGNED_CERT_IN_CHAIN',
    'DEPTH_ZERO_SELF_SIGNED_CERT'
  ].map((code): [string, (settings: Settings) => Said] => [
    code,
    (settings) => ({
      what: ["the server's certificate isn't signed by an authority trusted here"],
      next:
        settings.url === undefined
          ? say`set ${namesOf(settings).caFile} to the certificate of the authority that signed it`
          : say`add sslrootcert= with the certificate of the authority that signed it to ${asVariable(settings.url)}`
    })
  ]),
  [
    'ERR_TLS_CERT_ALTNAME_INVALID',
    (settings) => ({
      what: say`the server's certificate isn't for ${asName(settings.tls.serverName ?? settings.host)}`,
      next:
        settings.url === undefined
          ? say`set ${namesOf(settings).serverName} to the name it is for`
          : say`connect by the name it is for, in ${asVariable(settings.url)}`
    })
  ],
  [
    'CERT_HAS_EXPIRED',
    () => ({
      what: ["the server's certificate has expired"],
      next: ['the server needs a new one']
    })
  ],
  [
    'CERT_NOT_YET_VALID',
    () => ({
      what: ["the server's certificate isn't valid yet"],
      next: ["check this machine's clock"]
    })
  ],
  [
    'CERT_REVOKED',
    () => ({
      what: ["the server's certificate has been revoked"],
      next: ['the server needs a new one']
    })
  ],
  [
    'ERR_SSL_WRONG_VERSION_NUMBER',
    (_, place) => ({
      what: [`${place} doesn't speak TLS as PostgreSQL does`],
      next: ['check that it is a PostgreSQL server']
    })
  ]
]);

// A server that didn't answer in time while connecting
function timedOut(place: string): Said {
  return {
    what: [`${place} didn't answer in time`],
    next: ['check the host and port, or the network'],
    timedOut: true
  };
}

// A read that ran past its time limit once the connection was open: the server did answer at the
// connection, so the host is not blamed. Another session's lock, a busy server and a slow network
// all end the same way, and the read may be of a table of the user's or not (`bfloo ping` reads
// none), so the next step names the three without saying which it is (as of 2026-12-23)
function readTimedOut(place: string): Said {
  return {
    what: [`${place} answered, but a read did not finish in time`],
    next: say`look in ${asName('pg_stat_activity')} and ${asName('pg_locks')} for another session's lock or a busy server, or check the network, then run it again`,
    timedOut: true
  };
}

// A server that closed the connection before it was made
function closedEarly(place: string): Said {
  return { what: [`${place} closed the connection before it was made`], next: ['try again'] };
}

// A library's message with the password taken out, as written and as an address encodes it (the
// longer, encoded form first: `hideSecrets` reads the text once, longer secrets first)
function hide(message: string, { password }: Settings): string {
  return password === undefined
    ? message
    : hideSecrets(message, [encodeURIComponent(password), password]);
}

/**
 * Says why a connection failed: what happened as a short phrase, and what to do, not what the
 * library threw ({@link Failure}).
 *
 * | Failure                                                     | `what`, then `next`           |
 * | ----------------------------------------------------------- | ----------------------------- |
 * | Refused, unknown host, unreachable, closed, timed out       | Which, and where; check it    |
 * | A read past its limit, once connected (`57014`, or pg's)    | Not finished; where to look   |
 * | A session the server ended (`57P01`), or closed partway     | Which; try again              |
 * | A session a server limit ended (`25P04`, `25P03`, `57P05`)  | Which setting; raise it       |
 * | Wrong password or role (`28P01`)                            | Naming the role; no next      |
 * | No database (`3D000`)                                       | Naming it; create or check it |
 * | Too many connections (`53300`), starting up (`57P03`)       | Which; try again              |
 * | A password asked for and none given                         | That; where to give it        |
 * | A certificate untrusted, for another name, expired, revoked | Which; what fixes it          |
 * | No TLS at a server bfloo asks it of                         | Which; turn TLS on, or don't  |
 * | TLS only, where the connection doesn't ask for it           | Which; ask for it             |
 * | Anything else                                               | Its message, password hidden  |
 *
 * The limits are `transaction_timeout` (`25P04`, PostgreSQL 17 and later),
 * `idle_in_transaction_session_timeout` (`25P03`) and `idle_session_timeout` (`57P05`), marked
 * `asName`. Their code is read before the word "timeout" in a message and before a connection
 * closed partway, so their message never says the network.
 *
 * What to change is said in the words of the way the connection is written: `sslmode=` and
 * `sslrootcert=` for a URL, the settings' `names` for parts. A host, a role, a database and a
 * server name are marked `asName`. The password is taken out of the error's own message, as
 * written and as an address encodes it (`hideSecrets`: one of three characters or fewer only where
 * it stands alone, at a letter or digit end); bfloo's own words never hold it.
 *
 * Where the server is, it is `host:port`, an IPv6 address in brackets (`placeOf`). Once connected
 * (`reading`), a connection closed under it is said to have closed partway, and anything else
 * is what the server answered, not a connection that couldn't be made. A read past its time limit
 * is then said as a read that did not finish, never as a host that didn't answer. Another
 * session's lock, a busy server or a stalled network may be why, and the read may be of no table
 * of the user's (`bfloo ping` reads none), so `next` names no table: it says to look in
 * `pg_stat_activity` and `pg_locks` for a lock or a busy server, or to check the network (as of
 * 2026-12-23). A pooler's wait error and the
 * system's own `ETIMEDOUT` keep the words of a server that didn't answer. `timedOut` is `true`
 * either way.
 *
 * @param error - What connecting, or a statement once connected, threw.
 * @param settings - How the database was reached.
 * @param during - `connecting`, unless given: or `reading`, once the connection is open.
 * @returns What happened and what to do ({@link Failure}): a failure whose names are marked, with
 * its `code` when the code told it apart.
 */
export function explain(
  error: unknown,
  settings: Settings,
  during: 'connecting' | 'reading' = 'connecting'
): Failure {
  // 1. Where the server is, and what the error says and its code
  const place = placeOf(settings);
  const message = error instanceof Error ? error.message : String(error);
  const code = errorCode(error);

  // 2. Once connected, a connection closed under it: pg says so with a system's code, or in words;
  // unless the server's code says why it ended the session (a limit of its own: `SESSION_LIMITS`)
  if (
    during === 'reading' &&
    !(code !== undefined && SESSION_LIMITS.has(code)) &&
    (code === 'ECONNRESET' ||
      code === 'EPIPE' ||
      /connection terminated|not queryable/i.test(message))
  ) {
    return { what: [`${place} closed the connection partway`], next: ['try again'] };
  }

  // 3. Once connected, a read past its time limit: the server's own (`statement_timeout`, 57014),
  // or pg's wait for the answer, which says so in words with no code. A pooler's wait error
  // (08P01) and the system's own (ETIMEDOUT) keep their codes' words, below
  if (
    during === 'reading' &&
    (code === '57014' || (code === undefined && /timeout/i.test(message)))
  ) {
    return { ...readTimedOut(place), ...(code === undefined ? {} : { code }) };
  }

  // 4. A failure known by its code
  const known = code === undefined ? undefined : BY_CODE.get(code);
  if (code !== undefined && known !== undefined) {
    return { ...known(settings, place), code };
  }

  // 5. A server with no TLS, asked for it: turn TLS on there, or off for the connection, in the
  // words of the way the connection is written; pg says so in words only, with no code. TLS off to
  // another machine needs the connection's permission too (`unverified`), so it is said with it
  const { url, tls, host } = settings;
  const names = namesOf(settings);
  if (/does not support SSL/i.test(message)) {
    const asked = tls.chosen ? 'bfloo asks for TLS by default' : 'the connection asks for TLS';
    const lower =
      url === undefined
        ? say`set ${names.tlsMode} to disable`
        : say`add sslmode=disable to ${asVariable(url)}`;
    const allowed = unverified({ mode: 'disable', chosen: false }, host)
      ? say` and allow it with ${names.allowUnverified}`
      : '';
    return {
      what: [`${place} doesn't encrypt connections, and ${asked}`],
      next: say`turn TLS on at the server, or, if the network between is yours, ${lower}${allowed}`
    };
  }

  // 6. A server that takes only encrypted connections, reached without: its code, 28000, is that of
  // every refusal its access rules make, so the words tell this one apart
  if (code === '28000' && /no encryption/i.test(message)) {
    return {
      what: [`${place} only takes encrypted connections`],
      next:
        url === undefined
          ? say`set ${names.tlsMode} to verify-full`
          : say`add sslmode=verify-full to ${asVariable(url)}`
    };
  }

  // 7. A time limit reached while connecting, or a pooler's wait error once connected: pg's own
  // limits say so in words, with no code
  if (/timeout/i.test(message)) {
    return timedOut(place);
  }

  // 8. Anything else, in the library's words, the password taken out: what the server answered
  return { what: [`${place} answered with an error: ${hide(message, settings)}`] };
}

// Whether a phrase opens with a plain word that is a lowercase one, as "the server ..." does, and
// an address (`db.example.com:5432`, `localhost:5432`) does not: only a word gets a capital
function opensWithWord(words: Words): boolean {
  const [first] = words;
  return typeof first === 'string' && /^[a-z]+ /.test(first);
}

// Whether the last of a sentence's words ends it already: a library's message may end in a full
// stop
function endsSentence(words: Words): boolean {
  const last: Word | undefined = words.at(-1);
  return typeof last === 'string' && /[.!?]$/.test(last);
}

/**
 * Makes a failure one sentence: its `what` with a capital first letter (an address or a marked
 * name that starts it stays as it is), `: ` and its `next` when it has one, and a full stop (none
 * added to a message that ends with one already). For where a failure is read as text, not as a
 * row's phrase and a next step of its own: a `--json` message, an error's sentence.
 *
 * @param failure - What happened and what to do ({@link Failure}).
 * @returns The sentence, its marked words as they were.
 */
export function failureSentence({ what, next }: Failure): Words {
  // 1. The phrase, started with a capital where it opens with a word; then what to do, after a colon
  const opened = opensWithWord(what) ? startingSentence(what) : what;
  const whole = next === undefined ? opened : sentence([opened, ': ', next]);

  // 2. The full stop
  return endsSentence(whole) ? whole : sentence([whole, '.']);
}
