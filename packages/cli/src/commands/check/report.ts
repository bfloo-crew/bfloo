// What `bfloo check` shows, pure: each environment's databases, each reachable, failed or not set
// up here, with what the server said or why not, then the outcome in one line; or the same facts
// as `--json` data. The unit specs check both whole

import { displayWidth, markSlot, padTo, SLOT_WIDTH } from '@bfloo/terminal';

import type { ServerFacts } from '../../connection/session.ts';
import { placeOf, type Settings } from '../../connection/settings.ts';
import type { TlsSettings } from '../../connection/tls.ts';
import {
  asCommand,
  asVariable,
  joinedWords,
  plain,
  say,
  type Word,
  type Words
} from '../../lib/utils/words.ts';
import { hung, verbatim } from '../../output/layout.ts';
import type { Line, Span, Text } from '../../output/types.ts';

/** How a database was reached, as `bfloo check` shows it: never the password. */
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

/** What a run of `bfloo check` comes to, as {@link outcomeOf} counts it. */
export interface CheckOutcome {
  /** The databases checked: those reachable and those that failed. */
  checked: number;
  /** Those that failed, a database not set up among them when `--env` named its environment. */
  failed: number;
  /** Those not set up here, when `--env` named no environment; none otherwise. */
  notSetUp: number;
}

/** One database as `bfloo check` found it, by its `status`. */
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
      /** Why, in a person's words. */
      message: Words;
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

/** One environment as `bfloo check` found it: its name, and each database covered in it. */
export interface CheckedEnvironment {
  /** The environment's name. */
  name: string;
  /** Each database covered, in the config's order. */
  connections: Checked[];
}

/**
 * How one database's line of the report reads: how it ended, as a spinner's task ends with it,
 * and its words, the first line beside its mark, any others below.
 */
export interface CheckedLine {
  /**
   * `succeed` when reachable; `fail` when it failed, or isn't set up here when `--env` named its
   * environment; `skip` when it isn't set up here otherwise.
   */
  ending: 'succeed' | 'fail' | 'skip';
  /**
   * Its words, a line each: the first beside the mark, any others below it. A failure's fix is
   * not among them: the report shows it below, as text to copy.
   */
  words: Words[];
}

/**
 * Gives the width every database's name is padded to: the longest among those shown, as the
 * report and the spinner both lay them out.
 *
 * @param databases - The names of the databases shown.
 * @returns The width, in a terminal's columns (`displayWidth`); 0 for none.
 */
export function labelWidthOf(databases: readonly string[]): number {
  return Math.max(0, ...databases.map(displayWidth));
}

/**
 * Gives the text before a database's mark: its name, indented and padded so every mark starts in
 * line, as the report and the spinner both lay it out.
 *
 * @param database - The database's name.
 * @param width - The longest name among those shown.
 * @returns The label.
 */
export function labelOf(database: string, width: number): string {
  return `  ${padTo(database, width)}  `;
}

/**
 * Says how one database's line of the report reads ({@link CheckedLine}), the line the spinner's
 * task for it settles into too. Asked about one environment (`strict`), a database not set up
 * fails.
 *
 * @param checked - The database, as found.
 * @param environment - Its environment's name, for where `bfloo env` shows its variables.
 * @param strict - Whether `--env` named the environment.
 * @returns How it ended, and its words.
 */
export function lineOf(checked: Checked, environment: string, strict: boolean): CheckedLine {
  // How it ended, a database not set up failing when its environment was asked for
  const ending =
    checked.status === 'reachable'
      ? 'succeed'
      : checked.status === 'failed' || strict
        ? 'fail'
        : 'skip';
  return { ending, words: wordsOf(checked, environment, strict) };
}

/**
 * What a run of `bfloo check` comes to, counted as {@link renderCheck}'s last line says it.
 *
 * Asked about one environment (`strict`), a database not set up is a failure; across them all, it
 * is only not set up here.
 *
 * @param environments - Each environment checked, in order.
 * @param strict - Whether `--env` named the environment, so a database not set up fails.
 * @returns The databases checked, those that failed, and those not set up here
 * ({@link CheckOutcome}).
 */
