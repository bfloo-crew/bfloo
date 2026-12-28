// Development only: finds which Rust packages (crates) are inside Bun, for `bun-licences.ts`. Bun's
// Cargo.lock names every crate that any part of Bun can need, on Windows, in a browser, while it is
// compiled or tested; the manifest of each crate says which of those end up in the program on the
// platforms bfloo is released for. Pure: it is handed the manifests, so
// `src/test/bun-crates.unit.spec.ts` runs it on small made-up ones

import { z } from 'zod';

/** A crate as Cargo.lock names it. */
export interface Crate {
  /** Its name on crates.io. */
  name: string;
  /** The one version Bun is built with. */
  version: string;
}

// What is read of Cargo.lock: each crate, where it comes from and its archive's checksum (neither for
// Bun's own and for one that lies in a folder), and what it needs, a name with its version where
// the name has several
const Lock_Schema = z.object({
  package: z.array(
    z.object({
      name: z.string(),
      version: z.string(),
      source: z.string().optional(),
      checksum: z.string().optional(),
      dependencies: z.array(z.string()).default([])
    })
  )
});

// A manifest's table of dependencies, by the name the crate's code calls each: a version, or a
// table that may say the crate's own name, or that the workspace's table says it
const Dependencies_Schema = z
  .record(
    z.string(),
    z.union([
      z.string(),
      z.object({ package: z.string().optional(), workspace: z.boolean().optional() })
    ])
  )
  .default({});

// What is read of a crate's Cargo.toml. What only its build script or its tests need is not
const Manifest_Schema = z.object({
  lib: z
    .object({ 'proc-macro': z.boolean().optional(), proc_macro: z.boolean().optional() })
    .default({}),
  dependencies: Dependencies_Schema,
  target: z.record(z.string(), z.object({ dependencies: Dependencies_Schema })).default({})
});

// What is read of the workspace's Cargo.toml: the table its crates take dependencies from
const Workspace_Schema = z.object({ workspace: z.object({ dependencies: Dependencies_Schema }) });

// What is true of every platform bfloo is released for, as Rust's conditions name it
const EVERYWHERE = [
  'unix',
  'target_family="unix"',
  'target_endian="little"',
  'target_pointer_width="64"'
];

// The platforms bfloo is released for: Rust's name of each, and what is true of it alone
const PLATFORMS = [
  {
    triple: 'x86_64-unknown-linux-gnu',
    facts: ['target_os="linux"', 'target_arch="x86_64"', 'target_env="gnu"']
  },
  {
    triple: 'aarch64-unknown-linux-gnu',
    facts: ['target_os="linux"', 'target_arch="aarch64"', 'target_env="gnu"']
  },
  {
    triple: 'x86_64-apple-darwin',
    facts: ['target_os="macos"', 'target_arch="x86_64"', 'target_vendor="apple"']
  },
  {
    triple: 'aarch64-apple-darwin',
    facts: ['target_os="macos"', 'target_arch="aarch64"', 'target_vendor="apple"']
  }
];

// The names a condition is false for wherever the facts above don't make it true; of any other
// (a setting of the build, a feature of the processor) nothing is known
const TOLD = /^(?:unix|windows|target_(?:os|arch|family|env|vendor|endian|pointer_width)=.*)$/;

// Whether a condition holds, given what is true: `undefined` where nothing is known. It takes the
// condition's words off the front of the list, `cfg`, `all`, `any` and `not` with what is in their
// brackets
function holds(words: string[], facts: readonly string[]): boolean | undefined {
  // 1. A name, or a name and its value: a fact, not a fact, or not known
  const word = words.shift() ?? '';
  if (words.at(0) !== '(') {
    return facts.includes(word) ? true : TOLD.test(word) ? false : undefined;
  }

  // 2. What is in its brackets, one after the other
  words.shift();
  const inner: (boolean | undefined)[] = [];
  while (words.length > 0 && words.at(0) !== ')') inner.push(holds(words, facts));
  words.shift();

  // 3. `not` turns its one around. One that is true decides an `any`, one that is false an `all`
  // (and `cfg`, which holds one); without it, one not known leaves the whole not known
  if (word === 'not') return inner[0] === undefined ? undefined : !inner[0];
  const deciding = word === 'any';
  if (inner.includes(deciding)) return deciding;
  return inner.includes(undefined) ? undefined : !deciding;
}

/**
 * Whether a manifest's table for some platforms counts on one bfloo is released for (Linux and
 * macOS, on x64 and arm64), by its condition: `cfg(unix)` does, `cfg(windows)` does not. What the
 * platform doesn't settle, such as a setting of the build, counts: the list may name a crate too
 * many, never one too few.
 *
 * @param condition - The condition, as the manifest writes it: `cfg(…)`, or a platform's own name.
 * @returns Whether it counts.
 */
