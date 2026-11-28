// `nameProblem`: a name given outside the file checked by the rule the config's names keep to,
// agreeing with what `readConfig` takes for a database's name

import { describe, expect, test } from 'bun:test';

import { readConfig } from '../read.ts';
import { nameProblem } from './mappings.ts';

// What the rule says of a name that breaks it
const NAME_RULE = "A name is lowercase letters, digits, '-' and '_', starting with a letter.";

// Whether `readConfig` takes a name for a database, as the config's own rule decides
function takenInFile(name: string): boolean {
  const text = [
    'databases:',
    `  "${name}": { schemas: [public] }`,
    'environments:',
    '  local:',
    '    connections:',
    `      "${name}": { url: { env: DATABASE_URL } }`,
    ''
  ].join('\n');
  return 'config' in readConfig(text);
}

describe('nameProblem', () => {
  test.each(['main', 'local', 'shop-2', 'a_b', 'x'])("takes '%s', as the config does", (name) => {
    expect({ problem: nameProblem(name), inFile: takenInFile(name) }).toEqual({
      problem: undefined,
      inFile: true
    });
  });

  test.each(['Main', '2shop', '-shop', 'my shop', 'shop.db', ''])(
    "refuses '%s' with the rule, as the config does",
    (name) => {
      expect({ problem: nameProblem(name), inFile: takenInFile(name) }).toEqual({
        problem: NAME_RULE,
        inFile: false
      });
    }
  );
});
