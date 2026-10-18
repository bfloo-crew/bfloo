// The config's values that may be read from a variable, `{ env: NAME }`: text written in the file
// or read, a secret only ever read, and every variable a value reads

import { z } from 'zod';

import { withFix } from './fixes.ts';
import { strict } from './mappings.ts';

// The rule a variable's name keeps to
const VARIABLE_RULE = "A variable's name is letters, digits and '_', not starting with a digit.";

// The name of a variable to read a value from
const VariableName = z
  .string({
    error: (issue) =>
      issue.input === undefined ? "A variable is named under 'env'." : VARIABLE_RULE
  })
  .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, { error: VARIABLE_RULE });

/**
 * A value read from a variable: `{ env: NAME }`, the name letters, digits and `_`, not starting
 * with a digit.
 *
 * | Field | Rules                         |
 * | ----- | ----------------------------- |
 * | `env` | The variable's name, as above |
 */
export const Config_VariableSchema = strict(
  { env: VariableName },
  { wrong: 'A variable is read as { env: NAME }.' }
);

/**
 * A value written in the file as text, or read from a variable, with its message when it must be
 * written and isn't. zod reports the problem of the form a value is written in (a variable with a
 * wrong name), and the union's message otherwise.
 *
 * @param key - The key it is written under, for the message.
 * @param missing - What a value left out says, for one that must be written.
 * @returns The schema.
 */
export function text(key: string, missing?: string) {
  const message = `'${key}' is text, or read from a variable as { env: NAME }.`;
  return z.union([z.string().min(1, { error: message }), Config_VariableSchema], {
    error: (issue) => (issue.input === undefined && missing !== undefined ? missing : message)
  });
}

/**
 * A secret: read only from a variable, never written in the file. One written as text gets the
 * message that matters, that it can't be in this file at all, with the text that reads it instead.
 *
 * @param key - The key it is written under.
 * @param inFile - What a secret written as text says.
 * @param variable - The variable named in the fix, as an example.
 * @returns The schema.
 */
export function secret(key: string, inFile: string, variable: string) {
  const fix = [`${key}: { env: ${variable} }`];
  const written = withFix(inFile, fix);
  const wrong = withFix(`'${key}' is read from a variable.`, fix);
  return strict(
    { env: VariableName },
    { wrong: (value) => (typeof value === 'string' ? written : wrong) }
  );
}

/**
 * Every variable a value of the config reads: each `{ env: NAME }` wherever it sits, in the order
 * it is written, as often as it is written.
 *
 * @param value - Any value of the config, such as one connection.
 * @returns The variables' names.
 */
export function variablesIn(value: unknown): string[] {
  if (typeof value !== 'object' || value === null) {
    return [];
  }
  if ('env' in value && typeof value.env === 'string') {
    return [value.env];
  }
  return Object.values(value).flatMap(variablesIn);
}
