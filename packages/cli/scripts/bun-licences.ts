// Development only: writes `licences/bun.json`, the licence texts of everything inside Bun, for the
// version of Bun this repository is pinned to (`packageManager` of the root package.json). Every
// program that Bun compiles holds a whole Bun, so whoever passes `bfloo` on passes these parts on,
// and `bfloo licenses` prints their texts.
//
//   bun scripts/bun-licences.ts
//
// To move to a new Bun: change `packageManager`, run this script, then read the file's diff: a part
// that is new, or whose licence changed, shows there. `src/test/bun-licences.unit.spec.ts` fails
// until the file is for the pinned version, and names the parts that ask for more than their text.
//
// What is inside Bun is read from Bun's own source at that version: the libraries its build pins,
// its licence page, its lockfiles, and the comments of its files (`bun-lists.ts`, `bun-crates.ts`).
// The tables below hold only what those can't say, such as a licence text that lies in an unusual
// place. A file that has moved, or a part without a text, stops the script, which names it.
//
// A part Bun has a port or a copy of, at a version Bun doesn't say, is read at its newest version. So
// the script can write a few other texts for the same Bun some weeks later.
//
// It downloads about 100 MB from GitHub, npm, crates.io, Rust's site and SPDX's list, and asks
// GitHub's API through `gh`, which has to be signed in. Nothing is written unless all was found.

import { basename, join } from 'node:path';
import { z } from 'zod';

import { Licences_BunSchema } from '../src/licences/schema.ts';
import { type Crate, cratesInside, lockedCrates } from './bun-crates.ts';
import {
  type GithubPlace,
  namedOrigins,
  packedPackages,
  type PagePart,
  pageParts,
  pinnedLibrary,
  sourceNotices
} from './bun-lists.ts';
import {
  askGithub,
  commitOf,
  download,
  downloadPackage,
  downloadTree,
  eightAtOnce,
  fileOf,
  folderOf,
  Stop,
  type Tree
} from './downloads.ts';
import {
  type FoundPart,
  holdsLicence,
  isLicenceFile,
  keepTexts,
  licenceName,
  licenceTexts,
  meetsLicence,
  npmPart,
  type PackageFolder
} from './licence-texts.ts';

// The package.json that pins the version of Bun
const ROOT_PACKAGE = join(import.meta.dir, '../../../package.json');

// The file this script writes
const OUTPUT = join(import.meta.dir, '../licences/bun.json');

// The standard texts of licences, by their short names: SPDX's list at a release of it (the newest
// as of 2026-12-28)
const STANDARD_TEXTS = 'https://raw.githubusercontent.com/spdx/license-list-data/v3.29.0/text';

// The folder of Bun's source with a file for each library its build pins
const PINS = 'scripts/build/deps/';

// The files of Bun's source that say what is inside it, beside its code
const LISTS = ['LICENSE.md', 'Cargo.lock', 'Cargo.toml', 'rust-toolchain.toml', PINS];

// The folders of Bun's source that hold the code inside it, its own and what it has copied
const CODE = ['src/', 'packages/bun-usockets/', 'packages/bun-uws/', 'packages/bun-error/'];

// The endings of the files there that hold no words to read
const WORDLESS = /\.(?:png|ico|svg|snap|der|ps1|wasm|node|woff2?)$/;

// The folder of Bun's source that holds SQLite
const SQLITE = 'src/jsc/bindings/sqlite';

// The file of Bun's source with the certificates it trusts, which is Mozilla's list
const CERTIFICATES = 'packages/bun-usockets/certdata.txt';

// The files among the pins that pin no library on GitHub: WebKit's, whose pin is written another
// way, Node.js's headers, SQLite, which lies in Bun's own source, and the list of the others
const UNPINNED = ['webkit.ts', 'nodejs-headers.ts', 'sqlite.ts', 'index.ts'];

// What neither Bun's page nor GitHub can say of a repository: its licence; for those the short list
// of `bfloo licenses` names, its name as its authors write it; or what its licence asks a program's
// documentation to say, which `manual/cli/licenses.md` says too
const SAID = new Map<string, { name?: string; licence?: string; note?: string }>([
  [
    'libjpeg-turbo/libjpeg-turbo',
    { note: 'This software is based in part on the work of the Independent JPEG Group.' }
  ],
  ['oven-sh/WebKit', { name: 'JavaScriptCore and WebKit', licence: 'LGPL 2' }],
  ['oven-sh/tinycc', { name: 'TinyCC' }],
  ['parcel-bundler/lightningcss', { name: 'Lightning CSS' }],
  ['servo/servo', { name: 'Servo' }],
  ['HdrHistogram/HdrHistogram_c', { licence: 'BSD 2-Clause or CC0' }],
  ['hildjj/node-inspect-extracted', { licence: 'MIT' }],
  ['nodejs/node', { licence: 'MIT' }],
  ['sru-systems/rust-argon2', { licence: 'MIT or Apache 2.0' }]
]);

