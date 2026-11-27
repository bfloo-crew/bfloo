// Which suites `describePostgres` runs on the server it is given, by its major and its options, and
// what it logs: a suite for the primary major only, a suite for every major under a title that
// names its version, one that starts from a major, one that waits, options that can't go together,
// and a run with no server. Each case runs a throwaway spec with `bun test` and reads its JUnit
// report, on a server that is only described, never started: no test reaches it, so these need no
// Docker

import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { POSTGRES_MAJORS, versionPatternOf } from './harness-env.ts';
import { runProcess } from './process.ts';
import { HARNESS_FOLDER } from './runner/plan.ts';
import { tempFolder } from './temp-folder.ts';
import { project } from './test/project.fixtures.ts';

// The harness's entry, for the throwaway spec to import by its path
const HARNESS_INDEX = join(HARNESS_FOLDER, 'src', 'index.ts');

// The helper's name, written in two pieces: the test script reads a spec file's text loosely, so a
// spec that held it and the option's text whole would be given a pass on every major
const HELPER = 'describe' + 'Postgres';

// The option that declares a suite for every major, written in two pieces for the same reason
const EVERY = "versions: 'ev" + "ery'";

// The title of a failing suite for every major: its name and every major's suffix, so each pass's
// name pattern keeps it
const EVERY_TITLE = 'suite (PostgreSQL 15) (PostgreSQL 16) (PostgreSQL 17) (PostgreSQL 18)';

// A throwaway spec with one suite of one passing test, declared with the options given
const specWith = (options: string) =>
  "import { test } from 'bun:test';\n" +
  `import { ${HELPER} } from '${HARNESS_INDEX}';\n` +
  `${HELPER}('suite', () => { test('works', () => {}); }${options});\n`;

// What a suite's one test came to, by the suite's title as the report shows it
interface Case {
  title: string;
  outcome: 'ran' | 'skipped' | 'failed';
  said: string;
}

// The server a run described, as the test script describes one, of a major
const serverOf = (major: number) =>
  JSON.stringify({ host: '127.0.0.1', port: 1, user: 'postgres', password: 'unused', major });

// Reads text a JUnit report escapes
const unescaped = (text: string) =>
  text
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');

// Runs a spec as the test script would run it for a pass, with the environment given, and gives
// the cases the report holds and the logs' lines
async function runSpec(spec: string, env: Record<string, string>) {
  // 1. The spec in a project of its own, the logs beside it, `bun test` told to write a report
  const folder = project({ 'src/a.integration.spec.ts': spec });
  const skipLog = join(tempFolder(), 'skipped.txt');
  const waitingLog = join(tempFolder(), 'waiting.txt');
  await runProcess(
    [
      process.execPath,
      'test',
      '--no-env-file',
      '--reporter=junit',
      '--reporter-outfile=report.xml',
      './src/a.integration.spec.ts'
    ],
    {
      cwd: folder,
      env: {
        BFLOO_TEST_HARNESS: '1',
        BFLOO_TEST_SKIP_LOG: skipLog,
        BFLOO_TEST_WAITING_LOG: waitingLog,
        ...env
      },
      timeout: 15_000
    }
  );

  // 2. Each test case of the report read as its suite's title, its outcome and what it said
  const report = readFileSync(join(folder, 'report.xml'), 'utf8');
  const cases: Case[] = [
    ...report.matchAll(
      /<testcase name="[^"]*" classname="([^"]*)"[^>]*?(?:\/>|>(.*?)<\/testcase>)/gs
    )
  ].map(([, title = '', inside = '']) => ({
    title: unescaped(title),
    outcome: inside.includes('<skipped')
      ? 'skipped'
      : inside.includes('<failure')
        ? 'failed'
        : 'ran',
    said: unescaped(/message="([^"]*)"/.exec(inside)?.[1] ?? '')
  }));

  // 3. What each log holds, one line each, none when it was never written
  const lines = (log: string) =>
    existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
  return { cases, skipped: lines(skipLog), waiting: lines(waitingLog) };
}

