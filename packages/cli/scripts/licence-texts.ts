// Finds the licence texts of the code that goes into the program: which npm packages the bundler put
// in, by its own list, the texts each package carries, and the file `bfloo licenses` reads, made
// of them, of Bun's (`licences/bun.json`) and of Bfloo's own. `build.ts` uses all of it, and
// `bun-licences.ts` finds the texts of Bun's parts the same way. It reads no disk: a package's
// folder is handed to it, so the specs run it on small made-up ones

import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { z } from 'zod';

import type {
  Licences_BunSchema,
  Licences_PartSchema,
  Licences_Schema
} from '../src/licences/schema.ts';

/** A package's folder, as its texts are looked for: the files directly in it. */
export interface PackageFolder {
  /** The names of the files directly in the folder. */
  names: readonly string[];
  /** Gives the text of one of them, by its name. */
  read: (name: string) => string;
}

/** A part of the program as it is found, its texts whole: {@link keepTexts} gives each its key. */
export interface FoundPart extends Omit<z.infer<typeof Licences_PartSchema>, 'texts'> {
  /** Its licence texts, whole, at least one. */
  texts: readonly string[];
}

// The words a file with a licence has in its name, in any case and anywhere in it: `LICENSE`,
// `MIT-LICENSE.txt`, `COPYING.LIB`, `UNLICENSE`, `ThirdPartyNotices.txt`
const LICENCE_FILE = /licen[cs]e|copying|copyright|notice/i;

// Those of them that say more than who made it: a `NOTICE` or a `COPYRIGHT` alone gives no licence
const GIVING_FILE = /licen[cs]e|copying/i;

// The endings of a file that is code or data, whatever its name says: `license.js`
const CODE_FILE = /\.(?:[cm]?[jt]sx?|json|toml|ya?ml|html?|rs|c|h|py|sh|license)$/i;

// The heading of a README's licence section: the one word, with nothing beside it
const LICENCE_HEADING = /^#+\s*licen[cs]e\s*$/i;

// The licences a package inside the program may be under without a word from us: each asks only
// that its text goes along with a copy, which `bfloo licenses` does
const ALLOWED = ['MIT', 'ISC', 'BSD 2-Clause', 'BSD 3-Clause', 'Apache 2.0'];

// Words that only the text of a licence has, out of its terms, for each licence most parts are
// under. A text without them, such as `See the LICENSE file` or the lines above a file's code that
// say it is under the LGPL, only names one
const GRANTS: readonly { licence: RegExp; words: RegExp }[] = [
  { licence: /^MIT\b/, words: /permission is hereby granted/i },
  { licence: /^(?:ISC|0BSD)\b/, words: /permission to use, copy/i },
  { licence: /^BSD\b/, words: /redistribution and use in source/i },
  { licence: /^zlib\b/, words: /altered source versions must be plainly marked/i },
  { licence: /^Apache\b/, words: /terms and conditions for use, reproduction/i },
  { licence: /^MPL\b/, words: /"?contributor version"? means/i },
  {
    licence: /^LGPL\b/,
    words: /gnu (?:lesser|library) general public license terms and conditions for copying/i
  },
  { licence: /^Artistic\b/, words: /you are permitted to use the standard version/i },
  { licence: /^BlueOak\b/, words: /each contributor licenses you to do everything/i },
  { licence: /^Unlicense\b/, words: /free and unencumbered software released/i }
];

// What stands in a licence's expression for a bracketed part of it that is met: a sign that no
// licence's name has, and that a package can't give as its own
const MET = '✓';

// What stands there for a bracketed part that is not met
const UNMET = '✗';

// How a package is named whose package.json names no licence, or names it in npm's older forms
const UNNAMED = 'no licence';

// What is read of a package.json
const Manifest_Schema = z.object({
  name: z.string(),
  version: z.string(),
  license: z.string().default(UNNAMED).catch(UNNAMED)
});

// What is read of the bundler's list: how many bytes of each file went into each output
const Metafile_Schema = z.object({
  outputs: z.record(
    z.string(),
    z.object({ inputs: z.record(z.string(), z.object({ bytesInOutput: z.number() })) })
  )
});