export function isForRelease(condition: string): boolean {
  return PLATFORMS.some(({ triple, facts }) => {
    // 1. The name of one platform
    if (!condition.startsWith('cfg(')) return condition === triple;

    // 2. A condition, read a word at a time: a name with its value is one, a comma none
    const words = condition.replace(/\s*=\s*/g, '=').match(/[\w.]+="[^"]*"|[\w.]+|[()]/g) ?? [];
    return holds(words, [...EVERYWHERE, ...facts]) !== false;
  });
}

/**
 * The crates of a Cargo.lock that come from crates.io, so that their manifests can be fetched.
 *
 * @param lock - The text of Cargo.lock.
 * @returns The crates, each with the sha256 the lockfile holds its archive to, in its order.
 */
export function lockedCrates(lock: string): (Crate & { sha256: string })[] {
  return Lock_Schema.parse(Bun.TOML.parse(lock)).package.flatMap(({ name, version, checksum }) =>
    checksum === undefined ? [] : [{ name, version, sha256: checksum }]
  );
}

/**
 * The crates of crates.io that are inside Bun: those that Bun's own crates need, and those that
 * they need in turn, left out what only runs while Bun is compiled (a procedural macro with all it
 * needs, a build script) or tested, and what only another platform needs ({@link isForRelease}).
 *
 * @param lock - The text of Bun's Cargo.lock.
 * @param workspace - The text of the Cargo.toml at the root of Bun's source.
 * @param manifestOf - Gives the text of a crate's Cargo.toml, for Bun's own crates and for those of
 * crates.io; `undefined` when there is none.
 * @returns The crates, by name; or `{ problem }`, naming the first crate that has no manifest.
 */
export function cratesInside(
  lock: string,
  workspace: string,
  manifestOf: (crate: Crate) => string | undefined
): { crates: Crate[] } | { problem: string } {
  // 1. The lockfile, and the workspace's table, which can say the own name of a dependency
  const locked = Lock_Schema.parse(Bun.TOML.parse(lock)).package;
  const shared = Workspace_Schema.parse(Bun.TOML.parse(workspace)).workspace.dependencies;

  // The own name of a dependency, as crates.io has it. The workspace's table is asked only where the
  // dependency says so: Bun has a crate of its own there under the name of one it is made with
  // (`rustc-hash`, as of 1.5.0)
  const ownName = (
    called: string,
    dependency: string | { package?: string | undefined; workspace?: boolean | undefined }
  ) => {
    if (typeof dependency === 'string') return called;
    const common = dependency.workspace === true ? shared[called] : dependency;
    return (typeof common === 'object' ? common.package : undefined) ?? called;
  };

  // 2. From Bun's own crates on, each crate once
  const inside = new Map<string, Crate & { published: boolean }>();
  const waiting = locked.filter(({ source }) => source === undefined);
  for (let next = waiting.pop(); next !== undefined; next = waiting.pop()) {
    const { name, version, source, dependencies } = next;
    const key = `${name} ${version}`;
    if (inside.has(key)) continue;
    const text = manifestOf({ name, version });
    if (text === undefined) return { problem: `no Cargo.toml was found for the crate ${key}` };

    // A procedural macro runs in the compiler, so neither it nor what it needs is in the program
    const manifest = Manifest_Schema.parse(Bun.TOML.parse(text));
    if (manifest.lib['proc-macro'] === true || manifest.lib.proc_macro === true) continue;
    inside.set(key, { name, version, published: source !== undefined });

    // What it needs on our platforms, each at the version the lockfile gives this crate
    const tables = Object.entries(manifest.target)
      .filter(([condition]) => isForRelease(condition))
      .map(([, table]) => table.dependencies);
    const needed = new Set(
      [manifest.dependencies, ...tables].flatMap((table) =>
        Object.entries(table).map(([called, dependency]) => ownName(called, dependency))
      )
    );
    for (const dependency of dependencies) {
      const [wanted, exact] = dependency.split(' ');
      if (wanted === undefined || !needed.has(wanted)) continue;
      waiting.push(
        ...locked.filter(
          (crate) => crate.name === wanted && (exact === undefined || crate.version === exact)
        )
      );
    }
  }

  // 3. Those of crates.io, by name, then by version
  const crates = [...inside.values()]
    .filter(({ published }) => published)
    .map(({ name, version }) => ({ name, version }))
    .toSorted(
      (a, b) => a.name.localeCompare(b.name, 'en') || Bun.semver.order(a.version, b.version)
    );
  return { crates };
}
