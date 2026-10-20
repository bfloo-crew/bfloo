// The credential check, .husky/checks/no-secrets.sh, run in throwaway repositories: what it
// refuses when staged and in a range, what it lets through, and this repository's own files

import { beforeEach, describe, expect, test } from 'bun:test';
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { createRepo, git } from '@bfloo/test-harness';

import { type CheckRun, ROOT, runCheck } from './test/checks.ts';

// Every fake credential is written in pieces and joined when the test runs: written whole, it would
// be the very thing the check refuses, and this file could never be committed
const fake = (...pieces: string[]) => pieces.join('');

// A GitHub token's shape, fake
const TOKEN = fake('ghp_', '0123456789abcdefghijklmnopqrstuvwxyzAB');

// 300 lines of about 45 bytes: a NUL after them comes well past the first 8000 bytes, where git
// stops looking for one to call a file binary
const FILLER = Array.from(
  { length: 300 },
  (_, line) => `line ${line} of filler, past git's binary test`
).join('\n');

// What the check gives when it passes: exit code 0, and nothing printed
const PASSED: CheckRun = { exitCode: 0, output: '' };

// What the check prints when it refuses a staged change, each reason on a line of its own
function refusedStaged(...reasons: string[]): CheckRun {
  return {
    exitCode: 1,
    output:
      'x Blocked: this looks like a credential.\n' +
      reasons.map((reason) => `  ${reason}\n`).join('') +
      '\n' +
      '  Unstage it:              git restore --staged <file>\n' +
      '  Template values belong in .env.example, as placeholders: <your key>, ${VAR}\n' +
      '  A false alarm:           change the line so it no longer has the shape the check matches\n' +
      "  Only if that can't be:   git commit --no-verify -s  (it skips the other hooks too)\n"
  };
}

// What the check prints when it refuses a range, which CI checks after the push
function refusedRange(...reasons: string[]): CheckRun {
  return {
    exitCode: 1,
    output:
      'x Blocked: this looks like a credential.\n' +
      reasons.map((reason) => `  ${reason}\n`).join('') +
      '\n' +
      '  If it is real: rotate it now, since it is already pushed, then remove it from the branch\n' +
      '  Template values belong in .env.example\n' +
      '  A false alarm: change the line so it no longer has the shape the check matches\n'
  };
}

