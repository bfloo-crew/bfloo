// What a macOS release binary's signature says, read from the output of `rcodesign
// print-signature-info` on it, and the problems that make against the signature the release makes:
// an ad-hoc signature with the identifier `com.bfloo.cli`, no linker-signed flag, no team, and the
// hardened-runtime flag only where the platform's row allows it (`release-targets.ts`). The
// reading is pure, over the text; signature-check.ts runs `rcodesign` and ends with the exit code

import { parse } from 'yaml';

import { isRecord } from './lockfile.ts';

/**
 * The identifier the release's signature gives a binary. Bun's own are `a.out` (arm64) and `bun`
 * (x64), so a binary that still has one was not re-signed.
 */
export const RELEASE_SIGNATURE_IDENTIFIER = 'com.bfloo.cli';

// The flag of an ad-hoc signature, as rcodesign names it
const FLAG_ADHOC = 'ADHOC';

// The flag of a signature a linker made, which Bun's arm64 binary carries and the release's
// signature does not
const FLAG_LINKER_SIGNED = 'LINKER_SIGNED';

// The flag of the hardened runtime
const FLAG_RUNTIME = 'RUNTIME';

// How rcodesign prints a code directory's flags: `CodeSignatureFlags(ADHOC | RUNTIME)`
const FLAGS_FORM = /^CodeSignatureFlags\((.*)\)$/;

// The words that name a flag inside the parentheses, joined by ` | `: upper-case letters and
// underscores. A hexadecimal form for bits rcodesign has no name for, or `0x0`, is not matched
const FLAG_NAME = /^[A-Z][A-Z_]*$/;

/**
 * What a binary's signature says, the few fields the release's rules read.
 */
export type SignatureFacts = {
  /** The code directory's `identifier`, as written. */
  identifier: string;
  /** The names in the code directory's flags, in the order printed: `['ADHOC', 'RUNTIME']`. */
  flags: readonly string[];
  /** The code directory's `team_name`; `undefined` when none is named. */
  team: string | undefined;
};

/**
 * The reading of an output: the facts of its one signature, or the problem that stops the reading.
 */
export type SignatureReading =
  | {
      /** The facts of the one code directory the output holds. */
      facts: SignatureFacts;
    }
  | {
      /** Why the output has no readable signature, as a sentence without a full stop. */
      problem: string;
    };

// A scalar of the YAML as text: YAML reads a team such as `7000000000` as a number, and the text
// is what the output says; anything that is not a scalar has no text
function scalarText(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return undefined;
}

// The names inside `CodeSignatureFlags(…)`, or `undefined` for any other form
function flagNames(text: string): string[] | undefined {
  // 1. The wrapper
  const inside = FLAGS_FORM.exec(text)?.[1];
  if (inside === undefined) return undefined;

  // 2. Each name between the bars; a word that is no name makes the form unknown
  const names = inside.split(' | ');
  return names.every((name) => FLAG_NAME.test(name)) ? names : undefined;
}

/**
 * Reads the signature of a thin Mach-O binary from the output of `rcodesign print-signature-info`.
 * The reading is strict: a shape it does not know is a problem, never a guess.
 *
 * @param output - The output's text, YAML: a list with one entry for each file.
 * @returns The facts of the one entry's code directory, or the problem that says why there are
 * none (a sentence without a full stop): the output is empty or not YAML, is not a list, holds
 * other than one entry, the entry is no thin Mach-O, has no signature or no code directory, or its
 * identifier, flags or team have a form the reader does not know.
 */
export function readSignature(output: string): SignatureReading {
  // 1. The text as YAML: nothing at all, or text that is no YAML
  if (output.trim() === '') return { problem: 'the output is empty' };
  let document: unknown;
  try {
    document = parse(output);
  } catch {
    return { problem: 'the output is not YAML' };
  }

  // 2. A list with exactly one entry: a fat binary lists one for each slice
  if (!Array.isArray(document)) return { problem: 'the output is not a list of files' };
  if (document.length !== 1) {
    return { problem: `the output has ${document.length} entries, a thin Mach-O has one` };
  }

  // 3. The entry's signature, under `entity.mach_o`: null for a binary with no signature
  const entry: unknown = document[0];
  const entity = isRecord(entry) ? entry.entity : undefined;
  const machO = isRecord(entity) ? entity.mach_o : undefined;
  if (!isRecord(machO)) return { problem: 'the entry is no thin Mach-O binary' };
  const signature = machO.signature;
  if (signature === null) return { problem: 'the binary has no signature' };
  const directory = isRecord(signature) ? signature.code_directory : undefined;
  if (!isRecord(directory)) return { problem: 'the signature has no code directory' };

  // 4. The identifier and the flags, which a code directory always has
  const identifier = scalarText(directory.identifier);
  if (identifier === undefined) return { problem: 'the code directory has no identifier' };
  const flagsText = scalarText(directory.flags);
  if (flagsText === undefined) return { problem: 'the code directory has no flags' };
  const flags = flagNames(flagsText);
  if (flags === undefined) {
    return { problem: `the flags read '${flagsText}', a form this reader does not know` };
  }

  // 5. The team, which a code directory names only when a certificate gave it one
  const team = directory.team_name === undefined ? undefined : scalarText(directory.team_name);
  if (directory.team_name !== undefined && team === undefined) {
    return { problem: 'the code directory names its team in a form this reader does not know' };
  }

  return { facts: { identifier, flags, team } };
}

/**
 * Checks a macOS binary against the signature the release makes.
 *
 * @param output - The output of `rcodesign print-signature-info <binary>`.
 * @param runtimeAllowed - Whether the flag `RUNTIME` may stay in the flags: the platform's
 * `signatureAllowsRuntime` in `release-targets.ts`.
 * @returns Each problem as a sentence without a full stop, naming what was found: an output that
 * cannot be read (one problem), or any of an identifier other than `com.bfloo.cli`, flags without
 * `ADHOC`, flags with `LINKER_SIGNED`, a team named, `RUNTIME` where the platform refuses it. None
 * when the signature is the release's.
 */
export function signatureProblems(output: string, runtimeAllowed: boolean): string[] {
  // 1. The reading; an output with no readable signature has nothing more to check
  const reading = readSignature(output);
  if ('problem' in reading) return [reading.problem];
  const { identifier, flags, team } = reading.facts;
  const problems: string[] = [];

  // 2. The identifier, exactly
  if (identifier !== RELEASE_SIGNATURE_IDENTIFIER) {
    problems.push(`the identifier is '${identifier}', not '${RELEASE_SIGNATURE_IDENTIFIER}'`);
  }

  // 3. The flags: ad hoc, not linker-signed, and the hardened runtime only where the row allows it.
  // The x64 row allows RUNTIME because the re-sign keeps Bun's flag there (measured 2026-11-30);
  // that is accepted until the release's Intel job has run the binary
  // TODO(release): refuse RUNTIME on darwin-x64 too once the release's Intel job has run the binary
  if (!flags.includes(FLAG_ADHOC)) {
    problems.push(`the flags are ${flags.join(' | ')}, without ${FLAG_ADHOC}`);
  }
  if (flags.includes(FLAG_LINKER_SIGNED)) {
    problems.push(`the flags hold ${FLAG_LINKER_SIGNED}: a linker signed the binary`);
  }
  if (flags.includes(FLAG_RUNTIME) && !runtimeAllowed) {
    problems.push(`the flags hold ${FLAG_RUNTIME}, which this platform's signature does not have`);
  }

  // 4. No team: an ad-hoc signature has none, so one means another's certificate signed it
  if (team !== undefined) problems.push(`the signature names the team '${team}'`);
  return problems;
}
