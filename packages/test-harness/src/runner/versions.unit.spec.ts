// What the test script decides about PostgreSQL majors and lanes from facts: which majors a run
// takes (a whole run, a path, a test name pattern, the variable's values, a wrong one), which lane it
// takes (BFLOO_TEST_LANE, a wrong one, and what a part with nothing to run says), whether a file's
// text declares a suite for every major, the passes and the files each runs, the count of files,
// the flags of a pass (a version's test name pattern, joined to the person's), and the words of the
// lines the script prints

import { describe, expect, test } from 'bun:test';

import type { PostgresMajor } from '../harness-env.ts';
import {
  countFiles,
  everyInContainerLaneProblem,
  everyOutsideProblem,
  flagsOfPass,
  holdsEverySuite,
  laneOf,
  nothingToRunNote,
  planPasses,
  primaryOnlyNote,
  versionsOf,
  waitingReport
} from './versions.ts';

// The helper's name, written in two pieces: the test script reads a spec file's text loosely, so a
// spec that held it and the option's text whole would be given a pass on every major
const HELPER = 'describe' + 'Postgres';

// The option that declares a suite for every major, written in two pieces for the same reason
const EVERY = "versions: 'ev" + "ery'";

// The four majors, as a whole run takes them
const ALL: PostgresMajor[] = [15, 16, 17, 18];

describe('versionsOf', () => {
  test('takes all four majors for a whole run, given no path and no test name pattern', () => {
    expect(versionsOf(undefined, [], ['--bail', '--timeout', '5000'])).toEqual({
      majors: ALL,
      defaulted: false
    });
  });

  test.each([
    { given: 'a path filter', filters: ['src/config'], flags: [] },
    { given: 'a path that names one file', filters: ['./src/a.unit.spec.ts'], flags: [] },
    { given: '-t', filters: [], flags: ['-t', 'reads'] },
    { given: '--test-name-pattern', filters: [], flags: ['--test-name-pattern', 'reads'] },
    { given: '--test-name-pattern=', filters: [], flags: ['--test-name-pattern=reads'] },
    { given: 'a path and -t', filters: ['src/config'], flags: ['-t', 'reads'] }
  ])('takes the primary major only for a run given $given, and says it defaulted', (run) => {
    expect(versionsOf(undefined, run.filters, run.flags)).toEqual({
      majors: [16],
      defaulted: true
    });
  });

  test.each([
    { value: 'all', majors: ALL },
    { value: '15', majors: [15] },
    { value: '16', majors: [16] },
    { value: '17', majors: [17] },
    { value: '18', majors: [18] }
  ])('takes $majors for the variable $value, with no say of its own', ({ value, majors }) => {
    expect(versionsOf(value, [], [])).toEqual({ majors, defaulted: false });
  });

  test.each([
    { given: 'a path filter', filters: ['src/config'], flags: [] },
    { given: '-t', filters: [], flags: ['-t', 'reads'] }
  ])('lets the variable override a run given $given', ({ filters, flags }) => {
    expect(versionsOf('all', filters, flags)).toEqual({ majors: ALL, defaulted: false });
    expect(versionsOf('18', filters, flags)).toEqual({ majors: [18], defaulted: false });
  });

  test('reads an empty variable as unset: a whole run takes the four, a run given a path takes 16', () => {
    expect(versionsOf('', [], [])).toEqual({ majors: ALL, defaulted: false });
    expect(versionsOf('', ['src/config'], [])).toEqual({ majors: [16], defaulted: true });
    expect(versionsOf('', [], ['-t', 'reads'])).toEqual({ majors: [16], defaulted: true });
  });

  test.each([
    { value: '14' },
    { value: '19' },
    { value: '016' },
    { value: '17.0' },
    { value: '15,16' },
    { value: 'ALL' },
    { value: 'every' },
    { value: ' 17' }
  ])('refuses the value $value, naming the values it takes', ({ value }) => {
    expect(versionsOf(value, [], [])).toEqual({
      problem: `BFLOO_TEST_POSTGRES_VERSIONS must be all, 15, 16, 17, 18: it holds ${JSON.stringify(value)}.`
    });
  });
});

// The pattern a pass on 17 adds for its version
const VERSION_17 = String.raw`\(PostgreSQL 17\)`;

// The pattern that joins the version's to the person's `x`
const JOINED_17 = String.raw`^(?=[\s\S]*\(PostgreSQL 17\))(?=[\s\S]*?(?:x))`;

