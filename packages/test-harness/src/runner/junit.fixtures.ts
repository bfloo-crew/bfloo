// Test only: reports Bun 1.4.4 wrote with `--reporter=junit`, one for each case the reader of
// runner/junit.ts has to know, for its spec (runner/junit.unit.spec.ts). Each was written by a real
// `bun test --isolate --timeout=2000` over a few one-test specs with `expect.hasAssertions()` before
// each test (as of 2026-11-28, Bun 1.4.4; the CI job's report on 2026-12-01); only the machine's
// name was made neutral (`host`), and, in the CI job's report, GitHub's variables

/**
 * The report of one file with every kind of failed test in it, and a passing, a skipped and a todo
 * test: a `toBe` and a `toEqual` failure, a thrown `Error`, a thrown string and a thrown object
 * (which has no `message`), an error from a helper's file, a test that ran no `expect`, a timeout,
 * a test in nested describes, and a name holding every character XML escapes. Its root says 13
 * tests, 10 failures and 2 skipped.
 */
export const ASSERTIONS = `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="bun test" tests="13" assertions="5" failures="10" skipped="2" time="0.104679">
  <testsuite name="assert.spec.ts" file="assert.spec.ts" tests="13" assertions="5" failures="10" skipped="2" time="0.102316" hostname="host">
    <testcase name="passes" classname="" time="0.000017" file="assert.spec.ts" line="5" assertions="1" />
    <testcase name="toBe fails" classname="" time="0.000087" file="assert.spec.ts" line="9" assertions="1">
      <failure type="AssertionError" message="expect(received).toBe(expected)&#10;&#10;Expected: 2&#10;Received: 1&#10;">AssertionError: expect(received).toBe(expected)&#10;&#10;Expected: 2&#10;Received: 1&#10;&#10;      at assert.spec.ts:10:13&#10;</failure>
    </testcase>
    <testcase name="toEqual fails" classname="" time="0.000095" file="assert.spec.ts" line="13" assertions="1">
      <failure type="AssertionError" message="expect(received).toEqual(expected)&#10;&#10;  {&#10;    &quot;a&quot;: 1,&#10;    &quot;b&quot;: [&#10;      1,&#10;      2,&#10;-     4,&#10;+     3,&#10;    ],&#10;  }&#10;&#10;- Expected  - 1&#10;+ Received  + 1&#10;">AssertionError: expect(received).toEqual(expected)&#10;&#10;  {&#10;    &quot;a&quot;: 1,&#10;    &quot;b&quot;: [&#10;      1,&#10;      2,&#10;-     4,&#10;+     3,&#10;    ],&#10;  }&#10;&#10;- Expected  - 1&#10;+ Received  + 1&#10;&#10;      at assert.spec.ts:14:34&#10;</failure>
    </testcase>
    <testcase name="thrown Error" classname="" time="0.000034" file="assert.spec.ts" line="17" assertions="0">
      <failure type="Error" message="custom message&#10;second line">Error: custom message&#10;second line&#10;      at assert.spec.ts:18:48&#10;</failure>
    </testcase>
    <testcase name="thrown string" classname="" time="0.000025" file="assert.spec.ts" line="21" assertions="0">
      <failure type="Error" message="a string">a string&#10;      at assert.spec.ts:22:9&#10;</failure>
    </testcase>
    <testcase name="thrown object" classname="" time="0.000028" file="assert.spec.ts" line="25" assertions="0">
      <failure type="Error">error&#10;      at assert.spec.ts:26:19&#10;</failure>
    </testcase>
    <testcase name="helper frame" classname="" time="0.000032" file="assert.spec.ts" line="29" assertions="0">
      <failure type="Error" message="from helper">Error: from helper&#10;      at boom (helper.ts:2:32)&#10;      at assert.spec.ts:30:3&#10;</failure>
    </testcase>
    <testcase name="no expect" classname="" time="0.000002" file="assert.spec.ts" line="33" assertions="0">
      <failure message="Expected to have assertions, but none were run" type="AssertionError"/>
    </testcase>
    <testcase name="timeout" classname="" time="0.100431" file="assert.spec.ts" line="36" assertions="0">
      <failure type="TimeoutError" message="test timed out" />
    </testcase>
    <testsuite name="outer" file="assert.spec.ts" line="44" tests="1" assertions="1" failures="1" skipped="0" time="0" hostname="host">
      <testsuite name="inner" file="assert.spec.ts" line="45" tests="1" assertions="1" failures="1" skipped="0" time="0" hostname="host">
        <testcase name="nested fails" classname="inner &gt; outer" time="0.000245" file="assert.spec.ts" line="46" assertions="1">
          <failure type="AssertionError" message="expect(received).toBe(expected)&#10;&#10;Expected: 2&#10;Received: 1&#10;">AssertionError: expect(received).toBe(expected)&#10;&#10;Expected: 2&#10;Received: 1&#10;&#10;      at assert.spec.ts:47:17&#10;</failure>
        </testcase>
      </testsuite>
    </testsuite>
    <testcase name="entities &quot;dq&quot; &apos;sq&apos; &lt;tag&gt; &amp; amp" classname="" time="0.000082" file="assert.spec.ts" line="52" assertions="1">
      <failure type="AssertionError" message="expect(received).toBe(expected)&#10;&#10;Expected: &quot;&quot;x&quot;&quot;&#10;Received: &quot;&lt;&amp;&gt;&quot;&#10;">AssertionError: expect(received).toBe(expected)&#10;&#10;Expected: &quot;&quot;x&quot;&quot;&#10;Received: &quot;&lt;&amp;&gt;&quot;&#10;&#10;      at assert.spec.ts:53:17&#10;</failure>
    </testcase>
    <testcase name="skipped" classname="" time="0" file="assert.spec.ts" line="56" assertions="0">
      <skipped />
    </testcase>
    <testcase name="todo" classname="" time="0" file="assert.spec.ts" line="60" assertions="0">
      <skipped message="TODO" />
    </testcase>
  </testsuite>
</testsuites>
`;