describe('describePostgres, given the server of a major', () => {
  test.each([
    { major: 16, outcome: 'ran' },
    { major: 15, outcome: 'skipped' },
    { major: 17, outcome: 'skipped' },
    { major: 18, outcome: 'skipped' }
  ] as const)(
    'runs a plain suite on the primary major only: on $major it $outcome, under its own title, logged nowhere',
    async ({ major, outcome }) => {
      const run = await runSpec(specWith(''), { BFLOO_TEST_POSTGRES: serverOf(major) });

      expect(run).toEqual({
        cases: [{ title: 'suite', outcome, said: '' }],
        skipped: [],
        waiting: []
      });
    }
  );

  test.each([{ major: 15 }, { major: 16 }, { major: 17 }, { major: 18 }])(
    'runs a suite for every major on $major, under a title that ends with its version',
    async ({ major }) => {
      const run = await runSpec(specWith(`, { ${EVERY} }`), {
        BFLOO_TEST_POSTGRES: serverOf(major)
      });

      expect(run).toEqual({
        cases: [{ title: `suite (PostgreSQL ${major})`, outcome: 'ran', said: '' }],
        skipped: [],
        waiting: []
      });
    }
  );

  test.each([
    { major: 16, outcome: 'ran', waiting: [] },
    {
      major: 15,
      outcome: 'skipped',
      waiting: ['src/a.integration.spec.ts > suite: TODO(postgres-versions): the CLI refuses it']
    },
    {
      major: 18,
      outcome: 'skipped',
      waiting: ['src/a.integration.spec.ts > suite: TODO(postgres-versions): the CLI refuses it']
    }
  ] as const)(
    'runs a suite that waits on the primary major only: on $major it $outcome, logged as waiting when skipped',
    async ({ major, outcome, waiting }) => {
      const run = await runSpec(
        specWith(`, { ${EVERY}, waits: 'TODO(postgres-versions): the CLI refuses it' }`),
        { BFLOO_TEST_POSTGRES: serverOf(major) }
      );

      expect(run).toEqual({
        cases: [{ title: `suite (PostgreSQL ${major})`, outcome, said: '' }],
        skipped: [],
        waiting: [...waiting]
      });
    }
  );

  test.each([
    { major: 15, outcome: 'skipped' },
    { major: 16, outcome: 'skipped' },
    { major: 17, outcome: 'skipped' },
    { major: 18, outcome: 'ran' }
  ] as const)(
    'runs a suite from 18 on 18 only: on $major it $outcome, under a title that ends with its version, logged nowhere',
    async ({ major, outcome }) => {
      const run = await runSpec(specWith(`, { ${EVERY}, from: 18 }`), {
        BFLOO_TEST_POSTGRES: serverOf(major)
      });

      expect(run).toEqual({
        cases: [{ title: `suite (PostgreSQL ${major})`, outcome, said: '' }],
        skipped: [],
        waiting: []
      });
    }
  );

  test.each([
    { major: 15, outcome: 'skipped' },
    { major: 16, outcome: 'ran' },
    { major: 17, outcome: 'ran' },
    { major: 18, outcome: 'ran' }
  ] as const)(
    'runs a suite from 16 on 16 and later: on $major it $outcome',
    async ({ major, outcome }) => {
      const run = await runSpec(specWith(`, { ${EVERY}, from: 16 }`), {
        BFLOO_TEST_POSTGRES: serverOf(major)
      });

      expect(run.cases).toEqual([{ title: `suite (PostgreSQL ${major})`, outcome, said: '' }]);
    }
  );

  test('fails a suite that asks for TLS of a server with none, whatever its options', async () => {
    const run = await runSpec(specWith(`, { ${EVERY}, tls: true }`), {
      BFLOO_TEST_POSTGRES: serverOf(17)
    });

    expect(run).toEqual({
      cases: [
        {
          title: EVERY_TITLE,
          outcome: 'failed',
          said: `${HELPER}(…, { tls: true }) found a PostgreSQL without TLS: the test script starts it with TLS whenever openssl runs.`
        }
      ],
      skipped: [],
      waiting: []
    });
  });

  test("keeps the failing suite for every major in every pass's name pattern, so no pass drops it", () => {
    const kept = POSTGRES_MAJORS.map((major) =>
      new RegExp(versionPatternOf(major)).test(EVERY_TITLE)
    );

    expect(kept).toEqual([true, true, true, true]);
  });
});

