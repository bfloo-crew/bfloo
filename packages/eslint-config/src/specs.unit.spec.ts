// The spec rules, each seen firing on a snippet, and a spec that keeps them all passing: the
// selectors, the plugin's rules that fit bun:test, and the names a spec may have

import { describe, expect, test } from 'bun:test';

import { lint } from './test/lint.ts';

// Where each snippet sits, unless a test is about the name
const SPEC = 'packages/x/src/a.unit.spec.ts';

// The messages below are written out, so a rule whose message changes by mistake fails here

// A `.only` left behind
const ONLY = 'A .only left in a spec skips the rest of its file (unit.md).';

// A test that runs only under a condition
const SOMETIMES =
  'A test that runs only sometimes is a skip the rest of the time: skip it with its ' +
  'TODO(scope), or split it (unit.md).';

// A known failure turned into a pass
const FAILING =
  'A known failure is skipped with its TODO(scope), not turned into a pass (unit.md).';

// Tests run together
const TOGETHER =
  "Tests run one at a time: the harness's setup resets spies, timers and the clock around each " +
  'test, which tests running together would share. `test` is already serial (unit.md).';

// A table skipped after `.each`
const SKIPPED_TABLE =
  'Skip a table as `test.skip.each(rows)`, where lint sees the skip and asks for its reason ' +
  '(unit.md).';

// bun:test's names imported under others
const BY_NAME =
  'Import what a spec uses from bun:test by its own name: lint knows a test by that name ' +
  '(unit.md).';

// Logic in a test
const NO_LOGIC =
  'No logic in a test: no loops, conditions or try (unit.md). Rows that follow one rule are a ' +
  '`test.each` table, and logic a test needs lives in a helper outside it.';

// Tests written by a loop
const LOOPED_TESTS =
  'Tests that follow one rule are one `test.each` table, not a loop that writes them (unit.md).';

// A tagged-template table
const TAGGED_TABLE =
  'Write a table as rows of objects, not a tagged template, whose rows the type check cannot ' +
  'read (unit.md).';

// A retried test
const RETRY = 'A flaky test is a bug, fixed the day it is found, never retried (unit.md).';

// A weak matcher
const WEAK_MATCHER = 'A weak matcher passes for wrong values: compare the whole value (unit.md).';

// `expect.anything()`
const ANYTHING = '`expect.anything()` passes for wrong values: assert the value itself (unit.md).';

// A sleep
const SLEEP =
  "A test never sleeps: fake the timers, or wait for a state with the harness's `eventually(…)` " +
  '(unit.md, integration.md).';

// A module mock
const MODULE_MOCK =
  'No module mocks: one stays in place for every later test in its file, and stands for a ' +
  'collaborator the code should be given. Pass it in instead (unit.md).';

// A change to the environment or the working folder
const ENVIRONMENT =
  "A spec never changes the process's environment or working folder: the code takes them as " +
  'values, and the test builds those (unit.md).';

// An import of another spec
const SPEC_IMPORT = 'A spec never imports another spec (unit.md).';

// The plugin's own words for a skipped test
const DISABLED_TEST = 'Disabled test - if you want to skip a test temporarily, use .todo() instead';

// The plugin's own words for a skipped suite
const DISABLED_SUITE =
  'Disabled test suite - if you want to skip a test suite temporarily, use .todo() instead';

// A spec not named by its kind, or not under src/
const SPEC_NAME =
  'A spec is x.unit.spec.ts, x.integration.spec.ts, x.docker.spec.ts or x.binary.spec.ts, under ' +
  'src/ beside the code it tests (docs/testing/README.md).';

// A spec whose one test starts with `body`, from line 4, and then asserts
function inTest(body: string): string {
  return `import { expect, test } from 'bun:test';

test('adds', async () => {
${body}

  expect(1).toBe(1);
});
`;
}