describe('no-secrets.sh, on what is staged', () => {
  // The test's repository, made before each test
  let repo = '';

  beforeEach(() => {
    repo = createRepo();
  });

  // Stages one file with this content, and runs the check as the pre-commit hook does
  function checkLine(content: string): CheckRun {
    writeFileSync(join(repo, 'case.txt'), `${content}\n`);
    git(repo, 'add', 'case.txt');
    return runCheck('no-secrets.sh', repo);
  }

  // Stages a file at this path, whatever it holds, and runs the check. The path is taken
  // literally, so a name like `.en[v]` isn't read as a pattern by git itself
  function checkName(path: string): CheckRun {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), 'x\n');
    git(repo, '--literal-pathspecs', 'add', '--force', '--', path);
    return runCheck('no-secrets.sh', repo);
  }

  test.each([
    {
      what: 'a Postgres URL with a password',
      line: fake('url = "postgres://admin:', 'Zx9vQ2mLp4@db.prod.internal:5432/app"'),
      reasons: ['a Postgres connection string with a password']
    },
    {
      what: 'a password with $ in it',
      line: fake('postgres://app:', 'pa$$word1@db.prod.internal:5432/app'),
      reasons: ['a Postgres connection string with a password']
    },
    {
      what: 'a password with * in it',
      line: fake('postgres://app:', 'pa*ss@db.prod.internal/app'),
      reasons: ['a Postgres connection string with a password']
    },
    {
      what: 'a real URL beside a local one',
      line: fake('postgres://app:', 'realprodpw@db.prod.com/x # dev: postgres://u:p@localhost/'),
      reasons: ['a Postgres connection string with a password']
    },
    {
      what: 'a password URL parameter',
      line: fake('postgres://app@db.prod.internal/app?pass', 'word=s3cretValue'),
      reasons: ['a password in a connection parameter']
    },
    {
      what: "libpq's keyword form",
      line: fake('host=db.prod pass', 'word=s3cretValue dbname=app'),
      reasons: ['a password in a connection parameter']
    },
    {
      what: 'a JDBC URL parameter',
      line: fake('jdbc:postgresql://db/app?user=a&pass', 'word=s3cretValue'),
      reasons: ['a password in a connection parameter']
    },
    {
      what: 'a service file line',
      line: fake('pass', 'word=Zx9vQ2mLp4'),
      reasons: ['a password in a connection parameter']
    },
    {
      what: 'a localhost look-alike host',
      line: fake('postgres://u:', 'devpw1@localhost.evil.com/x'),
      reasons: ['a Postgres connection string with a password']
    },
    {
      what: 'a host hidden behind localhost@',
      line: fake('postgres://u:', 'devpw1@localhost@evil.com/x'),
      reasons: ['a Postgres connection string with a password']
    },
    {
      what: 'a password variable',
      line: fake('PGPASS', 'WORD=Zx9vQ2mLp4abcdefgh'),
      reasons: ['a secret assigned to a variable']
    },
    {
      what: 'a password with ! and #',
      line: fake('PGPASS', 'WORD=Sup3r!Secret#Pw99xx'),
      reasons: ['a secret assigned to a variable']
    },
    {
      what: 'a variable before a command',
      line: fake('$ PGPASS', 'WORD=abcdefgh12345678 psql'),
      reasons: ['a secret assigned to a variable']
    },
    {
      what: 'a variable among others',
      line: fake('FOO=1 PGPASS', 'WORD=abcdefgh12345678 psql'),
      reasons: ['a secret assigned to a variable']
    },
    {
      what: 'a docker -e variable',
      line: fake('docker run -e PGPASS', 'WORD=abcdefgh12345678 x'),
      reasons: ['a secret assigned to a variable']
    },
    {
      what: 'an exported quoted variable',
      line: fake('export DATABASE_PASS', 'WORD="abcdefgh12345678"'),
      reasons: ['a secret assigned to a variable']
    },
    {
      what: 'a variable with $$ in it',
      line: fake('PGPASS', 'WORD=pa$$word12'),
      reasons: ['a secret assigned to a variable']
    },
    {
      what: 'an npm token',
      line: fake('token: npm_', 'abcdefghijklmnopqrstuvwxyz0123456789'),
      reasons: ['an npm token']
    },
    {
      what: "an .npmrc's auth token",
      line: fake('//registry.npmjs.org/:_auth', 'Token=0f1e2d3c-aaaa-bbbb-cccc-1234567890ab'),
      reasons: ['an npm token']
    },
    // On its own, so only the AI-key rule can catch it
    {
      what: 'an Anthropic key',
      line: fake('sk-', 'ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCD'),
      reasons: ['an AI provider key']
    },
    {
      what: 'an Anthropic key assigned to a variable',
      line: fake('ANTHROPIC_API_KEY=sk-', 'ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCD'),
      reasons: ['an AI provider key', 'a secret assigned to a variable']
    },
    {
      what: 'an OpenAI key',
      line: fake('key = "sk-', 'proj-abcdefghijklmnopqrstuvwxyz0123456789ABCD"'),
      reasons: ['an AI provider key']
    },
    {
      what: 'an AWS access key id',
      line: fake('aws_access_key_id = AKIA', 'ABCDEFGHIJKLMNOP'),
      reasons: ['an AWS key']
    },
    {
      what: 'an AWS secret key',
      line: fake('aws_secret_access_key = ', 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJ0123'),
      reasons: ['an AWS key']
    },
    { what: 'a GitHub token', line: TOKEN, reasons: ['a GitHub token'] },
    { what: 'a GitHub token after ++', line: `++ ${TOKEN}`, reasons: ['a GitHub token'] },
    {
      what: 'a PGP private key',
      line: fake('-----BEGIN PGP PRIVATE ', 'KEY BLOCK-----'),
      reasons: ['a private key block']
    },
    {
      what: 'an SSH private key',
      line: fake('-----BEGIN OPENSSH PRIVATE ', 'KEY-----'),
      reasons: ['a private key block']
    }
  ])('refuses $what in an added line', ({ line, reasons }) => {
    expect(checkLine(line)).toEqual(refusedStaged(...reasons));
  });

  test.each([
    {
      what: 'a local test database',
      line: 'url = "postgres://postgres:postgres@localhost:5433/test"'
    },
    { what: 'a password on 127.0.0.1', line: 'postgres://u:Zx9vQ2mLp4@127.0.0.1:5433/test' },
    { what: 'a password on [::1]', line: 'postgres://u:Zx9vQ2mLp4@[::1]:5433/test' },
    { what: 'a documentation host', line: 'postgresql://user:password@host:5432/db' },
    { what: 'a <password> placeholder', line: 'postgres://user:<password>@db.acme.io/app' },
    { what: 'a ${VAR} placeholder', line: 'postgres://user:${PGPASSWORD}@db.acme.io/app' },
    { what: 'a $VAR placeholder', line: 'postgres://user:$PGPASS@db.acme.io/app' },
    { what: 'a *** placeholder', line: 'postgres://user:***@db.acme.io/app' },
    { what: 'an example.com host', line: 'postgres://user:pw@db.example.com/app' },
    { what: 'the postgres placeholder word', line: 'postgres://postgres:postgres@db:5432/app' },
    { what: 'a local URL in backticks', line: 'see `postgres://u:devpw1@localhost`.' },
    { what: 'a local URL in parentheses', line: '(postgres://u:devpw1@localhost)' },
    { what: 'a $VAR keyword value', line: 'host=localhost password=$PGPASSWORD' },
    { what: 'a password property', line: 'const password = input.password;' },
    { what: 'a GitHub secret reference', line: 'PGPASSWORD=${{ secrets.PG }}' },
    { what: 'a $VAR reference', line: 'PGPASSWORD=$PGPASSWORD' },
    { what: 'a local database password', line: 'POSTGRES_PASSWORD=postgres' },
    {
      what: 'a docker local password',
      line: 'docker run -e POSTGRES_PASSWORD=postgres postgres:16'
    },
    { what: 'a secret file path', line: 'PASSWORD_FILE=/run/secrets/db_password' },
    { what: 'a token file path', line: 'TOKEN_FILE=/etc/bfloo/token.txt' },
    { what: 'a short number', line: 'MAX_TOKEN_COUNT=1000' },
    { what: 'a long number', line: 'TOKEN_TTL_MS=86400000' },
    { what: 'a <placeholder>', line: 'PGPASSWORD=<your password>' },
    { what: 'a change-me template', line: 'SESSION_SECRET=change-me-in-production' },
    { what: 'a your- template', line: 'ANTHROPIC_API_KEY=your-api-key' },
    { what: 'an exported your- template', line: 'export ANTHROPIC_API_KEY=your-api-key' },
    { what: 'an .npmrc token reference', line: '//registry.npmjs.org/:_authToken=${NPM_TOKEN}' },
    { what: 'a word that contains sk-ant', line: 'const risk = "task-ant-handler"' },
    {
      what: 'an identifier that starts like an AWS key',
      line: 'const AKIAABCDEFGHIJKLMNOPQRS = 1'
    },
    { what: 'a public certificate', line: '-----BEGIN CERTIFICATE-----' },
    { what: 'ordinary code', line: 'export function createDiskMasks() {}' }
  ])('lets through $what', ({ line }) => {
    expect(checkLine(line)).toEqual(PASSED);
  });

  test.each([
    { path: '.env', reason: '.env (environment file)' },
    { path: 'packages/cli/.env.local', reason: 'packages/cli/.env.local (environment file)' },
    { path: 'id_rsa', reason: 'id_rsa (private SSH key)' },
    { path: 'deploy/id_ed25519', reason: 'deploy/id_ed25519 (private SSH key)' },
    { path: 'certs/client.p12', reason: 'certs/client.p12 (key store)' },
    { path: '.pgpass', reason: '.pgpass (password file)' },
    { path: 'keys/prod.json', reason: 'keys/prod.json (keys directory)' },
    { path: 'clé/.env', reason: 'clé/.env (environment file)' },
    { path: '[a].env/.env', reason: '[a].env/.env (environment file)' }
  ])('refuses a file named $path', ({ path, reason }) => {
    expect(checkName(path)).toEqual(refusedStaged(reason));
  });

  test.each([
    { path: '.env.example' },
    { path: 'deploy/id_ed25519.pub' },
    { path: 'test/fixtures/ca.pem' },
    { path: 'packages/example/src/keys/order.ts' },
    // Split at its spaces, this name would yield `.env` and be refused for a file it isn't
    { path: 'notes about .env' }
  ])('lets through a file named $path', ({ path }) => {
    expect(checkName(path)).toEqual(PASSED);
  });

  // Expanded as a pattern, the staged `.en[v]` would become the unstaged `.env` beside it
  test('takes a name that looks like a pattern as that name', () => {
    writeFileSync(join(repo, '.env'), 'x\n');

    expect(checkName('.en[v]')).toEqual(PASSED);
  });

  // Colour codes or an external diff tool would hide every added line from a check that read git's
  // output as configured
  test.each([
    { key: 'color.ui', value: 'always' },
    { key: 'diff.external', value: '/usr/bin/true' }
  ])('finds a token with $key set to $value', ({ key, value }) => {
    git(repo, 'config', key, value);

    expect(checkLine(TOKEN)).toEqual(refusedStaged('a GitHub token'));
  });

  // git reads a file with a NUL in its first 8000 bytes as binary; past that the file is text to
  // git, and the NUL must not stop the check reading the lines after it
  test('finds a token past a NUL in a text file', () => {
    expect(checkLine(`${FILLER}\na NUL here: \0\n${TOKEN}`)).toEqual(
      refusedStaged('a GitHub token')
    );
  });
});