/**
 * Whether a file holds a licence text, by its name: one with the word licence, copying, copyright or
 * notice in it, in any case (`LICENSE`, `MIT-LICENSE.txt`, `COPYING.LIB`, `ThirdPartyNotices.txt`),
 * but no file of code or data (`license.js`).
 *
 * @param name - The file's name, without its folder.
 * @returns Whether it does.
 */
export function isLicenceFile(name: string): boolean {
  return LICENCE_FILE.test(name) && !CODE_FILE.test(name);
}

/**
 * Decodes a file with a licence text: UTF-8, UTF-16 where the file starts with its mark, or, of an
 * old one that is neither, Latin-1.
 *
 * @param bytes - The file as it is.
 * @returns Its text.
 */
export function decodeText(bytes: Uint8Array): string {
  // 1. The two marks of UTF-16
  const [first, second] = bytes;
  if (first === 0xff && second === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (first === 0xfe && second === 0xff) return new TextDecoder('utf-16be').decode(bytes);

  // 2. UTF-8, which refuses bytes of anything else
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('latin1').decode(bytes);
  }
}

// Whether a text has these words of a licence, however its lines are broken
function holds(text: string, words: RegExp): boolean {
  return words.test(text.replace(/\s+/g, ' '));
}

/**
 * Whether a part's licence is met, by what is asked of each single licence it names: of a choice
 * (`MIT or Apache 2.0`) one is enough, of several at once (`MIT and ISC`, or `BSD / zlib`, as Bun's
 * page has it) each has to meet it, and what brackets hold together counts as one (`(MIT or Apache
 * 2.0) and ISC`).
 *
 * @param licence - The part's licence, as {@link licenceName} says it.
 * @param isMet - What is asked of a single licence, given by its name.
 * @returns Whether the whole is met.
 */
export function meetsLicence(licence: string, isMet: (one: string) => boolean): boolean {
  // 1. The sign for "met" counts only where step 3 puts it, never where a package wrote it
  if (licence.includes(MET)) return false;

  // 2. An expression without brackets
  const isMetPlain = (plain: string) =>
    plain
      .split(' or ')
      .some((choice) =>
        choice.split(/ and | \/ /).every((one) => one === MET || (one !== UNMET && isMet(one)))
      );

  // 3. The brackets, from the innermost out, each replaced by whether it is met
  const brackets = /\(([^()]*)\)/;
  let left = licence;
  while (brackets.test(left)) {
    left = left.replace(brackets, (_, inside: string) => (isMetPlain(inside) ? MET : UNMET));
  }
  return isMetPlain(left);
}

/**
 * Whether some of a part's texts are those of the licence it is under ({@link meetsLicence}), and
 * not only a word about it or the text of another one.
 *
 * @param licence - The part's licence, as {@link licenceName} says it.
 * @param texts - Its texts, whole.
 * @returns Whether they are; for a licence whose words are not known here, whether there is a text.
 */
export function holdsLicence(licence: string, texts: readonly string[]): boolean {
  return meetsLicence(licence, (one) => {
    const known = GRANTS.find((grant) => grant.licence.test(one));
    return texts.some((text) => known === undefined || holds(text, known.words));
  });
}

