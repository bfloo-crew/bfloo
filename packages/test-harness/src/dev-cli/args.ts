// Development only: bfloo-dev's words, read from a call's arguments (src/dev-cli.ts): its own
// words, `--at` and its target, the options of install and uninstall, and whether a target is a
// folder or a ref by its shape. Pure: nothing here reads the machine

import {
  AT_OPTION,
  CURRENT_FOLDER,
  DIR_OPTION,
  FOLDER_PREFIXES,
  NAME,
  WORDS
} from './constants.ts';
import type { Call } from './types.ts';

/**
 * Reads a call, the arguments bfloo-dev was given. Its own words count only as the first
 * argument: `use` (with at most one target), `which`, `clean` and `--dev-help`, none of them with
 * anything else. So does `--at`, with the target that follows it, which only that call runs bfloo
 * at. Every other argument, `--help` included, and every word after `--at <target>`, is bfloo's.
 *
 * @param args - The arguments, without the program's name.
 * @returns The call; or `{ problem }` when an own word gets arguments it has no use for, or `--at`
 * gets no target, or an empty one.
 */
export function parseCall(args: readonly string[]): Call {
  // 1. Only the first argument can be bfloo-dev's own
  const [first, ...rest] = args;

  // 2. `use` takes one target, or none to go back to the default
  if (first === WORDS.use) {
    if (rest.length > 1) {
      return { problem: `${WORDS.use} takes one branch or folder, not ${rest.length}.` };
    }
    return rest[0] === undefined ? { call: 'use' } : { call: 'use', target: rest[0] };
  }

  // 3. The words that take nothing
  const bare = { [WORDS.which]: 'which', [WORDS.clean]: 'clean', [WORDS.help]: 'help' } as const;
  if (first === WORDS.which || first === WORDS.clean || first === WORDS.help) {
    return rest.length === 0
      ? { call: bare[first] }
      : { problem: `${first} takes no arguments, and got ${rest.length}.` };
  }

  // 4. `--at` and its target, a missing or empty one refused
  if (first === AT_OPTION) {
    const [target, ...after] = rest;
    if (target === undefined || target === '') {
      return { problem: `${AT_OPTION} takes a branch, a commit or a folder.` };
    }
    return { call: 'run', at: target, args: after };
  }

  // 5. Anything else is bfloo's
  return { call: 'run', args };
}

/**
 * Reads the options of `install` and `uninstall`: none, or `--dir` and the folder.
 *
 * @param args - The arguments after the word.
 * @returns The folder, as typed, when given; or `{ problem }` for anything else.
 */
export function parseFolderOption(args: readonly string[]): { dir?: string } | { problem: string } {
  // 1. None
  if (args.length === 0) {
    return {};
  }

  // 2. `--dir` and one folder, which is not empty
  const [option, folder] = args;
  if (option === DIR_OPTION && folder !== undefined && folder !== '' && args.length === 2) {
    return { dir: folder };
  }
  return {
    problem: `Usage: ${NAME} install or uninstall, then ${DIR_OPTION} <folder> if you like.`
  };
}

/**
 * Tells a folder from a ref by the target's shape: a path that begins with `/`, `./`, `../` or
 * `~/`, or is exactly `.`, is a folder; anything else is a branch, a tag or a commit.
 *
 * @param text - The target, as typed.
 * @returns `'folder'` or `'ref'`.
 */
export function shapeOf(text: string): 'folder' | 'ref' {
  return text === CURRENT_FOLDER || FOLDER_PREFIXES.some((prefix) => text.startsWith(prefix))
    ? 'folder'
    : 'ref';
}
