// A connection opened to one database, as its settings say: the certificate authority's file read
// first, then `pg` connected with the client options `clientConfig` builds, every failure said in
// a person's words by `explain`

import { readFileSync } from 'node:fs';
import { Client } from 'pg';

import { errorCode, reason } from '@bfloo/error-code';
import { asPath, asVariable, say } from '@bfloo/words';

import { clientConfig } from './client-config.ts';
import { closeConnection } from './close.ts';
import { explain, type Failure } from './explain.ts';
import { namesOf, type Settings } from './settings.ts';

// The certificate authority the settings name, as PEM text, or why it can't be read or holds no
// certificate, said in the words of the way the connection is written; none named, none read
function authorityOf(settings: Settings): { ca?: string } | { problem: Failure } {
  // 1. None named: the authorities Bun trusts
  const { caFile } = settings.tls;
  if (caFile === undefined) {
    return {};
  }

  // 2. The file, read whole, or why it can't be; the program's name for the file starts the
  // phrase (`namesOf`: neutral words when it gives none)
  const named =
    settings.url === undefined
      ? say`${namesOf(settings).caFile} names ${asPath(caFile)}`
      : say`${asVariable(settings.url)}'s sslrootcert names ${asPath(caFile)}`;
  let ca: string;
  try {
    ca = readFileSync(caFile, 'utf8');
  } catch (error) {
    const code = errorCode(error);
    return {
      problem: {
        what:
          code === 'ENOENT'
            ? say`${named}, which doesn't exist`
            : say`${named}, which can't be read: ${reason(code ?? String(error))}`
      }
    };
  }

  // 3. A certificate in it, under any of the headers Node reads: an empty file would leave pg the
  // authorities Bun trusts, in place of the one named
  return /-----BEGIN (TRUSTED |X509 )?CERTIFICATE-----/.test(ca)
    ? { ca }
    : { problem: { what: say`${named}, which holds no certificate` } };
}

/**
 * Opens a connection to one database, as its settings say: its certificate authority's file read
 * first, when they name one, and refused when it is missing, can't be read or holds no
 * certificate; then `pg` connected with `clientConfig`'s options (the settings' time limits, named
 * `bfloo`, no `~/.pgpass`, TLS as the settings decide). Its `error` events are heard, so a server
 * that ends the session can't end bfloo's process; what it does then fails.
 *
 * @param settings - How the database is reached ({@link Settings}).
 * @param options - `keepAlive`: the connection sits idle for long and must not be dropped
 * silently by the network (see `clientConfig`); left out: no probe.
 * @returns The connection, open, for the caller to end; or why it couldn't be opened, in a
 * person's words (`explain`: a {@link Failure}), with nothing left open.
 */
export async function openConnection(
  settings: Settings,
  options: { keepAlive?: boolean } = {}
): Promise<{ client: Client } | { problem: Failure }> {
  // 1. The authority to check the server against
  const authority = authorityOf(settings);
  if ('problem' in authority) {
    return authority;
  }

  // 2. The client, its `error` events heard
  const client = new Client(clientConfig(settings, authority.ca, options));
  client.on('error', () => {});

  // 3. Connected, or ended and the failure said in words
  try {
    await client.connect();
    return { client };
  } catch (error) {
    await closeConnection(client);
    return { problem: explain(error, settings) };
  }
}