// The repositories with code in Bun's files that no list names and no comment in words the script
// reads (`a port of …`, with a link): found by reading every link and every such word in Bun's
// source at 1.4.5, and the links that 1.5.0 added. A name and a licence stand where GitHub can't say
// them. Bun's page does name libuv, but in a row on its code for Windows, which the script leaves
// out: libuv's headers are inside on every system
const UNLINKED: readonly PagePart[] = [
  { name: 'CityHash', repo: 'google/cityhash' },
  { name: 'HdrHistogram_c', repo: 'HdrHistogram/HdrHistogram_c' },
  { name: 'isomorphic-timers-promises', repo: 'niksy/isomorphic-timers-promises' },
  { name: 'libuv', repo: 'libuv/libuv' },
  { name: 'llhttp', repo: 'nodejs/llhttp' },
  { name: 'md4c', repo: 'mity/md4c' },
  { name: 'Metro', repo: 'facebook/metro' },
  { name: 'ncrypto', repo: 'nodejs/ncrypto' },
  { name: 'node-jsc', repo: 'mceSystems/node-jsc', licence: 'MIT' },
  { name: 'node-wasi', repo: 'devsnek/node-wasi' },
  { name: 'rapidhash', repo: 'Nicoshev/rapidhash' },
  { name: 'SonicBoom', repo: 'pinojs/sonic-boom' },
  { name: 'ThumbHash', repo: 'evanw/thumbhash' },
  { name: 'tiny-querystring', repo: 'Cap32/tiny-querystring' },
  { name: 'tmux', repo: 'tmux/tmux' },
  { name: 'wasi-js', repo: 'sagemathinc/cowasm' },
  { name: 'xxHash', repo: 'Cyan4973/xxHash', licence: 'BSD 2-Clause' },
  { name: 'Yarn’s extensions', repo: 'yarnpkg/berry' },
  { name: 'Zig', repo: 'ziglang/zig' },
  { name: 'zig-uuid', repo: 'dmgk/zig-uuid' }
].map(({ repo, ...row }) => ({ ...row, place: { on: 'github', repo, ref: 'HEAD' } }));

// The npm packages such code is from. The last three are one copied file, whose licences Bun's
// comment gives wrongly (as of 1.4.5)
const UNLINKED_PACKAGES: readonly PagePart[] = [
  '@wasmer/wasi',
  'balanced-match',
  'brace-expansion',
  'minimatch'
].map((name) => ({ name, place: { on: 'npm', name } }));

// The npm packages Bun has code of at an old version, by that version, where the newest one is under
// another licence or no longer the same code
const OLD_VERSIONS = new Map([
  ['@wasmer/wasi', '0.12.0'],
  ['postcss-values-parser', '2.0.1']
]);

// The repositories whose texts are not all in licence files of their first folder, and what is read
// there instead: a folder (its path ends in `/`) for its licence files, a file of code for the
// notices in its comments, any other file whole
const ELSEWHERE = new Map([
  ['acornjs/acorn', ['acorn/', 'acorn-walk/', 'acorn-loose/']],
  ['gcc-mirror/gcc', ['COPYING.RUNTIME', 'COPYING3']],
  ['h2o/picohttpparser', ['picohttpparser.c']],
  [
    'libarchive/libarchive',
    ['', 'libarchive/archive_write_add_filter_compress.c', 'libarchive/xxhash.c']
  ],
  ['libjpeg-turbo/libjpeg-turbo', ['', 'README.ijg', 'simd/jsimd.c']],
  ['litespeedtech/ls-hpack', ['', 'deps/xxhash/xxhash.c']],
  ['nodeca/pako', ['', 'lib/zlib/deflate.js']],
  ['oven-sh/boringssl', ['', 'third_party/fiat/']],
  [
    'oven-sh/WebKit',
    [
      'Source/JavaScriptCore/',
      'Source/JavaScriptCore/runtime/temporal/core/',
      'Source/WTF/',
      'Source/WTF/icu/',
      'Source/WebCore/'
    ]
  ]
]);

