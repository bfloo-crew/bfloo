// Development only: how `bun-licences.ts` reads what lies elsewhere: a file, the files of an archive,
// a published package, and what GitHub's API answers. Whatever can't be read stops the script
// (`Stop`), so that a part of Bun is never left out because its file has moved

import { z } from 'zod';

import type { PackageFolder } from './licence-texts.ts';

/** The files of something downloaded: each file's path in it, and its text. */
export type Tree = ReadonlyMap<string, string>;

/**
 * What stops the script, in a message that says what it was: a download that failed, a file that is
 * no longer where it was, a part whose licence or text was not found.
 */
export class Stop extends Error {}

// What is read of a signed tag, as GitHub answers it: the commit it is on
const TagSchema = z.object({ object: z.object({ sha: z.string() }) });

/**
 * Does the same work for each item, eight at a time.
 *
 * @typeParam Item - What the work is done for.
 * @typeParam Answer - What it gives.
 * @param items - The items.
 * @param work - The work for one of them.
 * @returns The answers, in the items' order.
 */
export async function inTurn<Item, Answer>(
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

// Downloads a file as it is
async function bytesAt(address: string): Promise<Uint8Array> {
  const response = await fetch(address);
  if (!response.ok) throw new Stop(`${address} answered ${response.status}`);
  return response.bytes();
}

// The text of a file: UTF-8, or, of an old one that isn't, Latin-1
function decode(bytes: Uint8Array): string {
  const text = new TextDecoder().decode(bytes);
  return text.includes('\uFFFD') ? new TextDecoder('latin1').decode(bytes) : text;
}

/**
 * Downloads a text.
 *
 * @param address - Where it lies.
 * @returns The text.
 * @throws {Stop} When it can't be had.
 */
export async function download(address: string): Promise<string> {
  return decode(await bytesAt(address));
}

/**
 * Downloads an archive (`.tar.gz`) and reads files of it. An archive has all its files in one folder,
 * which is left out of their paths.
 *
 * @param address - Where it lies.
 * @param isWanted - Which files to read, by their paths.
 * @returns Those files.
 * @throws {Stop} When it can't be had.
 */
export async function downloadTree(
  address: string,
  isWanted: (path: string) => boolean
): Promise<Tree> {
  const files = await new Bun.Archive(await bytesAt(address)).files();
  const texts = [...files].flatMap(([whole, file]) => {
    const path = whole.slice(whole.indexOf('/') + 1);
    return isWanted(path) ? [file.bytes().then((bytes) => [path, decode(bytes)] as const)] : [];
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
 * @returns The files of its first folder.
 * @throws {Stop} When it can't be had.
 */
export async function downloadPackage(address: string): Promise<PackageFolder> {
  return folderOf(await downloadTree(address, (path) => !path.includes('/')));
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
 * The commit a pin leads to. Some pins are the id of a signed tag, under which GitHub shows no page
 * and serves no file. An id that is neither is given back: the first file read there then stops the
 * script.
 *
 * @param repo - The repository, `owner/name`.
 * @param id - The pin: 40 hexadecimal digits.
 * @returns The commit.
 */
export async function commitOf(repo: string, id: string): Promise<string> {
  const asked = await ask(`repos/${repo}/git/tags/${id}`);
  return 'problem' in asked ? id : TagSchema.parse(asked.answer).object.sha;
}