/**
 * The report of a run whose test name pattern (`-t fails`) matched some of {@link ASSERTIONS}'s
 * tests: those it did not match are still there, each `skipped`, so the root counts 13 tests, 3
 * failures and 10 skipped.
 */
export const FILTERED = `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="bun test" tests="13" assertions="3" failures="3" skipped="10" time="0.002986">
  <testsuite name="assert.spec.ts" file="assert.spec.ts" tests="13" assertions="3" failures="3" skipped="10" time="0.001105" hostname="host">
    <testcase name="passes" classname="" time="0" file="assert.spec.ts" line="5" assertions="0">
      <skipped />
    </testcase>
    <testcase name="toBe fails" classname="" time="0.00009" file="assert.spec.ts" line="9" assertions="1">
      <failure type="AssertionError" message="expect(received).toBe(expected)&#10;&#10;Expected: 2&#10;Received: 1&#10;">AssertionError: expect(received).toBe(expected)&#10;&#10;Expected: 2&#10;Received: 1&#10;&#10;      at assert.spec.ts:10:13&#10;</failure>
    </testcase>
    <testcase name="toEqual fails" classname="" time="0.000096" file="assert.spec.ts" line="13" assertions="1">
      <failure type="AssertionError" message="expect(received).toEqual(expected)&#10;&#10;  {&#10;    &quot;a&quot;: 1,&#10;    &quot;b&quot;: [&#10;      1,&#10;      2,&#10;-     4,&#10;+     3,&#10;    ],&#10;  }&#10;&#10;- Expected  - 1&#10;+ Received  + 1&#10;">AssertionError: expect(received).toEqual(expected)&#10;&#10;  {&#10;    &quot;a&quot;: 1,&#10;    &quot;b&quot;: [&#10;      1,&#10;      2,&#10;-     4,&#10;+     3,&#10;    ],&#10;  }&#10;&#10;- Expected  - 1&#10;+ Received  + 1&#10;&#10;      at assert.spec.ts:14:34&#10;</failure>
    </testcase>
    <testcase name="thrown Error" classname="" time="0" file="assert.spec.ts" line="17" assertions="0">
      <skipped />
    </testcase>
    <testcase name="thrown string" classname="" time="0" file="assert.spec.ts" line="21" assertions="0">
      <skipped />
    </testcase>
    <testcase name="thrown object" classname="" time="0" file="assert.spec.ts" line="25" assertions="0">
      <skipped />
    </testcase>
    <testcase name="helper frame" classname="" time="0" file="assert.spec.ts" line="29" assertions="0">
      <skipped />
    </testcase>
    <testcase name="no expect" classname="" time="0" file="assert.spec.ts" line="33" assertions="0">
      <skipped />
    </testcase>
    <testcase name="timeout" classname="" time="0" file="assert.spec.ts" line="36" assertions="0">
      <skipped />
    </testcase>
    <testsuite name="outer" file="assert.spec.ts" line="44" tests="1" assertions="1" failures="1" skipped="0" time="0" hostname="host">
      <testsuite name="inner" file="assert.spec.ts" line="45" tests="1" assertions="1" failures="1" skipped="0" time="0" hostname="host">
        <testcase name="nested fails" classname="inner &gt; outer" time="0.00003" file="assert.spec.ts" line="46" assertions="1">
          <failure type="AssertionError" message="expect(received).toBe(expected)&#10;&#10;Expected: 2&#10;Received: 1&#10;">AssertionError: expect(received).toBe(expected)&#10;&#10;Expected: 2&#10;Received: 1&#10;&#10;      at assert.spec.ts:47:17&#10;</failure>
        </testcase>
      </testsuite>
    </testsuite>
    <testcase name="entities &quot;dq&quot; &apos;sq&apos; &lt;tag&gt; &amp; amp" classname="" time="0" file="assert.spec.ts" line="52" assertions="0">
      <skipped />
    </testcase>
    <testcase name="skipped" classname="" time="0" file="assert.spec.ts" line="56" assertions="0">
      <skipped />
    </testcase>
    <testcase name="todo" classname="" time="0" file="assert.spec.ts" line="60" assertions="0">
      <skipped />
    </testcase>
  </testsuite>
</testsuites>
`;