// The npm packages with a licence whose text stands only in their code: the repository their texts
// are read from instead, whose tags are their versions
const PACKAGE_REPOSITORIES = new Map([['pako', 'nodeca/pako']]);

// Where the licence of Node.js goes on with those of the libraries Node.js carries, none in Bun
const NODE_LIBRARIES = 'The externally maintained libraries used by Node.js are:';

// The licence of the libraries GCC puts into a program: its exception asks nothing of that program
const GCC_LICENCE = 'GPL 3 with an exception for programs made with GCC';

// The parts whose authors publish no licence text anywhere: the standard text of the licence they
// name, by its short name, and the author, where the package names one
const WITHOUT_TEXT = new Map<string, { standard: string; author?: string }>([
  ['@handlebars/parser', { standard: 'ISC' }],
  ['enum-map', { standard: 'MIT', author: 'Kamila Borowska' }],
  ['postcss-media-query-parser', { standard: 'MIT', author: 'dryoma' }],
  ['selectors', { standard: 'MPL-2.0', author: 'The Servo Project Developers' }]
]);

// The licence files in Bun's own source, by their folder: what they are of, and under which licence
const OWN_FILES = new Map([
  ['packages/bun-usockets', { name: 'uSockets, as Bun changed it', licence: 'Apache 2.0' }],
  ['packages/bun-uws', { name: 'uWebSockets, as Bun changed it', licence: 'Apache 2.0' }],
  ['src/clap', { name: 'clap', licence: 'Unlicense' }]
]);

// What is read of the root package.json: the version of Bun
const Root_Schema = z.object({ packageManager: z.string().regex(/^bun@/) });

// What is read of a folder's list of files, as GitHub answers it
const Contents_Schema = z.array(z.object({ name: z.string(), type: z.string() }));

// What is read of GitHub's word on a repository's licence: its short name
const Licence_Schema = z.object({ license: z.object({ spdx_id: z.string() }) });

// What is read of the file by which Bun's WebKit pins ICU: its version
const Icu_Schema = z.object({ version: z.string() });

// What is read of Bun's rust-toolchain.toml: the version of Rust
const Toolchain_Schema = z.object({ toolchain: z.object({ channel: z.string() }) });

// What is read of npm's word on a version of a package
const Published_Schema = z.object({
  license: z.string().default('no licence'),
  dist: z.object({ tarball: z.url() })
});

// What is read of a crate's file in the index of crates.io, one line for each version
const Version_Schema = z.object({ vers: z.string(), yanked: z.boolean() });

// What is read of the Cargo.toml of a workspace's own package: its name
const OwnCrate_Schema = z.object({ package: z.object({ name: z.string() }) });

// What is read of a published crate's Cargo.toml
const Crate_Schema = z.object({
  package: z.object({
    license: z.string().default('no licence'),
    repository: z.string().default('')
  })
});

// What is read of a crate's `.cargo_vcs_info.json`: the commit it was published from
const Vcs_Schema = z.object({ git: z.object({ sha1: z.string() }) });

// The licence texts of a repository on GitHub: those of its first folder, or of the places
// ELSEWHERE names; none when it holds none
async function repositoryTexts(repo: string, ref: string): Promise<string[]> {
  const read = (path: string) =>
    download(`https://raw.githubusercontent.com/${repo}/${ref}/${path}`);
  const texts = await eightAtOnce(ELSEWHERE.get(repo) ?? [''], async (path) => {
    // 1. A file: whole, or, of code, the notices in its comments
    if (path !== '' && !path.endsWith('/')) {
      const text = await read(path);
      return /\.(?:c|js)$/.test(path) ? sourceNotices([[path, text]]) : [text];
    }

    // 2. A folder: its files that can hold a text are read, then searched as a package's are. It is
    // asked for without its last `/`: with it, GitHub lists the newest version, whatever `ref` says
    const folder = path.replace(/\/$/, '');
    const listed = Contents_Schema.parse(
      await askGithub(`repos/${repo}/contents/${folder}?ref=${ref}`)
    );
    const names = listed
      .filter(({ name, type }) => type === 'file' && (isLicenceFile(name) || /^readme/i.test(name)))
      .map(({ name }) => name);
    const files = await eightAtOnce(
      names,
      async (name) => [name, await read(path + name)] as const
    );
    return licenceTexts(folderOf(new Map(files)));
  });

  // 3. Node.js's own licence stops where those of its libraries begin
  return texts.flat().map((text) => text.split(NODE_LIBRARIES)[0] ?? text);
}

