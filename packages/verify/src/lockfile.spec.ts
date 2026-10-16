// Packages
import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Project
import {
  lockedPackages,
  lockfileProblems,
  OTHER_LOCKFILES,
  readManifests,
  strayLockfiles
} from './lockfile.ts';
import { ROOT } from './test/git-repo.ts';

const REGISTRY_ENTRY = ['ms@2.1.3', '', {}, 'sha512-abc'];

// A small lockfile and the package.json files it matches, for one change at a time
function sound() {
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

  test("passes the repository's own bun.lock", async () => {
    const lock: unknown = Bun.JSONC.parse(await Bun.file(`${ROOT}/bun.lock`).text());

    expect(lockfileProblems(lock, await readManifests(ROOT))).toEqual([]);
  });

  // Each source Bun can record (oven-sh/bun src/install/lockfile/bun.lock.rs, as of 2026-10-16)
  test.each([
    [
      'another registry',
      ['ms@2.1.3', 'https://registry.npmmirror.com/ms/-/ms-2.1.3.tgz', {}, 'sha512-abc']
    ],
    ['GitHub', ['ms@github:vercel/ms#abc1234', {}, 'vercel-ms-abc1234', 'sha512-abc']],
    ['git', ['ms@git+https://example.com/ms.git#abc1234', {}, 'abc1234']],
    ['a remote tarball', ['ms@https://example.com/ms.tgz', {}, 'sha512-abc']],
    ['a local tarball', ['ms@./ms.tgz', {}, 'sha512-abc']],
    ['a folder', ['ms@file:../ms', {}]],
    ['a link', ['ms@link:ms', {}]],
    ['a version range instead of a version', ['ms@^2.1.3', '', {}, 'sha512-abc']],
    ['a SHA-1 checksum', ['ms@2.1.3', '', {}, 'sha1-abc']],
    ['a shape Bun may add later', { id: 'ms@2.1.3' }]
  ])('refuses a package from %s', (_name, entry) => {
    const { lock, manifests } = sound();
    lock.packages.ms = entry;

    expect(lockfileProblems(lock, manifests)).toEqual([expect.stringContaining('ms: ')]);
  });

  test.each([
    ['a folder that is no workspace', '@x/cli@workspace:packages/gone'],
    ['an inherited property name', '@x/cli@workspace:constructor']
  ])('refuses a workspace link to %s', (_name, id) => {
    const { lock, manifests } = sound();
    lock.packages['@x/cli'] = [id];

    expect(lockfileProblems(lock, manifests)).toEqual([
      expect.stringContaining('@x/cli: a workspace link')
    ]);
  });

  test('refuses a lockfile format it does not know, once', () => {
    const { lock, manifests } = sound();
    lock.lockfileVersion = 4;

    expect(lockfileProblems(lock, manifests)).toEqual([
      "bun.lock is lockfileVersion 4, which this check doesn't know yet"
    ]);
  });

  // `bun ci` misses this one: the dependency is already in the lockfile, so nothing needs resolving
  test.each(['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'])(
    'refuses %s added to a package.json but not to bun.lock',
    (field) => {
      const { lock, manifests } = sound();
      manifests.set('packages/cli', { name: '@x/cli', [field]: { ms: '^2.1.3' } });

      expect(lockfileProblems(lock, manifests)).toEqual([
        `packages/cli/package.json: ${field} not as bun.lock records (run bun install)`
      ]);
    }
  );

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

describe('readManifests', () => {
  // A throwaway workspace: the root's package.json with this `workspaces`, and packages a, b and a
  // package.json inside a's node_modules
  function workspace(workspaces: unknown): string {
    const root = mkdtempSync(join(tmpdir(), 'bfloo-workspace-'));
    const write = (path: string, content: unknown) => {
      mkdirSync(join(root, path, '..'), { recursive: true });
      writeFileSync(join(root, path), JSON.stringify(content));
    };
    write('package.json', { name: 'root', workspaces });
    write('packages/a/package.json', { name: 'a' });
    write('packages/b/package.json', { name: 'b' });
    write('packages/a/node_modules/x/package.json', { name: 'x' });
    return root;
  }

  test.each([
    ['an array', ['packages/*'], ['', 'packages/a', 'packages/b']],
    ['workspaces.packages', { packages: ['packages/*'] }, ['', 'packages/a', 'packages/b']],
    ['a ./ prefix', ['./packages/*'], ['', 'packages/a', 'packages/b']],
    ['a ! exclusion', ['packages/*', '!packages/b'], ['', 'packages/a']],
    ['a deep pattern', ['packages/**'], ['', 'packages/a', 'packages/b']]
  ])('reads the workspaces of %s, never node_modules', async (_name, workspaces, expected) => {
    const root = workspace(workspaces);
    try {
      expect([...(await readManifests(root)).keys()].sort()).toEqual(expected);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('names the package.json it could not read', async () => {
    const root = workspace(['packages/*']);
    writeFileSync(join(root, 'packages/b/package.json'), '{ bad');
    try {
      await expect(readManifests(root)).rejects.toThrow('packages/b/package.json: ');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("finds every workspace of this repository's own package.json", async () => {
    const manifests = await readManifests(ROOT);

    expect([...manifests.keys()].sort()).toEqual(
      ['', ...new Bun.Glob('packages/*/package.json').scanSync({ cwd: ROOT })]
        .map((path) => path.replace(/\/?package\.json$/, ''))
        .sort()
    );
  });
});

describe('strayLockfiles', () => {
  test.each(OTHER_LOCKFILES)('finds %s, at the root and deeper', (name) => {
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
