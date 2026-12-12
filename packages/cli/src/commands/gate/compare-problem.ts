// The error `bfloo gate` ends with when it cannot compare the target with the replay: a definition
// it cannot read or a value it refuses on purpose, or two servers that store numbers differently,
// said as a problem of the run, pure (as of 2026-12-10)

import { asCommand, asName, say, type Words } from '@bfloo/words';

import { typeWords } from '../../diff/difference-words.ts';
import type { AcrossProblem, Unreadable, UnreadablePart } from '../../diff/types.ts';
import type { RunProblem } from '../../pipeline/types.ts';
import type { ByteOrder, Snapshot } from '../../snapshot/types.ts';
import { ISSUES_URL } from './constants.ts';

// Why a value was refused on purpose: the type that holds the ids, what they are, whether a name
// replaces them and the value's own type
type Refused = NonNullable<Unreadable['refused']>;

// The words of each part a comparison reads, and what holds it: a column, a partition, a
// constraint or an index of the table (named, as a table may hold several), or the table itself,
// which the words then end with. The holder says which of the error's forms the part is said in
const PARTS: Record<
  UnreadablePart,
  { words: string; holder: 'column' | 'partition' | 'named' | 'table' }
> = {
  default: { words: 'the default', holder: 'column' },
  'generated expression': { words: 'the generated expression', holder: 'column' },
  type: { words: 'the type', holder: 'column' },
  collation: { words: 'the collation', holder: 'column' },
  bound: { words: 'the bound', holder: 'partition' },
  check: { words: 'the check', holder: 'named' },
  constraint: { words: 'the constraint', holder: 'named' },
  index: { words: 'the index', holder: 'named' },
  'partition key': { words: 'the partition key', holder: 'table' }
};

// What a part is, in the words of the error: `the default of the column x of public.t`, `the bound
// of the partition public.p`, `the check items_score_check of public.items`, `the index
// items_name_idx of public.items` or `the partition key of public.events` (as of 2026-12-10)
function thingOf(problem: Unreadable): Words {
  const table = asName(`${problem.table.namespace}.${problem.table.name}`);
  const { words, holder } = PARTS[problem.part];
  if (holder === 'partition') {
    return say`${words} of the partition ${table}`;
  }
  if (holder === 'column' && problem.name !== null) {
    return say`${words} of the column ${asName(problem.name)} of ${table}`;
  }
  if (holder === 'named' && problem.name !== null) {
    return say`${words} ${asName(problem.name)} of ${table}`;
  }
  return say`${words} of ${table}`;
}

// What the refused value is: a value of the type that holds the ids, or of its own type when that
// is another (an array, a domain or a composite made of it), and a value made of the type that
// holds them when its own type has no words (a multirange)
function valueWords(refused: Refused): Words {
  const type = asName(refused.type);
  const own = refused.valueType === undefined ? undefined : typeWords(refused.valueType);
  if (refused.valueType === undefined || own === refused.type) {
    return say`a value of the type ${type}`;
  }
  return own === undefined
    ? say`a value made of the type ${type}`
    : say`a value of the type ${asName(own)}, made of ${type}`;
}

// What to do about it: write it another way when a name replaces the ids (every OID alias type of
// `REGISTERED_TYPES` is compared by the object's name), else keep it out of the definition
function refusedNext(refused: Refused): Words {
  const type = asName(refused.type);
  return refused.byName
    ? say`write it without a value of the type ${type}: an object named through an OID alias type, such as ${asName('regclass')} (${asCommand("'public.users'::regclass")}), is compared by its name.`
    : say`keep a value of the type ${type} out of the definition: no name tells what it stands for in another database.`;
}

// The server a byte order is of, as a person reads it: the order Bfloo read, or that it could not
// tell (a server whose byte order is not known is refused as one that differs)
function serverWords(order: ByteOrder): string {
  return order === 'unknown'
    ? 'a server whose byte order Bfloo could not tell'
    : `a ${order}-endian server`;
}

/**
 * Says why the gate could not compare the target with the replay, as the problem of the run (as
 * of 2026-12-10): exit code 4, said as the other runs that could not be made are.
 *
 * - **A definition it cannot read** names the PostgreSQL version that stored it, what it is (the
 *   default of a column, the bound of a partition, a check, a constraint, an index or the partition
 *   key, with the table), whose it is (the target's, by the environment's name, or the replay's)
 *   and why, in the words of the walk that stopped.
 * - **A definition that holds a value of a type that holds ids** (`oid`, `xid`, `aclitem`:
 *   `Unreadable.refused`) is refused on purpose, so it says what holds it, whose it is, the type
 *   and what its numbers are (an array, a domain or a composite made of one says its own type
 *   and the one inside it). The next step is to write the value another way when a name replaces
 *   the ids (`oid`: an object named through an OID alias type), else to keep it out of the definition;
 *   it never suggests accepting it or passing it by `--deployed`.
 * - **Two servers that write numbers differently**, or one it cannot tell, says the kind of
 *   server each is (`a big-endian server`).
 * - **Two servers of two PostgreSQL majors** says both.
 *
 * The next step of every other form is to report it, with the message.
 *
 * @param problem - What the comparison could not do (`diffSnapshots` across two databases).
 * @param snapshots - The two snapshots it compared: the replay's, which it takes as the earlier,
 * and the target's, the later.
 * @param snapshots.replay - The snapshot read from the replay.
 * @param snapshots.target - The snapshot read from the target.
 * @param environment - The environment the target is, as the config names it (`production`).
 * @returns The problem of the run.
 */
export function compareProblem(
  problem: AcrossProblem,
  snapshots: { replay: Snapshot; target: Snapshot },
  environment: string
): RunProblem {
  const next = say`report it at ${ISSUES_URL}, with this message.`;
  const target = asName(environment);

  // 1. The two servers that write numbers differently, or one that is not known: refused either
  // way, as a constant read in an order nobody told is a guess
  if (problem.kind === 'byte-order') {
    return {
      what: say`Bfloo cannot compare the constants of ${target} with the replay's (${target} is on ${serverWords(problem.after)}, the replay on ${serverWords(problem.before)})`,
      next
    };
  }

  // 2. The two servers of two PostgreSQL majors
  if (problem.kind === 'major') {
    return {
      what: say`Bfloo cannot compare ${target} with the replay (${target} runs PostgreSQL ${String(problem.after)}, the replay PostgreSQL ${String(problem.before)}, and each major stores a definition its own way)`,
      next
    };
  }

  // 3. A definition of one of them that it cannot read
  const earlier = problem.side === 'before';
  const version = (earlier ? snapshots.replay : snapshots.target).server.version;
  const where = earlier ? say`in the replay` : say`on ${target}`;

  // 4. A definition that holds a value of a type that holds ids: refused on purpose, as a limit
  // with its way out, never as a gap to report
  if (problem.refused !== undefined) {
    const { refused } = problem;
    return {
      what: say`${thingOf(problem)} ${where} holds ${valueWords(refused)}, which holds ${refused.holds}: they mean nothing in another database`,
      next: refusedNext(refused)
    };
  }

  // 5. Any other: a gap in what the CLI reads, said with its cause
  return {
    what: say`Bfloo cannot read how PostgreSQL ${version} stores ${thingOf(problem)} ${where} (${problem.cause})`,
    next
  };
}
