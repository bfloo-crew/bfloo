// What `bfloo review` and `bfloo gate` do with the project's accepted dangers before anything slow
// runs: find the project's folder in the repository, read the file as the head commit holds it,
// check it, and end the run as one that could not be made when it can't be had or breaks a rule

import { realpathSync } from 'node:fs';
import { join } from 'node:path';

import { asCommand, asPath, say } from '@bfloo/words';

import { ACCEPTED_DANGERS_FILE, ACCEPTED_DANGERS_PROBLEM_DOCS } from '../acceptance/constants.ts';
import { earlierSignatures, withdrawnSignatures } from '../acceptance/earlier.ts';
import { acceptedDangersPath, loadAcceptances } from '../acceptance/load.ts';
import type { AcceptedDanger } from '../acceptance/types.ts';
import { commitOf, differsFromCommit } from '../lib/git.ts';
import { COULD_NOT_BE_MADE, SHOWN_PROBLEMS } from '../output/constants.ts';
import { fileProblemsJson, problemsJson } from '../output/json.ts';
import { renderProblems } from '../output/problem-list.ts';
import type { Outcome } from '../output/types.ts';
import type { Format } from '../program/types.ts';
import { shownPath } from '../project/find.ts';
import { folderInRepository } from '../project/in-repository.ts';
import { refused, runProblemsJson, runProblemsText } from './refusal.ts';
import { noGitProblem } from './repository.ts';
import type { Refused, RunCommand, RunProblem } from './types.ts';

/** The project's file of accepted dangers: where it is, and the entries it holds. */
export interface AcceptedFile {
  /** The dangers the file accepts, in the order of the file; none when there is no file. */
  entries: AcceptedDanger[];
  /**
   * The signatures (`dangerSignature`) of the entries that the base's file already holds
   * (`earlierSignatures`, as of 2026-11-23), which an accepted danger is told `earlier` for; the
   * other entries are new. An entry is told by what it names, never by its line. Empty when the
   * base has no file, git can't show it, or it has problems.
   */
  earlier: string[];
  /**
   * The signatures of the entries that the merge base's file holds and the base's tip no longer
   * does (`withdrawnSignatures`, as of 2026-12-24): they accept nothing. Empty when no tip was
   * given, it is the merge base, or git can't show its file or it has problems.
   */
  withdrawn: string[];
  /** Whether the head commit holds the file: `false` says the entries to paste start a new one. */
  exists: boolean;
  /**
   * Whether the head is the commit checked out in the folder the run is in, and the working
   * folder's file differs from the commit's (edited, staged, untracked, deleted), so the run reads
   * a file other than the one in front of the person (as of 2026-11-23). `false` when the head is
   * another commit, or git can't say.
   */
  uncommitted: boolean;
  /**
   * The file's path from the repository's root, with `/`, where the head commit holds it or would:
   * what a record names. `bfloo/accepted-dangers.yaml` when the project is outside the repository.
   */
  path: string;
  /** The same path as a person is shown it, from where bfloo runs (`shownPath`). */
  shown: string;
}

// A repository path of the file as a person is shown it from where bfloo runs, by real paths so a
// folder reached through a link is the same folder
function shownFile(root: string, cwd: string, path: string): string {
  return shownPath(realpathSync(cwd), join(realpathSync(root), path));
}

// The problems of a file as `renderProblems` takes them (this area may not import `lib/problems.ts`)
type FileProblems = Parameters<typeof renderProblems>[1];

// A file's problems as the one problem of the run the pull request comment says (as of
// 2026-11-30): the file, how many problems it has and the head commit, each problem's line and
// message as a field (the first `SHOWN_PROBLEMS`, the rest counted), and what to do. The terminal
// has its own numbered list of them (`renderProblems`)
function fileProblemOf(path: string, commit: string, problems: FileProblems): RunProblem {
  const more = problems.length - SHOWN_PROBLEMS;
  return {
    what: say`${asPath(path)} has ${String(problems.length)} ${problems.length === 1 ? 'problem' : 'problems'} at the head commit`,
    commit,
    fields: [
      ...problems.slice(0, SHOWN_PROBLEMS).map(({ line, message }) => ({
        label: `line ${line}`,
        value: message
      })),
      ...(more > 0 ? [{ label: 'other problems', value: [String(more)] }] : [])
    ],
    next: say`put ${problems.length === 1 ? 'it' : 'them'} right in ${asPath(path)}, then push again.`,
    see: ACCEPTED_DANGERS_PROBLEM_DOCS
  };
}

