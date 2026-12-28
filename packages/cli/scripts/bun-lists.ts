// Development only: reads what Bun's source says is inside Bun, for `bun-licences.ts`: its licence
// page (`LICENSE.md`), the libraries its build pins, the lockfile of the npm packages it packs into
// itself, and the comments of its own files, some of which hold a licence notice and some of which
// say from which repository the code was taken. The Rust packages are `bun-crates.ts`'s. Pure: it is
// handed each file's text, so `src/test/bun-lists.unit.spec.ts` runs it on small made-up ones

import { z } from 'zod';

/** A repository on GitHub, at one version of it. */
export interface GithubPlace {
  /** Tells it from a {@link PackagePlace}. */
  on: 'github';
  /** The repository, `owner/name`. */
  repo: string;
  /** A commit, a tag or a branch; `HEAD` for the newest version. */
  ref: string;
  /** The folder of Bun's source with the changes Bun makes to it; left out where it makes none. */
  patches?: string;
}

/** A package of npm or of crates.io, whose newest version is meant. */
export interface PackagePlace {
  /** Where it is published. */
  on: 'crates.io' | 'npm';
  /** Its name there. */
  name: string;
}

/** A part of Bun as its licence page names it. */
export interface PagePart {
  /** Its name, as the page writes it: `esquery`. */
  name: string;
  /** Its licence, close to the page's words; left out where the page says none. */
  licence?: string;
  /** Where it lies; left out where the page's link leads to none of the places we read. */
  place?: GithubPlace | PackagePlace;
}

// A link of the licence page: its text and its address
const LINK = /\[([^\]]+)\]\((https:[^)\s]+)\)/g;

// The comments of a source file: a block, or a run of lines that each start with `//`
const COMMENT = /\/\*[\s\S]*?\*\/|(?:^[ \t]*\/\/.*\n?)+/gm;

// A line of copyright, which makes a comment a licence notice
const COPYRIGHT = /[Cc]opyright (?:\([cC]\)|©|\d{4}|[A-Z])/;

// A licence, by its name or by words of its text, which makes a comment a licence notice too
const LICENCE =
  /\b(?:MIT|ISC|BSD|Apache|Zlib|MPL)\b[^.]{0,20}\blicen[cs]ed?\b|licen[cs]ed under|permission is (?:hereby )?granted|permission to use, copy|are permitted provided|you can redistribute it|subject to the terms|above copyright notice|the software is provided/i;

// The words by which a comment says that its code was made by somebody else: `a port of`,
// `derived from`, `copied from`
const TAKEN =
  /\b(?:ports? of|based on|(?:ported|derived|copied|taken|adapted|vendored|borrowed|forked|translated)\b)/i;

// A link to a repository on GitHub, whatever of it the link is to
const REPOSITORY = /https:\/\/github\.com\/([\w.-]+\/[\w.-]*[\w-])/g;

// What is read of a bun.lock, a row for each package: its name and version, its registry, what it
// needs, and the checksum of its archive
const NpmLock_Schema = z.object({
  packages: z.record(
    z.string(),
    z.tuple([z.string(), z.string(), z.unknown(), z.string().startsWith('sha512-')])
  )
});

// The place a link of the page leads to; none for a person's page or another site
function placeOf(address: string): GithubPlace | PackagePlace | undefined {
  // 1. The words of its path: `/owner/repo/tree/main/folder`, `/package/@scope/name`
  const { hostname, pathname } = new URL(address);
  const words = pathname.split('/').filter((word) => word !== '');
  const [first = '', second, view, ref] = words;

  // 2. The three sites, a link to one file or folder on GitHub giving the version it is of
  switch (hostname) {
    case 'github.com': {
      const pinned = (view === 'blob' || view === 'tree') && ref !== undefined;
      return second === undefined
        ? undefined
        : { on: 'github', repo: `${first}/${second}`, ref: pinned ? ref : 'HEAD' };
    }
    case 'npmjs.com':
      return { on: 'npm', name: words.slice(1).join('/') };
    case 'crates.io':
      return { on: 'crates.io', name: words.slice(1).join('/') };
    default:
      return undefined;
  }
}