// A spec that calls a chain on `test` or `describe`, on line 3, with a function that asserts
function chain(name: 'test' | 'describe', call: string): string {
  const body =
    name === 'test'
      ? '  expect(1).toBe(1);'
      : "  test('adds', () => {\n    expect(1).toBe(1);\n  });";
  const imports = name === 'test' ? 'expect, test' : 'describe, expect, test';
  return `import { ${imports} } from 'bun:test';

${call}('adds', () => {
${body}
});
`;
}

// A spec that calls a chain of Bun's own on `test` or `describe`, on line 3, with an empty
// function: the plugin can't parse such a chain, and would take an assertion in it for a stray one
function bunChain(name: 'test' | 'describe', call: string): string {
  return `import { ${name} } from 'bun:test';

${call}('adds', () => {});
`;
}

// What lint reports for one refusal by a selector
function refused(line: number, message: string) {
  return [{ line, rule: 'no-restricted-syntax', message }];
}

// A spec that keeps every rule, though it looks close to breaking some: logic in a hook and in a
// table's rows, a `.rejects` awaited
const PASSING_SPEC = `import { beforeEach, describe, expect, test } from 'bun:test';

describe('add', () => {
  let numbers: number[] = [];

  beforeEach(() => {
    numbers = [];
    for (const n of [1, 2]) {
      numbers.push(n);
    }
  });

  test.each([
    { a: 1, b: 2, sum: 3 },
    { a: 2, b: Date.now() > 0 ? 2 : 0, sum: 4 }
  ])('adds $a and $b', ({ a, b, sum }) => {
    expect(a + b).toBe(sum);
  });

  test('adds a list', () => {
    expect(numbers).toEqual([1, 2]);
  });

  test('refuses a string', async () => {
    const result = Promise.reject(new TypeError('not a number'));

    await expect(result).rejects.toThrow(new TypeError('not a number'));
  });

  test('has no default', async () => {
    expect(undefined).not.toBeDefined();

    await expect(Promise.resolve(undefined)).resolves.not.toBeDefined();
  });

  test.todo('adds a matrix');
});
`;