// A file with problems as the run ends with it: the numbered list of its problems, or with
// `--json` a problem for each, and, when files could not be written, those said after them
function fileRefused(input: {
  path: string;
  shown: string;
  commit: string;
  problems: FileProblems;
  format: Format;
  command: RunCommand;
  afterChecklist: boolean;
}): Refused {
  const { shown, problems, format, command, afterChecklist } = input;
  const said = (unwritten: readonly RunProblem[]): Outcome =>
    format === 'json'
      ? {
          exitCode: COULD_NOT_BE_MADE,
          stdout: problemsJson([
            ...fileProblemsJson('invalid_acceptances', shown, problems),
            ...runProblemsJson('write_failed', unwritten, command)
          ]),
          stderr: []
        }
      : {
          exitCode: COULD_NOT_BE_MADE,
          stdout: [],
          stderr: [
            ...(afterChecklist ? [[]] : []),
            ...renderProblems(shown, problems, ACCEPTED_DANGERS_PROBLEM_DOCS),
            ...runProblemsText(unwritten, command, true)
          ]
        };
  return {
    outcome: said([]),
    problem: fileProblemOf(input.path, input.commit, problems),
    withUnwritten: said
  };
}

// The entries of a commit's file, for telling the head's entries by: none for a commit with no file,
// and `undefined` for a file git can't show or one with problems, which says nothing. Only the
// head's file is checked and can stop the run, so such a file is no more than unknown; the file is
// checked by the naming rule alone, as the config of the base is not read, so an entry for a
// database the head's config dropped does not make the whole file unreadable
function entriesAt(
  input: { root: string; shell: Readonly<Record<string, string | undefined>> },
  folder: string,
  commit: string
): AcceptedDanger[] | undefined {
  const loaded = loadAcceptances({ root: input.root, folder, commit, shell: input.shell });
  if (loaded.found === 'entries') return loaded.entries;
  return loaded.found === 'none' ? [] : undefined;
}

// What the base's files say of the head's entries: those the merge base's file already holds
// (`earlier`: a base with no file, a file git can't show or one with problems makes every entry
// new), and those the base's tip has removed since (`withdrawn`: only a tip whose file is known
// can say so)
function entriesOfTheBase(
  input: {
    root: string;
    base: string;
    tip?: string;
    shell: Readonly<Record<string, string | undefined>>;
  },
  folder: string,
  entries: readonly AcceptedDanger[]
): { earlier: string[]; withdrawn: string[] } {
  // 1. Nothing to tell where the head accepts nothing
  if (entries.length === 0) return { earlier: [], withdrawn: [] };

  // 2. The merge base's file, and the head's entries it already holds
  const mergeBase = entriesAt(input, folder, input.base) ?? [];
  const earlier = earlierSignatures(entries, mergeBase);

  // 3. The tip's file, when it is not the merge base's: the head's earlier entries it no longer holds
  if (input.tip === undefined || input.tip === input.base) return { earlier, withdrawn: [] };
  const tip = entriesAt(input, folder, input.tip);
  return {
    earlier,
    withdrawn: tip === undefined ? [] : withdrawnSignatures(entries, mergeBase, tip)
  };
}

// Whether the working folder's file differs from the head commit's, when the head is the commit
// checked out here (`HEAD` names it): a head given as another commit is not the folder's, so the
// folder's file is none of its business. git missing or failing says no
function hasUncommittedChanges(
  root: string,
  commit: string,
  path: string,
  shell: Readonly<Record<string, string | undefined>>
): boolean {
  if (commitOf(root, 'HEAD', shell) !== commit) return false;
  return differsFromCommit(root, commit, path, shell) === true;
}