// The licence of a repository: as the table SAID has it, else as GitHub reads its licence file
async function repositoryLicence(repo: string): Promise<string> {
  const said = SAID.get(repo)?.licence;
  if (said !== undefined) return said;
  const { license } = Licence_Schema.parse(await askGithub(`repos/${repo}/license`));
  if (license.spdx_id === 'NOASSERTION') {
    throw new Stop(`GitHub can't name the licence of ${repo}: add it to the table SAID`);
  }
  return licenceName(license.spdx_id);
}

// The name of a repository without its owner's, as a fork keeps it, in small letters
function shortName(repo: string): string {
  return repo.slice(repo.indexOf('/') + 1).toLowerCase();
}

// A part that lies on GitHub, its texts read there; the page's row says its name and its licence,
// where there is one
async function repositoryPart(
  { repo, ref, patches }: GithubPlace,
  row?: PagePart
): Promise<FoundPart> {
  const page = `https://github.com/${repo}`;
  const said = SAID.get(repo);
  const notes = [
    ...(said?.note === undefined ? [] : [said.note]),
    ...(patches === undefined ? [] : [`Bun changes it with these patches: ${patches}`])
  ];
  return {
    name: said?.name ?? row?.name ?? repo.slice(repo.indexOf('/') + 1),
    licence: row?.licence ?? (await repositoryLicence(repo)),
    source: ref === 'HEAD' ? page : `${page}/tree/${ref}`,
    ...(notes.length === 0 ? {} : { note: notes.join(' ') }),
    texts: await repositoryTexts(repo, ref)
  };
}

// The libraries Bun's build takes from GitHub, each at the commit it is pinned to, with the address
// of Bun's patches of it; `source` is where Bun's own source is
async function pinnedLibraries(bun: Tree, source: string): Promise<GithubPlace[]> {
  // 1. A file of code each, but for one that only Windows needs; beside them lie a guide and the
  // checksums of WebKit's builds, which pin nothing
  const pins = [...bun].flatMap(([path, text]) => {
    if (!path.startsWith(PINS) || !path.endsWith('.ts')) return [];
    if (UNPINNED.includes(basename(path))) return [];
    if (/enabled: \w+ => \w+\.windows\b/.test(text)) return [];
    const pin = pinnedLibrary(text);
    if (pin === undefined) throw new Stop(`${path} names a part of Bun in a way not known here`);
    return [pin.patches === undefined ? pin : { ...pin, patches: `${source}/${pin.patches}` }];
  });

  // 2. WebKit, with JavaScriptCore, which Bun pins by the name of a build of it, `autobuild-` and
  // the commit, and ICU, which WebKit pins by its version
  const ref = /WEBKIT_VERSION = "autobuild-([0-9a-f]{40})"/.exec(
    fileOf(bun, `${PINS}webkit.ts`)
  )?.[1];
  if (ref === undefined) throw new Stop(`${PINS}webkit.ts pins no commit of WebKit any more`);
  const webkit: GithubPlace = { on: 'github', repo: 'oven-sh/WebKit', ref };
  const { version } = Icu_Schema.parse(
    JSON.parse(
      await download(`https://raw.githubusercontent.com/oven-sh/WebKit/${ref}/icu/source.json`)
    )
  );
  const icu: GithubPlace = { on: 'github', repo: 'unicode-org/icu', ref: `release-${version}` };
  return eightAtOnce([...pins, webkit, icu], async (pin) => ({
    ...pin,
    ref: await commitOf(pin.repo, pin.ref)
  }));
}

// The files of the code inside Bun: neither its licence page nor what builds it is among them
function codeOf(bun: Tree): (readonly [path: string, text: string])[] {
  return [...bun].filter(([path]) => CODE.some((folder) => path.startsWith(folder)));
}

