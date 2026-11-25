// Development only: the types bfloo-dev's files share (src/dev-cli.ts): what a call asks for, a
// target and what checking it finds, what a build is made from, how a process ends, and the
// problems that stop a call

/** An environment: the variables a call reads, as `process.env` holds them. */
export type Env = Readonly<Record<string, string | undefined>>;

/**
 * What a call to bfloo-dev asks for (`parseCall`): its own word, or to run bfloo; or why the call
 * cannot be made.
 */
export type Call =
  | {
      /** Runs bfloo with the arguments, once at a target of its own when `at` is given. */
      call: 'run';
      /** The target after `--at`, as typed; left out: the one `use` kept, or the default. */
      at?: string;
      /** The arguments bfloo gets, `--at` and its value left out. */
      args: readonly string[];
    }
  | {
      /** Points bfloo-dev at a target, or, with none, back at its default. */
      call: 'use';
      /** The target, as typed; left out: the default. */
      target?: string;
    }
  | {
      /** Says what bfloo-dev runs. */
      call: 'which';
    }
  | {
      /** Empties the cache. */
      call: 'clean';
    }
  | {
      /** Shows its help. */
      call: 'help';
    }
  | {
      /** Why the call cannot be made, in a sentence. */
      problem: string;
    };

/**
 * A place bfloo can be built from. A folder is the root of a checkout, taken as it is; a ref is a
 * branch, a tag or a commit of the user's repository.
 */
export type Target =
  | {
      /** A folder. */
      kind: 'folder';
      /** The folder's absolute path, `~` expanded. */
      folder: string;
      /** The target as it was typed, `./notes`, for the message that names it. */
      typed: string;
    }
  | {
      /** A ref of the user's repository. */
      kind: 'ref';
      /** The branch, tag or commit, as typed. */
      ref: string;
    };

/** What a ref turned out to be: a branch, a tag, a commit hash, or some other way to name one. */
export type RefKind = 'branch' | 'tag' | 'commit' | 'ref';

/** A target that was checked: what it is, and where it stands now. */
export type Checked =
  | {
      /** A folder that is the root of a checkout. */
      kind: 'folder';
      /** Its absolute path. */
      folder: string;
      /** The branch it is on; left out when its head is detached. */
      branch?: string;
      /** Its head's commit, shortened. */
      head: string;
      /** Whether it has changes git has not committed, new files included. */
      changed: boolean;
    }
  | {
      /** A ref that names a commit. */
      kind: 'ref';
      /** The ref, as typed. */
      ref: string;
      /** What kind of name it is. */
      what: RefKind;
      /** The commit it names now, in full. */
      commit: string;
    };

/** What a build is made from, which `git archive` or a copy puts in a tree. */
export type Source =
  | {
      /** A commit of a repository. */
      kind: 'ref';
      /** The repository's folder. */
      repository: string;
      /** The commit, in full. */
      commit: string;
    }
  | {
      /** A folder, exactly the files git does not ignore. */
      kind: 'folder';
      /** The folder. */
      folder: string;
      /** The paths of its files, from the folder, that exist now. */
      files: readonly string[];
    };

/** What besides a build's files goes into its key: a build is only as good for the same Bun. */
export interface KeyFacts {
  /** Bun's version, such as `1.4.4`. */
  bunVersion: string;
  /** The platform and processor, such as `darwin-arm64`. */
  platform: string;
}

/** What a build is named by and made from. */
export interface Keyed {
  /** The key: the first characters of a SHA-256 of what the build is made of. */
  key: string;
  /** What to put in the tree. */
  source: Source;
}

/** How a process ended: its code, `null` when a signal ended it, and what it printed. */
export interface Outcome {
  /** The exit code, or `null`. */
  code: number | null;
  /** Standard output, then standard error, as text. */
  output: string;
}

/**
 * Runs a program to its end, in a folder, with the caller's environment. The build takes it as a
 * parameter, so a spec passes a fake.
 */
export type Runner = (command: readonly string[], cwd: string) => Promise<Outcome>;

/**
 * Why a call cannot be carried out, what the messages are made from. `output` is the lines a
 * program printed, all of them: the message shows the last.
 */
export type Problem =
  | {
      /** Anything said in a sentence, and, left out or not, a line of advice under it. */
      kind: 'said';
      /** What happened. */
      message: string;
      /** What to do, or why; left out: nothing. */
      note?: string;
    }
  | {
      /** A ref that is neither a branch, a tag nor a commit of the repository. */
      kind: 'unknown-ref';
      /** The ref, as typed. */
      ref: string;
      /** The repository it was looked for in. */
      repository: string;
    }
  | {
      /** A folder that is not the root of a checkout of this repository. */
      kind: 'not-a-checkout';
      /** The target as typed. */
      typed: string;
    }
  | {
      /** The folder `use` kept has since vanished. */
      kind: 'gone';
      /** Its path. */
      folder: string;
    }
  | {
      /** A git command failed. */
      kind: 'git';
      /** The folder it ran in. */
      where: string;
      /** What git said. */
      output: readonly string[];
    }
  | {
      /** The install of a tree's dependencies failed. */
      kind: 'install';
      /** What was being built: a ref and its commit, or a folder. */
      label: string;
      /** What `bun install` printed. */
      output: readonly string[];
    }
  | {
      /** A tree's `bun.lock` is out of step with its `package.json` files. */
      kind: 'lockfile';
      /** What was being built. */
      label: string;
      /** What `bun install` printed. */
      output: readonly string[];
    }
  | {
      /** The repository's build failed. */
      kind: 'build';
      /** What was being built. */
      label: string;
      /** What the build printed. */
      output: readonly string[];
    };
