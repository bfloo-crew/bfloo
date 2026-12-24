// The rules of the pull request's checks (.github/workflows/ci.yml) that keep its one required
// check true, on top of the rules every GitHub Actions file passes (workflow-safety.ts). The checks
// run as several jobs at the same time, and main requires one of them, `Checks`, which gathers the
// others: it must wait for every other job, run however they ended, and pass only when each
// succeeded, or a job that failed would not stop a merge (a job skipped counts as passed). The
// rules are pure, judging a parsed file; ci-workflow.unit.spec.ts holds them to examples and
// ci-workflow.integration.spec.ts to the real file

import { isString, jobsOf, listOf, needsOf, recordOf, stepsOf } from './workflow-parts.ts';

/** The name of the job main requires, which gathers every other job of the checks. */
export const GATHERING_JOB = 'Checks';

// What the gathering job's condition starts with, so it runs however the jobs before it ended
const RUNS_ALWAYS = '${{ always() &&';

// What a job's condition holds so a draft skips it, as it skips the gathering job
const SKIPS_DRAFT = '!github.event.pull_request.draft';

// The value of the variable the gathering job's step reads: how each job before it ended
const RESULTS = "${{ join(needs.*.result, ' ') }}";

// The test of the step's script that fails on any result but success
const FAILS_ON_OTHER = '[ "$result" != success ]';

// What the step's script ends with when that test holds
const FAILS_THE_JOB = 'exit 1';

/**
 * What keeps the checks' one required job, `Checks`, from passing a pull request a job of the
 * checks failed: it waits for every other job, runs however they ended, and has a step that always
 * runs and fails on any result but success; no job continues on error, which would make its
 * failure read as success; every job, `Checks` with them, is skipped on a draft alike; and the
 * workflow runs on the pull request event `edited`, which GitHub sends when the base changes.
 *
 * @param parsed - The workflow parsed as YAML.
 * @returns A sentence for each rule broken, naming the job; none for a sound workflow.
 */
export function ciWorkflowProblems(parsed: unknown): string[] {
  // 1. The gathering job: exactly one job by its name
  const jobs = jobsOf(parsed);
  const gathering = jobs.filter(([, job]) => job.name === GATHERING_JOB);
  if (gathering.length !== 1) {
    return [`the workflow must have one job named ${GATHERING_JOB}, and has ${gathering.length}`];
  }
  const [[id, job] = ['', {}]] = gathering;
  const problems: string[] = [];

  // 2. It waits for every other job
  const needs = needsOf(job);
  for (const [other] of jobs) {
    if (other !== id && !needs.includes(other)) {
      problems.push(`job ${id} must need job ${other}, or ${other} failing would not stop a merge`);
    }
  }

  // 3. It runs however they ended, and skips a draft as they do
  const condition = isString(job.if) ? job.if.replaceAll(/\s+/g, ' ') : '';
  if (!condition.startsWith(RUNS_ALWAYS)) {
    problems.push(`job ${id} must run with always(), or a failure before it would skip it`);
  }
  for (const [each, eachJob] of jobs) {
    if (!(isString(eachJob.if) && eachJob.if.includes(SKIPS_DRAFT))) {
      problems.push(`job ${each} must be skipped on a draft, as every job of the checks is`);
    }
  }

  // 4. No job's failure is turned into a success: `continue-on-error` makes a job that failed
  // report success to the jobs that need it
  for (const [each, eachJob] of jobs) {
    if ('continue-on-error' in eachJob && eachJob['continue-on-error'] !== false) {
      problems.push(`job ${each} must not continue on error, or its failure would read as success`);
    }
  }

  // 5. A step that fails on any result but success, given the results through env, and that
  // always runs and fails the job
  const judges = stepsOf(job).some(
    (step) =>
      recordOf(step.env).RESULTS === RESULTS &&
      isString(step.run) &&
      step.run.includes(FAILS_ON_OTHER) &&
      step.run.includes(FAILS_THE_JOB) &&
      !('if' in step) &&
      !('continue-on-error' in step)
  );
  if (!judges) {
    problems.push(`job ${id} must have a step that fails when a job before it did not succeed`);
  }

  // 6. The pull request event `edited`, which GitHub sends when the pull request's base changes:
  // the range checks are made against the base, so a green result for an old base must not stand
  // for the new one. The job is never skipped on an edit, as a skipped required check counts as
  // passed
  const types = listOf(recordOf(recordOf(recordOf(parsed).on).pull_request).types);
  if (!types.includes('edited')) {
    problems.push(
      'the workflow must run on the pull request event `edited`, which GitHub sends when the base changes, or a pull request pointed at another base would keep a result made against the old one'
    );
  }
  return problems;
}