// What Bun links and what it ports: the libraries its build pins, the parts its licence page names,
// and the repositories its files say their code was taken from, each once
async function linkedAndPorted(
  bun: Tree,
  pinned: readonly GithubPlace[],
  packed: ReadonlySet<string>
): Promise<FoundPart[]> {
  // 1. The page's rows, and whether one is about a repository: a fork keeps the repository's name
  const rows = pageParts(fileOf(bun, 'LICENSE.md'));
  const isOf = ({ name, place }: PagePart, repo: string) =>
    (place?.on === 'github' ? shortName(place.repo) : name.toLowerCase()) === shortName(repo);

  // 2. Its rows that are about no library, nor about an npm package that a lockfile names with its
  // version
  const others = rows.filter(
    (row) =>
      !pinned.some(({ repo }) => isOf(row, repo)) &&
      !(row.place?.on === 'npm' && packed.has(row.name))
  );

  // 3. The repositories that Bun's files name and neither of the two has, but for Bun's own
  const named = new Set(['bun', ...pinned.map(({ repo }) => shortName(repo))]);
  const origins = namedOrigins(codeOf(bun)).filter(
    (repo) => !named.has(shortName(repo)) && !rows.some((row) => isOf(row, repo))
  );

  // 4. Each looked up where it lies
  return [
    ...(await eightAtOnce(pinned, (pin) =>
      repositoryPart(
        pin,
        rows.find((row) => isOf(row, pin.repo))
      )
    )),
    ...(await eightAtOnce([...others, ...UNLINKED, ...UNLINKED_PACKAGES], unversionedPart)),
    ...(await eightAtOnce(origins, (repo) => repositoryPart({ on: 'github', repo, ref: 'HEAD' })))
  ];
}

// A part that only Bun's licence page or the two tables of unlinked code name. Bun has a port or a
// copy of it, of a version they don't say, so its newest texts are read, and no version is given,
// but for the packages of OLD_VERSIONS
async function unversionedPart(row: PagePart): Promise<FoundPart> {
  const { name, place } = row;
  switch (place?.on) {
    case 'github':
      return repositoryPart(place, row);
    case 'npm': {
      const version = OLD_VERSIONS.get(place.name);
      const published = await download(
        `https://registry.npmjs.org/${place.name}/${version ?? 'latest'}`
      );
      const { dist, license } = Published_Schema.parse(JSON.parse(published));
      const page = `https://www.npmjs.com/package/${place.name}`;
      return {
        name,
        ...(version === undefined ? {} : { version }),
        licence: row.licence ?? licenceName(license),
        source: version === undefined ? page : `${page}/v/${version}`,
        texts: licenceTexts(await downloadPackage(dist.tarball))
      };
    }
    case 'crates.io': {
      const crate = { name: place.name, version: await newestCrate(place.name) };
      const { licence, texts } = await cratePart(crate, await downloadCrate(crate));
      return { name, licence, source: `https://crates.io/crates/${place.name}`, texts };
    }
    default:
      throw new Stop(`Bun's licence page links ${name} to a place not known here`);
  }
}

// The newest version of a crate: the last line of its file in the index of crates.io that is not
// withdrawn. The file lies under the first and the next two letters of its name
async function newestCrate(name: string): Promise<string> {
  const path = `${name.slice(0, 2)}/${name.slice(2, 4)}/${name}`;
  const lines = (await download(`https://index.crates.io/${path}`)).trim().split('\n');
  const versions = lines.map((line) => Version_Schema.parse(JSON.parse(line)));
  const newest = versions.findLast(({ yanked }) => !yanked);
  if (newest === undefined) throw new Stop(`crates.io has no version of ${name}`);
  return newest.vers;
}

// Downloads a crate from crates.io, held to the checksum of the lockfile that names it, if one does
function downloadCrate({
  name,
  version,
  sha256
}: Crate & { sha256?: string }): Promise<PackageFolder> {
  const file = `${name}-${encodeURIComponent(version)}.crate`;
  return downloadPackage(
    `https://static.crates.io/crates/${name}/${file}`,
    sha256 === undefined ? undefined : { algorithm: 'sha256', digest: sha256 }
  );
}

// A crate as a part: its licence as its manifest names it, and its texts, or, where it carries
// only a word about it or none, those of its repository on GitHub, at the commit it is of or, where
// its authors added them later, at the newest
async function cratePart(crate: Crate, folder: PackageFolder): Promise<FoundPart> {
  // 1. What it carries itself
  const manifest = Crate_Schema.parse(Bun.TOML.parse(folder.read('Cargo.toml'))).package;
  const licence = licenceName(manifest.license);
  const texts = licenceTexts(folder);

  // 2. Its repository
  const repo = /^https:\/\/github\.com\/([\w.-]+\/[\w-]+)/.exec(manifest.repository)?.[1];
  const published = '.cargo_vcs_info.json';
  const isLacking = !holdsLicence(licence, texts);
  if (isLacking && repo !== undefined && folder.names.includes(published)) {
    const { git } = Vcs_Schema.parse(JSON.parse(folder.read(published)));
    texts.push(...(await repositoryTexts(repo, git.sha1)));
    if (!holdsLicence(licence, texts)) texts.push(...(await repositoryTexts(repo, 'HEAD')));
  }
  return {
    name: crate.name,
    version: crate.version,
    licence,
    source: `https://crates.io/crates/${crate.name}/${crate.version}`,
    texts
  };
}