describe('flagsOfPass', () => {
  test('gives a pass on another major the pattern for its version when the person gave none', () => {
    expect(flagsOfPass([], 17)).toEqual([`--test-name-pattern=${VERSION_17}`]);
    expect(flagsOfPass(['--bail'], 15)).toEqual([
      '--bail',
      String.raw`--test-name-pattern=\(PostgreSQL 15\)`
    ]);
  });

  test.each([
    { given: '-t x', flags: ['-t', 'x'], expected: ['-t', JOINED_17] },
    { given: '-t=x', flags: ['-t=x'], expected: [`-t=${JOINED_17}`] },
    {
      given: '--test-name-pattern x',
      flags: ['--test-name-pattern', 'x'],
      expected: ['--test-name-pattern', JOINED_17]
    },
    {
      given: '--test-name-pattern=x',
      flags: ['--test-name-pattern=x'],
      expected: [`--test-name-pattern=${JOINED_17}`]
    },
    {
      given: '-t x among other flags',
      flags: ['--bail', '-t', 'x', '--timeout', '5'],
      expected: ['--bail', '-t', JOINED_17, '--timeout', '5']
    }
  ])('replaces the pattern the person gave ($given) with one that needs both, never two', (run) => {
    expect(flagsOfPass(run.flags, 17)).toEqual([...run.expected]);
  });

  test.each([
    { flags: [] },
    { flags: ['-t', 'x'] },
    { flags: ['-t=x'] },
    { flags: ['--test-name-pattern', 'x'] },
    { flags: ['--test-name-pattern=x', '--bail'] }
  ])('leaves the primary pass the flags $flags as given', ({ flags }) => {
    expect(flagsOfPass(flags, 16)).toEqual([...flags]);
  });

  test('builds a pattern Bun reads as a regular expression that matches the version and the pattern', () => {
    const joined = new RegExp(JOINED_17);

    expect(joined.test('the run server (PostgreSQL 17) reads x')).toBe(true);
    expect(joined.test('the run server (PostgreSQL 17) reads y')).toBe(false);
    expect(joined.test('the run server (PostgreSQL 16) reads x')).toBe(false);
  });

  test("keeps an alternation of the person's inside its group, so each side needs the version", () => {
    const joined = new RegExp(flagsOfPass(['-t', 'a|b'], 17)[1] ?? '');

    expect(joined.test('x (PostgreSQL 17) a')).toBe(true);
    expect(joined.test('x (PostgreSQL 17) b')).toBe(true);
    expect(joined.test('x a')).toBe(false);
    expect(joined.test('x b')).toBe(false);
  });

  test("keeps the person's ^ at the start of the test's full name, the suite's title", () => {
    const joined = new RegExp(flagsOfPass(['-t', '^readSnapshot'], 17)[1] ?? '');

    expect(joined.test('readSnapshot s (PostgreSQL 17)')).toBe(true);
    expect(joined.test('x readSnapshot (PostgreSQL 17)')).toBe(false);
  });
});

describe('primaryOnlyNote', () => {
  test('says in one line that the run took the primary major, and how to take the four', () => {
    expect(primaryOnlyNote()).toBe(
      'PostgreSQL 16 only, as the run is given a path or -t: BFLOO_TEST_POSTGRES_VERSIONS=all for the four.'
    );
  });
});

describe('holdsEverySuite', () => {
  test.each([
    { form: 'single quotes', text: `${HELPER}('a', () => {}, { ${EVERY} });` },
    { form: 'double quotes', text: `${HELPER}("a", () => {}, { versions: "every" });` },
    { form: 'a backtick', text: `${HELPER}('a', () => {}, { versions: \`every\` });` },
    { form: 'spaces around the colon', text: `${HELPER}('a', fn, { versions  :\n 'every' });` },
    { form: 'no space after the colon', text: `${HELPER}('a', fn, {versions:'every'});` },
    { form: 'a suite that waits', text: `${HELPER}('a', fn, { ${EVERY}, waits: 'TODO(x): y' });` },
    { form: 'the option in a comment, as the scan is loose', text: `// ${HELPER} ${EVERY}` }
  ])('finds a suite for every major written with $form', ({ text }) => {
    expect(holdsEverySuite(text)).toBe(true);
  });

  test.each([
    { form: 'a suite with no option', text: `${HELPER}('a', () => {});` },
    { form: 'a suite that needs TLS only', text: `${HELPER}('a', () => {}, { tls: true });` },
    { form: 'another value for the option', text: `${HELPER}('a', fn, { versions: 'some' });` },
    { form: 'the option but no helper', text: `other('a', fn, { ${EVERY} });` },
    { form: 'a file with nothing', text: '' }
  ])('finds none in $form', ({ text }) => {
    expect(holdsEverySuite(text)).toBe(false);
  });
});

