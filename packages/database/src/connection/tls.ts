// Every decision about how a connection is encrypted, in one place: the mode bfloo chooses when
// none is written, which TLS leaves another machine's server unchecked, an address's `sslmode` and
// `sslrootcert` read as libpq reads them, and the TLS options each mode gives `pg`

import { checkServerIdentity } from 'node:tls';
import type { ClientConfig } from 'pg';

import { asVariable, say, type Words } from '@bfloo/words';

import { TLS_MODES, type TlsMode, WEAK_TLS_MODES } from '../lib/postgres.ts';
import { LOCAL_HOSTS } from './constants.ts';

/** How a connection is encrypted. */
export interface TlsSettings {
  /** The mode, as written or as bfloo chose it. */
  mode: TlsMode;
  /** Whether bfloo chose the mode, as nothing wrote one: `verify-full`, or `disable` locally. */
  chosen: boolean;
  /** The certificate authority's file, absolute; left out for the authorities Bun trusts. */
  caFile?: string;
  /** The name the server's certificate must hold, when it isn't the host. */
  serverName?: string;
}

/**
 * The mode bfloo chooses for a host no mode is written for: `disable` for this machine
 * ({@link LOCAL_HOSTS}, in any case, with or without a trailing dot), `verify-full` for every
 * other host.
 *
 * @param host - The server's host name or address.
 * @returns The mode.
 */
export function defaultMode(host: string): 'disable' | 'verify-full' {
  return isThisMachine(host) ? 'disable' : 'verify-full';
}

/**
 * Says whether a connection's TLS leaves its server unchecked across a network, to a host other
 * than this machine ({@link LOCAL_HOSTS}): `require` (encrypted, but its certificate not checked,
 * so anyone in between can pose as the server), `disable` (not encrypted at all), or `verify-ca`
 * with no authority's file, which takes any certificate a public authority signed, the server's
 * own among them. A connection to this machine never crosses a network, so its TLS doesn't
 * matter; `verify-ca` with the authority's file, and `verify-full`, check the server, and pass.
 *
 * @param tls - The connection's TLS.
 * @param host - The server's host name or address.
 * @returns `true` when nothing checks the connection reaches the server it names.
 */
export function unverified(tls: TlsSettings, host: string): boolean {
  const unchecked =
    tls.mode === 'require' ||
    tls.mode === 'disable' ||
    (tls.mode === 'verify-ca' && tls.caFile === undefined);
  return unchecked && !isThisMachine(host);
}

/**
 * Says whether a host is this machine, by one of its names ({@link LOCAL_HOSTS}), in any case,
 * with or without a trailing dot: what is sent to it never leaves the machine.
 *
 * @param host - The server's host name or address.
 * @returns `true` for this machine.
 */
export function isThisMachine(host: string): boolean {
  return LOCAL_HOSTS.has(host.toLowerCase().replace(/\.$/, ''));
}

/**
 * An address's TLS, from its `sslmode` and `sslrootcert`, in libpq's words: `require` with an
 * authority named checks the certificate's signer, as libpq does (`verify-ca`);
 * `sslrootcert=system` asks for the authorities Bun trusts, and `verify-full`.
 *
 * **Problems**, each naming the variable: a weak mode (`allow`, `prefer`); a mode libpq has no word
 * for; `sslrootcert=system` with a mode weaker than `verify-full`.
 *
 * @param sslmode - The address's `sslmode`; left out for none.
 * @param sslrootcert - The address's `sslrootcert`; left out for none.
 * @param variable - The variable that holds the address, which a problem names.
 * @param host - The server's host, for the mode bfloo chooses when none is written.
 * @param file - Turns the authority's path, as written, into the one to read.
 * @returns The TLS settings, or what is wrong with them.
 */
export function urlTls(
  sslmode: string | undefined,
  sslrootcert: string | undefined,
  variable: string,
  host: string,
  file: (path: string) => string
): TlsSettings | { problem: Words } {
  // 1. A weak mode, refused with why
  const named = asVariable(variable);
  if (sslmode !== undefined && WEAK_TLS_MODES.has(sslmode)) {
    return {
      problem: say`${named} asks for sslmode=${sslmode}, which may connect without encryption and never checks the server: use sslmode=verify-full.`
    };
  }

  // 2. A mode libpq has no word for, refused with the modes
  const written = TLS_MODES.find((known) => known === sslmode);
  if (sslmode !== undefined && written === undefined) {
    return {
      problem: say`${named} asks for sslmode=${sslmode}: it is disable, require, verify-ca or verify-full.`
    };
  }

  // 3. The authorities Bun trusts, which libpq takes only with the name checked too: the
  // authorities everyone trusts are only worth checking a name against
  if (sslrootcert === 'system') {
    if (written !== undefined && written !== 'verify-full') {
      return {
        problem: say`${named} gives sslrootcert=system, which needs sslmode=verify-full, or none.`
      };
    }
    return { mode: 'verify-full', chosen: false };
  }

  // 4. No mode written: the one bfloo chooses for the host, with the authority named, if one is
  const caFile = sslrootcert === undefined ? {} : { caFile: file(sslrootcert) };
  if (written === undefined) {
    return { mode: defaultMode(host), chosen: true, ...caFile };
  }

  // 5. The mode written; libpq checks the certificate's signer for require too, when an authority
  // is named
  return {
    mode: written === 'require' && sslrootcert !== undefined ? 'verify-ca' : written,
    chosen: false,
    ...caFile
  };
}

/**
 * The TLS options `pg` is given for a connection's TLS settings.
 *
 * | Mode          | TLS | The certificate                                         |
 * | ------------- | --- | ------------------------------------------------------- |
 * | `disable`     | Off |                                                         |
 * | `require`     | On  | Not checked                                             |
 * | `verify-ca`   | On  | Signed by the authorities trusted; its name not checked |
 * | `verify-full` | On  | Signed by the authorities trusted, and for the name     |
 *
 * The authorities are those Bun trusts, or the one in `ca`. The name is the host, or
 * `serverName` when the settings give one.
 *
 * @param tls - The connection's TLS settings.
 * @param ca - The certificate authority's certificate, read from `tls.caFile`; left out for the
 * authorities Bun trusts.
 * @returns The `ssl` option of `pg`'s client options.
 */
export function sslOptions(tls: TlsSettings, ca: string | undefined): ClientConfig['ssl'] {
  // What every mode that checks the certificate starts from: one no authority trusted signed is
  // refused, against the authority given or those Bun trusts
  const checked = { rejectUnauthorized: true, ...(ca === undefined ? {} : { ca }) };

  // Each mode, as the table above lays out
  switch (tls.mode) {
    case 'disable':
      return false;
    case 'require':
      return { rejectUnauthorized: false };
    case 'verify-ca':
      // The signature is checked; the name the certificate holds is not
      return { ...checked, checkServerIdentity: () => undefined };
    case 'verify-full': {
      const { serverName } = tls;
      // pg sends the host as the TLS server name for every host name, over a servername given,
      // so the name is checked here
      return serverName === undefined
        ? checked
        : {
            ...checked,
            checkServerIdentity: (_, certificate) => checkServerIdentity(serverName, certificate)
          };
    }
  }
}
