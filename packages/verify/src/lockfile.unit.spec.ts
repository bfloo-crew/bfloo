// The lockfile rules on lockfiles written for each: the registry rule, the drift from each
// package.json and the catalogs, other package managers' lockfiles, and the packages listed

import { describe, expect, test } from 'bun:test';

import { lockedPackages, lockfileProblems, readManifests, strayLockfiles } from './lockfile.ts';
import { ROOT } from './test/checks.ts';

// A package from the default npm registry, as bun.lock writes one
const REGISTRY_ENTRY = ['ms@2.1.3', '', {}, 'sha512-abc'];

// A small lockfile and the package.json files it matches, for one change at a time
function sound() {
  // The lockfile: the root and the CLI as workspaces, a catalog, and one package from the registry,
  // its fields open for a test to change
  const lock: {
    lockfileVersion: unknown;
    workspaces: Record<string, unknown>;
    catalog?: unknown;
    catalogs?: unknown;
    packages: Record<string, unknown>;
  } = {
    lockfileVersion: 2,
    workspaces: {
      '': { name: 'root', devDependencies: { ms: 'catalog:', q: 'catalog:' } },
      'packages/cli': { name: '@x/cli', version: '0.0.0' }
    },
    catalog: { ms: '^2.1.3', q: '^1.0.0' },
    packages: {
      '@x/cli': ['@x/cli@workspace:packages/cli'],
      ms: REGISTRY_ENTRY
    }
  };

  // The package.json files it records, as they are
  const manifests = new Map<string, unknown>([
    [
      '',
      {
        name: 'root',
        devDependencies: { ms: 'catalog:', q: 'catalog:' },
        workspaces: { catalog: { ms: '^2.1.3', q: '^1.0.0' } }
      }
    ],
    ['packages/cli', { name: '@x/cli', version: '0.0.0' }]
  ]);
  return { lock, manifests };
}