// The licence section of a README, up to the next heading. It counts only when it is a licence and
// not a word about one: it must hold a copyright line and the permission
function readmeLicence(readme: string): string | undefined {
  // 1. The section: from under its heading to the next heading, or to the end. A `#` in a block of
  // code is no heading
  const lines = readme.split(/\r?\n/);
  const heading = lines.findIndex((line) => LICENCE_HEADING.test(line));
  if (heading === -1) return undefined;
  const rest = lines.slice(heading + 1);
  let inCode = false;
  const next = rest.findIndex((line) => {
    if (/^\s*(?:```|~~~)/.test(line)) inCode = !inCode;
    return !inCode && /^#+\s/.test(line);
  });
  const section = (next === -1 ? rest : rest.slice(0, next)).join('\n');

  // 2. Whether it is a whole licence
  const isWhole = GRANTS.some(({ words }) => holds(section, words));
  return isWhole && /copyright/i.test(section) ? section : undefined;
}

/**
 * The licence texts a package carries: every file that holds one ({@link isLicenceFile}), in the
 * order of their names. Where no file gives a licence, as a `NOTICE` alone does not, the licence
 * section of its README comes first, if that holds a copyright line and the permission.
 *
 * @param folder - The package's folder.
 * @returns The texts, whole; none when the package carries no licence. An empty file is no text.
 */
export function licenceTexts({ names, read }: PackageFolder): string[] {
  // 1. Its files, all of them: a `NOTICE` goes along with the `LICENSE` beside it
  const files = names
    .filter(isLicenceFile)
    .toSorted()
    .map((name) => ({ name, text: read(name) }))
    .filter(({ text }) => textLines(text).length > 0);
  const texts = files.map(({ text }) => text);
  if (files.some(({ name }) => GIVING_FILE.test(name))) return texts;

  // 2. The section of its README; of several, in more than one language, the first that has it
  const sections = names
    .filter((name) => /^readme(?:\.|$)/i.test(name))
    .toSorted()
    .flatMap((name) => readmeLicence(read(name)) ?? []);
  return sections.length === 0 ? [] : [...sections.slice(0, 1), ...texts];
}

/**
 * The name of a licence as it is shown, from the expression a package's manifest gives it in
 * (SPDX's): `Apache-2.0` is `Apache 2.0`, `(MIT AND Zlib)` is `MIT and zlib`, and `MIT/ISC`, the
 * older way to write a choice, is `MIT or ISC`.
 *
 * @param expression - The licence, as the manifest names it.
 * @returns Its name in words.
 */
export function licenceName(expression: string): string {
  return expression
    .replace(/^\(([^()]*)\)$/, '$1')
    .replace(/\s*\/\s*/g, ' or ')
    .replace(/ (OR|AND|WITH) /g, (word) => word.toLowerCase())
    .replace(/-(?=\d+\.\d|\d-Clause|exception)/g, ' ')
    .replace(/\bZlib\b/g, 'zlib');
}

/**
 * The folders of the npm packages a program holds code of, by the bundler's own list of what it
 * put in (`bun build --metafile`): a package counts once at least one byte of it is in the output,
 * so one that was read and dropped, or is only in the lockfile, does not. Two versions of one
 * package are two folders. The workspace's own packages are not among them, as Bfloo's licence
 * covers them.
 *
 * @param metafile - The bundler's list, as parsed JSON.
 * @param base - The folder its paths are relative to: the one the bundler ran in.
 * @returns The folders' absolute paths, sorted.
 */
export function packagesInside(metafile: unknown, base: string): string[] {
  // 1. The files with a byte in the program
  const inside = Object.values(Metafile_Schema.parse(metafile).outputs).flatMap(({ inputs }) =>
    Object.keys(inputs).filter((path) => (inputs[path]?.bytesInOutput ?? 0) > 0)
  );

  // 2. The package each is of: the last `node_modules/<name>` of its path, a scope included. The
  // whole path is read, as one relative to a folder inside `node_modules` doesn't name that
  const folders = inside.flatMap(
    (path) => /^.*\/node_modules\/(?:@[^/]+\/)?[^/]+(?=\/)/.exec(resolve(base, path))?.[0] ?? []
  );
  return [...new Set(folders)].toSorted();
}

/**
 * An npm package as a part of the program: its name, version and licence, from its package.json,
 * its page on npm at that version, and its texts.
 *
 * @param folder - The package's folder.
 * @returns The part, or `{ problem }`, naming the package, when it carries no licence text.
 */
export function npmPart(folder: PackageFolder): { part: FoundPart } | { problem: string } {
  // 1. What its package.json says of it
  const manifest = Manifest_Schema.parse(JSON.parse(folder.read('package.json')));
  const { name, version } = manifest;
  const licence = licenceName(manifest.license);

  // 2. Its texts, without which it can't go along
  const texts = licenceTexts(folder);
  if (texts.length === 0) return { problem: withoutText({ name, version, licence }) };
  const source = `https://www.npmjs.com/package/${name}/v/${version}`;
  return { part: { name, version, licence, source, texts } };
}

// The problem of a part that carries no licence text
function withoutText({ name, version, licence }: Omit<FoundPart, 'source' | 'texts'>): string {
  return `${name} ${version} (${licence}) holds no licence text, in a file or in its README`;
}

// What keeps a part of the program from going in; nothing when it may
function problemOf(part: FoundPart): string[] {
  const { name, version, licence, texts } = part;
  if (licence === UNNAMED) return [`${name} ${version} names no licence in its package.json`];
  if (!meetsLicence(licence, (one) => ALLOWED.includes(one))) {
    return [`${name} ${version} is under ${licence}, which may ask for more than its text`];
  }
  return holdsLicence(licence, texts) ? [] : [withoutText(part)];
}

/**
 * A text as its lines, the way it is kept: each word as its author wrote it, without what only a
 * file or a printer needs (a byte order mark, the line breaks of another system, page breaks,
 * spaces at a line's end, blank lines around the text).
 *
 * @param text - The text, whole.
 * @returns Its lines.
 */
export function textLines(text: string): string[] {
  // 1. The lines, without the marks that are no words
  const lines = text
    .replace(/^\uFEFF/, '')
    .replaceAll('\f', '')
    .split(/\r\n|\r|\n/)
    .map((line) => line.trimEnd());

  // 2. From the first line with a word to the last
  const first = lines.findIndex((line) => line !== '');
  return first === -1 ? [] : lines.slice(first, lines.findLastIndex((line) => line !== '') + 1);
}

/**
 * Keeps each different text once: every text as its lines ({@link textLines}) under a key made from
 * them, and each part with the keys of its texts in their place, in the order it had them.
 *
 * @param found - The parts, their texts whole.
 * @returns The parts, and the texts by key, sorted by it.
 */
export function keepTexts(found: readonly FoundPart[]): {
  parts: z.infer<typeof Licences_PartSchema>[];
  texts: Record<string, string[]>;
} {
  // 1. Each part, its texts filed under their keys on the way
  const texts = new Map<string, string[]>();
  const parts = found.map((part) => {
    const keys = part.texts.map((text) => {
      const lines = textLines(text);
      const key = createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 12);
      texts.set(key, lines);
      return key;
    });
    return { ...part, texts: [...new Set(keys)] };
  });

  // 2. The texts in the order of their keys, so the same parts always make the same file
  const byKey = [...texts].toSorted(([a], [b]) => (a < b ? -1 : 1));
  return { parts, texts: Object.fromEntries(byKey) };
}

/**
 * Makes the file a build puts into the program, which `bfloo licenses` reads.
 *
 * **Problems:** each names its package, or Bfloo itself, one for every one that is wrong:
 *
 * - it carries no text of the licence it names ({@link holdsLicence}), such as only a `NOTICE`;
 * - its package.json names no licence;
 * - its licence may ask for more than its text, as any but MIT, ISC, BSD and Apache 2.0 may, so a
 *   person decides first. A choice that leaves one of these is allowed.
 *
 * @param own - Bfloo's own part.
 * @param bun - Bun's parts and their texts, as `licences/bun.json` holds them.
 * @param folders - The folder of each npm package inside the program.
 * @returns The file's content, or the problems.
 */
export function programLicences(
  own: FoundPart,
  bun: z.infer<typeof Licences_BunSchema>,
  folders: readonly PackageFolder[]
): { licences: z.infer<typeof Licences_Schema> } | { problems: string[] } {
  // 1. Each package as a part, or what is wrong with it
  const found = folders.map(npmPart);
  const parts = found.flatMap((one) => ('part' in one ? [one.part] : []));
  const problems = [
    ...found.flatMap((one) => ('problem' in one ? [one.problem] : [])),
    ...[own, ...parts].flatMap(problemOf)
  ];
  if (problems.length > 0) return { problems };

  // 2. The packages by name, in one order on every machine, then every text once, Bun's own among
  // them
  const byName = parts.toSorted((a, b) => a.name.localeCompare(b.name, 'en'));
  const kept = keepTexts([own, ...byName]);
  const [bfloo, ...packages] = kept.parts;
  if (bfloo === undefined) throw new Error('Bfloo’s own part was lost.');
  const { itself, parts: bunParts, texts } = bun;
  return {
    licences: {
      bfloo,
      bun: { itself, parts: bunParts },
      packages,
      texts: { ...texts, ...kept.texts }
    }
  };
}
