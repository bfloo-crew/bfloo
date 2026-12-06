// Development only: the folders the playground script (playground.ts) makes for a person to try
// bfloo in, each a project of its own reaching its own PostgreSQL, and their removal, which only
// ever deletes a folder the script marked as its own

import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { join } from 'node:path';

import { errorCode } from '@bfloo/error-code';

import type { PostgresServer } from '../harness-env.ts';

/** The file in a playground's folder that marks it as the script's own, to delete. */
export const MARKER = '.bfloo-playground';

/** What the marker holds: a folder is the script's only when its marker holds this, exactly. */
export const MARKER_TEXT =
  "Made by `bun run playground` in bfloo's repository: " +
  '`bun run playground --clean` deletes this folder.\n';

/**
 * Gives the folder every playground is made in.
 *
 * @param home - The person's home folder.
 * @returns `bfloo-playground` in it.
 */
export function playgroundsFolder(home: string): string {
  return join(home, 'bfloo-playground');
}

// Whether a path is a plain folder: not a file, nor a symbolic link to anything
function isPlainFolder(path: string): boolean {
  return existsSync(path) && lstatSync(path).isDirectory();
}

/**
 * Names the next playground: one past the highest number among the names there, `1` for the
 * first. A name counts only when it is digits alone (`10`, never `1abc`), as a number.
 *
 * @param root - The folder playgrounds are made in.
 * @param taken - Names also taken elsewhere, such as a running container's whose folder is gone.
 * @returns The name, a number as text.
 */
export function nextName(root: string, taken: readonly string[] = []): string {
  // The numbers the entries there and the names taken elsewhere are named by
  const there = isPlainFolder(root) ? readdirSync(root) : [];
  const numbers = [...there, ...taken].filter((name) => /^\d+$/.test(name)).map(Number);
  return String(Math.max(0, ...numbers) + 1);
}

/**
 * Claims a playground's folder before anything is started for it: the next free name, the folder
 * made new and marked as the script's at once. A name another run claims in the meantime is
 * passed over for the next, so two runs never share a folder.
 *
 * @param root - The folder playgrounds are made in, made when it isn't there.
 * @param taken - Names taken elsewhere, as {@link nextName} takes them.
 * @returns The playground's name and its folder, which this run alone made.
 * @throws {Error} When `root` is there but isn't a plain folder, or a folder can't be made.
 */
export function claimFolder(
  root: string,
  taken: readonly string[] = []
): { name: string; folder: string } {
  // 1. The folder playgrounds go in, a plain one
  if (existsSync(root) && !isPlainFolder(root)) {
    throw new Error(`${root} isn't a plain folder: move it away, then try again.`);
  }
  mkdirSync(root, { recursive: true });

  // 2. The next name, a folder made for it new; one that appeared meanwhile, passed over
  for (;;) {
    const name = nextName(root, taken);
    const folder = join(root, name);
    try {
      mkdirSync(folder);
    } catch (error) {
      if (errorCode(error) === 'EEXIST') {
        continue;
      }
      throw error;
    }

    // 3. The marker, first in the folder, so even a folder half made is the script's
    writeFileSync(join(folder, MARKER), MARKER_TEXT);
    return { name, folder };
  }
}

/**
 * Makes a playground's project in its claimed folder: one database, the server given, its address
 * in a `.env` the project lists, which only its owner may read and git ignores.
 *
 * | File                | Holds                                                     |
 * | ------------------- | --------------------------------------------------------- |
 * | `bfloo/config.yaml` | One database, `main`, and its `public` schema, in `local` |
 * | `.env`              | `DATABASE_URL`, the server's address, its password inside |
 * | `.gitignore`        | `.env`                                                    |
 *
 * @param folder - The folder {@link claimFolder} made, holding its marker.
 * @param server - The playground's PostgreSQL, ready.
 * @throws {Error} When a file can't be written: the folder is then half made, and still marked.
 */
export function makePlayground(folder: string, server: PostgresServer): void {
  // TODO(cli): hold this config to the CLI's schema, which the harness can't import
  // 1. The project's config, reading its one database's address from the `.env`
  mkdirSync(join(folder, 'bfloo'));
  writeFileSync(
    join(folder, 'bfloo', 'config.yaml'),
    [
      "# A playground for trying bfloo by hand, made by `bun run playground` in bfloo's",
      '# repository',
      'env_files: [.env]',
      'databases:',
      '  main: { schemas: [public] }',
      'environments:',
      '  local:',
      '    connections:',
      '      main: { url: { env: DATABASE_URL } }',
      ''
    ].join('\n')
  );

  // 2. The address, its password made for the playground, for its owner's eyes, kept out of git
  const { user, password, host, port } = server;
  writeFileSync(
    join(folder, '.env'),
    `DATABASE_URL=postgres://${user}:${encodeURIComponent(password)}@${host}:${port}/postgres\n`,
    { mode: 0o600 }
  );
  writeFileSync(join(folder, '.gitignore'), '.env\n');
}

// Whether a folder is the script's: its marker a plain file holding the script's own words, never
// a symbolic link or a copy of other words
function isMarked(folder: string): boolean {
  const marker = join(folder, MARKER);
  return (
    existsSync(marker) && lstatSync(marker).isFile() && readFileSync(marker, 'utf8') === MARKER_TEXT
  );
}

/** A folder the script marked that {@link removePlaygrounds} couldn't delete. */
export interface FailedRemoval {
  /** The folder, as a full path. */
  folder: string;
  /** Why, as the system said it, such as a folder another program holds open. */
  reason: string;
}

/** What {@link removePlaygrounds} did with each folder, every list in name order. */
export interface Removal {
  /** The folders deleted, as full paths. */
  removed: string[];
  /** The folders left, as full paths, for want of the script's marker. */
  left: string[];
  /** The folders the script marked that couldn't be deleted, with why. */
  failed: FailedRemoval[];
}

/**
 * Deletes every playground folder the script made, each known by its marker, holding the
 * script's own words. Anything else is left whatever it holds: a folder without the marker, a
 * file, a symbolic link. A folder that can't be deleted is said, and the rest are still tried.
 * The folder they are made in goes too once empty; one that isn't a plain folder is left, and so
 * is all it holds.
 *
 * @param root - The folder playgrounds are made in.
 * @returns What was deleted, left and refused ({@link Removal}).
 */
export function removePlaygrounds(root: string): Removal {
  // 1. Nothing there, or not a plain folder: nothing to delete, and the latter said as left
  if (!isPlainFolder(root)) {
    return { removed: [], left: existsSync(root) ? [root] : [], failed: [] };
  }

  // 2. Each plain folder there, in name order, by whether the script marked it
  const folders = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(root, entry.name))
    .sort();
  const marked = folders.filter(isMarked);

  // 3. Each marked folder deleted, a refusal kept with its reason
  const removal: Removal = {
    removed: [],
    left: folders.filter((folder) => !marked.includes(folder)),
    failed: []
  };
  for (const folder of marked) {
    try {
      rmSync(folder, { recursive: true, force: true });
      removal.removed.push(folder);
    } catch (error) {
      removal.failed.push({
        folder,
        reason: error instanceof Error ? error.message : String(error)
      });
    }
  }

  // 4. The folder they are made in, once nothing at all is left in it
  if (readdirSync(root).length === 0) {
    rmdirSync(root);
  }
  return removal;
}