/**
 * The report of one file whose hooks fail: a `beforeEach` that throws (its test is there, failed),
 * an `afterEach` that throws, a `beforeAll` that throws (its test is gone, and one case named
 * `(unnamed)`, with no line, stands for it), and a test whose body and `afterEach` both throw (one
 * failure holding both errors). Its root says 4 tests and 4 failures.
 */
export const HOOKS = `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="bun test" tests="4" assertions="1" failures="4" skipped="0" time="0.004401">
  <testsuite name="hooks.spec.ts" file="hooks.spec.ts" tests="4" assertions="1" failures="4" skipped="0" time="0.001391" hostname="host">
    <testsuite name="beforeEach hook" file="hooks.spec.ts" line="3" tests="1" assertions="0" failures="1" skipped="0" time="0" hostname="host">
      <testcase name="t1" classname="beforeEach hook" time="0.000099" file="hooks.spec.ts" line="7" assertions="0">
        <failure type="Error" message="beforeEach boom">Error: beforeEach boom&#10;      at hooks.spec.ts:5:38&#10;</failure>
      </testcase>
    </testsuite>
    <testsuite name="afterEach hook" file="hooks.spec.ts" line="12" tests="1" assertions="1" failures="1" skipped="0" time="0" hostname="host">
      <testcase name="t1" classname="afterEach hook" time="0.000055" file="hooks.spec.ts" line="16" assertions="1">
        <failure type="Error" message="afterEach boom">Error: afterEach boom&#10;      at hooks.spec.ts:14:37&#10;</failure>
      </testcase>
    </testsuite>
    <testsuite name="beforeAll hook" file="hooks.spec.ts" line="21" tests="1" assertions="0" failures="1" skipped="0" time="0" hostname="host">
      <testcase name="(unnamed)" classname="beforeAll hook" time="0.000036" file="hooks.spec.ts" assertions="0">
        <failure type="Error" message="beforeAll boom">Error: beforeAll boom&#10;      at hooks.spec.ts:23:37&#10;</failure>
      </testcase>
    </testsuite>
    <testsuite name="body and afterEach" file="hooks.spec.ts" line="30" tests="1" assertions="0" failures="1" skipped="0" time="0" hostname="host">
      <testcase name="body fails" classname="body and afterEach" time="0.000064" file="hooks.spec.ts" line="34" assertions="0">
        <failure type="Error" message="body boom">Error: body boom&#10;      at hooks.spec.ts:35:32&#10;&#10;Error: afterEach boom&#10;      at hooks.spec.ts:32:37&#10;</failure>
      </testcase>
    </testsuite>
  </testsuite>
</testsuites>
`;

/**
 * The report of a file whose `afterAll` throws: its two tests passed, and an extra `(unnamed)` case
 * holds the error. Its root says 3 tests and 1 failure.
 */
export const AFTER_ALL = `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="bun test" tests="3" assertions="2" failures="1" skipped="0" time="0.003199">
  <testsuite name="afterall.spec.ts" file="afterall.spec.ts" tests="3" assertions="2" failures="1" skipped="0" time="0.000927" hostname="host">
    <testsuite name="S" file="afterall.spec.ts" line="2" tests="3" assertions="2" failures="1" skipped="0" time="0" hostname="host">
      <testcase name="t1" classname="S" time="0.000024" file="afterall.spec.ts" line="4" assertions="1" />
      <testcase name="t2" classname="S" time="0.000008" file="afterall.spec.ts" line="5" assertions="1" />
      <testcase name="(unnamed)" classname="S" time="0.00007" file="afterall.spec.ts" assertions="0">
        <failure type="Error" message="afterAll boom">Error: afterAll boom&#10;      at afterall.spec.ts:3:51&#10;</failure>
      </testcase>
    </testsuite>
  </testsuite>
</testsuites>
`;