describe('describePostgres, given options that can not go together', () => {
  test.each([
    {
      case: 'waits without versions',
      options: ", { waits: 'TODO(x): later' }",
      title: 'suite',
      said: `${HELPER}(…, { waits }) needs ${EVERY}: only a suite for every major can wait to run on all of them.`
    },
    {
      case: 'waits that is no TODO',
      options: `, { ${EVERY}, waits: 'the CLI refuses it' }`,
      title: EVERY_TITLE,
      said: 'describePostgres(…, { waits }) must start with TODO(scope): it was "the CLI refuses it".'
    },
    {
      case: 'from without versions',
      options: ', { from: 18 }',
      title: 'suite',
      said: `${HELPER}(…, { from }) needs ${EVERY}: only a suite for every major can start from one.`
    },
    {
      case: 'from that is no major of the harness',
      options: `, { ${EVERY}, from: 14 }`,
      title: EVERY_TITLE,
      said: `${HELPER}(…, { from }) must be one of 15, 16, 17, 18: it was 14.`
    },
    {
      case: 'from together with waits',
      options: `, { ${EVERY}, from: 18, waits: 'TODO(x): later' }`,
      title: EVERY_TITLE,
      said: `${HELPER}(…, { from }) can't go with { waits }: a suite that starts from a major states what that feature does, and a waiting one runs on the primary major only.`
    }
  ])('fails the suite for $case, on every major', async ({ options, title, said }) => {
    const runs = await Promise.all(
      [15, 16, 17, 18].map((major) =>
        runSpec(specWith(options), { BFLOO_TEST_POSTGRES: serverOf(major) })
      )
    );

    expect(runs.map((run) => run.cases)).toEqual(
      [15, 16, 17, 18].map(() => [{ title, outcome: 'failed', said }])
    );
  });
});

describe('describePostgres, given no server because Docker is missing', () => {
  test.each([
    { case: 'a plain suite', options: '', title: 'suite' },
    { case: 'a suite for every major', options: `, { ${EVERY} }`, title: 'suite' },
    {
      case: 'a suite that waits',
      options: `, { ${EVERY}, waits: 'TODO(x): later' }`,
      title: 'suite'
    },
    { case: 'a suite from 18', options: `, { ${EVERY}, from: 18 }`, title: 'suite' }
  ])(
    'skips $case under its own title and logs it as skipped, never as waiting',
    async ({ options, title }) => {
      const run = await runSpec(specWith(options), {
        BFLOO_TEST_POSTGRES_SKIPPED: "Docker isn't running"
      });

      expect(run).toEqual({
        cases: [{ title, outcome: 'skipped', said: '' }],
        skipped: ['src/a.integration.spec.ts > suite'],
        waiting: []
      });
    }
  );
});

describe('describePostgres, given a server described without a valid major', () => {
  test.each([
    { case: 'none', major: '' },
    { case: 'one the harness does not run', major: ', "major": 14' },
    { case: 'one written as text', major: ', "major": "16"' }
  ])('fails the suite for $case, saying the server is described wrong', async ({ major }) => {
    const described = `{"host":"127.0.0.1","port":1,"user":"postgres","password":"unused"${major}}`;

    const run = await runSpec(specWith(''), { BFLOO_TEST_POSTGRES: described });

    expect(run.cases).toEqual([
      {
        title: 'suite',
        outcome: 'failed',
        said: `BFLOO_TEST_POSTGRES doesn't describe a server's major: ${described}`
      }
    ]);
  });
});
