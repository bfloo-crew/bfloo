// `variableProblem`: a variable's name given outside the file checked by the rule `{ env: NAME }`
// keeps to, agreeing with what `readConfig` takes

import { describe, expect, test } from 'bun:test';

import { readConfig } from '../read.ts';
import { variableProblem } from './values.ts';

// What the rule says of a name that breaks it
const VARIABLE_RULE = "A variable's name is letters, digits and '_', not starting with a digit.";

// Whether `readConfig` takes a name for the variable a connection's address is read from
function takenInFile(name: string): boolean {
  const text = [
    'databases:',
    '  main: { schemas: [public] }',
    'environments:',
    '  local:',
    '    connections:',
    `      main: { url: { env: "${name}" } }`,
    ''
  ].join('\n');
  return 'config' in readConfig(text);
}

describe('variableProblem', () => {
  test.each(['DATABASE_URL', 'db_url', '_X', 'PG2'])("takes '%s', as the config does", (name) => {
    expect({ problem: variableProblem(name), inFile: takenInFile(name) }).toEqual({
      problem: undefined,
      inFile: true
    });
  });

  test.each(['2DB', 'DB-URL', 'DB URL', 'postgres://x', ''])(
    "refuses '%s' with the rule, as the config does",
    (name) => {
      expect({ problem: variableProblem(name), inFile: takenInFile(name) }).toEqual({
        problem: VARIABLE_RULE,
        inFile: false
      });
    }
  );
});