export function outcomeOf(
  environments: readonly CheckedEnvironment[],
  strict: boolean
): CheckOutcome {
  // Every database, then each counted by what it came to
  const all = environments.flatMap(({ connections }) => connections);
  const notSetUp = all.filter(({ status }) => status === 'not_set_up').length;
  const failed = all.filter(({ status }) => status === 'failed').length + (strict ? notSetUp : 0);
  const reachable = all.filter(({ status }) => status === 'reachable').length;
  return { checked: reachable + failed, failed, notSetUp: strict ? 0 : notSetUp };
}

/**
 * Renders what `bfloo check` found, never a password or a variable's value:
 *
 * - each environment's name, as a heading, then each database, its name padded so the marks start
 *   in line ({@link labelOf}), then its mark, in the spinner's slot and colour (`markSlot`,
 *   `MARKS`), and what it came to ({@link lineOf}), laid out as the spinner's settled task,
 *   which this report takes the place of, its variables and commands styled where the spinner's
 *   words are plain:
 *   - `✓` reachable: the server's version, where it is and the role, a superuser said so, then its
 *     TLS in words, by its mode (the server may report no TLS of its own behind a pooler), `⚠`
 *     before TLS the connection allows to leave the server unchecked; a note below when the
 *     address asks for channel binding, which pg can't insist on;
 *   - `✗` failed: why, and the text that puts it right below, when there is some, never wrapped;
 *   - `–` not set up here, its words grey but for the variables and the command: the variables
 *     with no value, and where `bfloo env` shows they're looked for; `✗` when `--env` named the
 *     environment, as it fails then;
 * - then, after a blank line, the outcome: every one reachable, how many failed of how many
 *   checked, how many aren't set up here, or that nothing could be checked.
 *
 * @param environments - Each environment checked, in order.
 * @param strict - Whether `--env` named the environment, so a database not set up fails.
 * @returns The lines to print.
 */
export function renderCheck(environments: readonly CheckedEnvironment[], strict: boolean): Text {
  // 1. The width every name is padded to, and where the words after the mark start, for the
  // lines that carry on below one
  const width = labelWidthOf(
    environments.flatMap(({ connections }) => connections.map(({ database }) => database))
  );
  const below = ' '.repeat(labelOf('', width).length + SLOT_WIDTH + 1);

  // 2. Each environment's name as a heading, then each database's line, its mark in the spinner's
  // slot (`markSlot`), a skipped one's plain words grey, its words carrying on under their start;
  // then the lines below it, and the text that puts a failure right, never wrapped, as it is
  // copied
  const report = environments.flatMap(({ name, connections }): Line[] => [
    [{ text: name, style: 'heading' }],
    ...connections.flatMap((checked): Line[] => {
      const { ending, words } = lineOf(checked, name, strict);
      const [first = [], ...more] = words;
      const fix = checked.status === 'failed' ? (checked.fix ?? []) : [];
      return [
        hung(
          [labelOf(checked.database, width), { text: markSlot(ending), style: ending }, ' '],
          ending === 'skip' ? first.map(skipped) : first
        ),
        ...more.map((line) => [below, ...line]),
        ...fix.map((line) => verbatim([`${below}  ${line}`]))
      ];
    })
  ]);

  // 3. The outcome, after a blank line
  return [...report, [], [summary(outcomeOf(environments, strict))]];
}

// A word of a skipped database's line: plain text grey, a variable or a command as it is
function skipped(word: Word): Span {
  return typeof word === 'string' ? { text: word, style: 'skipped' } : word;
}

// What one database came to, in words, a line each: its first line, then any that go below it
function wordsOf(checked: Checked, environment: string, strict: boolean): Words[] {
  // 1. Reachable: the server, where it is, the role, and the TLS, a note on channel binding below
  if (checked.status === 'reachable') {
    const { reached, server } = checked;
    const role = `role ${server.role}${server.superuser ? ', superuser' : ''}`;
    const place = `${placeOf(reached)}/${server.database}`;
    const binding =
      reached.channelBinding === 'require'
        ? [['channel binding: required, but pg binds only when the server offers it']]
        : [];
    return [
      [`PostgreSQL ${server.version} · ${place}, ${role} · ${tlsWords(reached, server.tls)}`],
      ...binding
    ];
  }

  // 2. Failed: why; the text that puts it right is the report's to show below it
  if (checked.status === 'failed') {
    return [checked.message];
  }

  // 3. Not set up: the variables with no value, and where `bfloo env` shows they're looked for
  const { variables } = checked;
  const unset = say`${joinedWords(variables.map(asVariable))} ${variables.length === 1 ? "isn't" : "aren't"} set`;
  const they = variables.length === 1 ? "it's" : "they're";
  const where = say`(${asCommand(`bfloo env --env ${environment}`)} shows where ${they} looked for)`;
  return [strict ? say`${unset} ${where}` : say`not set up here: ${unset} ${where}`];
}

