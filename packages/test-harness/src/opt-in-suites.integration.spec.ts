// What `describeOptIn` does in a run: with its variable `1` the suite runs and logs nothing;
// without it the suite is skipped and, where the run gave a log, its line is written there for the
// test script to list; and a bare run, with no log, skips it and passes. Each case runs a
// throwaway spec with `bun test` and reads its JUnit report; no Docker is needed

import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { OPT_IN_LOG_VARIABLE } from './harness-env.ts';
import { runProcess } from './process.ts';
import { HARNESS_FOLDER } from './runner/plan.ts';
import { tempFolder } from './temp-folder.ts';
import { project } from './test/project.fixtures.ts';

// The harness's entry, for the throwaway spec to import by its path
const HARNESS_INDEX = join(HARNESS_FOLDER, 'src', 'index.ts');

// The variable the throwaway suite asks for
const VARIABLE = 'BFLOO_TEST_THROWAWAY_OPT_IN';

// A throwaway spec with one opt-in suite of one passing test
const SPEC =
  "import { test } from 'bun:test';\n" +
  `import { describeOptIn } from '${HARNESS_INDEX}';\n` +
  `describeOptIn('${VARIABLE}', 'the suite', () => { test('works', () => {}); });\n`;

// Runs the spec as the test script would, with the environment given, and gives whether its test
// ran or was skipped, and the lines of the opt-in log, none when it was never written
async function runSpec(env: Record<string, string>, withLog: boolean) {
  // 1. The spec in a project of its own, and the log's place when the run has one
  const folder = project({ 'src/a.integration.spec.ts': SPEC });
  const log = join(tempFolder(), 'opt-in.txt');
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
      env: { BFLOO_TEST_HARNESS: '1', ...(withLog ? { [OPT_IN_LOG_VARIABLE]: log } : {}), ...env },
      timeout: 15_000
    }
  );

  // 2. Whether the test was skipped, from the report, and the log's lines
  const report = readFileSync(join(folder, 'report.xml'), 'utf8');
  const lines = existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
  return { skipped: report.includes('<skipped'), logged: lines };
}

describe('describeOptIn, in a run', () => {
  test('runs the suite when its variable is 1, and logs nothing', async () => {
    expect(await runSpec({ [VARIABLE]: '1' }, true)).toEqual({ skipped: false, logged: [] });
  });

  test('skips the suite without its variable, and logs it with the variable that runs it', async () => {
    expect(await runSpec({}, true)).toEqual({
      skipped: true,
      logged: [`src/a.integration.spec.ts > the suite: ${VARIABLE}=1`]
    });
  });

  test('skips the suite for any value but 1, as the empty text', async () => {
    const run = await runSpec({ [VARIABLE]: '' }, true);

    expect(run.skipped).toBe(true);
    expect(run.logged).toHaveLength(1);
  });

  test('skips the suite with no log to write, and the run passes', async () => {
    expect(await runSpec({}, false)).toEqual({ skipped: true, logged: [] });
  });
});