describe('planPasses', () => {
  // The files of a package: three in the quick lane, one in the container lane
  const selected = {
    quick: ['src/a.unit.spec.ts', 'src/b.integration.spec.ts', 'src/c.integration.spec.ts'],
    container: ['src/d.docker.spec.ts']
  };

  // What a pass over another major runs when only that file holds a suite for every major
  const onlyB = { quick: ['src/b.integration.spec.ts'], container: [] };

  test('gives the primary pass every file, first, and each other major a pass over the files with such a suite', () => {
    expect(planPasses(ALL, selected, ['src/b.integration.spec.ts'], 'both')).toEqual([
      { major: 16, files: selected },
      { major: 15, files: onlyB },
      { major: 17, files: onlyB },
      { major: 18, files: onlyB }
    ]);
  });

  test('leaves out the passes with no file, so a run with no such suite has the primary pass alone', () => {
    expect(planPasses(ALL, selected, [], 'both')).toEqual([{ major: 16, files: selected }]);
  });

  test('never gives another major the container lane, even when a docker spec holds such a suite', () => {
    expect(
      planPasses([17], selected, ['src/d.docker.spec.ts', 'src/c.integration.spec.ts'], 'both')
    ).toEqual([{ major: 17, files: { quick: ['src/c.integration.spec.ts'], container: [] } }]);
  });

  test('takes only the files with such a suite for a run without the primary major', () => {
    expect(
      planPasses([18], selected, ['src/b.integration.spec.ts', 'src/c.integration.spec.ts'], 'both')
    ).toEqual([
      {
        major: 18,
        files: { quick: ['src/b.integration.spec.ts', 'src/c.integration.spec.ts'], container: [] }
      }
    ]);
  });

  test('plans nothing for a run without the primary major and no such suite', () => {
    expect(planPasses([15], selected, [], 'both')).toEqual([]);
  });

  test('runs a file the filters left out nowhere, though it holds such a suite', () => {
    const filtered = { quick: ['src/a.unit.spec.ts'], container: [] };

    expect(planPasses(ALL, filtered, ['src/b.integration.spec.ts'], 'both')).toEqual([
      { major: 16, files: filtered }
    ]);
  });

  test('takes the quick lane alone: no pass holds a container file, whatever the majors', () => {
    const every = ['src/b.integration.spec.ts', 'src/d.docker.spec.ts'];
    const quickOnly = { quick: selected.quick, container: [] };

    expect(planPasses(ALL, selected, every, 'quick')).toEqual([
      { major: 16, files: quickOnly },
      { major: 15, files: onlyB },
      { major: 17, files: onlyB },
      { major: 18, files: onlyB }
    ]);
    expect(planPasses([16], selected, [], 'quick')).toEqual([{ major: 16, files: quickOnly }]);
  });

  test('takes the container lane alone: the primary pass has no quick file, the others no pass', () => {
    expect(planPasses(ALL, selected, ['src/b.integration.spec.ts'], 'container')).toEqual([
      { major: 16, files: { quick: [], container: selected.container } }
    ]);
    expect(planPasses([16], selected, [], 'container')).toEqual([
      { major: 16, files: { quick: [], container: selected.container } }
    ]);
  });

  test('plans nothing for the container lane on a major other than the primary', () => {
    expect(planPasses([15], selected, ['src/b.integration.spec.ts'], 'container')).toEqual([]);
  });

  test('plans nothing for a lane that has no file, even for the primary major', () => {
    const quickFiles = { quick: selected.quick, container: [] };
    const containerFiles = { quick: [], container: selected.container };

    expect(planPasses(ALL, quickFiles, [], 'container')).toEqual([]);
    expect(planPasses(ALL, containerFiles, [], 'quick')).toEqual([]);
  });
});

describe('laneOf', () => {
  test.each([{ value: undefined }, { value: '' }])(
    'takes both lanes when the variable is $value',
    ({ value }) => {
      expect(laneOf(value)).toEqual({ lane: 'both' });
    }
  );

  test.each([{ value: 'quick' as const }, { value: 'container' as const }])(
    'takes the lane the variable names: $value',
    ({ value }) => {
      expect(laneOf(value)).toEqual({ lane: value });
    }
  );

  // `both` is what a run with no say takes, never a value a person writes
  test.each([
    { value: 'Quick' },
    { value: 'QUICK' },
    { value: 'both' },
    { value: 'all' },
    { value: 'docker' },
    { value: 'quick,container' },
    { value: ' quick' }
  ])(
    'refuses the value $value, which is read as written, naming the values it takes',
    ({ value }) => {
      expect(laneOf(value)).toEqual({
        problem: `BFLOO_TEST_LANE must be quick or container: it holds ${JSON.stringify(value)}.`
      });
    }
  );
});

