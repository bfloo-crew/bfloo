// A project's files and git: whether git keeps one out, everywhere or only on this machine, and
// whether it tracks it; and the project's `.gitignore` given the lines that keep files out,
// appended once, after a line break where the file ends without one, never rewritten

import { appendFileSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { gitPath } from '../lib/git.ts';
import { errorCode, reason } from '../lib/utils/error-code.ts';
import { asPath, say, type Words } from '../lib/utils/words.ts';

/**
 * What git says when it can't speak of a file in a repository, by `found`: no git, the project
 * outside any repository, or git that couldn't answer.
 *
 * | `found`      | When                                    |
 * | ------------ | --------------------------------------- |
 * | `no_git`     | git isn't installed                     |
 * | `outside`    | The project isn't in a git repository   |
 * | `unreadable` | git couldn't answer, with what it said  |
 */
export type NoRepository =
  | {
      /** git isn't installed. */
      found: 'no_git';
    }
  | {
      /** The project isn't in a git repository. */
      found: 'outside';
    }
  | {
      /** git couldn't answer. */
      found: 'unreadable';
      /** What git said. */
      message: string;
    };

/**
 * What git says of a file of the project, by `found`: one of {@link NoRepository}'s, or
 * `repository`, the project in one, with whether git tracks the file and keeps it out.
 */
export type IgnoreStatus =
  | NoRepository
  | {
      /** The project is in a git repository. */
      found: 'repository';
      /** The repository's root. */
      repository: string;
      /** Whether git tracks the file: committed, or added. */
      tracked: boolean;
      /**
       * Whether git keeps the file out: `everywhere`, by a `.gitignore` in the repository, which
       * every clone has; `here_only`, by a rule only this machine has (`.git/info/exclude`, the
       * person's own excludes file); `no`, by no rule.
       */
      ignored: 'everywhere' | 'here_only' | 'no';
      /** The rule that keeps it out, as `<pattern> (<file>)`; left out when none does. */
      rule?: string;
    };

/**
 * Asks git about a file of the project, changing nothing: whether the project is in a
 * repository, whether git tracks the file, and whether a rule keeps it out, and whose.
 *
 * @param root - The project's folder.
 * @param file - The file, from the project's folder, as a config lists it.
 * @param env - The environment git runs with: the person's own (`gitPath`).
 * @returns What git says ({@link IgnoreStatus}).
 */
export function ignoreStatus(
  root: string,
  file: string,
  env: Readonly<Record<string, string | undefined>>
): IgnoreStatus {
  // What git says, its rule's reach told by where the rule is written
  const said = gitPath(root, file, env);
  if (said.found !== 'path') {
    return said;
  }
  const rule = said.ignoredBy;
  return {
    found: 'repository',
    repository: said.root,
    tracked: said.tracked,
    ignored: rule === undefined ? 'no' : rule.shared ? 'everywhere' : 'here_only',
    ...(rule === undefined ? {} : { rule: `${rule.pattern} (${rule.source})` })
  };
}

/**
 * What giving the project's `.gitignore` its lines came to: added, the file made or not; or why
 * not, the file as it was.
 */
export type IgnoreEdit =
  | {
      /** Whether the `.gitignore` was made, as there was none. */
      created: boolean;
    }
  | {
      /** Why the lines couldn't be added, for a person to read. */
      problem: Words;
    };

/**
 * Adds files to the project's `.gitignore`, a line each, by their names as given: in one append,
 * never a rewrite, so the file's own lines stay as they are. A file that doesn't end with a line
 * break gets one first, so the last rule isn't joined to the first new one; a file whose lines end
 * with `\r\n` gets the new ones so too. A `.gitignore` that is a symbolic link, which git doesn't
 * read, or a folder, is left alone. Whether git then keeps the files out is
 * {@link ignoreStatus}'s to say.
 *
 * @param root - The project's folder, whose `.gitignore` this is.
 * @param files - The files, from the project's folder, as a config lists them.
 * @returns What it came to ({@link IgnoreEdit}).
 * @throws {unknown} What the disk throws with no system code: a bug.
 */
export function ignoreFiles(root: string, files: readonly string[]): IgnoreEdit {
  // 1. The `.gitignore` as it is: there or not, and only a file of its own
  const path = join(root, '.gitignore');
  let text: Buffer | undefined;
  try {
    const kind = lstatSync(path, { throwIfNoEntry: false });
    if (kind?.isSymbolicLink() === true) {
      return { problem: say`${asPath('.gitignore')} is a symbolic link, which git doesn't read.` };
    }
    if (kind !== undefined && !kind.isFile()) {
      return { problem: say`${asPath('.gitignore')} here isn't a file.` };
    }
    text = kind === undefined ? undefined : readFileSync(path);

    // 2. The lines, ended as the file ends its own, after a line break where it lacks one
    const ending = text?.includes('\r\n') === true ? '\r\n' : '\n';
    const lead = text !== undefined && text.length > 0 && text.at(-1) !== 0x0a ? ending : '';
    appendFileSync(path, `${lead}${files.map((file) => `${file}${ending}`).join('')}`);
    return { created: text === undefined };
  } catch (error) {
    // 3. What the disk refused, said in a few words
    const code = errorCode(error);
    if (code === undefined) {
      throw error;
    }
    return { problem: say`Can't add to ${asPath('.gitignore')}: ${reason(code)}.` };
  }
}
