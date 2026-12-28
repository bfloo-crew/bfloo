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

// The names a file with a licence has, in any case, on their own or with an ending: `LICENSE`,
// `LICENCE.md`, `LICENSE-MIT`, `COPYING.LIB`, `NOTICE`, `UNLICENSE`
const LICENCE_FILE = /^(?:(?:un)?licen[cs]es?|copying|copyright|notices?)(?:[-_.]|$)/i;

// The endings of a file that is code or data, whatever its name says: `license.js`
const CODE_FILE = /\.(?:[cm]?[jt]sx?|json|toml|ya?ml|html?|rs|c|h|py|sh|license)$/i;

// The heading of a README's licence section: the one word, with nothing beside it
const LICENCE_HEADING = /^#+\s*licen[cs]e\s*$/i;

// The licences a package inside the program may be under without a word from us: each asks only
// that its text goes along with a copy, which `bfloo licenses` does
const ALLOWED = ['MIT', 'ISC', 'BSD 2-Clause', 'BSD 3-Clause', 'Apache 2.0'];

// What is read of a package.json
const ManifestSchema = z.object({
  name: z.string(),
  version: z.string(),
  license: z.string().optional()
});

// What is read of the bundler's list: how many bytes of each file went into each output
const MetafileSchema = z.object({
  outputs: z.record(
    z.string(),
    z.object({ inputs: z.record(z.string(), z.object({ bytesInOutput: z.number() })) })
  )
});

/**
 * Whether a file holds a licence text, by its name: `LICENSE`, `LICENCE`, `COPYING`, `COPYRIGHT`,
 * `NOTICE` and `UNLICENSE`, in any case, alone or with an ending (`LICENSE-MIT`, `COPYING.LIB`),
 * but no file of code or data (`license.js`).
 *
 * @param name - The file's name, without its folder.
 * @returns Whether it does.
 */
export function isLicenceFile(name: string): boolean {
  return LICENCE_FILE.test(name) && !CODE_FILE.test(name);
}

// The licence section of a README, up to the next heading. It counts only when it is a licence and
// not a word about one: it must hold a copyright line and the permission
function readmeLicence(readme: string): string | undefined {
  // 1. The section: from under its heading to the next heading, or to the end
  const lines = readme.split(/\r?\n/);
  const heading = lines.findIndex((line) => LICENCE_HEADING.test(line));
  if (heading === -1) return undefined;
  const rest = lines.slice(heading + 1);
  const next = rest.findIndex((line) => /^#+\s/.test(line));
  const section = (next === -1 ? rest : rest.slice(0, next)).join('\n');

  // 2. Whether it is a whole licence
  return /copyright/i.test(section) && /permission/i.test(section) ? section : undefined;
}

/**
 * The licence texts a package carries: every file that holds one ({@link isLicenceFile}), in the
 * order of their names, or, where no file does, the licence section of its README, if that holds
 * a copyright line and the permission.
 *
 * @param folder - The package's folder.
 * @returns The texts, whole; none when the package carries none.
 */
export function licenceTexts({ names, read }: PackageFolder): string[] {
  // 1. Its files, all of them: a `NOTICE` goes along with the `LICENSE` beside it
  const files = names.filter(isLicenceFile).toSorted();
  if (files.length > 0) return files.map(read);

  // 2. The section of its README
  const readme = names.find((name) => /^readme(?:\.|$)/i.test(name));
  const section = readme === undefined ? undefined : readmeLicence(read(readme));
  return section === undefined ? [] : [section];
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
  const inside = Object.values(MetafileSchema.parse(metafile).outputs).flatMap(({ inputs }) =>
    Object.keys(inputs).filter((path) => (inputs[path]?.bytesInOutput ?? 0) > 0)
  );

  // 2. The package each is of: the last `node_modules/<name>` of its path, a scope included
  const folders = inside.flatMap(
    (path) => /^.*\bnode_modules\/(?:@[^/]+\/)?[^/]+(?=\/)/.exec(path)?.[0] ?? []
  );
  return [...new Set(folders.map((folder) => resolve(base, folder)))].toSorted();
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
  const manifest = ManifestSchema.parse(JSON.parse(folder.read('package.json')));
  const { name, version } = manifest;
  const licence = manifest.license === undefined ? 'no licence' : licenceName(manifest.license);

  // 2. Its texts, without which it can't go along
  const texts = licenceTexts(folder);
  if (texts.length === 0) {
    return {
      problem: `${name} ${version} (${licence}) holds no licence text, in a file or in its README`
    };
  }
  const source = `https://www.npmjs.com/package/${name}/v/${version}`;
  return { part: { name, version, licence, source, texts } };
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
 * **Problems:** each names its package, one for every package that is wrong:
 *
 * - it carries no licence text;
 * - its licence may ask for more than its text, as any but MIT, ISC, BSD and Apache 2.0 may, so a
 *   person decides first.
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
    ...parts
      .filter(({ licence }) => !ALLOWED.includes(licence))
      .map(
        ({ name, version, licence }) =>
          `${name} ${version} is under ${licence}, which may ask for more than its text`
      )
  ];
  if (problems.length > 0) return { problems };

  // 2. The packages by name, then every text once, Bun's own among them
  const byName = parts.toSorted((a, b) => a.name.localeCompare(b.name));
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
