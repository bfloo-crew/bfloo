// The settings of bfloo/accepted-dangers.yaml's format: where the file sits, where every option is
// told, and the keys each danger's entry takes

import type { DangerCode } from '../findings/types.ts';
import { MANUAL_PAGES } from '../manual/constants.ts';
import { manualPage } from '../manual/page.ts';
import type { ProblemDocs } from '../output/problem-list.ts';
import { BFLOO_FOLDER } from '../project/constants.ts';
import { VERSION } from '../version/version.ts';
import type { EntryField, EntryKey } from './types.ts';

/**
 * Where a project's accepted dangers are written, from the project's folder, with `/` between its
 * parts on every system, as git and the messages write a path: `bfloo/accepted-dangers.yaml`.
 */
export const ACCEPTED_DANGERS_FILE = `${BFLOO_FOLDER}/accepted-dangers.yaml`;

/** The bytes in one MiB, which a size is told in. */
export const BYTES_PER_MIB = 1024 * 1024;

/**
 * The most bytes a commit's `bfloo/accepted-dangers.yaml` may hold, 1 MiB (as of 2026-11-23): a
 * larger file is refused as a problem of the file before it is parsed (`loadAcceptances`), so a
 * mangled one can't make the parse run on without end; the blob itself is read whole first. The
 * file's manual page (`manual/cli/accepted-dangers.md`) says the limit, and a spec holds it.
 */
export const ACCEPTED_DANGERS_MAX_BYTES = BYTES_PER_MIB;

/**
 * Where every option of `bfloo/accepted-dangers.yaml` is told, for a person reading the file: the
 * repository's `manual/cli/accepted-dangers.md` on GitHub, at the tag of this build's own release,
 * or on `main` for a development build, until the manual has a site (as of 2026-12-07,
 * `manualPage` of `VERSION`). A spec holds the page to this file's keys and to the messages of
 * `rules.ts`. A record's own link to the page follows the record's version, never this constant.
 */
export const ACCEPTED_DANGERS_DOCS = manualPage(VERSION, MANUAL_PAGES.acceptedDangers);

/**
 * What the last line of the file's problems says (`renderProblems`): the words, then the link of
 * {@link ACCEPTED_DANGERS_DOCS}.
 */
export const ACCEPTED_DANGERS_PROBLEM_DOCS: ProblemDocs = {
  see: 'See every option:',
  url: ACCEPTED_DANGERS_DOCS
};

/**
 * The keys each danger's entry takes besides `code`, `reason` and `database`, in the order a
 * person writes them: the object a danger is about, and for a type change the types it goes
 * between. There are seven dangers (`findings/registry.ts`), and each has at most one finding for
 * an object, so these keys tell one finding from another. Typed by `DangerCode`, which the table
 * of findings gives, so a danger added to it without its keys here does not compile (as of
 * 2026-11-23).
 */
export const DANGER_KEYS: Readonly<Record<DangerCode, readonly EntryKey[]>> = {
  'table-dropped': ['schema', 'table'],
  'column-dropped': ['schema', 'table', 'column'],
  'column-replaced': ['schema', 'table', 'column'],
  'not-null-added': ['schema', 'table', 'column'],
  'type-changed': ['schema', 'table', 'column', 'from', 'to'],
  'type-changed-unknown': ['schema', 'table', 'column', 'from', 'to'],
  'enum-label-removed': ['schema', 'enum', 'label']
};

/**
 * The key of a type change's type before, the one key the gate leaves out of the comparison for a
 * final-type match (`FINAL_TYPE_UNCOMPARED`), which an entry's record holds as its `from` (as of
 * 2026-11-23).
 */
export const TYPE_BEFORE_KEY = 'from';

/**
 * The keys the gate does not compare when it matches a type change on its final type alone (as of
 * 2026-11-23), by the codes it does so for: `from`, for `type-changed` and `type-changed-unknown`.
 * A gate judges the net change from the commit deployed to the head, which may span several pull
 * requests, so a column's type changed twice is one change from the first type to the last, and an
 * entry written for the second pull request (`from` the type between) is for that change. Every
 * other code, and every other key of these two (`schema`, `table`, `column` and `to`), stays
 * compared exactly. The one place `matchDangers` and the docs' words take it from.
 */
export const FINAL_TYPE_UNCOMPARED: Readonly<Partial<Record<DangerCode, readonly EntryKey[]>>> = {
  'type-changed': [TYPE_BEFORE_KEY],
  'type-changed-unknown': [TYPE_BEFORE_KEY]
};

/**
 * Every object key some danger takes, once, in the order {@link DANGER_KEYS} first names them:
 * what an entry with no known code may write, and what a key the code doesn't take is told from an
 * unknown one by. Typed as text, as it is asked about the keys a person wrote, which may be
 * anything.
 */
export const OBJECT_KEYS: readonly string[] = [...new Set(Object.values(DANGER_KEYS).flat())];

/**
 * What each key of an entry is, for the words a problem says and the text that puts it right:
 * `role` after the key's name (`column-dropped needs column: the column's name.`), `placeholder`
 * as the value to write (`column: <the column>`). One row for every key an entry can have
 * (`EntryField`: the object keys of {@link DANGER_KEYS} and `code`, `database` and `reason`), so
 * a key without its text does not compile.
 */
export const KEY_TEXT: Readonly<Record<EntryField, { role: string; placeholder: string }>> = {
  code: { role: "the danger's code", placeholder: "<the danger's code>" },
  database: { role: "the database's name in the config", placeholder: '<the database>' },
  reason: { role: 'why it is safe', placeholder: '<why it is safe>' },
  schema: { role: "the object's schema", placeholder: '<the schema>' },
  table: { role: "the table's name", placeholder: '<the table>' },
  column: { role: "the column's name", placeholder: '<the column>' },
  from: {
    role: "the column's type before, as PostgreSQL prints it",
    placeholder: '<the type before>'
  },
  to: {
    role: "the column's type after, as PostgreSQL prints it",
    placeholder: '<the type after>'
  },
  enum: { role: "the enum type's name", placeholder: '<the enum type>' },
  label: { role: 'the label removed', placeholder: '<the label>' }
};

/**
 * The key of a type change's final type, the one object key that is a type and is compared at the
 * gate: a near miss on any other compared key is a name that differs (as of 2026-11-23).
 */
export const TYPE_AFTER_KEY = 'to';

/** The key every entry names its danger by. */
export const CODE_KEY = 'code';

/** The key every entry says why it is safe by. */
export const REASON_KEY = 'reason';

/** The key an entry names the one database it applies to by; left out: every database. */
export const DATABASE_KEY = 'database';

/**
 * The most characters a reason may have (as of 2026-11-23): the pull request comment shows every
 * reason, and a very long one would push the findings out of a comment GitHub caps in size. The
 * file's manual page (`manual/cli/accepted-dangers.md`) says the number, and a spec holds it.
 */
export const REASON_MAX_LENGTH = 500;

/** The key the file lists its entries under. */
export const DANGERS_KEY = 'dangers';
