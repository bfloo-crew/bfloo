// Test only: the TLS certificates the test script (run.ts) makes for each run's PostgreSQL, with
// this machine's openssl, as the image has none (docs/testing/integration.md, "TLS")

import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** The certificates of a run's PostgreSQL, as PEM text. */
export interface Certificates {
  /** The certificate authority that signed the server's certificate. */
  authority: string;
  /** An authority that signed nothing: a server checked against it is untrusted. */
  otherAuthority: string;
  /** The server's certificate, for each of {@link SERVER_NAMES}. */
  serverCertificate: string;
  /** The server's private key. It goes to the container, never to a spec. */
  serverKey: string;
  /**
   * A certificate the authority signed for the same names, valid only on 1 January 2020: what a
   * stand-in server shows, for a spec to meet an expired certificate.
   */
  expiredCertificate: string;
  /** The expired certificate's own key, which the stand-in needs: never the server's. */
  expiredKey: string;
}

/** The names the server's certificate is for. */
export const SERVER_NAMES: readonly string[] = ['localhost', '127.0.0.1'];

// openssl's settings, which every command reads as OPENSSL_CONF and those that make certificates
// are also given by name, so neither the system's config nor a developer's own changes what is
// made. The name section is in the prompting form, as LibreSSL refuses an empty one: `-subj`
// gives every name, and no command prompts (as of 2026-10-18, LibreSSL 3.3.6 and OpenSSL 3.6.4).
// The `ca` sections let `openssl ca` sign with dates in the past, which `x509 -req` can't before
// OpenSSL 3.4, newer than CI's Ubuntu (as of 2026-10-19)
const CONFIG = `[req]
distinguished_name = name

[name]
commonName = Common Name

[authority]
basicConstraints = critical, CA:TRUE
keyUsage = critical, keyCertSign, cRLSign
subjectKeyIdentifier = hash

[server]
basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature
extendedKeyUsage = serverAuth
subjectAltName = ${SERVER_NAMES.map((name) => (/^[\d.]+$/.test(name) ? `IP:${name}` : `DNS:${name}`)).join(', ')}

[ca]
default_ca = expired

[expired]
database = index.txt
new_certs_dir = .
serial = serial
default_md = sha256
policy = anything
unique_subject = no

[anything]
commonName = supplied
`;

// The one day the expired certificate is valid, as `openssl ca` writes a date: UTCTime
const EXPIRED = { from: '200101000000Z', until: '200102000000Z' };

// A certificate lives two days: past the longest run, and short enough that one left behind is
// soon worthless
const DAYS = '2';

// How long one openssl command may take
const TIMEOUT = 20_000;

// Runs openssl in a folder with the environment given, its input closed so it can never wait for
// an answer
function openssl(folder: string, args: string[], env = process.env) {
  return Bun.spawnSync(['openssl', ...args], {
    cwd: folder,
    env,
    stdin: 'ignore',
    timeout: TIMEOUT
  });
}

/**
 * Says why openssl can't make certificates here, if it can't.
 *
 * @returns `openssl isn't installed` or `openssl doesn't run`, or `undefined` when it runs.
 */
export function opensslProblem(): string | undefined {
  try {
    return openssl(tmpdir(), ['version']).success ? undefined : "openssl doesn't run";
  } catch {
    // Bun throws when the command isn't on the PATH
    return "openssl isn't installed";
  }
}

/**
 * Makes a run's certificates with openssl: an authority, a server certificate it signs for
 * {@link SERVER_NAMES}, another authority that signs nothing, and a certificate the authority
 * signs for the same names that expired on 2 January 2020, with a key of its own. The keys are EC
 * P-256. Every file is made in a folder of its own, removed before this returns, so no key stays
 * on disk.
 *
 * @param parent - The folder to work in: the system's temporary folder unless given.
 * @returns The certificates and the server's key, as PEM text.
 * @throws {Error} When an openssl command fails, with what it wrote or, when it wrote nothing, how
 * it ended; when one runs past 20 seconds; or when openssl isn't on the PATH.
 */
export function makeCertificates(parent = tmpdir()): Certificates {
  // 1. A folder of its own, and where the settings every command reads will be
  const folder = mkdtempSync(join(parent, 'bfloo-tls-'));
  const config = join(folder, 'openssl.cnf');

  // 2. One openssl command in it, a failure thrown with what openssl wrote, or how it ended
  const run = (args: string[]) => {
    const done = openssl(folder, args, { ...process.env, OPENSSL_CONF: config });
    if (done.success) {
      return;
    }
    const said = done.stderr.toString().trim();
    // Bun gives no exit code to a command a signal ended, its own time limit's included
    const ended =
      done.exitCode === null
        ? `it was stopped by ${done.signalCode ?? 'a signal'}, as it ran past ${TIMEOUT / 1000} s or was killed`
        : `it exited with code ${done.exitCode}`;
    throw new Error(`openssl ${args[0]} failed: ${said === '' ? ended : said}`);
  };
  // A file made there, as text
  const read = (file: string) => readFileSync(join(folder, file), 'utf8');

  try {
    // 3. The settings, then a key for each authority, the server and the expired certificate
    writeFileSync(config, CONFIG);
    for (const key of ['authority', 'other', 'server', 'expired']) {
      run(['ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', `${key}.key`]);
    }

    // 4. Each authority's certificate, signed by itself
    for (const [key, name] of [
      ['authority', 'bfloo test authority'],
      ['other', 'bfloo other authority']
    ]) {
      run([
        ...['req', '-x509', '-new', '-key', `${key}.key`, '-subj', `/CN=${name}`, '-days', DAYS],
        ...['-config', 'openssl.cnf', '-extensions', 'authority', '-out', `${key}.pem`]
      ]);
    }

    // 5. The server's request, then its certificate, signed by the authority for the server's
    // names. A serial given, at random, so openssl writes no serial file of its own
    run([
      ...['req', '-new', '-key', 'server.key', '-subj', '/CN=localhost'],
      ...['-config', 'openssl.cnf', '-out', 'server.csr']
    ]);
    run([
      ...['x509', '-req', '-in', 'server.csr', '-CA', 'authority.pem', '-CAkey', 'authority.key'],
      ...['-set_serial', `0x${randomBytes(8).toString('hex')}`, '-days', DAYS],
      ...['-extfile', 'openssl.cnf', '-extensions', 'server', '-out', 'server.pem']
    ]);

    // 6. The expired certificate, signed by the authority for the same names with dates in the
    // past, through `openssl ca` and the empty records it keeps
    writeFileSync(join(folder, 'index.txt'), '');
    writeFileSync(join(folder, 'serial'), `${randomBytes(8).toString('hex')}\n`);
    run([
      ...['req', '-new', '-key', 'expired.key', '-subj', '/CN=localhost'],
      ...['-config', 'openssl.cnf', '-out', 'expired.csr']
    ]);
    run([
      ...['ca', '-batch', '-config', 'openssl.cnf', '-in', 'expired.csr', '-notext'],
      ...['-cert', 'authority.pem', '-keyfile', 'authority.key', '-extensions', 'server'],
      ...['-startdate', EXPIRED.from, '-enddate', EXPIRED.until, '-out', 'expired.pem']
    ]);

    // 7. What the run needs, read back as text
    return {
      authority: read('authority.pem'),
      otherAuthority: read('other.pem'),
      serverCertificate: read('server.pem'),
      serverKey: read('server.key'),
      expiredCertificate: read('expired.pem'),
      expiredKey: read('expired.key')
    };
  } finally {
    // 8. The folder gone, keys and all, whatever happened
    rmSync(folder, { recursive: true, force: true });
  }
}
