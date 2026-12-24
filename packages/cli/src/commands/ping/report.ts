// What `bfloo ping` shows, pure: the outcome as a verdict line, then each environment's databases
// as one tree, each reachable, failed or not set up here, with what the server said or why not;
// or the same facts as `--json` data. The unit specs check both whole

import { failureSentence } from '@bfloo/database/connection/explain';
import type { ServerFacts } from '@bfloo/database/connection/session';
import { placeOf, type Settings } from '@bfloo/database/connection/settings';
import type { TlsSettings } from '@bfloo/database/connection/tls';
import { displayWidth, type Label, padTo } from '@bfloo/terminal';
import {
  asCommand,
  asVariable,
  joinedWords,
  plain,
  say,
  sentence,
  startingSentence,
  type Words
} from '@bfloo/words';

import { COLUMN_GAP } from '../../output/constants.ts';
import { fieldLines } from '../../output/error-block.ts';
import { fixLines } from '../../output/fix.ts';
import { nextStep } from '../../output/next-step.ts';
import { tree, type TreeNode } from '../../output/tree.ts';
import type { Line, MarkName, Text } from '../../output/types.ts';
import { verdictLine } from '../../output/verdict.ts';
import { assembled } from '../../report/assemble.ts';
import { wordFor } from '../../report/plural.ts';
import type { ValueField } from '../../variables/destination.ts';

/** How a database was reached, as `bfloo ping` shows it: never the password. */
export interface Reached {
  /** The server's host name or address. */
  host: string;
  /** The server's port. */
  port: number;
  /** The database's name, as the connection gives it. */
  database: string;
  /** The role it connects as, as the connection gives it. */
  user: string;
  /** How the connection is encrypted, as written or as bfloo chose it. */
  tls: TlsSettings;
  /** Whether that TLS leaves another machine's server unchecked, as the connection allows. */
  unverified: boolean;
  /** SCRAM channel binding, as the address asks. */
  channelBinding: Settings['channelBinding'];
}

/**
 * Why a database couldn't be checked, by what refused it, as `--json` names it.
 *
 * | Kind                  | Refused by                                                       |
 * | --------------------- | ---------------------------------------------------------------- |
 * | `settings`            | Its settings: an address, a TLS mode, a port or a host refused   |
 * | `weak_tls`            | Its TLS leaves another machine's server unchecked, not allowed   |
 * | `connection`          | The connection, or the server's answer once connected            |
 * | `unsupported_version` | A server running another PostgreSQL than the one bfloo works with |
 *
 * `weak_tls` is the refusal `allow_unverified_tls: true` can lift; libpq's `allow` and `prefer`,
 * which no key allows, are `settings`.
 */
export type FailureKind = 'settings' | 'weak_tls' | 'connection' | 'unsupported_version';

/** What a run of `bfloo ping` comes to, as {@link outcomeOf} counts it. */
export interface PingOutcome {
  /** The databases checked: those reachable and those that failed. */
  checked: number;
  /** Those that failed, a database not set up among them when `--env` named its environment. */
  failed: number;
  /** Those not set up here, when `--env` named no environment; none otherwise. */
  notSetUp: number;
}

/** One database as `bfloo ping` found it, by its `status`. */
export type Checked =
  | {
      /** The database's name, as the environment's `connections` gives it. */
      database: string;
      /** Reached, and on a server bfloo works with. */
      status: 'reachable';
      /** How it was reached. */
      reached: Reached;
      /** What the server said of itself and of the connection. */
      server: ServerFacts;
    }
  | {
      /** The database's name. */
      database: string;
      /** Not reached, or on a server bfloo doesn't work with. */
      status: 'failed';
      /** What refused it. */
      kind: FailureKind;
      /**
       * Why, in a person's words: for a connection that failed, a short phrase (`Failure.what`),
       * for any other, a sentence.
       */
      message: Words;
      /**
       * Where the host and each value come from, for a value that would go to a host only the
       * project's files name (as of 2026-12-24): a line each under the row.
       */
      fields?: readonly ValueField[];
      /**
       * What to do, a lowercase phrase with no full stop, shown as the row's `Next:` (for a
       * connection that failed: the failure's own, or one this report's command made of it; for
       * a value that is no address at all: what an address looks like, as of 2026-12-23);
       * left out: the report says where to look next, by the kind.
       */
      next?: Words;
      /** The text that puts it right, a line each, when there is some. */
      fix?: readonly string[];
    }
  | {
      /** The database's name. */
      database: string;
      /** A variable it reads has no value on this machine. */
      status: 'not_set_up';
      /** Each variable it reads that has none, in the order the config writes them. */
      variables: string[];
    };