// A licence in the page's words, as it is shown here: `Apache 2.0 licensed` is `Apache 2.0`, and
// `dual-licensed under the Perl License or the MIT License` is `Perl or MIT`. Where the page names
// none (`license here`), the file it links to holds several
function pageLicence(cell: string): string {
  const words = cell.replace(LINK, '$1').trim();
  if (/^(?:several licenses|license here)$/.test(words)) return 'several licences';
  return words
    .replace(/^dual-licensed under /, '')
    .replace(/\bthe /g, '')
    .replace(/ licen[cs]ed?\b/gi, '')
    .replace(/GPL ?v(?=\d)/, 'GPL ');
}

/**
 * Reads the pin of a library from the file of Bun's build that names it
 * (`scripts/build/deps/<library>.ts`): the repository Bun takes it from, the commit, and the folder
 * of the patches Bun applies to it.
 *
 * @param source - The file's text.
 * @returns Where the library lies; `undefined` when the file pins nothing on GitHub, as for a library
 * that lies in Bun's own source or is downloaded already built.
 */
export function pinnedLibrary(source: string): GithubPlace | undefined {
  // The file names the repository, and the commit by a constant above
  const repo = /\brepo: "([\w.-]+\/[\w.-]+)"/.exec(source)?.[1];
  const constant = /\bcommit: (\w+)/.exec(source)?.[1];
  const ref = new RegExp(`\\b${constant ?? ''} = "([0-9a-f]{40})"`).exec(source)?.[1];
  if (repo === undefined || constant === undefined || ref === undefined) return undefined;

  // The folder of its patches, which the path of each one names
  const patches = /"(patches\/[\w.-]+)\/[\w.-]+\.patch"/.exec(source)?.[1];
  return { on: 'github', repo, ref, ...(patches === undefined ? {} : { patches }) };
}

/**
 * Reads the parts Bun's licence page names: every link in the first column of its tables, under the
 * licence the second column says, and every link of its list of credits. A row for Windows alone is
 * left out, as bfloo is released for Linux and macOS, and so is a link to a person's page.
 *
 * @param page - The page's Markdown.
 * @returns The parts, in the page's order; one the page names twice comes twice.
 */
export function pageParts(page: string): PagePart[] {
  return page.split('\n').flatMap((line): PagePart[] => {
    // 1. A row of a table, its two cells, or an item of a list, which says no licence
    const [, cell = '', licence] = line.startsWith('|') ? line.split('|') : [];
    const text = line.startsWith('- ') ? line : cell;
    if (/windows/i.test(text)) return [];

    // 2. A part for each link, but for a person's page
    return [...text.matchAll(LINK)].flatMap(([, words = '', address = '']) => {
      const place = placeOf(address);
      if (place === undefined && address.startsWith('https://github.com/')) return [];
      return {
        name: words.replaceAll('`', ''),
        ...(licence === undefined ? {} : { licence: pageLicence(licence) }),
        ...(place === undefined ? {} : { place })
      };
    });
  });
}

/**
 * Reads the npm packages of a `bun.lock`, each at its version, once.
 *
 * @param lock - The lockfile's text.
 * @returns The packages, each with the sha512 the lockfile holds its archive to, in hexadecimal
 * digits, by name, then by version.
 */
export function packedPackages(lock: string): { name: string; version: string; sha512: string }[] {
  // 1. Each row's first word, `name@version`, and its last, `sha512-` and the checksum. A package
  // several others need has a row for each, and counts once
  const { packages } = NpmLock_Schema.parse(Bun.JSONC.parse(lock));
  const checksums = new Map(Object.values(packages).map(([id, , , checksum]) => [id, checksum]));

  // 2. Each as its name, a scope's own `@` left in it, its version and its checksum
  return [...checksums]
    .map(([id, checksum]) => ({
      name: id.slice(0, id.lastIndexOf('@')),
      version: id.slice(id.lastIndexOf('@') + 1),
      sha512: Buffer.from(checksum.slice('sha512-'.length), 'base64').toString('hex')
    }))
    .toSorted(
      (a, b) => a.name.localeCompare(b.name, 'en') || Bun.semver.order(a.version, b.version)
    );
}

