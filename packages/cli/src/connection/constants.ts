// The settings of a connection to a database: how long it may take, the name it gives itself, the
// code bfloo's own refusal carries, and the hosts whose TLS doesn't matter, as nothing between can
// listen in

/** How long connecting may take, and each query, in milliseconds (10 000: ten seconds). */
export const TIME_LIMIT = 10_000;

/** The name a connection gives itself to the server, as `application_name`. */
export const APPLICATION_NAME = 'bfloo';

/** The code of the error a connection gives when the server wants a password it doesn't have. */
export const NO_PASSWORD = 'BFLOO_NO_PASSWORD';

/**
 * This machine, by the names it is reached by, whose connections bfloo leaves unencrypted when no
 * TLS mode is written, and may reach with unverified TLS without the connection's permission
 * (`unverified`). No certificate a server on it could present would match a public authority,
 * and its traffic never leaves it.
 */
export const LOCAL_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '::1']);