describe('lockfileProblems', () => {
  test('passes a lockfile that matches its package.json files', () => {
    const { lock, manifests } = sound();

    expect(lockfileProblems(lock, manifests)).toEqual([]);
  });

  // The repository's own files, read as committed: the rule and the lockfile it guards agree
  test("passes the repository's own bun.lock", async () => {
    const lock: unknown = Bun.JSONC.parse(await Bun.file(`${ROOT}/bun.lock`).text());

    expect(lockfileProblems(lock, await readManifests(ROOT))).toEqual([]);
  });

  // Each source Bun can record (oven-sh/bun src/install/lockfile/bun.lock.rs, as of 2026-10-16)
  test.each([
    {
      source: 'another registry',
      entry: ['ms@2.1.3', 'https://registry.npmmirror.com/ms/-/ms-2.1.3.tgz', {}, 'sha512-abc'],
      problem: 'ms: not from the npm registry (ms@2.1.3)'
    },
    {
      source: 'GitHub',
      entry: ['ms@github:vercel/ms#abc1234', {}, 'vercel-ms-abc1234', 'sha512-abc'],
      problem: 'ms: not from the npm registry (ms@github:vercel/ms#abc1234)'
    },
    {
      source: 'git',
      entry: ['ms@git+https://example.com/ms.git#abc1234', {}, 'abc1234'],
      problem: 'ms: not from the npm registry (ms@git+https://example.com/ms.git#abc1234)'
    },
    {
      source: 'a remote tarball',
      entry: ['ms@https://example.com/ms.tgz', {}, 'sha512-abc'],
      problem: 'ms: not from the npm registry (ms@https://example.com/ms.tgz)'
    },
    {
      source: 'a local tarball',
      entry: ['ms@./ms.tgz', {}, 'sha512-abc'],
      problem: 'ms: not from the npm registry (ms@./ms.tgz)'
    },
    {
      source: 'a folder',
      entry: ['ms@file:../ms', {}],
      problem: 'ms: not from the npm registry (ms@file:../ms)'
    },
    {
      source: 'a link',
      entry: ['ms@link:ms', {}],
      problem: 'ms: not from the npm registry (ms@link:ms)'
    },
    {
      source: 'a version range instead of a version',
      entry: ['ms@^2.1.3', '', {}, 'sha512-abc'],
      problem: 'ms: not from the npm registry (ms@^2.1.3)'
    },
    {
      source: 'a SHA-1 checksum',
      entry: ['ms@2.1.3', '', {}, 'sha1-abc'],
      problem: 'ms: not from the npm registry (ms@2.1.3)'
    },
    {
      source: 'an entry of a shape Bun may add later',
      entry: { id: 'ms@2.1.3' },
      problem: "ms: an entry bun.lock doesn't normally write"
    }
  ])('refuses a package from $source', ({ entry, problem }) => {
    const { lock, manifests } = sound();
    lock.packages.ms = entry;

    expect(lockfileProblems(lock, manifests)).toEqual([problem]);
  });

  test.each([
    {
      target: 'a folder that is no workspace',
      id: '@x/cli@workspace:packages/gone',
      problem:
        "@x/cli: a workspace link to a folder that isn't a workspace (workspace:packages/gone)"
    },
    {
      target: 'an inherited property name',
      id: '@x/cli@workspace:constructor',
      problem: "@x/cli: a workspace link to a folder that isn't a workspace (workspace:constructor)"
    }
  ])('refuses a workspace link to $target', ({ id, problem }) => {
    const { lock, manifests } = sound();
    lock.packages['@x/cli'] = [id];

    expect(lockfileProblems(lock, manifests)).toEqual([problem]);
  });

  test('refuses a lockfile format it does not know, once', () => {
    const { lock, manifests } = sound();
    lock.lockfileVersion = 4;

    expect(lockfileProblems(lock, manifests)).toEqual([
      "bun.lock is lockfileVersion 4, which this check doesn't know yet"
    ]);
  });

  // `bun ci` misses this one: the dependency is already in the lockfile, so nothing needs resolving
  test.each([
    { field: 'dependencies' },
    { field: 'devDependencies' },
    { field: 'optionalDependencies' },
    { field: 'peerDependencies' }
  ])('refuses $field added to a package.json but not to bun.lock', ({ field }) => {
    const { lock, manifests } = sound();
    manifests.set('packages/cli', { name: '@x/cli', [field]: { ms: '^2.1.3' } });

    expect(lockfileProblems(lock, manifests)).toEqual([
      `packages/cli/package.json: ${field} not as bun.lock records (run bun install)`
    ]);
  });

  test('refuses a renamed workspace', () => {
    const { lock, manifests } = sound();
    manifests.set('packages/cli', { name: '@x/renamed', version: '0.0.0' });

    expect(lockfileProblems(lock, manifests)).toEqual([
      'packages/cli/package.json: name not as bun.lock records (run bun install)'
    ]);
  });

  test('passes dependencies listed in another order', () => {
    const { lock, manifests } = sound();
    manifests.set('', {
      name: 'root',
      devDependencies: { q: 'catalog:', ms: 'catalog:' },
      workspaces: { catalog: { ms: '^2.1.3', q: '^1.0.0' } }
    });

    expect(lockfileProblems(lock, manifests)).toEqual([]);
  });

  // Bun leaves an empty list out of bun.lock, and `bun install` changes nothing about it
  test('passes an empty dependency list that bun.lock leaves out', () => {
    const { lock, manifests } = sound();
    manifests.set('packages/cli', { name: '@x/cli', version: '0.0.0', dependencies: {} });

    expect(lockfileProblems(lock, manifests)).toEqual([]);
  });

  test('passes a peer named only in peerDependenciesMeta, which bun.lock records as *', () => {
    const { lock, manifests } = sound();
    lock.workspaces['packages/cli'] = { name: '@x/cli', peerDependencies: { q: '*' } };
    manifests.set('packages/cli', {
      name: '@x/cli',
      peerDependenciesMeta: { q: { optional: true } }
    });

    expect(lockfileProblems(lock, manifests)).toEqual([]);
  });

  test('refuses a workspace bun.lock has no record of, and one that is gone', () => {
    const { lock, manifests } = sound();
    manifests.set('packages/new', { name: '@x/new' });
    manifests.delete('packages/cli');

    expect(lockfileProblems(lock, manifests)).toEqual([
      'packages/new/package.json: bun.lock has no record of it (run bun install)',
      "bun.lock records a workspace at packages/cli that isn't there"
    ]);
  });

  test('refuses a catalog that differs from the root package.json', () => {
    const { lock, manifests } = sound();
    lock.catalog = { ms: '^2.1.4', q: '^1.0.0' };

    expect(lockfileProblems(lock, manifests)).toEqual([
      'the root package.json: catalog not as bun.lock records (run bun install)'
    ]);
  });

  test('passes a catalog written at the top level of the root package.json', () => {
    const { lock, manifests } = sound();
    manifests.set('', {
      name: 'root',
      devDependencies: { ms: 'catalog:', q: 'catalog:' },
      catalog: { ms: '^2.1.3', q: '^1.0.0' }
    });

    expect(lockfileProblems(lock, manifests)).toEqual([]);
  });

  test('passes named catalogs written at the top level of the root package.json', () => {
    const { lock, manifests } = sound();
    lock.catalogs = { testing: { q: '^1.0.0' } };
    manifests.set('', {
      name: 'root',
      devDependencies: { ms: 'catalog:', q: 'catalog:' },
      workspaces: { catalog: { ms: '^2.1.3', q: '^1.0.0' } },
      catalogs: { testing: { q: '^1.0.0' } }
    });

    expect(lockfileProblems(lock, manifests)).toEqual([]);
  });

  test('refuses named catalogs that differ from the root package.json', () => {
    const { lock, manifests } = sound();
    lock.catalogs = { testing: { q: '^1.0.0' } };

    expect(lockfileProblems(lock, manifests)).toEqual([
      'the root package.json: catalogs not as bun.lock records (run bun install)'
    ]);
  });

  test('refuses something that is no lockfile', () => {
    expect(lockfileProblems({}, new Map())).toEqual([
      'bun.lock has no `packages` or `workspaces`: not a lockfile this check reads'
    ]);
  });
});

describe('strayLockfiles', () => {
  // Written out, not read from OTHER_LOCKFILES: a name dropped or mistyped there must fail here, as
  // a stray lockfile would install around bunfig.toml's seven-day wait
  test.each([
    { name: 'package-lock.json' },
    { name: 'npm-shrinkwrap.json' },
    { name: 'pnpm-lock.yaml' },
    { name: 'yarn.lock' },
    { name: 'bun.lockb' }
  ])('finds $name, at the root and deeper', ({ name }) => {
    expect(strayLockfiles(['bun.lock', name, `packages/cli/${name}`, `docs/${name}.md`])).toEqual([
      name,
      `packages/cli/${name}`
    ]);
  });
});

describe('lockedPackages', () => {
  test('lists the packages, not the workspace links', () => {
    expect(lockedPackages(sound().lock)).toEqual(['ms@2.1.3']);
  });
});