// The crates of crates.io inside a piece of Rust code, by its lockfile: `folder` is where the code
// lies in the tree, `folderOfCrate` gives the files of a crate, and `beside` holds the manifests of
// packages the code takes from another folder, by their names
async function crateParts(
  tree: Tree,
  folder: string,
  folderOfCrate: (crate: Crate & { sha256: string }) => Promise<PackageFolder>,
  beside: readonly string[] = []
): Promise<FoundPart[]> {
  // 1. The manifests of its own packages, by their names; the workspace's own may name no package
  const own = [...tree]
    .filter(([path]) => path.startsWith(folder) && basename(path) === 'Cargo.toml')
    .map(([, text]) => text);
  const manifests = new Map(
    [...own, ...beside].flatMap((text) => {
      const read = OwnCrate_Schema.safeParse(Bun.TOML.parse(text));
      return read.success ? [[read.data.package.name, text] as const] : [];
    })
  );

  // 2. Every crate the lockfile names, as only their manifests say which are in the program
  const lock = fileOf(tree, `${folder}Cargo.lock`);
  const crates = await eightAtOnce(lockedCrates(lock), async (crate) => ({
    crate,
    files: await folderOfCrate(crate)
  }));
  const filesOf = ({ name, version }: Crate) =>
    crates.find(({ crate }) => crate.name === name && crate.version === version)?.files;
  const inside = cratesInside(
    lock,
    fileOf(tree, `${folder}Cargo.toml`),
    (crate) => filesOf(crate)?.read('Cargo.toml') ?? manifests.get(crate.name)
  );
  if ('problem' in inside) throw new Stop(inside.problem);

  // 3. Those that are, each as a part
  const parts = inside.crates.flatMap((crate) => {
    const files = filesOf(crate);
    return files === undefined ? [] : [cratePart(crate, files)];
  });
  return Promise.all(parts);
}

// The npm packages Bun packs into itself: the ones its bundler gives a browser in place of Node's
// modules, and those of its error page
async function packedParts(bun: Tree): Promise<FoundPart[]> {
  const locks = ['src/node-fallbacks/bun.lock', 'packages/bun-error/bun.lock'];
  const packages = locks.flatMap((path) => packedPackages(fileOf(bun, path)));
  return eightAtOnce(packages, async ({ name, version, sha512 }) => {
    const address = `https://registry.npmjs.org/${name}/-/${name.slice(name.indexOf('/') + 1)}-${version}.tgz`;
    const found = npmPart(await downloadPackage(address, { algorithm: 'sha512', digest: sha512 }));
    if ('problem' in found) throw new Stop(found.problem);
    const repo = PACKAGE_REPOSITORIES.get(name);
    if (repo === undefined) return found.part;
    return { ...found.part, texts: await repositoryTexts(repo, version) };
  });
}