/**
 * The report of a parallel run in which a test called `process.exit(7)`: the file's tests after it
 * are gone, and a case named `(worker crashed)`, with no line and no exit code, stands for the
 * crash; the other file is whole. Its root says 3 tests and 1 failure.
 */
export const CRASH = `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="bun test" tests="3" assertions="2" failures="1" skipped="0" time="0.016386">
  <testsuite name="crash.spec.ts" file="crash.spec.ts" tests="2" assertions="1" failures="1" skipped="0" time="0.002" hostname="host">
    <testcase name="before the crash" classname="" time="0.000038" file="crash.spec.ts" line="3" assertions="1" />
    <testcase name="(worker crashed)" classname="" time="0" file="crash.spec.ts" assertions="0">
      <failure type="Error" message="worker process crashed before reporting results" />
    </testcase>
  </testsuite>
  <testsuite name="ok.spec.ts" file="ok.spec.ts" tests="1" assertions="1" failures="0" skipped="0" time="0.001146" hostname="host">
    <testcase name="fine" classname="" time="0.000031" file="ok.spec.ts" line="3" assertions="1" />
  </testsuite>
</testsuites>
`;

/**
 * The report of a run where every test passed, in one file; a second file that registers no test
 * was part of the run, and is not in it. Its root says 1 test.
 */
export const PASSING = `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="bun test" tests="1" assertions="1" failures="0" skipped="0" time="0.002637">
  <testsuite name="ok.spec.ts" file="ok.spec.ts" tests="1" assertions="1" failures="0" skipped="0" time="0.000164" hostname="host">
    <testcase name="fine" classname="" time="0.000031" file="ok.spec.ts" line="3" assertions="1" />
  </testsuite>
</testsuites>
`;

/**
 * The report of a run in a CI job, two files, one with a failure in a describe: with GitHub's
 * variables set (`GITHUB_SHA`, which a job always has, and `GITHUB_RUN_ID`, `GITHUB_SERVER_URL` and
 * `GITHUB_REPOSITORY`), Bun opens each file's suite, and only a file's, with the job's address and
 * the commit as `<properties>`. Written with those variables made neutral (`owner/repo`, run 1, a
 * made-up commit). Its root says 3 tests and 1 failure.
 */
export const IN_CI = `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="bun test" tests="3" assertions="3" failures="1" skipped="0" time="0.005109">
  <testsuite name="first.spec.ts" file="first.spec.ts" tests="2" assertions="2" failures="1" skipped="0" time="0.000976" hostname="host">
    <properties>
      <property name="ci" value="https://github.com/owner/repo/actions/runs/1" />
      <property name="commit" value="0123456789abcdef0123456789abcdef01234567" />
    </properties>
    <testsuite name="outer" file="first.spec.ts" line="3" tests="2" assertions="2" failures="1" skipped="0" time="0" hostname="host">
      <testcase name="passes" classname="outer" time="0.000022" file="first.spec.ts" line="4" assertions="1" />
      <testcase name="fails" classname="outer" time="0.000097" file="first.spec.ts" line="5" assertions="1">
        <failure type="AssertionError" message="expect(received).toBe(expected)&#10;&#10;Expected: 2&#10;Received: 1&#10;">AssertionError: expect(received).toBe(expected)&#10;&#10;Expected: 2&#10;Received: 1&#10;&#10;      at first.spec.ts:5:35&#10;</failure>
      </testcase>
    </testsuite>
  </testsuite>
  <testsuite name="second.spec.ts" file="second.spec.ts" tests="1" assertions="1" failures="0" skipped="0" time="0.000112" hostname="host">
    <properties>
      <property name="ci" value="https://github.com/owner/repo/actions/runs/1" />
      <property name="commit" value="0123456789abcdef0123456789abcdef01234567" />
    </properties>
    <testcase name="passes" classname="" time="0.000007" file="second.spec.ts" line="3" assertions="1" />
  </testsuite>
</testsuites>
`;

/**
 * What Bun wrote for a test whose name holds a raw U+FFFE, a character XML does not allow: a report
 * the XML parser refuses, though Bun made it and exited 0.
 */
export const UNREADABLE = `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="bun test" tests="1" assertions="1" failures="0" skipped="0" time="0.00249">
  <testsuite name="fffe.spec.ts" file="fffe.spec.ts" tests="1" assertions="1" failures="0" skipped="0" time="0.000665" hostname="host">
    <testcase name="name with ￾ inside" classname="" time="0.000029" file="fffe.spec.ts" line="3" assertions="1" />
  </testsuite>
</testsuites>
`;
