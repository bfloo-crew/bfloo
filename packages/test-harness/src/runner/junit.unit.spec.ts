// What the reader of Bun's JUnit report makes of real reports (runner/junit.fixtures.ts) and of
// reports changed or made up to hold what it must refuse, and how it finds where an error happened

import { describe, expect, test } from 'bun:test';

import {
  AFTER_ALL,
  ASSERTIONS,
  CRASH,
  FILTERED,
  HOOKS,
  IN_CI,
  PASSING,
  UNREADABLE
} from './junit.fixtures.ts';
import { type JunitReport, placeOf, readJunit } from './junit.ts';
import { LOADS_REPORT } from './lane-result.fixtures.ts';

// Reads a report that must be readable, failing the test with the reader's reason when it is not
function reportOf(text: string): JunitReport {
  const read = readJunit(text);
  if ('problem' in read) {
    throw new Error(`the reader refused a report it should read: ${read.problem}`);
  }
  return read.report;
}

// Reads a report that must be refused, and gives the reason
function problemOf(text: string): string {
  const read = readJunit(text);
  if ('problem' in read) {
    return read.problem;
  }
  throw new Error('the reader read a report it should refuse');
}

// A made-up report with the counts of its one test (`tests`, `failures` and `skipped` as given),
// in one suite for `file`, which holds `body`
function madeUp(body: string, file = 'a.spec.ts', counts = { tests: 1, failures: 0, skipped: 0 }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="bun test" tests="${counts.tests}" failures="${counts.failures}" skipped="${counts.skipped}">
  <testsuite name="${file}" file="${file}">
    ${body}
  </testsuite>
</testsuites>`;
}

describe('readJunit, over real reports', () => {
  test('tells every failed test of a file, whatever its failure looks like', () => {
    const report = reportOf(ASSERTIONS);

    expect(report.files).toEqual(['assert.spec.ts']);
    expect(report.counts).toEqual({ tests: 13, failures: 10, skipped: 2 });
    expect(report.failed.map((test) => test.name)).toEqual([
      'toBe fails',
      'toEqual fails',
      'thrown Error',
      'thrown string',
      'thrown object',
      'helper frame',
      'no expect',
      'timeout',
      'nested fails',
      'entities "dq" \'sq\' <tag> & amp'
    ]);
  });

  test('keeps a failed assertion whole: its line, type, message, text and place', () => {
    const [toBe] = reportOf(ASSERTIONS).failed;

    expect(toBe).toEqual({
      file: 'assert.spec.ts',
      line: 9,
      describes: [],
      name: 'toBe fails',
      type: 'AssertionError',
      message: 'expect(received).toBe(expected)\n\nExpected: 2\nReceived: 1\n',
      text: 'AssertionError: expect(received).toBe(expected)\n\nExpected: 2\nReceived: 1\n\n      at assert.spec.ts:10:13\n',
      place: { file: 'assert.spec.ts', line: 10, column: 13 }
    });
  });

  test('keeps a diff, with its quotes and line breaks, in the message and the text', () => {
    const toEqual = reportOf(ASSERTIONS).failed.find((test) => test.name === 'toEqual fails');

    expect(toEqual?.message).toContain('    "a": 1,\n    "b": [\n');
    expect(toEqual?.message).toContain('-     4,\n+     3,\n');
    expect(toEqual?.text).toContain(
      '- Expected  - 1\n+ Received  + 1\n\n      at assert.spec.ts:14:34'
    );
    expect(toEqual?.place).toEqual({ file: 'assert.spec.ts', line: 14, column: 34 });
  });

  test('keeps a message of several lines, and a thrown string as the message', () => {
    const failed = reportOf(ASSERTIONS).failed;

    expect(failed.find((test) => test.name === 'thrown Error')?.message).toBe(
      'custom message\nsecond line'
    );
    expect(failed.find((test) => test.name === 'thrown string')?.message).toBe('a string');
  });

  test('has no message for a thrown object, and keeps its type and text', () => {
    const thrown = reportOf(ASSERTIONS).failed.find((test) => test.name === 'thrown object');

    expect(thrown?.message).toBeUndefined();
    expect(thrown?.type).toBe('Error');
    expect(thrown?.text).toBe('error\n      at assert.spec.ts:26:19\n');
  });

  test("names a helper's file as the place when the helper threw", () => {
    const helper = reportOf(ASSERTIONS).failed.find((test) => test.name === 'helper frame');

    expect(helper?.file).toBe('assert.spec.ts');
    expect(helper?.line).toBe(29);
    expect(helper?.place).toEqual({ file: 'helper.ts', line: 2, column: 32 });
  });

  test('has no text and no place for a timeout and for a test that ran no expect', () => {
    const failed = reportOf(ASSERTIONS).failed;
    const timeout = failed.find((test) => test.name === 'timeout');
    const none = failed.find((test) => test.name === 'no expect');

    expect(timeout).toMatchObject({
      type: 'TimeoutError',
      message: 'test timed out',
      text: '',
      place: undefined,
      line: 36
    });
    expect(none).toMatchObject({
      type: 'AssertionError',
      message: 'Expected to have assertions, but none were run',
      text: '',
      place: undefined
    });
  });

  test('builds the describe path from the nested suites, outermost first', () => {
    const nested = reportOf(ASSERTIONS).failed.find((test) => test.name === 'nested fails');

    expect(nested?.describes).toEqual(['outer', 'inner']);
    expect(nested?.line).toBe(46);
  });

  test('decodes the characters XML escapes in a name', () => {
    const failed = reportOf(ASSERTIONS).failed;

    expect(failed.at(-1)?.name).toBe('entities "dq" \'sq\' <tag> & amp');
    expect(failed.at(-1)?.message).toContain('Expected: ""x""\nReceived: "<&>"');
  });

  test('tells a failed hook as a case of its own', () => {
    const report = reportOf(HOOKS);

    expect(report.counts).toEqual({ tests: 4, failures: 4, skipped: 0 });
    expect(
      report.failed.map((test) => [test.describes, test.name, test.line, test.message])
    ).toEqual([
      [['beforeEach hook'], 't1', 7, 'beforeEach boom'],
      [['afterEach hook'], 't1', 16, 'afterEach boom'],
      [['beforeAll hook'], '(unnamed)', undefined, 'beforeAll boom'],
      [['body and afterEach'], 'body fails', 34, 'body boom']
    ]);
  });

  test('keeps both errors of a failing body and a failing afterEach, the body first', () => {
    const both = reportOf(HOOKS).failed.at(-1);

    expect(both?.text).toBe(
      'Error: body boom\n      at hooks.spec.ts:35:32\n\nError: afterEach boom\n      at hooks.spec.ts:32:37\n'
    );
    expect(both?.place).toEqual({ file: 'hooks.spec.ts', line: 35, column: 32 });
  });

  test('tells a failed afterAll as a case beside the tests that passed', () => {
    const report = reportOf(AFTER_ALL);

    expect(report.counts).toEqual({ tests: 3, failures: 1, skipped: 0 });
    expect(report.failed).toEqual([
      {
        file: 'afterall.spec.ts',
        line: undefined,
        describes: ['S'],
        name: '(unnamed)',
        type: 'Error',
        message: 'afterAll boom',
        text: 'Error: afterAll boom\n      at afterall.spec.ts:3:51\n',
        place: { file: 'afterall.spec.ts', line: 3, column: 51 }
      }
    ]);
  });

  test('tells a crashed worker under its own file, with the other file whole', () => {
    const report = reportOf(CRASH);

    expect(report.files).toEqual(['crash.spec.ts', 'ok.spec.ts']);
    expect(report.failed).toEqual([
      {
        file: 'crash.spec.ts',
        line: undefined,
        describes: [],
        name: '(worker crashed)',
        type: 'Error',
        message: 'worker process crashed before reporting results',
        text: '',
        place: undefined
      }
    ]);
  });

  test('counts the tests a name pattern left out as skipped, and tells only the failures', () => {
    const report = reportOf(FILTERED);

    expect(report.counts).toEqual({ tests: 13, failures: 3, skipped: 10 });
    expect(report.failed.map((test) => test.name)).toEqual([
      'toBe fails',
      'toEqual fails',
      'nested fails'
    ]);
  });

  test("tells the failures of a CI job's report, leaving the job's address and the commit aside", () => {
    const report = reportOf(IN_CI);

    expect(report.files).toEqual(['first.spec.ts', 'second.spec.ts']);
    expect(report.counts).toEqual({ tests: 3, failures: 1, skipped: 0 });
    expect(report.failed).toEqual([
      {
        file: 'first.spec.ts',
        line: 5,
        describes: ['outer'],
        name: 'fails',
        type: 'AssertionError',
        message: 'expect(received).toBe(expected)\n\nExpected: 2\nReceived: 1\n',
        text: 'AssertionError: expect(received).toBe(expected)\n\nExpected: 2\nReceived: 1\n\n      at first.spec.ts:5:35\n',
        place: { file: 'first.spec.ts', line: 5, column: 35 }
      }
    ]);
  });

  test('tells no failure of a report where every test passed', () => {
    expect(reportOf(PASSING)).toEqual({
      files: ['ok.spec.ts'],
      tested: ['ok.spec.ts'],
      failed: [],
      outside: [],
      counts: { tests: 1, failures: 0, skipped: 0 }
    });
  });

  test('tells the errors outside tests apart from the failed tests, and the files that ran one', () => {
    const report = reportOf(LOADS_REPORT);

    expect(report.files).toHaveLength(6);
    expect(report.tested).toEqual(['fail.spec.ts', 'ok.spec.ts']);
    expect(report.failed.map(({ name }) => name)).toEqual(['bad']);
    expect(report.outside.map(({ file }) => file)).toEqual([
      'help.spec.ts',
      'miss.spec.ts',
      'syn.spec.ts'
    ]);
    expect(report.outside[0]?.text).toBe('Error: helper at load\n      at helper.ts:1:11\n');
  });

  test("keeps a person's own test called (unhandled error), which has a line, as a test", () => {
    const report = reportOf(
      madeUp(
        '<testcase name="(unhandled error)" file="a.spec.ts" line="3"><failure type="Error" message="m">Error: m</failure></testcase>',
        'a.spec.ts',
        { tests: 1, failures: 1, skipped: 0 }
      )
    );

    expect(report.failed.map(({ name }) => name)).toEqual(['(unhandled error)']);
    expect(report.outside).toEqual([]);
  });
});

describe('readJunit, over a report it can use but that differs a little', () => {
  test('leaves a leading ./ off the files, in the suite and in its cases', () => {
    const report = reportOf(
      madeUp(
        '<testcase name="t" file="./a.spec.ts" line="3"><failure type="Error" message="m">Error: m</failure></testcase>',
        './a.spec.ts',
        { tests: 1, failures: 1, skipped: 0 }
      )
    );

    expect(report.files).toEqual(['a.spec.ts']);
    expect(report.failed[0]?.file).toBe('a.spec.ts');
  });

  test('reads a test and a describe with an empty name, as Bun writes them', () => {
    const report = reportOf(
      `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="bun test" tests="1" failures="1" skipped="0">
  <testsuite name="a.spec.ts" file="a.spec.ts">
    <testsuite name="" file="a.spec.ts">
      <testcase name="" file="a.spec.ts" line="3"><failure type="Error" message="m">Error: m</failure></testcase>
    </testsuite>
  </testsuite>
</testsuites>`
    );

    expect(report.failed.map(({ describes, name }) => ({ describes, name }))).toEqual([
      { describes: [''], name: '' }
    ]);
  });

  test('reads a failure with no message and no text', () => {
    const report = reportOf(
      madeUp(
        '<testcase name="t" file="a.spec.ts"><failure type="Error"/></testcase>',
        'a.spec.ts',
        {
          tests: 1,
          failures: 1,
          skipped: 0
        }
      )
    );

    expect(report.failed[0]).toMatchObject({ message: undefined, text: '', place: undefined });
  });
});

describe('readJunit, refusing what it does not know', () => {
  test('refuses the report of a name holding U+FFFE, which is not readable XML', () => {
    expect(problemOf(UNREADABLE)).toContain('the report is not readable XML');
    expect(problemOf(UNREADABLE)).toContain('U+FFFE');
  });

  test.each([
    { what: 'text that is not XML', text: 'hello' },
    { what: 'an empty text', text: '' },
    { what: 'a report cut short', text: ASSERTIONS.slice(0, ASSERTIONS.length - 40) }
  ])('refuses $what', ({ text }) => {
    expect(problemOf(text)).toContain('the report is not readable XML');
  });

  test('refuses a root that is not testsuites', () => {
    expect(problemOf('<testsuite name="x" file="x"/>')).toBe(
      'the root is <testsuite>, not <testsuites>'
    );
  });

  test('refuses a root without its counts', () => {
    expect(problemOf('<testsuites name="x"/>')).toBe(
      "<testsuites> has no whole number in 'tests': undefined"
    );
  });

  test('refuses a suite without a file', () => {
    expect(
      problemOf(
        '<testsuites tests="0" failures="0" skipped="0"><testsuite name="a.spec.ts"/></testsuites>'
      )
    ).toBe("a <testsuite> has no 'file'");
  });

  test('refuses an element it does not expect, in the root, a suite and a case', () => {
    const counts = 'tests="1" failures="0" skipped="0"';

    expect(problemOf(`<testsuites ${counts}><properties/></testsuites>`)).toBe(
      '<testsuites> holds <properties>, which the reader does not know'
    );
    expect(problemOf(madeUp('<system-out/>'))).toBe(
      '<testsuite> holds <system-out>, which the reader does not know'
    );
    expect(problemOf(madeUp('<testcase name="t" file="a.spec.ts"><system-out/></testcase>'))).toBe(
      '<testcase> holds <system-out>, which the reader does not know'
    );
  });

  test("refuses properties anywhere but first in a file's suite, and any but a named value", () => {
    const counts = { tests: 1, failures: 0, skipped: 0 };
    const property = '<property name="commit" value="abc" />';
    const testcase = '<testcase name="t" file="a.spec.ts"/>';

    expect(
      problemOf(
        madeUp(
          `<testsuite name="d" file="a.spec.ts"><properties>${property}</properties>${testcase}</testsuite>`
        )
      )
    ).toBe('<testsuite> holds <properties>, which the reader does not know');
    expect(problemOf(madeUp(`${testcase}<properties>${property}</properties>`))).toBe(
      'the suite of a.spec.ts holds <properties> after its tests'
    );
    expect(problemOf(madeUp(`<properties>${property}</properties><properties/>${testcase}`))).toBe(
      'the suite of a.spec.ts holds <properties> after its tests'
    );
    expect(problemOf(madeUp(`<properties><other/></properties>${testcase}`))).toBe(
      '<properties> holds <other>, which the reader does not know'
    );
    expect(problemOf(madeUp(`<properties><property value="abc"/></properties>${testcase}`))).toBe(
      "a <property> has no 'name'"
    );
    expect(problemOf(madeUp(`<properties><property name="ci"/></properties>${testcase}`))).toBe(
      "a <property> has no 'value'"
    );
    expect(
      problemOf(
        madeUp(`<properties><property name="ci" value="x">y</property></properties>${testcase}`)
      )
    ).toBe('<property> holds text it should not: "y"');
    expect(reportOf(madeUp(`<properties>${property}</properties>${testcase}`)).counts).toEqual(
      counts
    );
  });

  test('refuses a comment and text it does not expect', () => {
    expect(problemOf(madeUp('<!-- a note -->'))).toBe(
      '<testsuite> holds a comment or an instruction, which the reader does not know'
    );
    expect(problemOf(madeUp('stray'))).toBe('<testsuite> holds text it should not: "stray"');
  });

  test('refuses a case without a name, or without a file', () => {
    expect(problemOf(madeUp('<testcase file="a.spec.ts"/>'))).toBe("a <testcase> has no 'name'");
    expect(problemOf(madeUp('<testcase name="t" file=""/>'))).toBe("a <testcase> has no 'file'");
    expect(problemOf(madeUp('<testcase name="t"/>'))).toBe("a <testcase> has no 'file'");
  });

  test("refuses a case under another file's suite", () => {
    expect(problemOf(madeUp('<testcase name="t" file="b.spec.ts"/>'))).toBe(
      "the test 't' names the file b.spec.ts under the suite of a.spec.ts"
    );
  });

  test("refuses a describe naming another file's", () => {
    expect(
      problemOf(
        madeUp(
          '<testsuite name="d" file="b.spec.ts"><testcase name="t" file="a.spec.ts"/></testsuite>'
        )
      )
    ).toBe('a describe names the file b.spec.ts under the suite of a.spec.ts');
  });

  test('refuses a line that is no number', () => {
    expect(problemOf(madeUp('<testcase name="t" file="a.spec.ts" line="x"/>'))).toBe(
      'the test \'t\' has a line that is no number: "x"'
    );
  });

  test('refuses more than one failure in a case', () => {
    const failure = '<failure type="Error" message="m">Error: m</failure>';

    expect(
      problemOf(
        madeUp(`<testcase name="t" file="a.spec.ts">${failure}${failure}</testcase>`, 'a.spec.ts', {
          tests: 1,
          failures: 2,
          skipped: 0
        })
      )
    ).toBe("the test 't' has 2 results (failure, failure), one is all the reader knows");
  });

  test('refuses a case that failed and was skipped', () => {
    expect(
      problemOf(
        madeUp(
          '<testcase name="t" file="a.spec.ts"><failure type="Error"/><skipped/></testcase>',
          'a.spec.ts',
          { tests: 1, failures: 1, skipped: 1 }
        )
      )
    ).toBe("the test 't' has 2 results (failure, skipped), one is all the reader knows");
  });

  test('refuses a failure without a type, and a failure that holds an element', () => {
    expect(
      problemOf(madeUp('<testcase name="t" file="a.spec.ts"><failure message="m"/></testcase>'))
    ).toBe("a <failure> has no 'type'");
    expect(
      problemOf(
        madeUp(
          '<testcase name="t" file="a.spec.ts"><failure type="Error"><b/></failure></testcase>'
        )
      )
    ).toBe('a <failure> holds more than its text');
  });

  test('refuses two suites for one file', () => {
    expect(
      problemOf(`<testsuites tests="0" failures="0" skipped="0">
        <testsuite name="a.spec.ts" file="a.spec.ts"/>
        <testsuite name="a.spec.ts" file="./a.spec.ts"/>
      </testsuites>`)
    ).toBe('the report holds two suites for a.spec.ts');
  });

  test.each([
    {
      kind: 'tests',
      text: ASSERTIONS.replace(
        '<testsuites name="bun test" tests="13"',
        '<testsuites name="bun test" tests="14"'
      ),
      stated: 14,
      counted: 13
    },
    {
      kind: 'failures',
      text: ASSERTIONS.replace(
        'assertions="5" failures="10" skipped="2" time="0.104679"',
        'assertions="5" failures="9" skipped="2" time="0.104679"'
      ),
      stated: 9,
      counted: 10
    },
    {
      kind: 'skipped',
      text: ASSERTIONS.replace('skipped="2" time="0.104679"', 'skipped="3" time="0.104679"'),
      stated: 3,
      counted: 2
    }
  ])(
    'refuses a root that states $stated $kind where the cases make $counted',
    ({ kind, text, stated, counted }) => {
      expect(problemOf(text)).toBe(
        `the root states ${stated} ${kind}, and the reader counts ${counted}`
      );
    }
  );
});

describe('placeOf', () => {
  test.each([
    { text: 'Error: x\n      at a.spec.ts:3:7\n', file: 'a.spec.ts', line: 3, column: 7 },
    {
      text: 'Error: x\n      at boom (src/h.ts:12:34)\n      at a.spec.ts:1:1\n',
      file: 'src/h.ts',
      line: 12,
      column: 34
    },
    {
      text: 'Error: x\n      at async run (C:\\proj\\h.ts:5:6)\n',
      file: 'C:\\proj\\h.ts',
      line: 5,
      column: 6
    }
  ])('reads the first frame of $text', ({ text, file, line, column }) => {
    expect(placeOf(text)).toEqual({ file, line, column });
  });

  test.each([
    { why: 'no frame', text: 'Error: x\n' },
    { why: 'an empty text', text: '' },
    { why: 'a frame with no position', text: 'Error: x\n      at <anonymous>\n' },
    { why: 'a line that is not indented as a frame is', text: 'Error: x\n  at a.spec.ts:3:7\n' }
  ])('finds none in $why', ({ text }) => {
    expect(placeOf(text)).toBeUndefined();
  });
});