// What lies in Bun's own source: other people's code with a licence file, SQLite, Mozilla's list of
// certificates, and the notices that stand only in comments
async function ownFiles(bun: Tree, source: string): Promise<FoundPart[]> {
  // 1. The folders with a licence file
  const files = codeOf(bun);
  const licensed = files.filter(([path]) => isLicenceFile(basename(path)));
  const folders = licensed.map(([path, text]) => {
    const folder = path.slice(0, path.lastIndexOf('/'));
    const said = OWN_FILES.get(folder);
    if (said === undefined) throw new Stop(`Bun has a licence file not known here: ${path}`);
    return { ...said, source: `${source}/${folder}`, texts: [text] };
  });

  // 2. SQLite, whose authors gave up their rights: its version, and their blessing in its place
  const code = fileOf(bun, `${SQLITE}/sqlite3.c`);
  const version = /#define SQLITE_VERSION\s+"([\d.]+)"/.exec(code)?.[1];
  const blessing = /The author disclaims copyright[\s\S]*?more than you give\./.exec(code)?.[0];
  if (version === undefined || blessing === undefined) {
    throw new Stop('SQLite says its version or its terms in another way than before');
  }

  // 3. The certificates, under a licence their file only links to, and the notices of the others
  const others = files.filter(([path]) => path !== CERTIFICATES);
  if (others.length === files.length) throw new Stop(`Bun has no ${CERTIFICATES} any more`);
  return [
    ...folders,
    {
      name: 'SQLite',
      version,
      licence: 'public domain',
      source: `${source}/${SQLITE}`,
      texts: [blessing.replace(/^\*\* ?/gm, '')]
    },
    {
      name: 'Mozilla’s list of certificates',
      licence: 'MPL 2.0',
      source: `${source}/${CERTIFICATES}`,
      texts: [await standardText('MPL-2.0')]
    },
    {
      name: 'Code of others in Bun’s files',
      licence: 'LGPL 2 and others',
      source,
      note: 'These notices stand in the comments of Bun’s source files, each here with the file it is in. The files that came from WebKit are under its licence, the LGPL 2, whose text comes last.',
      texts: [...sourceNotices(others), await standardText('LGPL-2.0-only')]
    }
  ];
}

// What the compilers put into every program they make: Rust's standard library, with the crates it
// is made of, and, on Linux, the C++ library of GCC
async function runtimeParts(bun: Tree): Promise<FoundPart[]> {
  // 1. The version of Rust that Bun is built with, and the source of its library
  const { toolchain } = Toolchain_Schema.parse(Bun.TOML.parse(fileOf(bun, 'rust-toolchain.toml')));
  const date = /^nightly-(\d{4}-\d{2}-\d{2})$/.exec(toolchain.channel)?.[1];
  if (date === undefined) throw new Stop(`Bun is built with a Rust not known here`);
  const rust = await downloadTree(
    `https://static.rust-lang.org/dist/${date}/rust-src-nightly.tar.gz`,
    (path) =>
      /(?:^|\/)(?:Cargo\.(?:toml|lock)|git-commit-hash)$/.test(path) ||
      isLicenceFile(basename(path))
  );
  const library = 'rust-src/lib/rustlib/src/rust/library/';

  // 2. The library itself, with the texts of all of Rust that is no crate, then its crates, which
  // lie beside it
  const commit = fileOf(rust, 'git-commit-hash').trim();
  const itsOwn = [...rust].filter(
    ([path]) => isLicenceFile(basename(path)) && !path.includes('/vendor/')
  );
  return [
    {
      name: 'Rust’s standard library',
      version: `nightly ${date}`,
      licence: 'MIT or Apache 2.0',
      source: `https://github.com/rust-lang/rust/tree/${commit}/library`,
      texts: itsOwn.map(([, text]) => text)
    },
    ...(await crateParts(rust, library, ({ name, version }) =>
      Promise.resolve(folderOf(rust, `${library}vendor/${name}-${version}/`))
    )),
    {
      name: 'GCC’s C++ library, on Linux',
      licence: GCC_LICENCE,
      source: 'https://github.com/gcc-mirror/gcc',
      note: 'The exception, the first text, lets a program that holds this library be passed on under the program’s own licence.',
      texts: await repositoryTexts('gcc-mirror/gcc', 'HEAD')
    }
  ];
}

// The standard text of a licence, by its short name, without the copyright lines it holds as an
// example or of its first users
async function standardText(name: string): Promise<string> {
  const lines = (await download(`${STANDARD_TEXTS}/${name}.txt`)).split('\n');
  return lines.filter((line) => !/^copyright \(c\)/i.test(line)).join('\n');
}

// A part whose authors publish no licence text gets the standard one, with a word that says so; one
// that the table WITHOUT_TEXT lacks is given back as it is
async function withText(part: FoundPart): Promise<FoundPart> {
  const known = WITHOUT_TEXT.get(part.name);
  if (known === undefined || holdsLicence(part.licence, part.texts)) return part;
  const { author, standard } = known;
  const named = author === undefined ? '' : ` Its package names the author: ${author}.`;
  return {
    ...part,
    note: `Its authors publish no licence text, so this is the standard one.${named}`,
    texts: [...part.texts, await standardText(standard)]
  };
}

