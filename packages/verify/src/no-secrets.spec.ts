// Packages
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

// Project
import { createRepo, git, ROOT, runCheck } from './test/git-repo.ts';

// Every fake credential is written in pieces and joined when the test runs: written whole, it would
// be the very thing the check refuses, and this file could never be committed
const fake = (...pieces: string[]) => pieces.join('');

let repo = '';

beforeAll(() => {
  repo = createRepo();
});

afterAll(() => {
  if (repo) {
    rmSync(repo, { recursive: true, force: true });
  }
});

// Stages one file with this content, runs the check as the pre-commit hook does, then unstages it
function checkLine(content: string): number {
  writeFileSync(join(repo, 'case.txt'), `${content}\n`);
  git(repo, 'add', 'case.txt');
  const { exitCode } = runCheck('no-secrets.sh', repo);
  git(repo, 'rm', '--quiet', '--cached', 'case.txt');
  return exitCode;
}

// Stages a file at this path, whatever it holds, runs the check, then unstages it. The path is
// taken literally, so a name like `.en[v]` isn't read as a pattern by git itself
function checkName(path: string): number {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), 'x\n');
  git(repo, '--literal-pathspecs', 'add', '--force', '--', path);
  const { exitCode } = runCheck('no-secrets.sh', repo);
  git(repo, '--literal-pathspecs', 'rm', '--quiet', '--cached', '--', path);
  return exitCode;
}