// The way CI runs it: what <head> adds on top of where it left <base>, and nothing staged
describe('no-secrets.sh in range mode', () => {
  // A repository of three commits: clean (a harmless file) <- leaky (adds the token) <- a third
  // that adds another harmless file
  function rangedRepo() {
    // A commit that adds one file, giving back its hash
    const repo = createRepo();
    const add = (file: string, content: string) => {
      writeFileSync(join(repo, file), `${content}\n`);
      git(repo, 'add', file);
      git(repo, 'commit', '--quiet', '--message', `chore: ${file}`);
      return git(repo, 'rev-parse', 'HEAD').trim();
    };

    // The three commits, in order
    const clean = add('a.txt', 'harmless');
    const leaky = add('b.txt', TOKEN);
    add('c.txt', 'also harmless');
    return { repo, clean, leaky };
  }

  test('refuses a token the range adds', () => {
    const { repo, clean } = rangedRepo();

    expect(runCheck('no-secrets.sh', repo, clean, 'HEAD')).toEqual(refusedRange('a GitHub token'));
  });

  test('reads only the range: a token added before it, or staged, is not its business', () => {
    const { repo, leaky } = rangedRepo();
    writeFileSync(join(repo, 'staged.txt'), `${TOKEN}\n`);
    git(repo, 'add', 'staged.txt');

    expect(runCheck('no-secrets.sh', repo, leaky, 'HEAD')).toEqual(PASSED);
  });

  test('fails on a range git cannot resolve, rather than finding nothing', () => {
    const { repo } = rangedRepo();

    const run = runCheck('no-secrets.sh', repo, 'no-such-ref', 'HEAD');

    // What follows is git's own wording; that it is git's error, and no refusal, is the point
    expect(run.exitCode).toBe(1);
    expect(run.output).toStartWith('fatal: ');
  });

  test.each([
    { call: 'an empty base', args: ['', 'HEAD'] },
    { call: 'an empty head', args: ['HEAD', ''] },
    { call: 'one argument', args: ['HEAD'] },
    { call: 'three arguments', args: ['HEAD', 'HEAD', 'HEAD'] }
  ])('refuses $call', ({ args }) => {
    const { repo } = rangedRepo();

    expect(runCheck('no-secrets.sh', repo, ...args)).toEqual({
      exitCode: 2,
      output: 'x Usage: sh .husky/checks/no-secrets.sh [<base> <head>]\n'
    });
  });
});