// Whether a comment is a licence notice
function isNotice(comment: string): boolean {
  return COPYRIGHT.test(comment) || LICENCE.test(comment);
}

// A comment without its marks: the text its author wrote
function commentText(comment: string): string {
  return comment
    .replace(/^\/\*+!?/, '')
    .replace(/\*+\/$/, '')
    .split('\n')
    .map((line) => line.replace(/^[ \t]*(?:\/\/+!?|\*+)? ?/, ''))
    .join('\n')
    .trim();
}

// The parts of a text that say whose code it is: of a licence notice all of it, else of each sentence
// what follows a word such as `derived from`. A Markdown file is no notice: it only tells
function sayings(path: string, text: string): string[] {
  const isProse = path.endsWith('.md');
  return (isProse ? [text] : (text.match(COMMENT) ?? [])).flatMap((comment) => {
    const words = commentText(comment).replace(/\s+/g, ' ');
    if (!isProse && isNotice(comment)) return [words];
    return words.split(/(?<=[.!?]) (?=[A-Z[])/).flatMap((sentence) => {
      const said = sentence.search(TAKEN);
      return said === -1 ? [] : [sentence.slice(said)];
    });
  });
}

/**
 * Finds the repositories on GitHub that source files say their code was taken from: every one that a
 * licence notice links to, and, in any other comment and in a Markdown file, those that a sentence
 * links to after a word such as `a port of`, `derived from` or `copied from`.
 *
 * @param files - Each file's path and its text.
 * @returns The repositories, `owner/name`, each once, in the order they are met.
 */
export function namedOrigins(files: Iterable<readonly [path: string, text: string]>): string[] {
  // Each repository as it is first written, by its name in small letters: GitHub reads both alike
  const origins = new Map<string, string>();
  for (const [path, text] of files) {
    for (const [, repo = ''] of sayings(path, text).join('\n').matchAll(REPOSITORY)) {
      const key = repo.toLowerCase();
      if (!origins.has(key)) origins.set(key, repo);
    }
  }
  return [...origins.values()];
}

// The licence notices of one file. Two with nothing but blank lines between them are one notice,
// which its author wrote in two comments
function noticesOf(text: string): string[] {
  const notices: string[] = [];
  let end = -1;
  for (const { 0: comment, index } of text.matchAll(COMMENT)) {
    if (!isNotice(comment)) continue;
    const isMore = end !== -1 && text.slice(end, index).trim() === '';
    const before = isMore ? notices.pop() : undefined;
    const words = commentText(comment);
    notices.push(before === undefined ? words : `${before}\n\n${words}`);
    end = index + comment.length;
  }
  return notices;
}

/**
 * Finds the licence notices that stand in the comments of source files: every comment with a line of
 * copyright, or with a licence's name or terms, each different one once, under a line that says
 * which file it is in.
 *
 * @param files - Each file's path and its text.
 * @returns The notices, in the order of the files.
 */
export function sourceNotices(files: Iterable<readonly [path: string, text: string]>): string[] {
  // 1. Each different notice, with the files that hold it
  const notices = new Map<string, Set<string>>();
  for (const [path, text] of files) {
    for (const notice of noticesOf(text)) {
      notices.set(notice, (notices.get(notice) ?? new Set()).add(path));
    }
  }

  // 2. Each with its first file, and how many more there are
  return [...notices].map(([notice, paths]) => {
    const [first] = paths;
    const more = paths.size === 1 ? '' : ` and ${paths.size - 1} more`;
    return `In ${first}${more}:\n\n${notice}`;
  });
}