describe('nothingToRunNote', () => {
  test('says no spec file runs in the lane, when the run takes the primary major and one lane', () => {
    expect(nothingToRunNote(ALL, 'container')).toBe(
      'Nothing to run here: no spec file runs in the container lane (BFLOO_TEST_LANE=container).'
    );
    expect(nothingToRunNote([16], 'quick')).toBe(
      'Nothing to run here: no spec file runs in the quick lane (BFLOO_TEST_LANE=quick).'
    );
  });

  test('says only the primary major runs the container lane, for another major and that lane', () => {
    expect(nothingToRunNote([15], 'container')).toBe(
      'Nothing to run here: only PostgreSQL 16 runs the container lane, and the run takes PostgreSQL 15 (BFLOO_TEST_LANE=container, BFLOO_TEST_POSTGRES_VERSIONS).'
    );
  });

  test.each([{ lane: 'both' as const }, { lane: 'quick' as const }])(
    'says no spec file holds a suite for every major, for another major and the lane $lane',
    ({ lane }) => {
      expect(nothingToRunNote([17, 18], lane)).toBe(
        'No spec file holds a suite for every PostgreSQL major, so PostgreSQL 17, 18 has nothing to run here.'
      );
    }
  );
});

describe('countFiles', () => {
  test('counts a file once for each pass it is in, both lanes of the primary pass', () => {
    const passes = planPasses(
      ALL,
      {
        quick: ['src/a.unit.spec.ts', 'src/b.integration.spec.ts'],
        container: ['src/c.docker.spec.ts']
      },
      ['src/b.integration.spec.ts'],
      'both'
    );

    expect(countFiles(passes)).toBe(3 + 3);
  });

  test('counts a part: the files of one lane, in the passes that take it', () => {
    const selected = {
      quick: ['src/a.unit.spec.ts', 'src/b.integration.spec.ts'],
      container: ['src/c.docker.spec.ts']
    };
    const every = ['src/b.integration.spec.ts'];

    expect(countFiles(planPasses(ALL, selected, every, 'quick'))).toBe(2 + 3);
    expect(countFiles(planPasses(ALL, selected, every, 'container'))).toBe(1);
    expect(countFiles(planPasses([15], selected, every, 'container'))).toBe(0);
  });

  test('counts nothing for no pass', () => {
    expect(countFiles([])).toBe(0);
  });
});

describe('everyOutsideProblem', () => {
  test('says a suite for every major is declared in its spec file, naming the files it was found in', () => {
    expect(everyOutsideProblem(['src/test/a.fixtures.ts', 'src/test/b.ts'])).toBe(
      "A suite for every PostgreSQL major is declared in its spec file, not in src/test/a.fixtures.ts, src/test/b.ts: the test script finds the files for the other majors' passes by their spec files."
    );
  });
});

describe('everyInContainerLaneProblem', () => {
  test('says only the quick lane runs on the other majors, naming the files it was found in', () => {
    expect(everyInContainerLaneProblem(['src/a.docker.spec.ts', 'src/b.docker.spec.ts'])).toBe(
      'A suite for every PostgreSQL major cannot be declared in a *.docker.spec.ts file: only the quick lane runs on the other majors: src/a.docker.spec.ts, src/b.docker.spec.ts'
    );
  });
});

describe('waitingReport', () => {
  test('lists each waiting suite once, with its TODO, under a heading', () => {
    const line = 'src/a.integration.spec.ts > read: TODO(postgres-versions): the CLI refuses 17';

    expect(waitingReport([line, line, line])).toBe(
      `1 PostgreSQL suite waits to run on every major (they run on PostgreSQL 16 only):\n  ${line}`
    );
  });

  test('counts several, in the order first logged', () => {
    const first = 'src/b.integration.spec.ts > two: TODO(x): later';
    const second = 'src/a.integration.spec.ts > one: TODO(y): sooner';

    expect(waitingReport([first, second, first, second])).toBe(
      `2 PostgreSQL suites wait to run on every major (they run on PostgreSQL 16 only):\n  ${first}\n  ${second}`
    );
  });
});