// A copy of a repository (this one unless given another), as it would be committed, in a
// repository of its own with every file staged, and the list of files copied
function copyOfRepository(source = ROOT): { copy: string; files: string[] } {
  // 1. The repository to copy into
  const copy = createRepo();

  // 2. The files to copy: committed or not, but never what .gitignore leaves out, nor a file
  // deleted but not yet staged as deleted, which git still lists and isn't there to copy. Each
  // list is git's own, every path ending in a NUL
  const listed = (...args: string[]) =>
    git(source, 'ls-files', '-z', ...args)
      .split('\0')
      .filter(Boolean);
  const deleted = new Set(listed('--deleted'));
  const files = listed('--cached', '--others', '--exclude-standard').filter(
    (path) => !deleted.has(path)
  );

  // 3. Each copied to the same path in the copy
  for (const path of files) {
    mkdirSync(dirname(join(copy, path)), { recursive: true });
    cpSync(join(source, path), join(copy, path));
  }

  // 4. All of it staged in the copy; --force, as a file .gitignore would leave out is still
  // checked once it is forced in
  git(copy, 'add', '--all', '--force');
  return { copy, files };
}

// The repository as it would be committed, the check's own source and this spec included: a rule
// that matched its own description would refuse every commit
test("no-secrets.sh passes the repository's own files", () => {
  const { copy, files } = copyOfRepository();

  const run = runCheck('no-secrets.sh', copy);

  // An empty copy would pass by checking nothing
  expect(files).toContain('.husky/checks/no-secrets.sh');
  expect(run).toEqual(PASSED);
}, 30_000);

describe('copyOfRepository', () => {
  test('leaves out a file deleted but not yet staged as deleted', () => {
    const repo = createRepo();
    writeFileSync(join(repo, 'kept.txt'), 'kept\n');
    writeFileSync(join(repo, 'gone.txt'), 'gone\n');
    git(repo, 'add', '--all');
    git(repo, 'commit', '--quiet', '--message', 'chore: two files');
    rmSync(join(repo, 'gone.txt'));

    expect(copyOfRepository(repo).files).toEqual(['kept.txt']);
  });
});
