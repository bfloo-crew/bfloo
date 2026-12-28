// How scripts/bun-crates.ts tells which Rust packages are inside Bun, on a small made-up workspace:
// what a crate needs only on Windows, only to be compiled or only for its tests is not. The spec
// lives in src/ because lint refuses a spec anywhere else (docs/testing/README.md, "Where the files
// live")

import { describe, expect, test } from 'bun:test';

import { type Crate, cratesInside, isForRelease, lockedCrates } from '../../scripts/bun-crates.ts';

// Where Cargo.lock says a crate of crates.io comes from, and its checksum, the same one for all here
const REGISTRY = `source = "registry+https://github.com/rust-lang/crates.io-index"
checksum = "c0de"`;

// A lockfile: the program `app`, the crates it names, and what those need in turn
const LOCK = `
version = 4

[[package]]
name = "app"
version = "0.0.0"
dependencies = ["fast", "macros", "renamed-crate", "tester", "twice 1.0.0", "winapi", "libc"]

[[package]]
name = "fast"
version = "2.0.0"
${REGISTRY}
dependencies = ["builder", "deep"]

[[package]]
name = "deep"
version = "0.1.0"
${REGISTRY}

[[package]]
name = "builder"
version = "3.0.0"
${REGISTRY}

[[package]]
name = "macros"
version = "1.1.0"
${REGISTRY}
dependencies = ["twice 2.0.0"]

[[package]]
name = "renamed-crate"
version = "5.0.0"
${REGISTRY}

[[package]]
name = "tester"
version = "6.0.0"
${REGISTRY}

[[package]]
name = "twice"
version = "1.0.0"
${REGISTRY}

[[package]]
name = "twice"
version = "2.0.0"
${REGISTRY}

[[package]]
name = "winapi"
version = "0.3.0"
${REGISTRY}

[[package]]
name = "libc"
version = "0.2.0"
${REGISTRY}
`;

// The workspace's own Cargo.toml, whose table says the own name of one crate
const WORKSPACE = `
[workspace.dependencies]
short = { package = "renamed-crate", version = "5" }
`;

// Each package's manifest, by its name
const MANIFESTS = new Map([
  [
    'app',
    `
[package]
name = "app"

[dependencies]
fast = "2"
macros = { version = "1" }
short.workspace = true
again = { package = "twice", version = "1" }

[dev-dependencies]
tester = "6"

[target.'cfg(windows)'.dependencies]
winapi = "0.3"

[target.'cfg(unix)'.dependencies]
libc = "0.2"
`
  ],
  ['fast', '[dependencies]\ndeep = "0.1"\n\n[build-dependencies]\nbuilder = "3"\n'],
  ['macros', '[lib]\nproc-macro = true\n\n[dependencies]\ntwice = "2"\n'],
  ['deep', ''],
  ['libc', ''],
  ['renamed-crate', ''],
  ['twice', '']
]);

// The manifest of one of them
function manifestOf({ name }: Crate): string | undefined {
  return MANIFESTS.get(name);
}

// The same, but for the manifest of the crate `deep`, which is missing
function withoutDeep(crate: Crate): string | undefined {
  return crate.name === 'deep' ? undefined : manifestOf(crate);
}

describe('isForRelease', () => {
  test.each([
    { condition: 'cfg(unix)' },
    { condition: 'cfg(not(windows))' },
    { condition: 'cfg(target_os = "macos")' },
    { condition: 'cfg(all(target_os = "linux", target_arch = "aarch64"))' },
    { condition: 'cfg(any(windows, target_vendor="apple"))' },
    { condition: 'x86_64-unknown-linux-gnu' },
    { condition: 'cfg(some_setting)' },
    { condition: 'cfg(not(some_setting))' }
  ])('counts what $condition is for', ({ condition }) => {
    expect(isForRelease(condition)).toBe(true);
  });

  test.each([
    { condition: 'cfg(windows)' },
    { condition: 'cfg(target_os = "wasi")' },
    { condition: 'cfg(all(unix, not(target_endian = "little")))' },
    { condition: 'cfg(all(windows, some_setting))' },
    { condition: 'cfg(all(target_os = "macos", target_env = "gnu"))' },
    { condition: 'cfg(any())' },
    { condition: 'aarch64-pc-windows-msvc' }
  ])('leaves out what $condition is for', ({ condition }) => {
    expect(isForRelease(condition)).toBe(false);
  });
});

describe('lockedCrates', () => {
  test('gives the crates of crates.io with their checksums, and not the workspace’s own', () => {
    expect(lockedCrates(LOCK)).toEqual([
      { name: 'fast', version: '2.0.0', sha256: 'c0de' },
      { name: 'deep', version: '0.1.0', sha256: 'c0de' },
      { name: 'builder', version: '3.0.0', sha256: 'c0de' },
      { name: 'macros', version: '1.1.0', sha256: 'c0de' },
      { name: 'renamed-crate', version: '5.0.0', sha256: 'c0de' },
      { name: 'tester', version: '6.0.0', sha256: 'c0de' },
      { name: 'twice', version: '1.0.0', sha256: 'c0de' },
      { name: 'twice', version: '2.0.0', sha256: 'c0de' },
      { name: 'winapi', version: '0.3.0', sha256: 'c0de' },
      { name: 'libc', version: '0.2.0', sha256: 'c0de' }
    ]);
  });
});

describe('cratesInside', () => {
  test('leaves out what only Windows, the compiler or a test needs', () => {
    expect(cratesInside(LOCK, WORKSPACE, manifestOf)).toEqual({
      crates: [
        { name: 'deep', version: '0.1.0' },
        { name: 'fast', version: '2.0.0' },
        { name: 'libc', version: '0.2.0' },
        { name: 'renamed-crate', version: '5.0.0' },
        { name: 'twice', version: '1.0.0' }
      ]
    });
  });

  test('finds a crate that the workspace has a package of its own under the name of', () => {
    // `own-hash` is the workspace's, which its other crates call `hash`, and is made with the `hash`
    // of crates.io
    const lock = `
[[package]]
name = "own-hash"
version = "0.0.0"
dependencies = ["hash"]

[[package]]
name = "hash"
version = "2.1.0"
${REGISTRY}
`;
    const workspace = `
[workspace.dependencies]
hash = { package = "own-hash", path = "src/hash" }
`;
    const manifests = new Map([
      ['own-hash', '[dependencies]\nhash = "2"'],
      ['hash', '']
    ]);

    expect(cratesInside(lock, workspace, ({ name }) => manifests.get(name))).toEqual({
      crates: [{ name: 'hash', version: '2.1.0' }]
    });
  });

  test('names a crate whose manifest is missing', () => {
    expect(cratesInside(LOCK, WORKSPACE, withoutDeep)).toEqual({
      problem: 'no Cargo.toml was found for the crate deep 0.1.0'
    });
  });
});