/** One environment as `bfloo ping` found it: its name, and each database covered in it. */
export interface CheckedEnvironment {
  /** The environment's name. */
  name: string;
  /** Each database covered, in the config's order. */
  connections: Checked[];
}

/**
 * How one database's line reads as a spinner's task settles into it: how it ended, and its words.
 * The report shows more of the same facts ({@link renderPing}).
 */
export interface CheckedLine {
  /**
   * `succeed` when reachable, whether or not its TLS leaves the server unchecked as the config
   * allows; `fail` when it failed, or isn't set up here when `--env` named its environment; `skip`
   * when it isn't set up here otherwise.
   */
  ending: 'succeed' | 'fail' | 'skip';
  /**
   * Its words, as the report's row says them: what the server said, why it failed, or which
   * variables aren't set. A failure's fix is not among them: the report shows it below, as text
   * to copy.
   */
  words: Words;
}

/**
 * Gives the width every database's name is padded to: the longest among those shown, as the
 * spinner lays out its tasks' labels.
 *
 * @param databases - The names of the databases shown.
 * @returns The width, in a terminal's columns (`displayWidth`); 0 for none.
 */
export function labelWidthOf(databases: readonly string[]): number {
  return Math.max(0, ...databases.map(displayWidth));
}

/**
 * Gives the text before a database's mark: its name, indented and padded so every mark starts in
 * line, as the spinner's task labels are laid out (the report's tree does its own).
 *
 * @param database - The database's name.
 * @param width - The longest name among those shown.
 * @returns The label.
 */
export function labelOf(database: string, width: number): string {
  return `  ${padTo(database, width)}  `;
}

/**
 * Says how one database's line reads ({@link CheckedLine}), as the spinner's task for it settles
 * into it. Asked about one environment (`strict`), a database not set up fails.
 *
 * @param checked - The database, as found.
 * @param strict - Whether `--env` named the environment.
 * @returns How it ended, and its words.
 */
export function lineOf(checked: Checked, strict: boolean): CheckedLine {
  // How it ended, a database not set up failing when its environment was asked for
  const ending =
    checked.status === 'reachable'
      ? 'succeed'
      : checked.status === 'failed' || strict
        ? 'fail'
        : 'skip';
  return { ending, words: wordsOf(checked, strict) };
}

/**
 * What a run of `bfloo ping` comes to, counted as {@link renderPing}'s verdict says it.
 *
 * Asked about one environment (`strict`), a database not set up is a failure; across them all, it
 * is only not set up here.
 *
 * @param environments - Each environment checked, in order.
 * @param strict - Whether `--env` named the environment, so a database not set up fails.
 * @returns The databases checked, those that failed, and those not set up here
 * ({@link PingOutcome}).
 */
export function outcomeOf(
  environments: readonly CheckedEnvironment[],
  strict: boolean
): PingOutcome {
  // Every database, then each counted by what it came to
  const all = environments.flatMap(({ connections }) => connections);
  const notSetUp = all.filter(({ status }) => status === 'not_set_up').length;
  const failed = all.filter(({ status }) => status === 'failed').length + (strict ? notSetUp : 0);
  const reachable = all.filter(({ status }) => status === 'reachable').length;
  return { checked: reachable + failed, failed, notSetUp: strict ? 0 : notSetUp };
}

/**
 * Renders what `bfloo ping` found, never a password or a variable's value, in the design every
 * command shares (`verdictLine`, `tree`, `nextStep`, `assembled`):
 *
 * - the verdict line: `bfloo ping`, a label (`N failed` in red; `nothing checked` in red;
 *   `reached`, in green), and a sentence: how many of the databases checked were reached, and
 *   how many aren't set up here; when nothing was checked, that no database could be tried as
 *   its variables are not set, or that no environment is set up (`verdictSentence`);
 * - under it, one tree: each environment a root, each database under it with its mark, its name
 *   and what it came to:
 *   - `✓` reachable: the server's version, where it is, the role (a superuser said so), then its
 *     TLS in words, by its mode (the server may report no TLS of its own behind a pooler), which
 *     says the config allows it when the connection leaves the server unchecked (as of
 *     2026-11-22 that row is `✓` like any other reached database); a line below when the address
 *     asks for channel binding, which pg can't insist on;
 *   - `✗` failed: why, as a short phrase; below it the text that puts it right (`Fix:` and each
 *     line behind an edge, never wrapped), or what to do (`next`), after a line for the host and
 *     each value with where it comes from when a value would go astray (`fields`), or, for a
 *     connection that failed with neither, where to look next;
 *   - `–` not set up here: the variables with no value; `✗` when `--env` named the environment, as
 *     it fails then, with where `bfloo env` shows they're looked for;
 * - below the tree, when nothing was checked for want of variables, one `Next:` line: `bfloo env`
 *   shows where each variable is looked for (as of 2026-12-23).
 *
 * @param environments - Each environment checked, in order.
 * @param strict - Whether `--env` named the environment, so a database not set up fails.
 * @returns The lines to print.
 */
