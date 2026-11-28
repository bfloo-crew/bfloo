// The lockfile checks `verify` runs: bun.lock as the only lockfile, every package in it from the
// npm registry, and its record of each package.json still matching the file. `bun ci` catches
// most drift, but not a dependency added to a package.json that the lockfile already holds for
// another package: the install succeeds and the lockfile stays as it was

import { Glob } from 'bun';
import { join } from 'node:path';

/**
 * The lockfiles of other package managers, refused anywhere in the repository: an install with one
 * skips bunfig.toml's seven-day wait and its block on install scripts, and Bun reads some of them
 * to seed a new bun.lock. `bun.lockb` is Bun's own old binary format.
 */
export const OTHER_LOCKFILES = [
  'package-lock.json',
  'npm-shrinkwrap.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lockb'
];

/**
 * Finds the other package managers' lockfiles among the repository's files.
 *
 * @param files - The repository's files, as `git ls-files` lists them.
 * @returns The paths of those that are another package manager's lockfile, in the order given.
 */
export function strayLockfiles(files: readonly string[]): string[] {
  return files.filter((path) => OTHER_LOCKFILES.includes(path.split('/').at(-1) ?? ''));
}

/**
 * Whether a parsed JSON value is an object of keys, not a list or `null`.
 *
 * @param value - The value.
 * @returns Whether it is.
 */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// A package.json, parsed, with its path in the error when it can't be read
