// Development only: how `bun-licences.ts` reads what lies elsewhere: a file, the files of an archive,
// a published package, and what GitHub's API answers. Whatever can't be read stops the script
// (`Stop`), so that a part of Bun is never left out because its file has moved

import { z } from 'zod';

import { decodeText, type PackageFolder } from './licence-texts.ts';

/** The files of something downloaded: each file's path in it, and its text. */
export type Tree = ReadonlyMap<string, string>;

/** What a lockfile holds a download to. */
export interface Checksum {
  /** How it is made: crates.io's lockfile has the one, npm's the other. */
  algorithm: 'sha256' | 'sha512';
  /** The checksum, in hexadecimal digits. */
  digest: string;
}

/**
 * What stops the script, in a message that says what it was: a download that failed, a file that is
 * no longer where it was, a part whose licence or text was not found.
 */
export class Stop extends Error {}

// What is read of a signed tag, as GitHub answers it: the commit it is on
const Tag_Schema = z.object({ object: z.object({ sha: z.string() }) });

/**
 * Does the same work for each item, eight at a time.
 *
 * @typeParam Item - What the work is done for.
 * @typeParam Answer - What it gives.
 * @param items - The items.
 * @param work - The work for one of them.
 * @returns The answers, in the items' order.
 */
export async function eightAtOnce<Item, Answer>(
  items: readonly Item[],
  work: (item: Item) => Promise<Answer>
): Promise<Answer[]> {
  const answers: Answer[] = [];
  const waiting = [...items.entries()];
  const worker = async () => {
    for (let next = waiting.shift(); next !== undefined; next = waiting.shift()) {
      const [index, item] = next;
      answers[index] = await work(item);
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return answers;
}

// Downloads a file as it is, and holds it to its checksum where a lockfile has one
async function bytesAt(address: string, checksum?: Checksum): Promise<Uint8Array> {
  // 1. The file, whole; a connection that fails is said with the address too
  const answer = await fetch(address)
    .then(async (response) => ({ status: response.status, bytes: await response.bytes() }))
    .catch((error: unknown) => {
      throw new Stop(`${address} could not be read: ${String(error)}`);
    });
  if (answer.status !== 200) throw new Stop(`${address} answered ${answer.status}`);

  // 2. Its checksum
  if (checksum !== undefined) {
    const { algorithm, digest } = checksum;
    const read = new Bun.CryptoHasher(algorithm).update(answer.bytes).digest('hex');
    if (read !== digest) throw new Stop(`${address} is not the file the lockfile names`);
  }
  return answer.bytes;
}

/**
 * Downloads a text.
 *
 * @param address - Where it lies.
 * @returns The text.
 * @throws {Stop} When it can't be had.
 */
export async function download(address: string): Promise<string> {
  return decodeText(await bytesAt(address));
}

/**
 * Downloads an archive (`.tar.gz`) and reads files of it. An archive has all its files in one folder,
 * which is left out of their paths.
 *
 * @param address - Where it lies.
 * @param isWanted - Which files to read, by their paths.
 * @param checksum - What the archive is held to; left out: nothing.
 * @returns Those files.
 * @throws {Stop} When it can't be had, or is not the file of the checksum.
 */
export async function downloadTree(
  address: string,
  isWanted: (path: string) => boolean,
  checksum?: Checksum
): Promise<Tree> {
  const files = await new Bun.Archive(await bytesAt(address, checksum)).files();
  const texts = [...files].flatMap(([whole, file]) => {
    const path = whole.slice(whole.indexOf('/') + 1);
    return isWanted(path) ? [file.bytes().then((bytes) => [path, decodeText(bytes)] as const)] : [];
  });
  return new Map(await Promise.all(texts));
}

/**
 * The text of a file that has to be there.
 *
 * @param tree - The files.
 * @param path - The file's path among them.
 * @returns Its text.
 * @throws {Stop} When there is no such file.
 */
export function fileOf(tree: Tree, path: string): string {
  const text = tree.get(path);
  if (text === undefined) throw new Stop(`there is no ${path} any more, which the script reads`);
  return text;
}

/**
 * A folder, as the licence texts of a package are looked for in it.
 *
 * @param tree - The files.
 * @param folder - The folder's path, with its last `/`; left out: the first folder.
 * @returns The files directly in it.
 */
export function folderOf(tree: Tree, folder = ''): PackageFolder {
  const names = [...tree.keys()]
    .filter((path) => path.startsWith(folder) && !path.slice(folder.length).includes('/'))
    .map((path) => path.slice(folder.length));
  return { names, read: (name) => fileOf(tree, folder + name) };
}

/**
 * Downloads a published package, of npm or crates.io.
 *
 * @param address - Where its archive lies.
 * @param checksum - What the lockfile that names it holds it to; left out: nothing.
 * @returns The files of its first folder.
 * @throws {Stop} When it can't be had, or is not the file of the checksum.
 */
export async function downloadPackage(
  address: string,
  checksum?: Checksum
): Promise<PackageFolder> {
  return folderOf(await downloadTree(address, (path) => !path.includes('/'), checksum));
}

// Asks GitHub's API through `gh`, which is signed in: without it, 60 questions an hour are answered
async function ask(question: string): Promise<{ answer: unknown } | { problem: string }> {
  const child = Bun.spawn(['gh', 'api', question], { stdout: 'pipe', stderr: 'pipe' });
  const [answer, error, code] = await Promise.all([
    child.stdout.text(),
    child.stderr.text(),
    child.exited
  ]);
  return code === 0
    ? { answer: JSON.parse(answer) }
    : { problem: `gh api ${question}: ${error.trim()}` };
}

/**
 * Asks GitHub's API a question it has to have an answer to.
 *
 * @param question - The path of the question: `repos/oven-sh/bun/license`.
 * @returns The answer, as parsed JSON.
 * @throws {Stop} When GitHub has none.
 */
export async function askGithub(question: string): Promise<unknown> {
  const asked = await ask(question);
  if ('problem' in asked) throw new Stop(asked.problem);
  return asked.answer;
}

/**
 * What a pin leads to. Some pins are the id of a signed tag, under which GitHub shows no page and
 * serves no file, so its commit is given. Any other is given back as it is: a commit, a tag's name,
 * or an id that is neither, and then the first file read there stops the script.
 *
 * @param repo - The repository, `owner/name`.
 * @param id - The pin: 40 hexadecimal digits, or a tag's name.
 * @returns The commit, or the tag's name.
 */
export async function commitOf(repo: string, id: string): Promise<string> {
  const asked = await ask(`repos/${repo}/git/tags/${id}`);
  return 'problem' in asked ? id : Tag_Schema.parse(asked.answer).object.sha;
}