export function renderPing(environments: readonly CheckedEnvironment[], strict: boolean): Text {
  // 1. The outcome, said as the verdict
  const outcome = outcomeOf(environments, strict);
  const verdict = verdictLine('ping', verdictLabel(outcome), [verdictSentence(outcome)]);

  // 2. Each environment a root, each of its databases under it
  const nodes = environments.map(({ name, connections }): TreeNode => ({
    name,
    children: connections.map((checked) => rowOf(checked, name, strict))
  }));
  // 3. Where to look when nothing could be tried for want of variables: the one next step there
  // is, `bfloo env`, which every row of a database not set up would otherwise repeat
  const unset =
    outcome.checked === 0 && outcome.notSetUp > 0
      ? [nextStep(say`${asCommand('bfloo env')} shows where each variable is looked for`)]
      : [];
  return assembled(verdict, [tree(nodes, 'depth'), unset]);
}

// The verdict's label: how many failed, or that nothing was checked, in red; else that the
// databases were reached, in green
function verdictLabel({ checked, failed }: PingOutcome): Label {
  if (failed > 0) return { label: `${failed} failed`, tone: 'red' };
  if (checked === 0) return { label: 'nothing checked', tone: 'red' };
  return { label: 'reached', tone: 'green' };
}

// The verdict's sentence: how many of the databases checked were reached, and how many aren't set
// up here; or, when nothing was checked, why: the variables of the databases are not set, or no
// environment is (as of 2026-12-23)
function verdictSentence({ checked, failed, notSetUp }: PingOutcome): string {
  // 1. Nothing checked: for want of variables when some database is not set up, else for want of
  // a database
  if (checked === 0) {
    return notSetUp > 0
      ? `no database could be tried: ${notSetUp === 1 ? 'its' : 'their'} variables are not set`
      : 'no environment is set up here';
  }

  // 2. How many were reached of those checked: the one, all of them, or some
  const reached = checked - failed;
  const databases = `${checked} ${wordFor(checked, 'database')}`;
  const came =
    checked === 1 && failed === 0
      ? 'the database reached'
      : failed === 0
        ? `all ${databases} reached`
        : `${reached} of ${databases} reached`;

  // 3. Those that aren't set up here, after it
  return notSetUp === 0 ? came : `${came}; ${notSetUp} not set up here`;
}

// One database's row of the tree: its mark, its name, what it came to, and the lines below it
function rowOf(checked: Checked, environment: string, strict: boolean): TreeNode {
  // 1. Reachable: ✓, its words saying so when its TLS leaves the server unchecked, as the config
  // allows; the note on channel binding below, which pg can't insist on
  if (checked.status === 'reachable') {
    const binding =
      checked.reached.channelBinding === 'require'
        ? [['channel binding: required, but it is used only when the server offers it']]
        : [];
    return {
      mark: 'ok',
      name: checked.database,
      text: wordsOf(checked, strict),
      after: binding
    };
  }

  // 2. Failed: ✗ and why; the text that puts it right below, or where to look next
  if (checked.status === 'failed') {
    return {
      mark: 'fail',
      name: checked.database,
      text: checked.message,
      after: failureLines(checked, environment)
    };
  }

  // 3. Not set up: – (✗ when `--env` named the environment), the strict one saying where `bfloo
  // env` shows where the variables are looked for
  const mark: MarkName = strict ? 'fail' : 'skip';
  const { variables } = checked;
  const they = variables.length === 1 ? "it's" : "they're";
  return {
    mark,
    name: checked.database,
    text: wordsOf(checked, strict),
    after: strict
      ? [
          nextStep(
            say`${asCommand(`bfloo env --env ${environment}`)} shows where ${they} looked for`
          )
        ]
      : []
  };
}

