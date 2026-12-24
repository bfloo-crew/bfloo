// What the gate's install and migrate commands start from, pure: a small environment of the
// shell's own variables (`GATE_ENVIRONMENT`) and the ones `--pass-env` names, which names it
// gave (an error that names a command says them), the wrong call that asks for a variable the
// target is reached by, and the shell bfloo's own programs run with, which has none of those

import { asCommand, asVariable, joinedWords, say, type Words } from '@bfloo/words';

import type { EnvironmentGiven } from '../../pipeline/types.ts';
import type { CallProblem } from '../../program/wrong-call.ts';
import { DEFAULT_URL_VARIABLE, LIBPQ_VARIABLE } from '../../replay/constants.ts';
import { GATE_ENVIRONMENT, LOCALE_ENTRY } from './constants.ts';

/** What the gate's commands start from, and what it holds. */
export interface GateEnvironment {
  /**
   * The variables the commands start from, with their values: the small environment's, then the
   * passed ones. Never the address: the replay adds it last, in its variable, which nothing
   * overrides.
   */
  environment: Record<string, string>;
  /** The names given and the names asked for and not set, as the error that says them wants. */
  given: EnvironmentGiven;
}

// The variables of the shell whose name starts with `LC_`, sorted, as the entry `LC_*` stands for
function localeVariables(shell: Readonly<Record<string, string | undefined>>): string[] {
  return Object.keys(shell)
    .filter((name) => name.startsWith('LC_'))
    .sort();
}

/**
 * Makes the shell bfloo's own programs, git and docker, run with in a gate (as of 2026-12-24): the
 * process's, less the variables the target's connection reads, which neither program needs. Pure.
 *
 * @param shell - The process's environment, whole.
 * @param targetVariables - The variables the target's connection reads (`target.variables`).
 * @returns The shell without them.
 */
export function withoutTarget(
  shell: Readonly<Record<string, string | undefined>>,
  targetVariables: readonly string[]
): Record<string, string | undefined> {
  const target = new Set(targetVariables);
  return Object.fromEntries(Object.entries(shell).filter(([name]) => !target.has(name)));
}

/**
 * Says which of the variables `--pass-env` names the target's connection reads (as of
 * 2026-11-23): the gate never gives them to a command, as a tool that read them would reach the
 * target. A wrong call, found once the config is read and before the target is checked or
 * anything runs. Pure.
 *
 * @param passEnv - The names `--pass-env` gave.
 * @param targetVariables - The variables the target's connection reads (`target.variables`).
 * @returns A problem for each such name, in the order given, and the next step they share, to
 * leave them out of `--pass-env`; `undefined` when none is one.
 */
export function targetVariableProblems(
  passEnv: readonly string[],
  targetVariables: readonly string[]
): { problems: CallProblem[]; next: Words } | undefined {
  // 1. The names asked for that the target is reached by
  const refused = passEnv.filter((name) => targetVariables.includes(name));
  if (refused.length === 0) {
    return undefined;
  }

  // 2. A problem for each, and the one next step: a script's message holds it too, as it is said
  // once for them all in the text
  const next = say`leave ${joinedWords(refused.map(asVariable))} out of ${asCommand('--pass-env')}.`;
  return {
    problems: refused.map((name) => ({
      summary: say`${asCommand('bfloo gate')} never gives your commands the variables its target is reached by`,
      fields: [{ label: 'variable', value: [asVariable(name)] }],
      messages: [
        `bfloo gate never gives your commands the variables its target is reached by: ${name}. Leave ${name} out of --pass-env.`
      ]
    })),
    next
  };
}

/**
 * Makes the environment the gate's install and migrate commands start from (as of 2026-11-23): the
 * variables of {@link GATE_ENVIRONMENT} that the shell has, `LC_*` standing for every `LC_`
 * variable it has, sorted; then the variables named with `--pass-env` that it has; and the
 * address, in its variable, which the replay puts last and nothing overrides, so a variable of
 * that name in the shell or in `passEnv` never reaches the commands. Never given, whatever names
 * them: libpq's variables, which would reach the person's own database, and the variables the
 * target's connection reads, which would reach the target. A variable the shell does not set is
 * not given; a passed one is said as not set, for the error to say. Pure.
 *
 * @param input - What the gate has.
 * @param input.shell - The process's environment, whole.
 * @param input.passEnv - The names `--pass-env` gave, in the order given, each once.
 * @param input.urlVariable - The variable the address is passed in; left out: `DATABASE_URL`.
 * @param input.targetVariables - The variables the target's connection reads (`target.variables`).
 * @returns The environment, without the address, and the names given: the list's in its order,
 * the passed ones in the order given, the address's variable last; and the names asked for and not
 * set.
 */
export function gateEnvironmentOf(input: {
  shell: Readonly<Record<string, string | undefined>>;
  passEnv: readonly string[];
  urlVariable?: string;
  targetVariables: readonly string[];
}): GateEnvironment {
  // 1. Which names may be given at all: not the address's variable (the replay gives it), not
  // libpq's, not the target's
  const address = input.urlVariable ?? DEFAULT_URL_VARIABLE;
  const target = new Set(input.targetVariables);
  const allowed = (name: string) =>
    name !== address && !LIBPQ_VARIABLE.test(name) && !target.has(name);

  // 2. The names wanted, in order, each once: the list's (the locale's variables where `LC_*`
  // stands) and then the passed ones
  const listed = GATE_ENVIRONMENT.flatMap((entry) =>
    entry === LOCALE_ENTRY ? localeVariables(input.shell) : [entry]
  );
  const wanted = [...new Set([...listed, ...input.passEnv])].filter(allowed);

  // 3. What the shell has of them, with its values
  const entries = wanted.flatMap((name) => {
    const value = input.shell[name];
    return value === undefined ? [] : [[name, value] as const];
  });

  // 4. What was asked for with `--pass-env` and the shell does not set
  const notSet = input.passEnv.filter((name) => allowed(name) && input.shell[name] === undefined);
  return {
    environment: Object.fromEntries(entries),
    given: { names: [...entries.map(([name]) => name), address], notSet }
  };
}