// A connection's TLS in words, by its mode, as pg refuses a connection whose TLS was asked for and
// not given; `⚠` before TLS that leaves another machine's server unchecked, which the connection
// allows
function tlsWords(reached: Reached, version: string | null): string {
  // 1. Not encrypted: this machine's, or allowed
  if (reached.tls.mode === 'disable') {
    return reached.unverified ? '⚠ no TLS (allowed in the config)' : 'no TLS (this machine)';
  }

  // 2. Encrypted: the version the server reports, if it reports one, then how far the server is
  // checked
  const tls = version === null ? 'TLS (version not reported)' : version.replace(/^TLSv/, 'TLS ');
  switch (reached.tls.mode) {
    case 'verify-full':
      return `${tls}, server verified`;
    case 'verify-ca':
      return `${tls}, signer verified, name not checked`;
    default:
      return reached.unverified
        ? `⚠ ${tls}, server not verified (allowed in the config)`
        : `${tls}, server not verified (this machine)`;
  }
}

// The outcome in one line: every one reachable, how many failed, how many aren't set up here
function summary({ checked, failed, notSetUp }: CheckOutcome): string {
  // 1. Nothing checked
  if (checked === 0) {
    return 'Nothing could be checked here: no environment is set up.';
  }

  // 2. What the checked came to, then what wasn't set up
  const connections = (count: number) => `${count} connection${count === 1 ? '' : 's'}`;
  const came =
    failed > 0
      ? `${failed} of ${connections(checked)} failed`
      : checked === 1
        ? '1 connection is reachable'
        : `All ${connections(checked)} are reachable`;
  const unset =
    notSetUp === 0
      ? ''
      : `; ${connections(notSetUp)} ${notSetUp === 1 ? "isn't" : "aren't"} set up here`;
  return `${came}${unset}.`;
}

/** The TLS of a reachable database in `bfloo check --json`. */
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

/** What the config reached, in `bfloo check --json`. */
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

/** What the server answered, in `bfloo check --json`. */
export interface JsonServer {
  /** Its version as it names it, such as `16.4`. */
  version: string;
  /** Whether the role is a superuser. */
  superuser: boolean;
}

/** Why a database failed, in `bfloo check --json`. */
export interface JsonCheckProblem {
  /** What refused it ({@link FailureKind}). */
  kind: FailureKind;
  /** Why, as the text output says it. */
  message: string;
  /** The text that puts it right, a line each; left out when there is none. */
  fix?: readonly string[];
}

/** One database in `bfloo check --json`, by its `status`; never a password or a value. */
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
      problem: JsonCheckProblem;
    }
  | {
      /** The database's name. */
      database: string;
      /** A variable it reads has no value on this machine. */
      status: 'not_set_up';
      /** Each such variable. */
      variables: string[];
    };

/** One environment in `bfloo check --json`. */
export interface JsonCheckedEnvironment {
  /** The environment's name. */
  name: string;
  /** Each database covered in it, in the config's order. */
  connections: JsonConnection[];
}

/** The document `bfloo check --json` gives when the check could be made. */
export interface CheckJson {
  /** Each environment checked, in order. */
  environments: JsonCheckedEnvironment[];
}

/**
 * The same facts as {@link renderCheck}, as the data of `bfloo check --json` ({@link CheckJson}):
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
export function checkJson(environments: readonly CheckedEnvironment[]): CheckJson {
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

  // 2. Failed: what refused it, why, and its fix when it has one
  if (checked.status === 'failed') {
    const { database, kind, message, fix } = checked;
    return {
      database,
      status: 'failed',
      problem: { kind, message: plain(message), ...(fix === undefined ? {} : { fix: [...fix] }) }
    };
  }

  // 3. Not set up: the variables with no value
  return { database: checked.database, status: 'not_set_up', variables: [...checked.variables] };
}