describe('no-secrets.sh refuses a credential in an added line', () => {
  test.each([
    [
      'a Postgres URL with a password',
      fake('url = "postgres://admin:', 'Zx9vQ2mLp4@db.prod.internal:5432/app"')
    ],
    ['a password with $ in it', fake('postgres://app:', 'pa$$word1@db.prod.internal:5432/app')],
    ['a password with * in it', fake('postgres://app:', 'pa*ss@db.prod.internal/app')],
    [
      'a real URL beside a local one',
      fake('postgres://app:', 'realprodpw@db.prod.com/x # dev: postgres://u:p@localhost/')
    ],
    [
      'a password URL parameter',
      fake('postgres://app@db.prod.internal/app?pass', 'word=s3cretValue')
    ],
    ["libpq's keyword form", fake('host=db.prod pass', 'word=s3cretValue dbname=app')],
    ['a JDBC URL parameter', fake('jdbc:postgresql://db/app?user=a&pass', 'word=s3cretValue')],
    ['a service file line', fake('pass', 'word=Zx9vQ2mLp4')],
    ['a localhost look-alike host', fake('postgres://u:', 'devpw1@localhost.evil.com/x')],
    ['a host hidden behind localhost@', fake('postgres://u:', 'devpw1@localhost@evil.com/x')],
    ['a password variable', fake('PGPASS', 'WORD=Zx9vQ2mLp4abcdefgh')],
    ['a password with ! and #', fake('PGPASS', 'WORD=Sup3r!Secret#Pw99xx')],
    ['a variable before a command', fake('$ PGPASS', 'WORD=abcdefgh12345678 psql')],
    ['a variable among others', fake('FOO=1 PGPASS', 'WORD=abcdefgh12345678 psql')],
    ['a docker -e variable', fake('docker run -e PGPASS', 'WORD=abcdefgh12345678 x')],
    ['an exported quoted variable', fake('export DATABASE_PASS', 'WORD="abcdefgh12345678"')],
    ['a variable with $$ in it', fake('PGPASS', 'WORD=pa$$word12')],
    ['an npm token', fake('token: npm_', 'abcdefghijklmnopqrstuvwxyz0123456789')],
    [
      "an .npmrc's auth token",
      fake('//registry.npmjs.org/:_auth', 'Token=0f1e2d3c-aaaa-bbbb-cccc-1234567890ab')
    ],
    [
      'an Anthropic key',
      fake('ANTHROPIC_API_KEY=sk-', 'ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCD')
    ],
    ['an OpenAI key', fake('key = "sk-', 'proj-abcdefghijklmnopqrstuvwxyz0123456789ABCD"')],
    ['an AWS access key id', fake('aws_access_key_id = AKIA', 'ABCDEFGHIJKLMNOP')],
    [
      'an AWS secret key',
      fake('aws_secret_access_key = ', 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJ0123')
    ],
    ['a GitHub token', fake('ghp_', '0123456789abcdefghijklmnopqrstuvwxyzAB')],
    ['a GitHub token after ++', fake('++ ghp_', '0123456789abcdefghijklmnopqrstuvwxyzAB')],
    ['a PGP private key', fake('-----BEGIN PGP PRIVATE ', 'KEY BLOCK-----')],
    ['an SSH private key', fake('-----BEGIN OPENSSH PRIVATE ', 'KEY-----')]
  ])('%s', (_name, line) => {
    expect(checkLine(line)).toBe(1);
  });
});

describe('no-secrets.sh lets through what only looks like one', () => {
  test.each([
    ['a local test database', 'url = "postgres://postgres:postgres@localhost:5433/test"'],
    ['a password on 127.0.0.1', 'postgres://u:Zx9vQ2mLp4@127.0.0.1:5433/test'],
    ['a password on [::1]', 'postgres://u:Zx9vQ2mLp4@[::1]:5433/test'],
    ['a documentation host', 'postgresql://user:password@host:5432/db'],
    ['a <password> placeholder', 'postgres://user:<password>@db.acme.io/app'],
    ['a ${VAR} placeholder', 'postgres://user:${PGPASSWORD}@db.acme.io/app'],
    ['a $VAR placeholder', 'postgres://user:$PGPASS@db.acme.io/app'],
    ['a *** placeholder', 'postgres://user:***@db.acme.io/app'],
    ['an example.com host', 'postgres://user:pw@db.example.com/app'],
    ['the postgres placeholder word', 'postgres://postgres:postgres@db:5432/app'],
    ['a local URL in backticks', 'see `postgres://u:devpw1@localhost`.'],
    ['a local URL in parentheses', '(postgres://u:devpw1@localhost)'],
    ['a $VAR keyword value', 'host=localhost password=$PGPASSWORD'],
    ['a password property', 'const password = input.password;'],
    ['a GitHub secret reference', 'PGPASSWORD=${{ secrets.PG }}'],
    ['a $VAR reference', 'PGPASSWORD=$PGPASSWORD'],
    ['a local database password', 'POSTGRES_PASSWORD=postgres'],
    ['a docker local password', 'docker run -e POSTGRES_PASSWORD=postgres postgres:16'],
    ['a secret file path', 'PASSWORD_FILE=/run/secrets/db_password'],
    ['a token file path', 'TOKEN_FILE=/etc/bfloo/token.txt'],
    ['a short number', 'MAX_TOKEN_COUNT=1000'],
    ['a long number', 'TOKEN_TTL_MS=86400000'],
    ['a <placeholder>', 'PGPASSWORD=<your password>'],
    ['a change-me template', 'SESSION_SECRET=change-me-in-production'],
    ['a your- template', 'ANTHROPIC_API_KEY=your-api-key'],
    ['an exported your- template', 'export ANTHROPIC_API_KEY=your-api-key'],
    ['an .npmrc token reference', '//registry.npmjs.org/:_authToken=${NPM_TOKEN}'],
    ['a word that contains sk-ant', 'const risk = "task-ant-handler"'],
    ['an identifier that starts like an AWS key', 'const AKIAABCDEFGHIJKLMNOPQRS = 1'],
    ['a public certificate', '-----BEGIN CERTIFICATE-----'],
    ['ordinary code', 'export function createDiskMasks() {}']
  ])('%s', (_name, line) => {
    expect(checkLine(line)).toBe(0);
  });
});

describe('no-secrets.sh judges file names', () => {
  test.each([
    ['.env', 1],
    ['packages/cli/.env.local', 1],
    ['.env.example', 0],
    ['id_rsa', 1],
    ['deploy/id_ed25519', 1],
    ['deploy/id_ed25519.pub', 0],
    ['certs/client.p12', 1],
    ['test/fixtures/ca.pem', 0],
    ['.pgpass', 1],
    ['keys/prod.json', 1],
    ['packages/example/src/keys/order.ts', 0],
    ['clé/.env', 1],
    ['[a].env/.env', 1],
    // Split at its spaces, this name would yield `.env` and be refused for a file it isn't
    ['notes about .env', 0]
  ])('%s', (path, expected) => {
    expect(checkName(path)).toBe(expected);
  });

  // Expanded as a pattern, the staged `.en[v]` would become the unstaged `.env` beside it
  test('takes a name that looks like a pattern as that name', () => {
    writeFileSync(join(repo, '.env'), 'x\n');
    try {
      expect(checkName('.en[v]')).toBe(0);
    } finally {
      rmSync(join(repo, '.env'));
    }
  });
});

describe('no-secrets.sh reads the diff whatever the settings', () => {
  const token = fake('ghp_', '0123456789abcdefghijklmnopqrstuvwxyzAB');

  // Colour codes or an external diff tool would hide every added line from a check that read
  // git's output as configured
  test.each([
    ['color.ui', 'always'],
    ['diff.external', '/usr/bin/true']
  ])('with %s set to %s', (key, value) => {
    git(repo, 'config', key, value);
    try {
      expect(checkLine(token)).toBe(1);
    } finally {
      git(repo, 'config', '--unset', key);
    }
  });

  // git reads a file with a NUL in its first 8000 bytes as binary; past that the file is text to
  // git, and the NUL must not stop the check reading the lines after it
  test('past a NUL in a text file', () => {
    // 300 lines of about 45 bytes, so the NUL comes well past git's first 8000
    const line = (i: number) => `line ${i} of filler, past git's binary test`;
    const text = Array.from({ length: 300 }, (_, i) => line(i)).join('\n');
    expect(checkLine(`${text}\na NUL here: \0\n${token}`)).toBe(1);
  });
});

// The way CI runs it: what <head> adds on top of where it left <base>, and nothing staged
describe('no-secrets.sh in range mode', () => {
  const token = fake('ghp_', '0123456789abcdefghijklmnopqrstuvwxyzAB');
  let ranged = '';
  let clean = '';
  let leaky = '';

  // clean (a harmless file) <- leaky (adds the token) <- fixed (adds another harmless file)
  beforeAll(() => {
    ranged = createRepo();
    writeFileSync(join(ranged, 'a.txt'), 'harmless\n');
    git(ranged, 'add', 'a.txt');
    git(ranged, 'commit', '--quiet', '--message', 'chore: a');
    clean = git(ranged, 'rev-parse', 'HEAD').trim();
    writeFileSync(join(ranged, 'b.txt'), `${token}\n`);
    git(ranged, 'add', 'b.txt');
    git(ranged, 'commit', '--quiet', '--message', 'chore: b');
    leaky = git(ranged, 'rev-parse', 'HEAD').trim();
    writeFileSync(join(ranged, 'c.txt'), 'also harmless\n');
    git(ranged, 'add', 'c.txt');
    git(ranged, 'commit', '--quiet', '--message', 'chore: c');
  });

  afterAll(() => {
    if (ranged) {
      rmSync(ranged, { recursive: true, force: true });
    }
  });

  test('refuses a token the range adds', () => {
    expect(runCheck('no-secrets.sh', ranged, clean, 'HEAD').exitCode).toBe(1);
  });

  test('reads only the range: a token added before it, or staged, is not its business', () => {
    writeFileSync(join(ranged, 'staged.txt'), `${token}\n`);
    git(ranged, 'add', 'staged.txt');
    try {
      expect(runCheck('no-secrets.sh', ranged, leaky, 'HEAD').exitCode).toBe(0);
    } finally {
      git(ranged, 'rm', '--quiet', '--cached', 'staged.txt');
    }
  });

  test('fails on a range git cannot resolve, rather than finding nothing', () => {
    expect(runCheck('no-secrets.sh', ranged, 'no-such-ref', 'HEAD').exitCode).toBe(1);
  });

  test.each([
    ['an empty base', ['', 'HEAD']],
    ['an empty head', ['HEAD', '']],
    ['one argument', ['HEAD']],
    ['three arguments', ['HEAD', 'HEAD', 'HEAD']]
  ])('refuses %s', (_name, args) => {
    expect(runCheck('no-secrets.sh', ranged, ...args).exitCode).toBe(2);
  });
});

// The repository as it would be committed, the check's own source and this spec included: a rule
// that matched its own description would refuse every commit
test("no-secrets.sh passes the repository's own files", () => {
  const copy = createRepo();
  try {
    const command = ['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'];
    const listed = Bun.spawnSync(command, { cwd: ROOT });
    const files = listed.stdout.toString().split('\0').filter(Boolean);
    // An empty list would pass by checking nothing
    expect(listed.success).toBe(true);
    expect(files).toContain('.husky/checks/no-secrets.sh');

    for (const path of files) {
      mkdirSync(dirname(join(copy, path)), { recursive: true });
      cpSync(join(ROOT, path), join(copy, path));
    }
    // --force: a file .gitignore would leave out is still checked once it is forced in
    git(copy, 'add', '--all', '--force');

    expect(runCheck('no-secrets.sh', copy)).toEqual({ exitCode: 0, output: '' });
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
}, 30_000);