// What the licence of a part asks besides its text; `bun` is where Bun's own source is
function withAsks(part: FoundPart, bun: string): FoundPart {
  // 1. How much one licence asks: nothing (0), where the source is (1), that a changed version can
  // take its place (2), or the source of the whole program (3), which a person has to look at first
  const asksOf = (one: string) => {
    if (one === GCC_LICENCE) return 0;
    if (/LGPL/.test(one)) return 2;
    if (/MPL|Artistic/.test(one)) return 1;
    return /GPL|EPL|CDDL|SSPL/.test(one) ? 3 : 0;
  };

  // 2. How much the part asks: the least with which its licence, a choice or several, is met
  const asked = [0, 1, 2].find((most) => meetsLicence(part.licence, (one) => asksOf(one) <= most));
  if (asked === 0) return part;
  if (asked === undefined) {
    throw new Stop(`${part.name} is under ${part.licence}: look at it first`);
  }

  // 3. The source of what is inside: of a port, whose link names no version, that is Bun's own
  const asks = asked === 1 ? 'source' : 'change';
  const isPort = part.version === undefined && !part.source.includes('/tree/');
  const note = `Bun’s own version of it is inside. The original: ${part.source}`;
  return isPort ? { ...part, asks, source: bun, note } : { ...part, asks };
}

// Gathers everything and writes the file; says what was written
async function run(): Promise<string> {
  // 1. The version of Bun, and its source: its lists and its code
  const root = Root_Schema.parse(await Bun.file(ROOT_PACKAGE).json());
  const version = root.packageManager.slice('bun@'.length);
  const source = `https://github.com/oven-sh/bun/tree/bun-v${version}`;
  const bun = await downloadTree(
    `https://codeload.github.com/oven-sh/bun/tar.gz/refs/tags/bun-v${version}`,
    (path) => [...LISTS, ...CODE].some((start) => path.startsWith(start)) && !WORDLESS.test(path)
  );

  // 2. The libraries it pins, two of which are Rust packages: their manifests lie there
  const pinned = await pinnedLibraries(bun, source);
  const beside = await eightAtOnce(['lol-html', 'rust-argon2'], (name) => {
    const pin = pinned.find(({ repo }) => shortName(repo) === name);
    if (pin === undefined) throw new Stop(`Bun pins no ${name} any more`);
    return download(`https://raw.githubusercontent.com/${pin.repo}/${pin.ref}/Cargo.toml`);
  });

  // 3. Every part, each with its texts and what it asks
  const packed = await packedParts(bun);
  const found = [
    ...(await linkedAndPorted(bun, pinned, new Set(packed.map(({ name }) => name)))),
    ...(await crateParts(bun, '', downloadCrate, beside)),
    ...packed,
    ...(await ownFiles(bun, source)),
    ...(await runtimeParts(bun))
  ];
  const parts = (await eightAtOnce(found, withText)).map((part) => withAsks(part, source));
  const missing = parts.filter(({ licence, texts }) => !holdsLicence(licence, texts));
  if (missing.length > 0) {
    const names = missing.map((one) => `  ${one.name}, ${one.licence}, ${one.source}`).join('\n');
    throw new Stop(`the text of the licence named here was not found for:\n${names}`);
  }

  // 4. Each once, by name, after Bun itself, whose page names its licence without the text
  const once = new Map(parts.map((part) => [`${part.name} ${part.source}`, part]));
  const sorted = [...once.values()].toSorted(
    (a, b) => a.name.localeCompare(b.name, 'en') || a.source.localeCompare(b.source, 'en')
  );
  const itself: FoundPart = {
    name: 'Bun',
    version,
    licence: 'MIT',
    source,
    note: 'Bun’s own page about its licences comes first. It names the MIT licence without its text, so the standard text follows.',
    texts: [fileOf(bun, 'LICENSE.md'), await standardText('MIT')]
  };

  // 5. The file, each text once
  const { parts: kept, texts } = keepTexts([itself, ...sorted]);
  const file = Licences_BunSchema.parse({ itself: kept[0], parts: kept.slice(1), texts });
  await Bun.write(OUTPUT, `${JSON.stringify(file, null, 2)}\n`);
  const counted = `${file.parts.length} parts of it and ${Object.keys(texts).length} texts`;
  return `licences/bun.json holds Bun ${version}, ${counted}`;
}

// Runs it: what was written on standard output, or what stopped it on standard error
try {
  console.log(await run());
} catch (error) {
  if (!(error instanceof Stop)) throw error;
  console.error(`bun-licences: ${error.message}`);
  process.exitCode = 1;
}