// The lines under a failure: the text that puts it right, `Fix:` and each line behind an edge,
// never wrapped, as it is copied; with none, where its values come from and what to do, if the
// failure says; with neither, where to look next for a failed connection; nothing for another
// failure
function failureLines(
  checked: Extract<Checked, { status: 'failed' }>,
  environment: string
): Line[] {
  const fix = checked.fix ?? [];
  if (fix.length > 0) {
    return fixLines(fix);
  }
  if (checked.next !== undefined) {
    return [...fieldLines(checked.fields ?? [], 0), nextStep(checked.next)];
  }
  return checked.kind === 'connection'
    ? [
        nextStep(
          say`${asCommand(`bfloo env --env ${environment}`)} shows where its variables come from`
        )
      ]
    : [];
}

// What one database came to, in words: the server, where it is, the role and the TLS; why it
// failed; or which variables have no value
function wordsOf(checked: Checked, strict: boolean): Words {
  // 1. Reachable: the server, where it is, the role, and the TLS, in columns three spaces apart
  if (checked.status === 'reachable') {
    const { reached, server } = checked;
    const role = `${server.role}${server.superuser ? ' (superuser)' : ''}`;
    const place = `${placeOf(reached)}/${server.database}`;
    return [
      [`PostgreSQL ${server.version}`, place, role, tlsWords(reached, server.tls)].join(
        ' '.repeat(COLUMN_GAP)
      )
    ];
  }

  // 2. Failed: why; the text that puts it right is the report's to show below it
  if (checked.status === 'failed') {
    return checked.message;
  }

  // 3. Not set up: the variables with no value
  const { variables } = checked;
  const unset = say`${joinedWords(variables.map(asVariable))} ${variables.length === 1 ? "isn't" : "aren't"} set`;
  return strict ? unset : say`not set up here: ${unset}`;
}

// A connection's TLS in words, by its mode, as pg refuses a connection whose TLS was asked for and
// not given; TLS that leaves another machine's server unchecked says the config allows it
function tlsWords(reached: Reached, version: string | null): string {
  // 1. Not encrypted: this machine's, or allowed
  if (reached.tls.mode === 'disable') {
    return reached.unverified ? 'no TLS, allowed in the config' : 'no TLS, this machine';
  }

  // 2. Encrypted: the version the server reports, if it reports one, then how far the server is
  // checked; `verify-ca` with no authority's file to another machine is not checked, and allowed
  const tls = version === null ? 'TLS (version not reported)' : version.replace(/^TLSv/, 'TLS ');
  switch (reached.tls.mode) {
    case 'verify-full':
      return `${tls}, server verified`;
    case 'verify-ca':
      return reached.unverified
        ? `${tls}, server not verified, allowed in the config`
        : `${tls}, signer verified, name not checked`;
    default:
      return reached.unverified
        ? `${tls}, server not verified, allowed in the config`
        : `${tls}, server not verified, this machine`;
  }
}

/** The TLS of a reachable database in `bfloo ping --json`. */
export interface JsonTls {
  /** The mode, as written or as bfloo chose it. */
  mode: TlsSettings['mode'];
  /** Whether bfloo chose it, as nothing wrote one. */
  default: boolean;
  /**
   * The TLS version the server reports for its side, as PostgreSQL names it (`TLSv1.3`); `null`
   * when it reports none: with `mode` `disable`, not encrypted; with another mode, encrypted, as
   * behind a pooler whose own session to the server is plain.
   */
  version: string | null;
  /** Whether it leaves another machine's server unchecked, as the connection allows. */
  allowed_unverified: boolean;
}

/** What the config reached, in `bfloo ping --json`. */
export interface JsonTarget {
  /** The server's host name or address. */
  host: string;
  /** The server's port. */
  port: number;
  /** The database's name, as the connection gives it. */
  database: string;
  /** The role it connects as. */
  role: string;
}

/** What the server answered, in `bfloo ping --json`. */
export interface JsonServer {
  /** Its version as it names it, such as `16.4`. */
  version: string;
  /** Whether the role is a superuser. */
  superuser: boolean;
}