async function readManifest(root: string, path: string): Promise<unknown> {
  try {
    return await Bun.file(join(root, path)).json();
  } catch (error) {
    throw new Error(`${path}: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error
    });
  }
}

/**
 * Reads the package.json of the root and of every workspace the root's `workspaces` names.
 *
 * The list is an array or `workspaces.packages`, of folder patterns such as `packages/*`. A pattern
 * starting with `!` leaves out the folders it matches, and a leading `./` is ignored. Nothing in a
 * `node_modules` folder counts.
 *
 * @param root - The repository's root folder.
 * @returns Each package.json, parsed, by its folder relative to the root with `/` separators: `''`
 * for the root, `packages/cli` for the CLI.
 * @throws {Error} When a package.json can't be read or parsed, its path first.
 */
export async function readManifests(root: string): Promise<Map<string, unknown>> {
  // 1. The root's own package.json, under `''`
  const rootManifest = await readManifest(root, 'package.json');
  const manifests = new Map<string, unknown>([['', rootManifest]]);

  // 2. The workspace patterns, in either form, without a leading `./`, and those that leave
  // folders out
  const workspaces = isRecord(rootManifest) ? rootManifest.workspaces : undefined;
  const listed = isRecord(workspaces) ? workspaces.packages : workspaces;
  const patterns = (Array.isArray(listed) ? listed : [])
    .filter((pattern) => typeof pattern === 'string')
    .map((pattern) => pattern.replace(/^(!?)\.\//, '$1'));
  const excluded = patterns
    .filter((pattern) => pattern.startsWith('!'))
    .map((p) => new Glob(p.slice(1)));

  // 3. Each package.json a pattern finds, outside node_modules and every folder left out
  for (const pattern of patterns.filter((p) => !p.startsWith('!'))) {
    for (const found of new Glob(`${pattern}/package.json`).scanSync({ cwd: root })) {
      // Windows paths come back with `\`, bun.lock's keys always have `/`
      const path = found.replaceAll('\\', '/');
      const folder = path.replace(/\/package\.json$/, '');
      if (
        !path.split('/').includes('node_modules') &&
        !excluded.some((glob) => glob.match(folder))
      ) {
        manifests.set(folder, await readManifest(root, path));
      }
    }
  }
  return manifests;
}

// The dependency lists bun.lock records for each workspace, as its package.json has them
const DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies'
];

// The same JSON whatever the key order, and an empty list the same as none, as bun.lock leaves an
// empty list out: neither difference is drift that `bun install` would change
const canonical = (value: unknown): string | undefined =>
  JSON.stringify(value, (_key, inner: unknown) => {
    if (!isRecord(inner)) {
      return inner;
    }
    const entries = Object.entries(inner).sort(([a], [b]) => a.localeCompare(b));
    return entries.length === 0 ? undefined : Object.fromEntries(entries);
  });

// A workspace's dependency list as bun.lock records it: a peer named only in
// `peerDependenciesMeta` is recorded with the range `*`
function recordedForm(manifest: Record<string, unknown>, field: string): unknown {
  // Any other list, or peers with no meta, as written
  if (field !== 'peerDependencies' || !isRecord(manifest.peerDependenciesMeta)) {
    return manifest[field];
  }

  // The peers, with each one the meta alone names added at `*`
  const peers = isRecord(manifest.peerDependencies) ? manifest.peerDependencies : {};
  const metaOnly = Object.keys(manifest.peerDependenciesMeta).filter((name) => !(name in peers));
  return { ...peers, ...Object.fromEntries(metaOnly.map((name) => [name, '*'])) };
}

// The catalogs as the root package.json writes them, under `workspaces` or at the top level
function rootCatalogs(manifest: unknown): { catalog: unknown; catalogs: unknown } {
  const root = isRecord(manifest) ? manifest : {};
  const workspaces = isRecord(root.workspaces) ? root.workspaces : {};
  return {
    catalog: workspaces.catalog ?? root.catalog,
    catalogs: workspaces.catalogs ?? root.catalogs
  };
}

// An exact version, as the npm registry gives one: `1.2.3`, with a pre-release or build after it
const SEMVER = /^\d+\.\d+\.\d+(-[\w.-]+)?(\+[\w.-]+)?$/;

// The bun.lock formats this check knows: 2 is Bun 1.4's, 3 the same with scoped overrides (as of
// 2026-10-19)
const KNOWN_VERSIONS = [2, 3];

/**
 * Lists the packages bun.lock installs from the npm registry, as `name@version`, its workspace
 * links aside.
 *
 * @param lock - bun.lock's content, parsed.
 * @returns Each package's `name@version` once, in bun.lock's order. Empty for anything that isn't
 * a lockfile.
 */
export function lockedPackages(lock: unknown): string[] {
  // Anything that isn't a lockfile lists nothing
  if (!isRecord(lock) || !isRecord(lock.packages)) {
    return [];
  }

  // Each entry's `name@version`, the workspace links left out, each once
  const ids = Object.values(lock.packages)
    .map((entry) => (Array.isArray(entry) && typeof entry[0] === 'string' ? entry[0] : ''))
    .filter((id) => id !== '' && !id.includes('@workspace:'));
  return [...new Set(ids)];
}

// One entry of bun.lock's `packages`: a workspace link, or a package from the npm registry, whose
// second element is empty for the default registry. Anything else is a problem
function entryProblem(key: string, entry: unknown, workspaces: Record<string, unknown>) {
  // 1. An entry of a shape bun.lock doesn't write
  if (!Array.isArray(entry) || typeof entry[0] !== 'string') {
    return `${key}: an entry bun.lock doesn't normally write`;
  }

  // 2. What it resolves to, after its name, read from the second character: a scoped name starts
  // with its own `@`
  const id = entry[0];
  const spec = id.slice(id.indexOf('@', 1) + 1);

  // 3. A workspace link, to a workspace bun.lock records
  if (spec.startsWith('workspace:')) {
    return entry.length === 1 && Object.hasOwn(workspaces, spec.slice('workspace:'.length))
      ? null
      : `${key}: a workspace link to a folder that isn't a workspace (${spec})`;
  }

  // 4. Otherwise a package from the default registry: an exact version and a SHA-512 checksum
  const fromRegistry =
    entry.length === 4 &&
    entry[1] === '' &&
    SEMVER.test(spec) &&
    typeof entry[3] === 'string' &&
    entry[3].startsWith('sha512-');

  return fromRegistry ? null : `${key}: not from the npm registry (${id})`;
}

/**
 * Checks bun.lock against the npm-registry rule and against the package.json files.
 *
 * **Rules**, each reported per package or workspace:
 * - bun.lock is in a format this check knows: `lockfileVersion` 2 or 3
 * - Every package resolves from the npm registry at an exact version, with a SHA-512 checksum: no
 *   git, GitHub, tarball, folder or other-registry source. An entry of a shape Bun may add later
 *   counts as a problem until someone looks at it
 * - Every workspace link names a workspace bun.lock records
 * - The workspaces bun.lock records are exactly those in `manifests`, each with the same name and
 *   the same `dependencies`, `devDependencies`, `optionalDependencies` and `peerDependencies`. Key
 *   order and an empty list don't count, and a peer named only in `peerDependenciesMeta` counts
 *   as the range `*`, as Bun records it
 * - bun.lock's `catalog` and `catalogs` are the root package.json's, written under `workspaces` or
 *   at the top level
 *
 * @param lock - bun.lock's content, parsed.
 * @param manifests - Each workspace's package.json, parsed, as {@link readManifests} returns them.
 * @returns One line per problem. Empty when bun.lock is sound.
 */
export function lockfileProblems(lock: unknown, manifests: ReadonlyMap<string, unknown>): string[] {
  // 1. A lockfile at all, in a format this check knows; anything else is one problem, alone
  if (!isRecord(lock) || !isRecord(lock.packages) || !isRecord(lock.workspaces)) {
    return ['bun.lock has no `packages` or `workspaces`: not a lockfile this check reads'];
  }
  if (typeof lock.lockfileVersion !== 'number' || !KNOWN_VERSIONS.includes(lock.lockfileVersion)) {
    return [
      `bun.lock is lockfileVersion ${String(lock.lockfileVersion)}, which this check doesn't know yet`
    ];
  }

  // 2. Every package from the npm registry, every link to a workspace, each problem kept
  const { workspaces } = lock;
  const problems: string[] = [];
  for (const [key, entry] of Object.entries(lock.packages)) {
    const problem = entryProblem(key, entry, workspaces);
    if (problem) {
      problems.push(problem);
    }
  }

  // 3. Every package.json recorded, and recorded as it is now
  for (const [path, manifest] of manifests) {
    // A package.json bun.lock doesn't record, named as a person finds it
    const recorded = workspaces[path];
    const where = path === '' ? 'the root package.json' : `${path}/package.json`;
    if (!isRecord(recorded) || !isRecord(manifest)) {
      problems.push(`${where}: bun.lock has no record of it (run bun install)`);
      continue;
    }

    // The fields that differ from what bun.lock records
    const drifted = ['name', ...DEPENDENCY_FIELDS].filter(
      (field) => canonical(recorded[field]) !== canonical(recordedForm(manifest, field))
    );
    if (drifted.length > 0) {
      problems.push(`${where}: ${drifted.join(', ')} not as bun.lock records (run bun install)`);
    }
  }

  // 4. No workspace recorded that is gone
  for (const path of Object.keys(workspaces)) {
    if (!manifests.has(path)) {
      problems.push(`bun.lock records a workspace at ${path || 'the root'} that isn't there`);
    }
  }

  // 5. The catalogs as the root package.json writes them
  const catalogs = rootCatalogs(manifests.get(''));
  for (const field of ['catalog', 'catalogs'] as const) {
    if (canonical(catalogs[field]) !== canonical(lock[field])) {
      problems.push(`the root package.json: ${field} not as bun.lock records (run bun install)`);
    }
  }

  return problems;
}
