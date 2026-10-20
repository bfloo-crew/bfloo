// What PostgreSQL and libpq define: an address's schemes, the TLS modes, the channel binding
// choices and the default port. Facts of theirs, not choices of ours

/**
 * The schemes a PostgreSQL address starts with, as `URL` reads them: `postgres:`, `postgresql:`.
 */
export const URL_SCHEMES: ReadonlySet<string> = new Set(['postgres:', 'postgresql:']);

/**
 * The TLS modes that settle a connection's encryption, libpq's words, weakest first.
 *
 * | Mode          | Encrypted | The server's certificate checked                 |
 * | ------------- | --------- | ------------------------------------------------ |
 * | `disable`     | No        | No                                               |
 * | `require`     | Yes       | No                                               |
 * | `verify-ca`   | Yes       | Signed by a trusted authority; its name not      |
 * | `verify-full` | Yes       | Signed by a trusted authority, and for this host |
 *
 * libpq's `allow` and `prefer` are its other modes ({@link WEAK_TLS_MODES}).
 */
export const TLS_MODES = ['disable', 'require', 'verify-ca', 'verify-full'] as const;

/** One of the {@link TLS_MODES}. */
export type TlsMode = (typeof TLS_MODES)[number];

/** libpq's modes that may connect with no encryption at all, and never check the server. */
export const WEAK_TLS_MODES: ReadonlySet<string> = new Set(['allow', 'prefer']);

/** libpq's `channel_binding` choices: whether SCRAM is bound to the TLS connection. */
export const CHANNEL_BINDINGS = ['disable', 'prefer', 'require'] as const;

/** One of the {@link CHANNEL_BINDINGS}. */
export type ChannelBinding = (typeof CHANNEL_BINDINGS)[number];

/** The port PostgreSQL listens on unless told otherwise. */
export const DEFAULT_PORT = 5432;