/** Why a database failed, in `bfloo ping --json`. */
export interface JsonPingProblem {
  /** What refused it ({@link FailureKind}). */
  kind: FailureKind;
  /**
   * Why, as a sentence: for a connection that failed, its phrase and what to do after a colon,
   * with a capital and a full stop (`failureSentence`); for a value that is no address at all, its
   * sentence and then what to check, as a sentence of its own (as of 2026-12-23); for a value that
   * would go to a host only the project's files name, so too, with where the host and each value
   * come from after a colon (as of 2026-12-24).
   */
  message: string;
  /** The text that puts it right, a line each; left out when there is none. */
  fix?: readonly string[];
}

/** One database in `bfloo ping --json`, by its `status`; never a password or a value. */
export type JsonConnection =
  | {
      /** The database's name, as the environment's `connections` gives it. */
      database: string;
      /** Reached, and on a server bfloo works with. */
      status: 'reachable';
      /** What the config reached. */
      target: JsonTarget;
      /** What the server answered. */
      server: JsonServer;
      /** How the connection is encrypted. */
      tls: JsonTls;
    }
  | {
      /** The database's name. */
      database: string;
      /** Not reached, or on a server bfloo doesn't work with. */
      status: 'failed';
      /** What refused it, why, and the text that puts it right when there is some. */
      problem: JsonPingProblem;
    }
  | {
      /** The database's name. */
      database: string;
      /** A variable it reads has no value on this machine. */
      status: 'not_set_up';
      /** Each such variable. */
      variables: string[];
    };

/** One environment in `bfloo ping --json`. */
export interface JsonCheckedEnvironment {
  /** The environment's name. */
  name: string;
  /** Each database covered in it, in the config's order. */
  connections: JsonConnection[];
}

/** The document `bfloo ping --json` gives when the check could be made. */
export interface PingJson {
  /** Each environment checked, in order. */
  environments: JsonCheckedEnvironment[];
}

/**
 * The same facts as {@link renderPing}, as the data of `bfloo ping --json` ({@link PingJson}):
 * each environment and each database in it, by its `status`. No password or value of a variable
 * is ever in it.
 *
 * | `status`     | Beside it                                                         |
 * | ------------ | ----------------------------------------------------------------- |
 * | `reachable`  | `target`, what the config reached; `server`, what it said; `tls`  |
 * | `failed`     | `problem`: its `kind`, its `message`, and its `fix` when it has one |
 * | `not_set_up` | `variables`: each one with no value on this machine               |
 *
 * A problem's `kind` is `settings`, `weak_tls`, `connection` or `unsupported_version`.
 *
 * @param environments - Each environment checked, in order.
 * @returns The document's data.
 */
export function pingJson(environments: readonly CheckedEnvironment[]): PingJson {
  // Each environment and each database in it, built field by field so no value can slip in
  return {
    environments: environments.map(({ name, connections }) => ({
      name,
      connections: connections.map(connectionJson)
    }))
  };
}

// One database as `--json` gives it, by its status
function connectionJson(checked: Checked): JsonConnection {
  // 1. Reachable: what the config reached, what the server said, and the TLS
  if (checked.status === 'reachable') {
    const { database, reached, server } = checked;
    return {
      database,
      status: 'reachable',
      target: {
        host: reached.host,
        port: reached.port,
        database: reached.database,
        role: reached.user
      },
      server: { version: server.version, superuser: server.superuser },
      tls: {
        mode: reached.tls.mode,
        default: reached.tls.chosen,
        version: server.tls,
        allowed_unverified: reached.unverified
      }
    };
  }

  // 2. Failed: what refused it, why as a sentence, and its fix when it has one
  if (checked.status === 'failed') {
    const { database, kind, message, fields = [], next, fix } = checked;
    // A connection's phrase and next make one sentence; a sentence already (a problem of the
    // settings) gets its next as a sentence after it (as of 2026-12-23), the field that holds the
    // next step being this one, as `--json` has no other. Where values come from is said in it too,
    // after a colon
    const places = fields.flatMap(({ label, value }, at) => [
      at === 0 ? ': ' : '; ',
      `${label} `,
      ...value
    ]);
    const why = fields.length === 0 ? message : sentence([message, places, '.']);
    const said =
      kind === 'connection'
        ? failureSentence({ what: message, ...(next === undefined ? {} : { next }) })
        : next === undefined
          ? why
          : sentence([why, ' ', startingSentence(next), '.']);
    return {
      database,
      status: 'failed',
      problem: {
        kind,
        message: plain(said),
        ...(fix === undefined ? {} : { fix: [...fix] })
      }
    };
  }

  // 3. Not set up: the variables with no value
  return { database: checked.database, status: 'not_set_up', variables: [...checked.variables] };
}