describe('specConfig', () => {
  test('passes a spec that follows the guides', () => {
    expect(lint(PASSING_SPEC, SPEC)).toEqual([]);
  });

  test('passes a skip that carries its reason in the comment that allows it', () => {
    const code = `import { expect, test } from 'bun:test';

// eslint-disable-next-line vitest/no-disabled-tests -- TODO(cli): waits for the parser
test.skip('adds', () => {
  expect(1).toBe(1);
});
`;

    expect(lint(code, SPEC)).toEqual([]);
  });

  test('passes a loop in a helper outside the tests', () => {
    const code = `import { expect, test } from 'bun:test';

function total(numbers: number[]): number {
  let sum = 0;
  for (const n of numbers) {
    sum += n;
  }
  return sum;
}

test('adds', () => {
  expect(total([1, 2])).toBe(3);
});
`;

    expect(lint(code, SPEC)).toEqual([]);
  });

  // The positive control for the selectors on names: code under test has fields called so too
  test("leaves the modifiers' names alone on other objects", () => {
    const code = `import { expect, test } from 'bun:test';

const report = { failing: 0, serial: 1, only: [], skip: [], if: '', concurrent: 2 };
const { failing, only } = report;

test('reads a report', () => {
  expect([report.serial, report['concurrent'], report.skip, report.if]).toEqual([1, 2, [], '']);

  expect([failing, only, [3].shift()]).toEqual([0, [], 3]);

  expect({ retry: 3 }).toEqual({ retry: 3 });
});
`;

    expect(lint(code, SPEC)).toEqual([]);
  });

  test.each([
    { form: 'test.only', code: chain('test', 'test.only'), line: 3 },
    { form: 'describe.only', code: chain('describe', 'describe.only'), line: 3 },
    { form: 'test.only.each(rows)', code: chain('test', 'test.only.each([{ n: 1 }])'), line: 3 },
    { form: 'test.each(rows).only', code: bunChain('test', 'test.each([{ n: 1 }]).only'), line: 3 },
    { form: 'a .only by bracket', code: chain('test', "test['only']"), line: 3 },
    { form: 'a .only after another modifier', code: chain('test', 'test.todo.only'), line: 3 },
    {
      form: 'a .only destructured',
      code: `import { test } from 'bun:test';

const { only } = test;

void only;
`,
      line: 3
    }
  ])('refuses $form', ({ code, line }) => {
    expect(lint(code, SPEC)).toEqual(refused(line, ONLY));
  });

  test.each([
    { form: 'test.if(c)', code: bunChain('test', 'test.if(true)') },
    { form: 'test.skipIf(c)', code: chain('test', 'test.skipIf(false)') },
    { form: 'test.todoIf(c)', code: bunChain('test', 'test.todoIf(false)') },
    { form: 'describe.skipIf(c)', code: chain('describe', 'describe.skipIf(false)') }
  ])("refuses Bun's $form, a test that runs only sometimes", ({ code }) => {
    expect(lint(code, SPEC)).toEqual(refused(3, SOMETIMES));
  });

  test.each([
    { form: 'test.failing', code: bunChain('test', 'test.failing') },
    { form: 'test.failingIf(c)', code: bunChain('test', 'test.failingIf(true)') }
  ])("refuses Bun's $form, a known failure made to pass", ({ code }) => {
    expect(lint(code, SPEC)).toEqual(refused(3, FAILING));
  });

  test.each([
    { form: 'test.concurrent', code: chain('test', 'test.concurrent') },
    { form: 'test.concurrentIf(c)', code: bunChain('test', 'test.concurrentIf(true)') },
    { form: 'describe.serial', code: chain('describe', 'describe.serial') },
    { form: 'test.serialIf(c)', code: bunChain('test', 'test.serialIf(true)') }
  ])("refuses Bun's $form, which runs tests together or says nothing", ({ code }) => {
    expect(lint(code, SPEC)).toEqual(refused(3, TOGETHER));
  });

  test.each([
    { form: 'test.each(rows).skip', code: bunChain('test', 'test.each([{ n: 1 }]).skip') },
    { form: 'describe.each(rows).skip', code: chain('describe', 'describe.each([{ n: 1 }]).skip') }
  ])('refuses $form, a skip lint would not see', ({ code }) => {
    expect(lint(code, SPEC)).toEqual(refused(3, SKIPPED_TABLE));
  });

  test.each([
    { form: 'a namespace import', code: "import * as bun from 'bun:test';\n\nvoid bun;\n" },
    { form: 'a default import', code: "import bun from 'bun:test';\n\nvoid bun;\n" },
    {
      form: 'a renamed import',
      code: "import { test as check } from 'bun:test';\n\nvoid check;\n"
    },
    { form: 'a renamed xit', code: "import { xit as later } from 'bun:test';\n\nvoid later;\n" },
    {
      form: 'a renamed xtest',
      code: "import { xtest as later } from 'bun:test';\n\nvoid later;\n"
    },
    {
      form: 'a renamed xdescribe',
      code: "import { xdescribe as later } from 'bun:test';\n\nvoid later;\n"
    }
  ])('refuses $form of bun:test', ({ code }) => {
    expect(lint(code, SPEC)).toEqual(refused(1, BY_NAME));
  });

  test.each([
    { form: 'an if', code: inTest('  if (Date.now()) {\n    void 0;\n  }'), line: 4 },
    { form: 'a switch', code: inTest('  switch (Date.now()) {\n    default:\n  }'), line: 4 },
    { form: 'a ternary', code: inTest('  void (Date.now() ? 1 : 2);'), line: 4 },
    {
      form: 'a try',
      code: inTest('  try {\n    void 0;\n  } catch {\n    void 0;\n  }'),
      line: 4
    },
    {
      form: 'a for loop',
      code: inTest('  for (let n = 0; n < 1; n++) {\n    void n;\n  }'),
      line: 4
    },
    {
      form: 'a for-in loop',
      code: inTest('  for (const key in {}) {\n    void key;\n  }'),
      line: 4
    },
    { form: 'a for-of loop', code: inTest('  for (const n of [1]) {\n    void n;\n  }'), line: 4 },
    { form: 'a while loop', code: inTest('  while (Date.now() < 0) {\n    void 0;\n  }'), line: 4 },
    {
      form: 'a do-while loop',
      code: inTest('  do {\n    void 0;\n  } while (Date.now() < 0);'),
      line: 4
    },
    { form: 'a forEach', code: inTest('  [1].forEach((n) => void n);'), line: 4 },
    {
      form: 'an if in a helper the test declares',
      code: inTest(
        '  const pick = (n: number) => {\n    if (n) {\n      return n;\n    }\n    return 0;\n  };\n  void pick;'
      ),
      line: 5
    },
    {
      form: "an if in a table's test",
      code: `import { expect, test } from 'bun:test';

test.each([{ n: 1 }])('adds $n', ({ n }) => {
  if (n) {
    void n;
  }

  expect(n).toBe(1);
});
`,
      line: 4
    },
    {
      form: "a ternary in a skipped table's test",
      code: `import { expect, test } from 'bun:test';

// eslint-disable-next-line vitest/no-disabled-tests -- TODO(cli): waits for the parser
test.skip.each([{ n: 1 }])('adds $n', ({ n }) => {
  expect(n > 0 ? n : 0).toBe(1);
});
`,
      line: 5
    }
  ])('refuses $form in a test', ({ code, line }) => {
    expect(lint(code, SPEC)).toEqual(refused(line, NO_LOGIC));
  });

  test.each([
    {
      form: 'a loop in the file',
      code: `import { expect, test } from 'bun:test';

for (const n of [1]) {
  test(\`adds \${n}\`, () => {
    expect(n).toBe(1);
  });
}
`,
      line: 4
    },
    {
      form: 'a loop in a describe',
      code: `import { describe, expect, test } from 'bun:test';

describe('add', () => {
  for (let n = 1; n < 2; n++) {
    test(\`adds \${n}\`, () => {
      expect(n).toBe(1);
    });
  }
});
`,
      line: 5
    },
    {
      form: 'a loop in a describe.each',
      code: `import { describe, expect, test } from 'bun:test';

describe.each([{ m: 1 }])('add $m', ({ m }) => {
  for (const n of [m]) {
    test(\`adds \${n}\`, () => {
      expect(n).toBe(1);
    });
  }
});
`,
      line: 5
    },
    {
      form: 'a loop around describePostgres',
      code: `import { describePostgres } from '@bfloo/test-harness';

for (const n of [1]) {
  describePostgres(\`database \${n}\`, () => {});
}
`,
      line: 4
    },
    {
      form: "a loop in another function's suite",
      code: `import { expect, test } from 'bun:test';

function suite(name: string, body: () => void) {
  void name;
  body();
}

suite('add', () => {
  for (const n of [1]) {
    test(\`adds \${n}\`, () => {
      expect(n).toBe(1);
    });
  }
});
`,
      line: 10
    },
    {
      form: 'a forEach in the file',
      code: `import { expect, test } from 'bun:test';

[1].forEach((n) => {
  test(\`adds \${n}\`, () => {
    expect(n).toBe(1);
  });
});
`,
      line: 4
    },
    {
      form: 'a forEach in a describe',
      code: `import { describe, expect, test } from 'bun:test';

describe('add', () => {
  [1].forEach((n) => {
    test(\`adds \${n}\`, () => {
      expect(n).toBe(1);
    });
  });
});
`,
      line: 5
    },
    {
      form: 'a map',
      code: `import { expect, test } from 'bun:test';

void [1].map((n) =>
  test(\`adds \${n}\`, () => {
    expect(n).toBe(1);
  })
);
`,
      line: 4
    }
  ])('refuses tests written by $form', ({ code, line }) => {
    expect(lint(code, SPEC)).toEqual(refused(line, LOOPED_TESTS));
  });

  test.each([
    {
      form: 'an if',
      code: `import { expect, test } from 'bun:test';

if (Date.now() > 0) {
  test('adds', () => {
    expect(1).toBe(1);
  });
}
`,
      line: 4
    },
    {
      form: 'an &&',
      code: `import { expect, test } from 'bun:test';

void (Date.now() > 0 &&
  test('adds', () => {
    expect(1).toBe(1);
  }));
`,
      line: 4
    }
  ])('refuses a test written under $form', ({ code, line }) => {
    expect(lint(code, SPEC)).toEqual(refused(line, SOMETIMES));
  });

  test('refuses a tagged-template table', () => {
    const code = `import { expect, test } from 'bun:test';

test.each\`
  a    | b
  \${1} | \${2}
\`('adds $a and $b', ({ a, b }: { a: number; b: number }) => {
  expect(a + b).toBe(3);
});
`;

    expect(lint(code, SPEC)).toEqual(refused(3, TAGGED_TABLE));
  });

  test.each([
    {
      form: "a test's options",
      code: `import { expect, test } from 'bun:test';

test(
  'adds',
  () => {
    expect(1).toBe(1);
  },
  { retry: 2 }
);
`,
      line: 8
    },
    {
      form: "a test's options, the key quoted",
      code: `import { expect, test } from 'bun:test';

test(
  'adds',
  () => {
    expect(1).toBe(1);
  },
  { 'retry': 2 }
);
`,
      line: 8
    },
    {
      form: "a describe's options",
      code: `import { describe, expect, test } from 'bun:test';

describe('add', { retry: 2 }, () => {
  test('adds', () => {
    expect(1).toBe(1);
  });
});
`,
      line: 3
    }
  ])('refuses a retry in $form', ({ code, line }) => {
    expect(lint(code, SPEC)).toEqual(refused(line, RETRY));
  });

  test.each([
    { form: 'toBeTruthy', code: inTest('  expect(1).toBeTruthy();') },
    { form: 'not.toBeFalsy', code: inTest('  expect(1).not.toBeFalsy();') },
    {
      form: 'resolves.toBeTruthy',
      code: inTest('  await expect(Promise.resolve(1)).resolves.toBeTruthy();')
    },
    { form: 'toBeDefined', code: inTest('  expect(1).toBeDefined();') }
  ])('refuses the weak matcher $form', ({ code }) => {
    expect(lint(code, SPEC)).toEqual(refused(4, WEAK_MATCHER));
  });

  test('refuses expect.anything', () => {
    const code = inTest('  expect([1]).toEqual([expect.anything()]);');

    expect(lint(code, SPEC)).toEqual(refused(4, ANYTHING));
  });

  test.each([
    { form: 'Bun.sleep', code: inTest('  await Bun.sleep(1);') },
    { form: 'Bun.sleepSync', code: inTest('  Bun.sleepSync(1);') },
    {
      form: 'a promise around setTimeout',
      code: inTest('  await new Promise((resolve) => setTimeout(resolve, 1));')
    }
  ])('refuses a sleep: $form', ({ code }) => {
    expect(lint(code, SPEC)).toEqual(refused(4, SLEEP));
  });

  test.each([
    {
      form: 'mock.module',
      code: "import { mock } from 'bun:test';\n\nmock.module('./a.ts', () => ({}));\n"
    },
    { form: 'vi.mock', code: "import { vi } from 'bun:test';\n\nvi.mock('./a.ts', () => ({}));\n" },
    {
      form: 'jest.mock',
      code: "import { jest } from 'bun:test';\n\njest.mock('./a.ts', () => ({}));\n"
    }
  ])('refuses a module mock: $form', ({ code }) => {
    expect(lint(code, SPEC)).toEqual(refused(3, MODULE_MOCK));
  });

  test.each([
    { form: 'a variable set', code: inTest("  process.env.A = '1';") },
    { form: 'a variable set by bracket', code: inTest("  process.env['A'] = '1';") },
    { form: 'a variable set through a bracket', code: inTest("  process['env'].A = '1';") },
    { form: 'a variable set in Bun.env', code: inTest("  Bun.env.A = '1';") },
    { form: 'a variable set in import.meta.env', code: inTest("  import.meta.env.A = '1';") },
    { form: 'the environment replaced', code: inTest('  process.env = {};') },
    { form: 'a variable counted up', code: inTest('  process.env.A++;') },
    { form: 'a variable deleted', code: inTest('  delete process.env.A;') },
    { form: 'variables assigned', code: inTest("  Object.assign(process.env, { A: '1' });") },
    {
      form: 'a variable defined',
      code: inTest("  Object.defineProperty(process.env, 'A', { value: '1' });")
    },
    { form: 'a variable set by Reflect', code: inTest("  Reflect.set(process.env, 'A', '1');") },
    { form: 'process.chdir', code: inTest("  process.chdir('/');") },
    { form: 'process.chdir by bracket', code: inTest("  process['chdir']('/');") }
  ])("refuses a change to the process's environment: $form", ({ code }) => {
    expect(lint(code, SPEC)).toEqual(refused(4, ENVIRONMENT));
  });

  test.each([
    { source: './b.unit.spec.ts' },
    { source: './b.test.ts' },
    { source: './b.spec.js' },
    { source: './b.spec' }
  ])('refuses an import() of the spec $source', ({ source }) => {
    expect(lint(inTest(`  await import('${source}');`), SPEC)).toEqual(refused(4, SPEC_IMPORT));
  });

  test.each([
    {
      form: 'node:timers/promises',
      code: `import { expect, test } from 'bun:test';
import { setTimeout } from 'node:timers/promises';

test('adds', async () => {
  await setTimeout(1);

  expect(1).toBe(1);
});
`,
      line: 2,
      message: `'node:timers/promises' import is restricted from being used. ${SLEEP}`
    },
    {
      form: 'timers/promises',
      code: `import { expect, test } from 'bun:test';
import { setTimeout } from 'timers/promises';

test('adds', async () => {
  await setTimeout(1);

  expect(1).toBe(1);
});
`,
      line: 2,
      message: `'timers/promises' import is restricted from being used. ${SLEEP}`
    },
    {
      form: 'another spec',
      code: `import { expect, test } from 'bun:test';

import { n } from './b.unit.spec.ts';

test('adds', () => {
  expect(n).toBe(1);
});
`,
      line: 3,
      message: `'./b.unit.spec.ts' import is restricted from being used by a pattern. ${SPEC_IMPORT}`
    }
  ])('refuses an import of $form', ({ code, line, message }) => {
    expect(lint(code, SPEC)).toEqual([{ line, rule: 'no-restricted-imports', message }]);
  });

  // The plugin's rules, each seen at work on a test imported from bun:test, a source the plugin
  // ignores unless it is told it
  test.each([
    { form: 'test.skip', code: chain('test', 'test.skip'), message: DISABLED_TEST },
    {
      form: 'test.skip.each(rows)',
      code: chain('test', 'test.skip.each([{ n: 1 }])'),
      message: DISABLED_TEST
    },
    { form: 'describe.skip', code: chain('describe', 'describe.skip'), message: DISABLED_SUITE },
    {
      form: 'xtest',
      code: "import { expect, xtest } from 'bun:test';\n\nxtest('adds', () => {\n  expect(1).toBe(1);\n});\n",
      message: DISABLED_TEST
    },
    {
      form: 'xdescribe',
      code: "import { expect, test, xdescribe } from 'bun:test';\n\nxdescribe('add', () => {\n  test('adds', () => {\n    expect(1).toBe(1);\n  });\n});\n",
      message: DISABLED_SUITE
    }
  ])('refuses $form with no reason', ({ code, message }) => {
    expect(lint(code, SPEC)).toEqual([{ line: 3, rule: 'vitest/no-disabled-tests', message }]);
  });

  test('refuses xit with no reason, and its name', () => {
    const code =
      "import { expect, xit } from 'bun:test';\n\nxit('adds', () => {\n  expect(1).toBe(1);\n});\n";

    expect(lint(code, SPEC)).toEqual([
      { line: 3, rule: 'vitest/consistent-test-it', message: 'Prefer using test instead of it' },
      { line: 3, rule: 'vitest/no-disabled-tests', message: DISABLED_TEST }
    ]);
  });

  test.each([
    {
      rule: 'vitest/no-disabled-tests',
      form: 'a skip with no reason',
      code: chain('test', 'test.skip'),
      line: 3,
      message: 'Disabled test - if you want to skip a test temporarily, use .todo() instead'
    },
    {
      rule: 'vitest/consistent-test-it',
      form: 'it',
      code: "import { expect, it } from 'bun:test';\n\nit('adds', () => {\n  expect(1).toBe(1);\n});\n",
      line: 3,
      message: 'Prefer using test instead of it'
    },
    {
      rule: 'vitest/valid-title',
      form: 'a test title that starts with "should"',
      code: "import { expect, test } from 'bun:test';\n\ntest('should add', () => {\n  expect(1).toBe(1);\n});\n",
      line: 3,
      message:
        'Name the behaviour, not a wish: the title completes a sentence with its describe (unit.md).'
    },
    {
      rule: 'vitest/valid-title',
      form: 'a describe title that starts with "Should"',
      code: "import { describe, expect, test } from 'bun:test';\n\ndescribe('Should add', () => {\n  test('adds', () => {\n    expect(1).toBe(1);\n  });\n});\n",
      line: 3,
      message:
        'Name the behaviour, not a wish: the title completes a sentence with its describe (unit.md).'
    },
    {
      rule: 'vitest/valid-expect',
      form: 'an async assertion not awaited',
      code: inTest("  expect(Promise.reject(new Error('x'))).rejects.toThrow(new Error('x'));"),
      line: 4,
      message: 'Async assertions must be awaited'
    },
    {
      rule: 'vitest/require-to-throw-message',
      form: 'toThrow() with no argument',
      code: inTest('  expect(() => 1).toThrow();'),
      line: 4,
      message: 'Add an error message to toThrow()'
    },
    {
      rule: 'vitest/padding-around-expect-groups',
      form: 'an assertion straight after the act',
      code: "import { expect, test } from 'bun:test';\n\ntest('adds', () => {\n  const sum = 1 + 1;\n  expect(sum).toBe(2);\n});\n",
      line: 5,
      message: 'expect blank line before this statement'
    },
    {
      rule: 'vitest/expect-expect',
      form: 'a test with no assertion',
      code: "import { test } from 'bun:test';\n\ntest('adds', () => {\n  void (1 + 1);\n});\n",
      line: 3,
      message: 'Test has no assertions'
    },
    {
      rule: 'vitest/no-standalone-expect',
      form: 'an assertion in a describe',
      code: "import { describe, expect, test } from 'bun:test';\n\ndescribe('add', () => {\n  expect(1).toBe(1);\n\n  test('adds', () => {\n    expect(1).toBe(1);\n  });\n});\n",
      line: 4,
      message: 'Expect must be called inside a test block'
    },
    {
      rule: 'vitest/no-identical-title',
      form: 'two tests with one title',
      code: "import { expect, test } from 'bun:test';\n\ntest('adds', () => {\n  expect(1).toBe(1);\n});\n\ntest('adds', () => {\n  expect(1).toBe(1);\n});\n",
      line: 7,
      message: 'Test is used multiple times in the same describe(suite) block'
    },
    {
      rule: 'vitest/no-commented-out-tests',
      form: 'a test commented out',
      code: "import { expect, test } from 'bun:test';\n\n// test('adds', () => {});\n\ntest('subtracts', () => {\n  expect(1).toBe(1);\n});\n",
      line: 3,
      message: 'Remove commented out tests - you may want to use `skip` or `only` instead'
    },
    {
      rule: 'vitest/no-conditional-expect',
      form: 'an assertion in a catch callback',
      code: inTest(
        "  await Promise.reject(new Error('x')).catch((error: unknown) => expect(error).toBe(1));"
      ),
      line: 4,
      message: 'Avoid calling `expect` inside conditional statements'
    },
    {
      rule: 'vitest/no-interpolation-in-snapshots',
      form: 'an interpolated snapshot',
      code: "import { expect, test } from 'bun:test';\n\nconst n = 1;\n\ntest('adds', () => {\n  expect(n).toMatchInlineSnapshot(`${n}`);\n});\n",
      line: 6,
      message: 'Do not use string interpolation in snapshots'
    },
    {
      rule: 'vitest/valid-describe-callback',
      form: 'a describe with no callback',
      code: "import { describe } from 'bun:test';\n\ndescribe('add');\n",
      line: 3,
      message: 'Describe requires a name and callback arguments'
    },
    {
      rule: 'vitest/valid-expect-in-promise',
      form: 'an assertion in a promise nobody awaits',
      code: "import { expect, test } from 'bun:test';\n\ntest('adds', () => {\n  Promise.resolve(1).then((n) => {\n    expect(n).toBe(1);\n  });\n});\n",
      line: 4,
      message:
        'This promise should either be returned or awaited to ensure the expects in its chain are called'
    }
  ])('reports $form ($rule)', ({ rule, code, line, message }) => {
    expect(lint(code, SPEC)).toEqual([{ line, rule, message }]);
  });

  // The positive control for the spec rules: the same code in shipped code is no spec's business
  test('leaves code that is not a spec alone', () => {
    const code = `const runner = { only: (n: number) => n };

process.env.A = '1';

void runner.only(1);
`;

    expect(lint(code, 'packages/x/src/a.ts')).toEqual([]);
  });

  test.each([
    { path: 'packages/x/src/a.unit.spec.ts' },
    { path: 'packages/x/src/a.integration.spec.ts' },
    { path: 'packages/x/src/a.docker.spec.ts' },
    { path: 'packages/x/src/a.binary.spec.ts' },
    { path: 'packages/x/src/deep/a.unit.spec.ts' },
    { path: 'src/a.unit.spec.ts' }
  ])('passes a spec at $path', ({ path }) => {
    expect(lint(PASSING_SPEC, path)).toEqual([]);
  });

  test.each([
    { path: 'packages/x/src/a.spec.ts' },
    { path: 'packages/x/src/a.test.ts' },
    { path: 'packages/x/src/a.unit.test.ts' },
    { path: 'packages/x/src/a.e2e.spec.ts' },
    { path: 'packages/x/src/a.docker.test.ts' },
    { path: 'packages/x/tests/a.docker.spec.ts' },
    { path: 'packages/x/src/a_spec.ts' },
    { path: 'packages/x/src/a.unit.spec.js' },
    { path: 'packages/x/tests/a.unit.spec.ts' },
    { path: 'a.unit.spec.ts' }
  ])('refuses a spec at $path', ({ path }) => {
    expect(lint(PASSING_SPEC, path)).toEqual(refused(1, SPEC_NAME));
  });
});