/**
 * Reads the project's accepted dangers as the head commit holds them and checks them, before the
 * throwaway database starts or a migration runs, so a file with problems is told in seconds. The
 * file is `bfloo/accepted-dangers.yaml` in the project's folder: the one that holds the config the
 * command read, for `bfloo review` and `bfloo gate` alike, by real paths.
 *
 * A commit with no file accepts nothing and says nothing. A file with problems ends the run with
 * `COULD_NOT_BE_MADE`: its problems numbered as the config's are (`renderProblems`), or, with
 * `--json`, as `invalid_acceptances` problems. git missing, or unable to show the file, ends it as
 * a run with no usable repository. The base's file is read too, only to tell which entries are
 * earlier (`earlier`); it never ends the run, whatever it is (as of 2026-11-23). When the head is
 * the commit checked out, the working folder's file is compared to the commit's, only to hint at
 * changes not committed (`uncommitted`); the run still reads the commit alone.
 *
 * @param input - What to read.
 * @param input.root - The repository's root.
 * @param input.cwd - The folder the run is in, which the file is shown from.
 * @param input.project - The project's folder: the one that holds the config the command read
 * (`loadConfig`'s `root`). A folder outside the repository, a config found above its root, has no
 * file to read.
 * @param input.commit - The head's full hash.
 * @param input.base - The base's full hash, whose file only tells which entries are earlier: the
 * merge base for `bfloo review`, the commit deployed for `bfloo gate`.
 * @param input.tip - The full hash of the base's tip, for `bfloo review`: an entry the merge base's
 * file holds and the tip's file does not was removed since the head branched off, and accepts
 * nothing (`withdrawn`); left out for `bfloo gate`, which has no tip.
 * @param input.databases - The names of the config's databases an entry's `database` is checked
 * against.
 * @param input.shell - The process's environment, which git runs with.
 * @param input.format - `text` for a person, `json` when the command was given `--json`.
 * @param input.command - The command that is running.
 * @param input.afterChecklist - `true` when the run's checklist was shown on stderr before this.
 * @returns The file: its entries (none when there is no file) and where it is (or would be), as
 * the record and the person are told it; or what the run ends with, with its problem as data
 * (`Refused`, as of 2026-11-30; a file's problems are one problem there, its lines as fields).
 */
export function acceptedDangersOf(input: {
  root: string;
  cwd: string;
  project: string;
  commit: string;
  base: string;
  tip?: string;
  databases: readonly string[];
  shell: Readonly<Record<string, string | undefined>>;
  format: Format;
  command: RunCommand;
  afterChecklist?: boolean;
}): AcceptedFile | Refused {
  // 1. The project's folder in the repository: a project outside it has no file to read
  const { root, cwd, command, format, afterChecklist = false } = input;
  const folder = folderInRepository(root, input.project);
  if (folder === undefined) {
    return {
      entries: [],
      earlier: [],
      withdrawn: [],
      exists: false,
      uncommitted: false,
      path: ACCEPTED_DANGERS_FILE,
      shown: ACCEPTED_DANGERS_FILE
    };
  }
  const path = acceptedDangersPath(folder);
  const shown = shownFile(root, cwd, path);

  // 2. The file as the head commit holds it
  const loaded = loadAcceptances({
    root,
    folder,
    commit: input.commit,
    shell: input.shell,
    databases: input.databases
  });
  const uncommitted = hasUncommittedChanges(root, input.commit, path, input.shell);
  switch (loaded.found) {
    case 'none':
      return {
        entries: [],
        earlier: [],
        withdrawn: [],
        exists: false,
        uncommitted,
        path,
        shown
      };
    case 'entries':
      return {
        entries: loaded.entries,
        ...entriesOfTheBase(input, folder, loaded.entries),
        exists: true,
        uncommitted,
        path,
        shown
      };
    case 'no_git':
      return refused('no_repository', noGitProblem(), format, command, afterChecklist);
    case 'unreadable':
      return refused(
        'no_repository',
        {
          what: say`git could not read ${asPath(loaded.path)} at the head commit`,
          commit: input.commit,
          fields: [{ label: 'why', value: [loaded.message] }],
          next: say`check that the repository is whole, then run ${asCommand(`bfloo ${command}`)} again.`
        },
        format,
        command,
        afterChecklist
      );
    case 'problems':
      // 3. The file's problems, its path as a person is shown it from where bfloo runs
      return fileRefused({
        path,
        shown,
        commit: input.commit,
        problems: loaded.problems,
        format,
        command,
        afterChecklist
      });
  }
}
